#!/usr/bin/env python3
"""End-to-end test for REC: pair, upload, render, cancel — over the real socket.

Run it with ffmpeg on PATH:

    python3 companion/tests/e2e.py

It starts `rec.py` as a child process with a throwaway config folder, talks to it
with a tiny WebSocket client, renders a two second project (a video layer, an
image layer and a caption sprite), then checks the MP4 with ffprobe. It also
tests cancellation, the origin check, a wrong pairing code and a wrong protocol
version, and reports the real wall time and peak memory it measured.

The caption is a solid PNG here: REC receives text as a PNG sprite that ReEdit
renders in the page, so the test feeds the same kind of sprite the page makes.
"""

from __future__ import annotations

import base64
import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

ORIGIN = "http://localhost:3000"
FFMPEG = os.environ.get("REC_FFMPEG", "ffmpeg")
FFPROBE = os.environ.get("REC_FFPROBE", "ffprobe")

failures: list[str] = []


def check(condition: bool, label: str, detail: str = "") -> None:
    if condition:
        print(f"  ok   {label}")
    else:
        print(f"  FAIL {label}" + (f" — {detail}" if detail else ""))
        failures.append(label)


def run(cmd: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, text=True)


# --------------------------------------------------------------- websocket


class WSClient:
    """The smallest WebSocket client that can do what REC needs."""

    def __init__(self, host: str, port: int, path: str, origin: str = ORIGIN, timeout: float = 30.0):
        self.sock = socket.create_connection((host, port), timeout=timeout)
        key = base64.b64encode(os.urandom(16)).decode()
        request = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            f"Origin: {origin}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(request.encode())
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = self.sock.recv(4096)
            if not chunk:
                break
            head += chunk
        text = head.decode("latin-1")
        status = text.split("\r\n")[0]
        self.status = status
        self.headers = {}
        for line in text.split("\r\n")[1:]:
            if ":" in line:
                name, _, value = line.partition(":")
                self.headers[name.strip().lower()] = value.strip()
        self.buffer = head.split(b"\r\n\r\n", 1)[1] if b"\r\n\r\n" in head else b""

    @property
    def accepted(self) -> bool:
        return "101" in self.status

    def _read(self, count: int) -> bytes:
        while len(self.buffer) < count:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise ConnectionError("closed")
            self.buffer += chunk
        out, self.buffer = self.buffer[:count], self.buffer[count:]
        return out

    def _frame(self, opcode: int, payload: bytes) -> None:
        header = bytearray([0x80 | opcode])
        length = len(payload)
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header += length.to_bytes(2, "big")
        else:
            header.append(0x80 | 127)
            header += length.to_bytes(8, "big")
        mask = os.urandom(4)
        header += mask
        masked = bytes(byte ^ mask[i % 4] for i, byte in enumerate(payload))
        self.sock.sendall(bytes(header) + masked)

    def send_json(self, payload: dict) -> None:
        self._frame(0x1, json.dumps(payload).encode())

    def send_binary(self, data: bytes) -> None:
        self._frame(0x2, data)

    def recv(self, timeout: float | None = 30.0):
        self.sock.settimeout(timeout)
        b1, b2 = self._read(2)
        opcode = b1 & 0x0F
        length = b2 & 0x7F
        if length == 126:
            length = int.from_bytes(self._read(2), "big")
        elif length == 127:
            length = int.from_bytes(self._read(8), "big")
        payload = self._read(length) if length else b""
        if opcode == 0x9:  # ping
            self._frame(0xA, payload)
            return self.recv(timeout)
        if opcode == 0x8:
            raise ConnectionError("closed by peer")
        return opcode, payload

    def recv_json(self, timeout: float | None = 30.0) -> dict:
        while True:
            _opcode, payload = self.recv(timeout)
            return json.loads(payload.decode())

    def wait_for(self, wanted: str, timeout: float = 60.0) -> dict:
        """Read messages until one has the given type."""
        deadline = time.monotonic() + timeout
        seen = []
        while time.monotonic() < deadline:
            message = self.recv_json(timeout=max(0.5, deadline - time.monotonic()))
            seen.append(message.get("type"))
            if message.get("type") == wanted:
                return message
            if message.get("type") == "error" and wanted != "error":
                raise AssertionError(f"wanted {wanted}, got error: {message} (before: {seen})")
        raise TimeoutError(f"no {wanted} message within {timeout}s (saw {seen})")

    def close(self) -> None:
        try:
            self.sock.close()
        except OSError:
            pass


