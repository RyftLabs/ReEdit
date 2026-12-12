#!/usr/bin/env python3
"""Round trip test for REC's MCP server (companion/mcp.py).

    python3 companion/tests/mcp_roundtrip.py

It plays the part of Freebuff Desktop: it starts mcp.py as a child process and
speaks Model Context Protocol over stdin and stdout. It also plays the part of
the ReEdit tab: a WebSocket client says role "page" and answers REC's page
requests. So this test covers the real plumbing —

    MCP client  →  stdio  →  mcp.py  →  HTTP /rec/agent  →  REC  →  WebSocket  →  page

— including the agent token, the request/response channel, a model file sent to
the tab in binary frames, and one real one-second render that ends with an MP4
on disk. What it cannot cover is the real browser tab: the editor code that
answers these requests (src/editor/companion/agentBridge.ts) and the undo step
run in a browser, and this machine has no browser that can reach 127.0.0.1.
"""

from __future__ import annotations

import json
import os
import queue
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, HERE)

from e2e import WSClient, http, run  # the tiny real WebSocket client and HTTP helper

FFMPEG = os.environ.get("REC_FFMPEG", "ffmpeg")
FFPROBE = os.environ.get("REC_FFPROBE", "ffprobe")
PROTOCOL = 2

failures: list[str] = []


def check(condition: bool, label: str, detail: str = "") -> None:
    if condition:
        print(f"  ok   {label}")
    else:
        print(f"  FAIL {label}" + (f" — {detail}" if detail else ""))
        failures.append(label)


# --------------------------------------------------------------- MCP client


class MCPClient:
    """Speaks MCP over the child's stdin and stdout, one JSON object per line."""

    def __init__(self, config_dir: str, log_path: str):
        self.log_path = log_path
        self.script = os.path.join(ROOT, "mcp.py")
        self.log = open(log_path, "wb")
        self.proc = subprocess.Popen(
            [sys.executable, self.script, "--config-dir", config_dir],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=self.log,
            text=True,
            bufsize=1,
        )
        self.inbox: queue.Queue = queue.Queue()
        self.next_id = 0
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self) -> None:
        assert self.proc.stdout is not None
        for line in self.proc.stdout:
            line = line.strip()
            if not line:
                continue
            try:
                self.inbox.put(json.loads(line))
            except json.JSONDecodeError:
                self.inbox.put({"raw": line})

    def send(self, payload: dict) -> None:
        assert self.proc.stdin is not None
        self.proc.stdin.write(json.dumps(payload) + "\n")
        self.proc.stdin.flush()

    def call(self, method: str, params: dict | None = None, timeout: float = 60.0) -> dict:
        self.next_id += 1
        message_id = self.next_id
        self.send({"jsonrpc": "2.0", "id": message_id, "method": method, "params": params or {}})
        deadline = time.monotonic() + timeout
        while True:
            try:
                message = self.inbox.get(timeout=max(0.1, deadline - time.monotonic()))
            except queue.Empty:
                raise AssertionError(f"no answer to {method} in {timeout}s") from None
            if message.get("id") == message_id:
                return message
            if "raw" in message:
                raise AssertionError(f"mcp.py wrote something that is not JSON: {message['raw'][:200]}")

    def notify(self, method: str) -> None:
        self.send({"jsonrpc": "2.0", "method": method})

    def stop(self) -> None:
        try:
            if self.proc.stdin:
                self.proc.stdin.close()
        except OSError:
            pass
        try:
            self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.proc.kill()
        self.log.close()


def tool_text(message: dict) -> str:
    result = message.get("result") or {}
    content = result.get("content") or []
    return "\n".join(part.get("text", "") for part in content if isinstance(part, dict))


def tool_payload(message: dict) -> dict:
    try:
        return json.loads(tool_text(message))
    except json.JSONDecodeError:
        return {}


# ---------------------------------------------------------------- fake tab


class FakeTab(threading.Thread):
    """A stand-in for the open ReEdit tab: answers page requests over WebSocket."""

    def __init__(self, port: int, token: str, work: str):
        super().__init__(daemon=True)
        self.work = work
        self.port = port
        self.token = token
        self.pending_file_id = ""
        self.pending_file_name = ""
        self.layers: list[dict] = []
        self.model_bytes = 0
        self.requests: list[str] = []
        self.file_chunks = 0
        self.cancel_requested = False
        self.rendered_path = ""
        self.stop_event = threading.Event()
        self.client = WSClient("127.0.0.1", port, f"/rec/ws?token={token}", timeout=120.0)
        self.client.send_json(
            {"type": "hello", "protocol": PROTOCOL, "app": "reedit", "appVersion": "test", "role": "page"}
        )

    # -- helpers
    def reply(self, request_id: str, result: dict) -> None:
        self.client.send_json({"type": "page.response", "id": request_id, "ok": True, "result": result})

    def fail(self, request_id: str, code: str, message: str) -> None:
        self.client.send_json(
            {"type": "page.response", "id": request_id, "ok": False, "error": code, "message": message}
        )

    def event(self, kind: str, payload: dict) -> None:
        self.client.send_json({"type": "page.event", "kind": kind, "render": payload})

    def summary(self) -> dict:
        end = max((layer["start"] + layer["duration"] for layer in self.layers), default=0)
        return {
            "name": "MCP round trip",
            "aspect": "16:9",
            "fps": 24,
            "duration": round(end, 3),
            "layerCount": len(self.layers),
        }

    # -- the loop
    def run(self) -> None:
        try:
            while not self.stop_event.is_set():
                opcode, payload = self.client.recv(timeout=120.0)
                if opcode == 0x2:
                    self.file_chunks += len(payload)
                    continue
                message = json.loads(payload.decode())
                kind = message.get("type")
                if kind == "page.request":
                    self.handle(message)
                elif kind == "page.file.begin":
                    self.file_chunks = 0
                elif kind == "page.file.end":
                    self.model_bytes = message.get("bytes", 0)
                    self.reply(self.pending_file_id, {
                        "changed": f"3D layer added from {self.pending_file_name} ({self.model_bytes} bytes).",
                        "layer": self.add_layer("model", "Video 1", 0, 6, self.pending_file_name),
                        "undo": "One undo step. Ctrl+Z takes it back.",
                    })
        except (ConnectionError, OSError):
            return

    # -- requests
    def handle(self, message: dict) -> None:
        request_id = str(message.get("id") or "")
        op = message.get("op")
        args = message.get("args") or {}
        self.requests.append(str(op))

        if op == "status":
            self.reply(request_id, {"tab": {"title": "ReEdit — test tab", "project": "MCP round trip", **self.summary()}})
            return
        if op == "project":
            self.reply(request_id, {"project": self.summary(), "layers": self.layers})
            return
        if op == "addtext":
            layer = self.add_layer(
                "text", "Text", float(args.get("start", 0)), float(args.get("duration", 4)), str(args.get("text", ""))[:26]
            )
            self.reply(request_id, {"changed": "Text layer added.", "layer": layer, "undo": "One undo step."})
            return
        if op == "add3d":
            self.pending_file_id = request_id
            self.pending_file_name = str(args.get("name") or "model.glb")
            self.client.send_json({"type": "page.file.pull", "id": request_id})
            return
        if op == "render":
            render_id = f"render-{len(self.requests)}"
            self.reply(request_id, {
                "renderId": render_id,
                "state": "starting",
                "width": 320,
                "height": 180,
                "fps": 24,
            })
            threading.Thread(target=self.render, args=(render_id,), daemon=True).start()
            return
        if op == "render.cancel":
            self.cancel_requested = True
            self.event("render.cancelled", {"id": "render", "state": "cancelled", "message": "Stopped."})
            self.reply(request_id, {"render": {"state": "cancelled"}})
            return
        self.fail(request_id, "unknown_op", f"the test tab does not know {op}")

    def add_layer(self, kind: str, track: str, start: float, duration: float, name: str) -> dict:
        layer = {
            "id": f"layer-{len(self.layers) + 1}",
            "type": kind,
            "track": track,
            "start": round(start, 3),
            "duration": round(duration, 3),
            "name": name or kind,
        }
        self.layers.append(layer)
        return layer

    # -- a real render, done the way the real tab does it
    def render(self, render_id: str) -> None:
        video = os.path.join(self.work, "tab-clip.mp4")
        token = self.token
        try:
            self.event("render.progress", {"id": render_id, "state": "running", "phase": "connect", "percent": 0})
            client = WSClient("127.0.0.1", self.port, f"/rec/ws?token={token}", timeout=180.0)
            client.send_json({"type": "hello", "protocol": PROTOCOL, "app": "reedit", "appVersion": "test", "role": "render"})
            client.wait_for("welcome")
            plan = {
                "width": 320,
                "height": 180,
                "fps": 24,
                "duration": 1.0,
                "background": "#0b0b10",
                "quality": 0.6,
                "layers": [{
                    "id": "bg",
                    "type": "media",
                    "kind": "video",
                    "assetId": "a-tab",
                    "start": 0,
                    "duration": 1.0,
                    "in": 0,
                    "speed": 1,
                    "opacity": 100,
                    "fadeIn": 0,
                    "fadeOut": 0,
                    "transform": {"x": 0, "y": 0, "scale": 100, "rotation": 0,
                                  "cropTop": 0, "cropRight": 0, "cropBottom": 0, "cropLeft": 0},
                    "sourceWidth": 320,
                    "sourceHeight": 180,
                }],
                "audio": {"sampleRate": 48000, "clips": [{
                    "assetId": "a-tab", "start": 0, "in": 0, "duration": 1.0,
                    "speed": 1, "volume": 70, "fadeIn": 0, "fadeOut": 0,
                }]},
            }
            size = os.path.getsize(video)
            client.send_json({"type": "job.prepare", "jobId": render_id, "plan": plan,
                              "media": [{"assetId": "a-tab", "kind": "video", "size": size}]})
            client.wait_for("job.ready")
            client.send_json({"type": "upload.begin", "jobId": render_id, "assetId": "a-tab", "size": size})
            with open(video, "rb") as handle:
                while True:
                    chunk = handle.read(262144)
                    if not chunk:
                        break
                    client.send_binary(chunk)
            client.send_json({"type": "upload.end", "jobId": render_id, "assetId": "a-tab"})
            client.wait_for("upload.done")
            client.send_json({"type": "job.start", "jobId": render_id, "output": "mcp-round-trip.mp4"})
            client.wait_for("job.started")
            while True:
                message = client.recv_json(timeout=180)
                if message.get("type") == "progress":
                    self.event("render.progress", {
                        "id": render_id,
                        "state": "running",
                        "phase": "render",
                        "percent": message["percent"],
                        "frame": message["frame"],
                        "totalFrames": message["totalFrames"],
                        "etaSeconds": message.get("etaSeconds"),
                    })
                elif message.get("type") == "job.done":
                    self.rendered_path = message["path"]
                    self.event("render.done", {
                        "id": render_id,
                        "state": "done",
                        "phase": "done",
                        "percent": 100,
                        "path": message["path"],
                        "bytes": message["bytes"],
                        "seconds": message["seconds"],
                        "frame": message["frames"],
                        "totalFrames": message["frames"],
                    })
                    break
                elif message.get("type") in ("job.error", "job.cancelled"):
                    self.event("render.error", {"id": render_id, "state": "error", "message": str(message)})
                    break
            client.close()
        except Exception as exc:  # report it to REC instead of hanging the agent
            self.event("render.error", {"id": render_id, "state": "error", "message": f"test tab render failed: {exc}"})