# ----------------------------------------------------------------- http


def http(port: int, path: str, origin: str | None = ORIGIN, payload: dict | None = None):
    url = f"http://127.0.0.1:{port}{path}"
    data = json.dumps(payload).encode() if payload is not None else None
    request = urllib.request.Request(url, data=data, method="POST" if data else "GET")
    if origin:
        request.add_header("Origin", origin)
    if data:
        request.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            return response.status, json.loads(response.read().decode()), dict(response.headers)
    except urllib.error.HTTPError as exc:
        body = exc.read().decode()
        try:
            parsed = json.loads(body)
        except json.JSONDecodeError:
            parsed = {"raw": body}
        return exc.code, parsed, dict(exc.headers)


# ------------------------------------------------------------ memory probe


class MemoryProbe(threading.Thread):
    """Peak RSS for REC and its ffmpeg child, from /proc."""

    def __init__(self, pid: int):
        super().__init__(daemon=True)
        self.pid = pid
        self.peak_kb = 0
        self.stop = threading.Event()
        self.samples = 0

    def _rss(self, pid: int) -> int:
        try:
            with open(f"/proc/{pid}/status", "r", encoding="ascii", errors="ignore") as handle:
                for line in handle:
                    if line.startswith("VmRSS:"):
                        return int(line.split()[1])
        except OSError:
            return 0
        return 0

    def _children(self) -> list[int]:
        kids = []
        for entry in os.listdir("/proc"):
            if not entry.isdigit():
                continue
            try:
                with open(f"/proc/{entry}/stat", "r", encoding="ascii", errors="ignore") as handle:
                    fields = handle.read().rsplit(") ", 1)[-1].split()
                if int(fields[1]) == self.pid:
                    kids.append(int(entry))
            except (OSError, IndexError, ValueError):
                continue
        return kids

    def run(self) -> None:
        while not self.stop.is_set():
            total = self._rss(self.pid) + sum(self._rss(child) for child in self._children())
            self.peak_kb = max(self.peak_kb, total)
            self.samples += 1
            time.sleep(0.01)

    @property
    def peak_mb(self) -> float:
        return self.peak_kb / 1024


# --------------------------------------------------------------- fixtures


def make_fixtures(folder: str) -> dict:
    video = os.path.join(folder, "clip.mp4")
    photo = os.path.join(folder, "photo.png")
    caption = os.path.join(folder, "caption.png")
    long_video = os.path.join(folder, "long.mp4")

    result = run([
        FFMPEG, "-hide_banner", "-loglevel", "error", "-y",
        "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=3",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=3",
        "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-shortest", video,
    ])
    if result.returncode != 0:
        raise SystemExit(f"ffmpeg could not make the test video:\n{result.stderr}")
    result = run([
        FFMPEG, "-hide_banner", "-loglevel", "error", "-y",
        "-f", "lavfi", "-i", "color=c=0x1b3a5c:s=800x500:d=1",
        "-frames:v", "1", photo,
    ])
    if result.returncode != 0:
        raise SystemExit(f"ffmpeg could not make the test image:\n{result.stderr}")
    # A caption sprite, the same shape ReEdit sends for a text layer.
    result = run([
        FFMPEG, "-hide_banner", "-loglevel", "error", "-y",
        "-f", "lavfi", "-i", "color=c=0xc8ff4d:s=520x110",
        "-vf", "format=rgba,colorchannelmixer=aa=0.92,pad=640:360:60:250:color=0x00000000",
        "-frames:v", "1", caption,
    ])
    if result.returncode != 0:
        raise SystemExit(f"ffmpeg could not make the caption sprite:\n{result.stderr}")
    result = run([
        FFMPEG, "-hide_banner", "-loglevel", "error", "-y",
        "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=12",
        "-f", "lavfi", "-i", "sine=frequency=330:duration=12",
        "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-shortest", long_video,
    ])
    if result.returncode != 0:
        raise SystemExit(f"ffmpeg could not make the long test video:\n{result.stderr}")
    return {"video": video, "photo": photo, "caption": caption, "long": long_video}


def plan_two_layers(video_duration: float = 2.0) -> dict:
    return {
        "width": 640,
        "height": 360,
        "fps": 30,
        "duration": video_duration,
        "background": "#0b0b10",
        "quality": 0.7,
        "layers": [
            {
                "id": "bg",
                "type": "media",
                "kind": "video",
                "assetId": "a-video",
                "start": 0,
                "duration": video_duration,
                "in": 0.5,
                "speed": 1,
                "opacity": 100,
                "transform": {"x": 0, "y": 0, "scale": 100},
                "sourceWidth": 640,
                "sourceHeight": 360,
            },
            {
                "id": "still",
                "type": "media",
                "kind": "image",
                "assetId": "a-photo",
                "start": 0.2,
                "duration": 0.9,
                "opacity": 85,
                "fadeIn": 0.2,
                "fadeOut": 0.2,
                "transform": {"x": 22, "y": -18, "scale": 42, "rotation": -6},
                "sourceWidth": 800,
                "sourceHeight": 500,
                "opacityKeyframes": [{"t": 0, "v": 20}, {"t": 0.4, "v": 85}],
            },
            {
                "id": "caption",
                "type": "sprite",
                "assetId": "a-caption",
                "start": 0.35,
                "duration": 1.3,
                "opacity": 100,
                "fadeIn": 0.3,
                "fadeOut": 0.25,
                "transform": {"x": 0, "y": 0, "scale": 100},
                "sourceWidth": 640,
                "sourceHeight": 360,
            },
        ],
        "audio": {
            "sampleRate": 48000,
            "clips": [
                {
                    "assetId": "a-video",
                    "start": 0.0,
                    "in": 0.0,
                    "duration": video_duration,
                    "volume": 70,
                    "fadeIn": 0.2,
                    "fadeOut": 0.3,
                }
            ],
        },
    }


def plan_long(fixtures: dict) -> dict:
    plan = plan_two_layers(10.0)
    plan["layers"][0]["assetId"] = "a-long"
    plan["audio"]["clips"][0]["assetId"] = "a-long"
    plan["audio"]["clips"][0]["duration"] = 10.0
    return plan


def upload(client: WSClient, asset_id: str, path: str, chunk: int = 262144) -> None:
    size = os.path.getsize(path)
    client.send_json({"type": "upload.begin", "assetId": asset_id, "size": size})
    with open(path, "rb") as handle:
        sent = 0
        while True:
            data = handle.read(chunk)
            if not data:
                break
            client.send_binary(data)
            sent += len(data)
    client.send_json({"type": "upload.end", "assetId": asset_id})


# -------------------------------------------------------------------- main