# ------------------------------------------------------------------- fixtures


def make_fixtures(work: str) -> str:
    video = os.path.join(work, "tab-clip.mp4")
    result = run([
        FFMPEG, "-hide_banner", "-loglevel", "error", "-y",
        "-f", "lavfi", "-i", "testsrc2=s=320x180:r=24:d=2",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
        "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-shortest", video,
    ])
    if result.returncode != 0:
        raise SystemExit(f"ffmpeg could not make the test video:\n{result.stderr}")
    return video


def make_cube(work: str) -> str:
    path = os.path.join(work, "agent-cube.obj")
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(
            "# a 1 unit cube\n"
            "v -1 -1 -1\nv 1 -1 -1\nv 1 1 -1\nv -1 1 -1\n"
            "v -1 -1 1\nv 1 -1 1\nv 1 1 1\nv -1 1 1\n"
            "f 1 2 3 4\nf 5 8 7 6\nf 1 5 6 2\nf 2 6 7 3\nf 3 7 8 4\nf 5 1 4 8\n"
        )
    return path


# ----------------------------------------------------------------------- main


def main() -> int:
    if run([FFMPEG, "-version"]).returncode != 0:
        raise SystemExit("ffmpeg is not on PATH. Install it first (sudo apt install ffmpeg).")

    work = tempfile.mkdtemp(prefix="rec-mcp-")
    fixtures = make_fixtures(work)
    cube = make_cube(work)
    config_dir = os.path.join(work, "config")
    output_dir = os.path.join(work, "out")
    os.makedirs(output_dir, exist_ok=True)
    mcp_log = os.path.join(work, "mcp.log")
    rec_log = os.path.join(work, "rec.log")
    print(f"\nwork folder: {work}\n")

    rec = subprocess.Popen(
        [sys.executable, os.path.join(ROOT, "rec.py"),
         "--config-dir", config_dir, "--output-dir", output_dir, "--threads", "2"],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1,
    )
    assert rec.stdout is not None
    port = None
    code = None
    lines: list[str] = []

    def pump() -> None:
        nonlocal port, code
        for line in rec.stdout:
            lines.append(line.rstrip())
            match = re.search(r"127\.0\.0\.1:(\d+)", line)
            if match and port is None:
                port = int(match.group(1))
            match = re.search(r"Pairing code\s+([A-Z0-9]{4}-[A-Z0-9]{4})", line)
            if match and code is None:
                code = match.group(1)

    threading.Thread(target=pump, daemon=True).start()

    mcp = MCPClient(config_dir, mcp_log)
    tab: FakeTab | None = None
    try:
        started = time.monotonic()
        while time.monotonic() - started < 20 and not (port and code):
            time.sleep(0.05)
        if not port or not code:
            print("\n".join(lines))
            raise SystemExit("REC did not print its port and pairing code")
        print(f"REC on port {port}, pairing code {code}\n")

        print("handshake")
        init = mcp.call("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "1"}})
        result = init.get("result") or {}
        check(result.get("protocolVersion") == "2025-06-18", "initialize picks the protocol version", str(result)[:160])
        check((result.get("serverInfo") or {}).get("name") == "reedit-companion",
              "serverInfo names the server", str(result.get("serverInfo")))
        check("tools" in (result.get("capabilities") or {}), "the server offers tools", str(result.get("capabilities")))
        mcp.notify("notifications/initialized")

        listing = mcp.call("tools/list")
        tools = {tool["name"]: tool for tool in (listing.get("result") or {}).get("tools", [])}
        wanted = {
            "reedit_status", "project_info", "add_3d_layer", "add_text", "add_arrow",
            "set_camera", "set_turntable", "render", "render_progress", "cancel_render",
        }
        check(wanted <= set(tools), "all ten tools are listed", str(sorted(set(tools))))
        check(all("description" in tool and tool["description"] for tool in tools.values()),
              "every tool explains itself")
        check(tools.get("add_3d_layer", {}).get("inputSchema", {}).get("required") == ["path"],
              "add_3d_layer asks for a path")
        check(mcp.call("ping").get("result") == {}, "ping answers")

        print("\nno tab yet")
        status = tool_payload(mcp.call("tools/call", {"name": "reedit_status", "arguments": {}}))
        check(isinstance(status.get("rec"), dict) and status["rec"].get("version"), "status reports REC itself", str(status)[:160])
        check(status.get("tab") is None, "status says that no tab is open", str(status.get("tab")))

        answer = mcp.call("tools/call", {"name": "project_info", "arguments": {}})
        check(answer.get("result", {}).get("isError") is True, "project_info fails without a tab", tool_text(answer)[:160])
        check("No ReEdit tab is connected" in tool_text(answer), "the failure tells the agent what to do", tool_text(answer)[:160])

        print("\npairing and the tab")
        status_code, body, _ = http(port, "/rec/pair", payload={"code": code, "protocol": PROTOCOL})
        token = body.get("token", "")
        check(status_code == 200 and bool(token), "the test tab pairs with REC", str(body)[:120])

        tab = FakeTab(port, token, work)
        tab.start()
        time.sleep(0.4)

        status = tool_payload(mcp.call("tools/call", {"name": "reedit_status", "arguments": {}}))
        check((status.get("tab") or {}).get("title") == "ReEdit — test tab", "status shows the open tab", str(status.get("tab")))
        check((status.get("tab") or {}).get("project") == "MCP round trip", "status shows the project name")

        print("\nadd_text and project_info")
        added = mcp.call("tools/call", {"name": "add_text", "arguments": {"text": "Hello from the agent", "start": 0.5, "duration": 1.5}})
        change = tool_payload(added)
        check(added.get("result", {}).get("isError") is not True, "add_text succeeded", tool_text(added)[:200])
        check((change.get("layer") or {}).get("type") == "text", "add_text returns what changed", str(change)[:200])
        check((change.get("layer") or {}).get("start") == 0.5, "the start time is the one that came back", str(change.get("layer")))
        check("undo" in (change.get("undo") or ""), "the answer says it is one undo step", str(change.get("undo")))

        plain = mcp.call("tools/call", {"name": "add_text", "arguments": {"text": "Only the words"}})
        plain_change = tool_payload(plain)
        check(plain.get("result", {}).get("isError") is not True, "add_text works with no timing at all", tool_text(plain)[:200])
        check((plain_change.get("layer") or {}).get("start") == 0, "the tab applies the default start",
              str(plain_change.get("layer")))

        info = tool_payload(mcp.call("tools/call", {"name": "project_info", "arguments": {}}))
        check(len(info.get("layers") or []) == 2, "project_info reads the tab back", str(info)[:200])
        check((info.get("layers") or [{}])[0].get("name", "").startswith("Hello from the agent"),
              "the layer the agent added is the one that comes back", str(info.get("layers")))

        print("\nadd_3d_layer sends the file")
        added = mcp.call("tools/call", {"name": "add_3d_layer", "arguments": {"path": cube, "duration": 6}})
        change = tool_payload(added)
        expected = os.path.getsize(cube)
        check(added.get("result", {}).get("isError") is not True, "add_3d_layer succeeded", tool_text(added)[:200])
        check((change.get("layer") or {}).get("type") == "model", "the tab got a 3D layer", str(change)[:200])
        check(tab.model_bytes == expected, "every byte of the model arrived", f"{tab.model_bytes} of {expected}")

        missing = mcp.call("tools/call", {"name": "add_3d_layer", "arguments": {"path": os.path.join(work, "nope.glb")}})
        check(missing.get("result", {}).get("isError") is True, "a missing model file is refused", tool_text(missing)[:160])

        wrong_type = mcp.call("tools/call", {"name": "add_3d_layer", "arguments": {"path": fixtures}})
        check(wrong_type.get("result", {}).get("isError") is True and ".obj" in tool_text(wrong_type),
              "a file that is not a model is refused", tool_text(wrong_type)[:160])

        print("\nset_camera and set_turntable")
        answer = mcp.call("tools/call", {"name": "set_camera", "arguments": {"layerId": "layer-1"}})
        check(answer.get("result", {}).get("isError") is True, "set_camera without a pose is refused", tool_text(answer)[:160])

        print("\nrender")
        render = mcp.call("tools/call", {"name": "render", "arguments": {"width": 320, "height": 180, "fps": 24, "quality": 0.6, "output": "mcp-round-trip.mp4", "wait": True}}, timeout=180)
        text = tool_payload(render)
        state = text.get("render") or {}
        check(render.get("result", {}).get("isError") is not True, "render succeeded", tool_text(render)[:300])
        check(state.get("state") == "done", "render ended in the done state", str(state)[:200])
        path = state.get("path") or ""
        check(bool(path) and os.path.exists(path), "the answer holds a real path", path)
        if path and os.path.exists(path):
            meta = run([FFPROBE, "-v", "error", "-show_entries",
                        "stream=width,height,nb_frames:format=duration", "-of", "json", path])
            facts = json.loads(meta.stdout or "{}")
            stream = (facts.get("streams") or [{}])[0]
            duration = float((facts.get("format") or {}).get("duration", 0) or 0)
            check(stream.get("width") == 320 and stream.get("height") == 180, "the MP4 is 320x180", str(stream))
            check(int(stream.get("nb_frames") or 0) == 24, "the MP4 holds 24 frames for one second", str(stream.get("nb_frames")))
            check(abs(duration - 1.0) < 0.15, "the MP4 is about one second long", f"{duration:.3f}s")
            check(int(state.get("bytes") or 0) == os.path.getsize(path), "the reported size is the file size")
        progress = tool_payload(mcp.call("tools/call", {"name": "render_progress", "arguments": {}}))
        check((progress.get("render") or {}).get("state") == "done", "render_progress remembers the finished render",
              str(progress)[:160])

        print("\nerrors")
        busy = mcp.call("tools/call", {"name": "cancel_render", "arguments": {}})
        check(busy.get("result", {}).get("isError") is True, "cancel_render with nothing running is refused", tool_text(busy)[:160])
        unknown = mcp.call("tools/call", {"name": "no_such_tool", "arguments": {}})
        check("error" in unknown, "an unknown tool is a protocol error", str(unknown)[:160])

        print("\nthe tab went away")
        tab.stop_event.set()
        tab.client.close()
        time.sleep(0.6)
        answer = mcp.call("tools/call", {"name": "project_info", "arguments": {}})
        check(answer.get("result", {}).get("isError") is True, "project_info fails after the tab closes", tool_text(answer)[:160])

        print("\nREC starts itself")
        rec.terminate()
        try:
            rec.wait(timeout=10)
        except subprocess.TimeoutExpired:
            rec.kill()
        time.sleep(0.5)
        status = tool_payload(mcp.call("tools/call", {"name": "reedit_status", "arguments": {}}))
        check((status.get("rec") or {}).get("version"), "the MCP server started REC on demand", str(status)[:200])
        check(status.get("tab") is None, "the fresh REC has no tab yet")
    finally:
        if tab is not None:
            tab.stop_event.set()
            try:
                tab.client.close()
            except OSError:
                pass
        mcp.stop()
        try:
            rec.terminate()
            rec.wait(timeout=10)
        except (subprocess.TimeoutExpired, OSError):
            rec.kill()
        # The REC that mcp.py started is found through the lock file.
        lock_path = os.path.join(config_dir, "rec.lock")
        if os.path.exists(lock_path):
            try:
                with open(lock_path, "r", encoding="utf-8") as handle:
                    pid = json.load(handle).get("pid")
                if isinstance(pid, int):
                    os.kill(pid, 15)
            except (OSError, json.JSONDecodeError):
                pass

    print()
    if failures:
        print(f"{len(failures)} check(s) failed:")
        for failure in failures:
            print(f"  - {failure}")
        print(f"\nmcp.py log: {mcp_log}\nREC log: {rec_log}")
        return 1
    print("all checks passed")
    shutil.rmtree(work, ignore_errors=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