def main() -> int:
    if run([FFMPEG, "-version"]).returncode != 0:
        raise SystemExit("ffmpeg is not on PATH. Install it first (sudo apt install ffmpeg).")
    if run([FFPROBE, "-version"]).returncode != 0:
        raise SystemExit("ffprobe is not on PATH. It ships with ffmpeg.")

    work = tempfile.mkdtemp(prefix="rec-e2e-")
    fixtures = make_fixtures(work)
    config_dir = os.path.join(work, "config")
    output_dir = os.path.join(work, "out")
    os.makedirs(output_dir, exist_ok=True)
    print(f"\nfixtures in {work}\n")

    env = dict(os.environ)
    log = os.path.join(work, "rec.log")
    with open(log, "w", encoding="utf-8") as log_handle:
        rec = subprocess.Popen(
            [sys.executable, os.path.join(ROOT, "rec.py"),
             "--config-dir", config_dir, "--output-dir", output_dir,
             "--threads", "2", "--max-memory-mb", "900"],
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1, env=env,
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

    reader = threading.Thread(target=pump, daemon=True)
    reader.start()

    probe = MemoryProbe(rec.pid)
    probe.start()

    started = time.monotonic()
    try:
        while time.monotonic() - started < 20 and not (port and code):
            time.sleep(0.05)
        if not port or not code:
            print("\n".join(lines))
            raise SystemExit("REC did not print its port and pairing code")

        print(f"REC on port {port}, pairing code {code}\n")
        print("security and handshake")

        status, body, headers = http(port, "/rec/info", origin="https://example.com")
        check(status == 403 and "access-control-allow-origin" not in {k.lower() for k in headers},
              "a foreign origin is refused, with no CORS header", f"{status} {body}")

        status, info, _ = http(port, "/rec/info")
        check(status == 200 and info.get("protocol") == 2, "GET /rec/info answers with protocol 2", str(info)[:200])
        check(info["ffmpeg"]["found"] is True, "REC reports ffmpeg as found", str(info.get("ffmpeg")))
        check(info["capabilities"].get("3d") == "none", "capabilities say 3d is not available")
        check(info["capabilities"].get("arrows") == "sprite", "capabilities say arrows arrive as sprites")
        check(info["limits"]["threads"] == 2, "info reports the encoder thread limit")

        status, body, _ = http(port, "/rec/pair", payload={"code": "AAAA-AAAA", "protocol": 2})
        check(status == 403 and body.get("error") in ("bad", "locked"), "a wrong pairing code is refused", str(body))

        status, body, _ = http(port, "/rec/pair", payload={"code": code, "protocol": 99})
        check(status == 409 and body.get("error") == "protocol_mismatch",
              "pairing refuses a page with a different protocol version", str(body))

        client = WSClient("127.0.0.1", port, "/rec/ws?token=not-a-token")
        check(client.status.startswith("HTTP/1.1 401"), "the WebSocket needs a token", client.status)
        client.close()

        status, body, _ = http(port, "/rec/pair", payload={"code": code, "protocol": 2})
        check(status == 200 and body.get("token"), "the right pairing code returns a token", str(body)[:120])
        token = body.get("token", "")

        status, body, _ = http(port, "/rec/pair", payload={"code": code, "protocol": 2})
        check(status == 403 and body.get("error") == "used", "the pairing code works only once", str(body))

        bad = WSClient("127.0.0.1", port, f"/rec/ws?token={token}")
        bad.send_json({"type": "hello", "protocol": 99, "app": "reedit"})
        first = bad.recv_json()
        second = bad.recv_json()
        check(first.get("type") == "error" and first.get("code") == "protocol_mismatch",
              "a page with the wrong protocol version is refused", str(first))
        check(second.get("type") == "hello.rejected", "the page is told which protocol REC speaks", str(second))
        bad.close()

        print("\nthe agent door")
        with open(os.path.join(config_dir, "config.json"), "r", encoding="utf-8") as handle:
            config = json.load(handle)
        agent_token = config.get("agentToken", "")
        check(isinstance(agent_token, str) and len(agent_token) >= 32,
              "REC wrote an agent token into its config file")

        status, body, headers = http(port, "/rec/agent", payload={"op": "status"})
        check(status == 401 and body.get("error") == "agent_token",
              "the agent door needs the agent token", f"{status} {body}")
        check("access-control-allow-origin" not in {key.lower() for key in headers},
              "the agent door sends no CORS header, so a page cannot read it")

        status, body, _ = http(port, "/rec/agent", payload={"op": "status", "args": {}})
        check(status == 401, "a request with no token is refused", f"{status} {body}")

        def agent(op: str, args: dict | None = None):
            url = f"http://127.0.0.1:{port}/rec/agent"
            data = json.dumps({"op": op, "args": args or {}}).encode()
            request = urllib.request.Request(url, data=data, method="POST")
            request.add_header("Content-Type", "application/json")
            request.add_header("x-rec-agent", agent_token)
            with urllib.request.urlopen(request, timeout=20) as response:
                return json.loads(response.read().decode())

        answer = agent("status")
        check(answer.get("ok") is True and answer["result"]["rec"]["version"],
              "the agent door answers status", str(answer)[:200])
        check(answer["result"].get("tab") is None, "status says no tab is open yet", str(answer["result"].get("tab")))

        answer = agent("project")
        check(answer.get("ok") is False and answer.get("error") == "no_tab",
              "a tool that needs the tab says so instead of guessing", str(answer))

        answer = agent("add3d", {"path": "/tmp/definitely-not-here.glb"})
        check(answer.get("ok") is False and answer.get("error") in ("file_missing", "no_tab"),
              "add3d refuses a path that is not there", str(answer))

        print("\nrender")
        client = WSClient("127.0.0.1", port, f"/rec/ws?token={token}")
        check(client.accepted, "the WebSocket handshake succeeds with a valid token", client.status)
        client.send_json({"type": "hello", "protocol": 2, "app": "reedit", "appVersion": "test", "role": "render"})
        welcome = client.wait_for("welcome")
        check(welcome.get("protocol") == 2 and welcome.get("version"), "welcome carries version and capabilities",
              str(welcome)[:160])

        media = [
            {"assetId": "a-video", "kind": "video", "size": os.path.getsize(fixtures["video"])},
            {"assetId": "a-photo", "kind": "image", "size": os.path.getsize(fixtures["photo"])},
            {"assetId": "a-caption", "kind": "image", "size": os.path.getsize(fixtures["caption"])},
        ]
        client.send_json({"type": "job.prepare", "jobId": "job-1", "plan": plan_two_layers(2.0), "media": media})
        ready = client.wait_for("job.ready")
        check(ready.get("jobId") == "job-1" and ready["summary"]["frames"] == 60,
              "job.prepare accepts the plan and reports 60 frames", str(ready)[:200])

        for asset_id, path in (
            ("a-video", fixtures["video"]),
            ("a-photo", fixtures["photo"]),
            ("a-caption", fixtures["caption"]),
        ):
            upload(client, asset_id, path)
            done = client.wait_for("upload.done")
            check(done.get("assetId") == asset_id and done.get("bytes") == os.path.getsize(path),
                  f"uploaded {asset_id} in binary chunks", str(done))

        render_start = time.monotonic()
        client.send_json({"type": "job.start", "jobId": "job-1", "output": "e2e-two-layers.mp4"})
        started_msg = client.wait_for("job.started")
        progress: list[dict] = []
        final = None
        while True:
            message = client.recv_json(timeout=120)
            if message.get("type") == "progress":
                progress.append(message)
            elif message.get("type") == "job.done":
                final = message
                break
            elif message.get("type") == "job.error":
                final = message
                break
        elapsed = time.monotonic() - render_start

        check(final is not None and final.get("type") == "job.done", "the job finished", str(final))
        check(len(progress) >= 2, "progress messages arrived", f"{len(progress)} messages")
        if progress:
            percents = [p["percent"] for p in progress]
            check(all(b >= a for a, b in zip(percents, percents[1:])), "progress never goes backwards", str(percents[:8]))
            check(progress[-1]["percent"] >= 100, "progress reaches 100 percent", str(percents[-1]))
            check(all(p["totalFrames"] == 60 for p in progress), "every progress message knows the frame total")
            check(any(0 < p["percent"] < 100 and p.get("etaSeconds") is not None for p in progress),
                  "an ETA is reported while rendering", str(progress[:3]))
            check(progress[-1].get("frame") == 60, "the last frame number is the real frame count",
                  str(progress[-1]))

        out_path = (final or {}).get("path", "")
        check(bool(out_path) and os.path.exists(out_path), "the MP4 file exists", out_path)
        if out_path and os.path.exists(out_path):
            info = run([FFPROBE, "-v", "error", "-show_entries",
                        "stream=codec_name,width,height,nb_frames:format=duration,size",
                        "-of", "json", out_path])
            meta = json.loads(info.stdout or "{}")
            streams = meta.get("streams", [])
            codecs = {s.get("codec_name") for s in streams}
            duration = float(meta.get("format", {}).get("duration", 0) or 0)
            check(codecs == {"h264", "aac"}, "the file is H.264 video with AAC audio", str(codecs))
            check(abs(duration - 2.0) < 0.12, "the file is 2 seconds long", f"{duration:.3f}s")
            video_stream = next((s for s in streams if s.get("codec_name") == "h264"), {})
            check(video_stream.get("width") == 640 and video_stream.get("height") == 360,
                  "the file is 640x360", str(video_stream)[:120])
            check(int(video_stream.get("nb_frames") or 0) == 60, "the file holds 60 frames",
                  str(video_stream.get("nb_frames")))
            size_mb = os.path.getsize(out_path) / 1_000_000
            print(f"       rendered {size_mb:.2f} MB in {elapsed:.2f}s "
                  f"({2.0 / max(elapsed, 0.001):.2f}x real time)")
            check(final.get("bytes") == os.path.getsize(out_path), "the reported size matches the file")

        print("\ncancel")
        client.send_json({"type": "job.prepare", "jobId": "job-2", "plan": plan_long(fixtures),
                          "media": [{"assetId": "a-long", "kind": "video", "size": os.path.getsize(fixtures["long"])},
                                    {"assetId": "a-photo", "kind": "image", "size": os.path.getsize(fixtures["photo"])},
                                    {"assetId": "a-caption", "kind": "image", "size": os.path.getsize(fixtures["caption"])}]})
        client.wait_for("job.ready")
        upload(client, "a-long", fixtures["long"])
        client.wait_for("upload.done")
        upload(client, "a-photo", fixtures["photo"])
        client.wait_for("upload.done")
        upload(client, "a-caption", fixtures["caption"])
        client.wait_for("upload.done")

        client.send_json({"type": "job.start", "jobId": "job-2", "output": "e2e-cancel.mp4"})
        started_msg = client.wait_for("job.started")
        cancelled_path = started_msg.get("path", "")
        saw_progress = False
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            message = client.recv_json(timeout=20)
            if message.get("type") == "job.error":
                check(False, "the long job started producing frames", str(message))
                break
            if message.get("type") == "progress" and message["frame"] > 0:
                saw_progress = True
                break
        check(saw_progress, "the long job started producing frames")
        client.send_json({"type": "job.cancel", "jobId": "job-2"})
        result = client.wait_for("job.cancelled", timeout=30)
        check(result.get("jobId") == "job-2", "cancel is acknowledged", str(result))
        time.sleep(0.6)
        leftover = [line for line in lines if "ffmpeg" in line.lower()]
        running = run(["pgrep", "-f", "ffmpeg.*e2e-cancel"])
        check(running.returncode != 0, "no ffmpeg process is left running after cancel",
              running.stdout.strip())
        check(not os.path.exists(cancelled_path), "the half-finished file was removed", cancelled_path)

        print("\nlimits and errors")
        too_big = plan_two_layers(2.0)
        too_big["frames"] = 0  # ignored; use resolution to trip the limit instead
        too_big["width"] = 8000
        too_big["height"] = 8000
        client.send_json({"type": "job.prepare", "jobId": "job-3", "plan": too_big, "media": media})
        error = client.wait_for("error")
        check(error.get("code") in ("bad_plan", "job_too_big"),
              "an oversized plan is refused with a clear message", str(error))

        client.send_json({"type": "hello", "protocol": 2})
        client.send_json({"type": "job.start", "jobId": "job-4", "output": "nothing.mp4"})
        error = client.wait_for("error")
        check(error.get("code") == "no_job", "starting a job with nothing prepared is refused", str(error))

        mismatched = plan_two_layers(2.0)
        mismatched["layers"][0]["kind"] = "image"
        client.send_json({"type": "job.prepare", "jobId": "job-5", "plan": mismatched, "media": media})
        error = client.wait_for("error")
        check(error.get("code") == "media_kind_mismatch",
              "a layer that lies about its media kind is refused", str(error))

        client.close()
    finally:
        probe.stop.set()
        rec.terminate()
        try:
            rec.wait(timeout=10)
        except subprocess.TimeoutExpired:
            rec.kill()
        reader.join(timeout=2)
        with open(log, "w", encoding="utf-8") as handle:
            handle.write("\n".join(lines))
        probe.join(timeout=1)

    print("\nmeasured")
    print(f"  peak memory of REC plus ffmpeg: {probe.peak_mb:.1f} MB ({probe.samples} samples)")
    print(f"  render wall time:               {elapsed:.2f}s for 2.00s of 640x360 30fps video")
    print(f"  REC log:                        {log}")

    print()
    if failures:
        print(f"{len(failures)} check(s) failed:")
        for failure in failures:
            print(f"  - {failure}")
        return 1
    print("all checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
