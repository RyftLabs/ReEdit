#!/usr/bin/env python3
"""REC — MCP server for AI agents.

Freebuff Desktop (or any MCP client) starts this program and speaks Model
Context Protocol on stdin and stdout. The program does not render and does not
hold the project: it finds the REC already running on this machine (same config
file, same port, same tokens), starts it when it is not running, and forwards
each tool call to it. REC then forwards to the open ReEdit tab, because the
project and its media live in the browser, not on disk.

    python3 companion/mcp.py
    python3 companion/mcp.py --config-dir ~/.config/reedit-companion --no-start

The manual check:

    python3 companion/tests/mcp_roundtrip.py

Only 127.0.0.1 is used. Nothing leaves this computer: no cloud, no account.
Standard library only.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request

import rec as rec_main

SERVER_NAME = "reedit-companion"
SERVER_VERSION = "1.0.0"
DEFAULT_PROTOCOL = "2025-06-18"
SUPPORTED_PROTOCOLS = ("2025-06-18", "2025-03-26", "2024-11-05")
START_TIMEOUT = 25.0
TOOL_TIMEOUT = 60.0
RENDER_TIMEOUT = 1800.0

INSTRUCTIONS = (
    "ReEdit is a video editor that runs in a browser tab. Projects and media live in the tab, "
    "so every tool here needs an open, paired ReEdit tab on this computer. REC is the local "
    "renderer. Each tool that changes the project is one undo step in the tab."
)


def log(message: str) -> None:
    """Diagnostics go to stderr; stdout carries MCP messages only."""
    print(f"rec-mcp: {message}", file=sys.stderr, flush=True)


class ToolError(Exception):
    """A tool call that cannot be served. The message is shown to the agent."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


class _Stale(Exception):
    """The remembered port or token no longer works; look them up again."""


class AgentClient:
    """The HTTP side: find REC, start it if needed, and send it one operation."""

    def __init__(self, config_dir: str, allow_start: bool = True):
        self.config_dir = config_dir
        self.allow_start = allow_start
        self._port: int | None = None
        self._token = ""
        self._started_here = False

    # ------------------------------------------------------------------ setup
    def _config(self) -> dict:
        return rec_main.load_config(self.config_dir)

    def _lock(self) -> dict | None:
        lock = rec_main.read_lock(self.config_dir)
        if not lock:
            return None
        pid = lock.get("pid")
        if isinstance(pid, int) and rec_main.pid_alive(pid):
            return lock
        return None

    def _start_rec(self) -> None:
        if not self.allow_start:
            raise ToolError(
                "rec_offline",
                "REC is not running. Start it with `python3 companion/rec.py`, "
                "or run this MCP server without --no-start so it can start REC for you.",
            )
        script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "rec.py")
        if not os.path.isfile(script):
            raise ToolError("rec_missing", f"REC could not find rec.py next to mcp.py ({script}).")
        os.makedirs(self.config_dir, exist_ok=True)
        log_path = os.path.join(self.config_dir, "mcp-rec.log")
        log(f"REC is not running. Starting it (log: {log_path}).")
        try:
            with open(log_path, "ab") as log_handle:
                subprocess.Popen(
                    [sys.executable, script, "--config-dir", self.config_dir],
                    stdin=subprocess.DEVNULL,
                    stdout=log_handle,
                    stderr=subprocess.STDOUT,
                    start_new_session=True,
                    close_fds=True,
                )
        except OSError as exc:
            raise ToolError("rec_offline", f"REC could not be started: {exc}") from exc
        deadline = time.monotonic() + START_TIMEOUT
        while time.monotonic() < deadline:
            if self._lock() is not None:
                self._started_here = True
                return
            time.sleep(0.1)
        raise ToolError(
            "rec_offline",
            f"REC did not come up in {int(START_TIMEOUT)} seconds. Read {log_path} and try again.",
        )

    def _locate(self) -> tuple[int, str]:
        if self._port and self._token:
            return self._port, self._token
        if self._lock() is None:
            self._start_rec()
        lock = self._lock()
        config = self._config()
        port = int((lock or {}).get("port") or config.get("port") or 0)
        token = config.get("agentToken")
        if not port:
            raise ToolError("rec_offline", "REC's lock file has no port. Stop REC and start it again.")
        if not isinstance(token, str) or len(token) < 32:
            raise ToolError(
                "rec_offline",
                "REC's config file has no agent token. Restart REC so it writes one, then try again.",
            )
        self._port, self._token = port, token
        return port, token

    # ------------------------------------------------------------------- call
    def call(self, op: str, args: dict | None = None, timeout: float = TOOL_TIMEOUT) -> dict:
        """Send one operation. A stale port or token is looked up once more."""
        try:
            return self._post(op, args, timeout)
        except _Stale:
            self._port, self._token = None, ""
            return self._post(op, args, timeout)

    def _post(self, op: str, args: dict | None, timeout: float) -> dict:
        port, token = self._locate()
        body = json.dumps({"op": op, "args": args or {}}).encode("utf-8")
        request = urllib.request.Request(
            f"http://127.0.0.1:{port}/rec/agent",
            data=body,
            method="POST",
            headers={"Content-Type": "application/json", "x-rec-agent": token},
        )
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            if exc.code == 401:
                raise _Stale("REC did not accept the agent token.") from exc
            raise ToolError("rec_error", f"REC answered {exc.code}: {exc.reason}") from exc
        except urllib.error.URLError as exc:
            raise _Stale(f"REC is not answering on 127.0.0.1:{port} ({exc.reason}).") from exc
        except (TimeoutError, OSError) as exc:
            raise ToolError("timeout", f"REC did not answer in {int(timeout)} seconds ({exc}).") from exc
        if not isinstance(payload, dict):
            raise ToolError("rec_error", "REC answered with something that is not JSON.")
        if not payload.get("ok"):
            raise ToolError(
                str(payload.get("error") or "rec_error"),
                str(payload.get("message") or "REC could not do that."),
            )
        result = payload.get("result")
        return result if isinstance(result, dict) else {}


# --------------------------------------------------------------------- tools

def _number(args: dict, key: str, *, low: float, high: float, default=None):
    value = args.get(key)
    if value is None:
        return default
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ToolError("bad_args", f"{key} must be a number.")
    return max(low, min(high, float(value)))


def _text(args: dict, key: str) -> str:
    value = args.get(key)
    if not isinstance(value, str) or not value.strip():
        raise ToolError("bad_args", f"{key} must be some text.")
    return value


def _pose(args: dict, key: str) -> dict | None:
    value = args.get(key)
    if value is None:
        return None
    if not isinstance(value, dict):
        raise ToolError("bad_args", f"{key} must be an object with azimuth, elevation and distance.")
    pose = {}
    for field in ("azimuth", "elevation", "distance"):
        if field in value:
            if isinstance(value[field], bool) or not isinstance(value[field], (int, float)):
                raise ToolError("bad_args", f"{key}.{field} must be a number.")
            pose[field] = float(value[field])
    if not pose:
        raise ToolError("bad_args", f"{key} needs at least one of azimuth, elevation or distance.")
    return pose


def _clean(payload: dict) -> dict:
    """Drop the keys that were not given, so the tab applies its own default."""
    return {key: value for key, value in payload.items() if value is not None}


def _render_args(args: dict) -> dict:
    out: dict = {}
    if args.get("width") is not None:
        width = int(_number(args, "width", low=16, high=4096))
        out["width"] = width - width % 2
    if args.get("height") is not None:
        height = int(_number(args, "height", low=16, high=4096))
        out["height"] = height - height % 2
    if args.get("fps") is not None:
        out["fps"] = int(_number(args, "fps", low=1, high=120))
    if args.get("quality") is not None:
        quality = _number(args, "quality", low=0, high=1)
        out["quality"] = 1.0 if quality and quality > 1 else quality
    if args.get("output") is not None:
        output = _text(args, "output")
        out["output"] = os.path.basename(output.replace("\\", "/")) or "reedit-agent.mp4"
    out["wait"] = bool(args.get("wait", True))
    return out


def tool_reedit_status(_args: dict) -> dict:
    return agent.call("status")


def tool_project_info(_args: dict) -> dict:
    return agent.call("project")


def tool_add_3d_layer(args: dict) -> dict:
    payload = {"path": _text(args, "path")}
    for key in ("track", "start", "duration"):
        if args.get(key) is not None:
            if key == "track":
                payload["track"] = str(args["track"])
            else:
                payload[key] = _number(args, key, low=0 if key == "start" else 0.2, high=3600)
    return agent.call("add3d", payload, timeout=TOOL_TIMEOUT)


def tool_add_text(args: dict) -> dict:
    payload = {
        "text": _text(args, "text"),
        "start": _number(args, "start", low=0, high=3600),
        "duration": _number(args, "duration", low=0.2, high=600),
        "x": _number(args, "x", low=0, high=1),
        "y": _number(args, "y", low=0, high=1),
    }
    return agent.call("addtext", _clean(payload))


def tool_add_arrow(args: dict) -> dict:
    payload = {
        "fromX": _number(args, "fromX", low=0, high=1),
        "fromY": _number(args, "fromY", low=0, high=1),
        "toX": _number(args, "toX", low=0, high=1),
        "toY": _number(args, "toY", low=0, high=1),
        "start": _number(args, "start", low=0, high=3600),
        "duration": _number(args, "duration", low=0.2, high=600),
    }
    return agent.call("addarrow", _clean(payload))


def tool_set_camera(args: dict) -> dict:
    payload = {"layerId": _text(args, "layerId")}
    start = _pose(args, "start")
    end = _pose(args, "end")
    if start:
        payload["start"] = start
    if end:
        payload["end"] = end
    if not start and not end:
        raise ToolError("bad_args", "Give set_camera a start pose, an end pose, or both.")
    if args.get("easing") is not None:
        payload["easing"] = str(args["easing"])
    return agent.call("setcamera", payload)


def tool_set_turntable(args: dict) -> dict:
    if not isinstance(args.get("on"), bool):
        raise ToolError("bad_args", "on must be true or false.")
    payload = {"layerId": _text(args, "layerId"), "on": args["on"]}
    if args.get("degreesPerSecond") is not None:
        payload["degreesPerSecond"] = _number(args, "degreesPerSecond", low=0, high=360)
    return agent.call("setturntable", payload)


def tool_render(args: dict) -> dict:
    return agent.call("render", _render_args(args), timeout=RENDER_TIMEOUT)


def tool_render_progress(_args: dict) -> dict:
    return agent.call("render.state")


def tool_cancel_render(_args: dict) -> dict:
    return agent.call("render.cancel")


TOOLS = [
    {
        "name": "reedit_status",
        "description": (
            "Show REC's version and protocol, the output folder, and the ReEdit tab that is "
            "connected: its page title, project name, length and how many layers it holds. "
            "Call this first. If no tab is listed, ask the user to open and pair ReEdit."
        ),
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
        "annotations": {"readOnlyHint": True},
    },
    {
        "name": "project_info",
        "description": (
            "List every layer in the open ReEdit project: id, type, track name, start, duration "
            "and name, plus the project name, aspect, frame rate and length."
        ),
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
        "annotations": {"readOnlyHint": True},
    },
    {
        "name": "add_3d_layer",
        "description": (
            "Add a 3D object layer from a file on this computer (.glb, .gltf or .obj). REC reads "
            "the file and gives it to the tab; the tab draws it with WebGL. A 3D layer stays in "
            "the tab: the in-tab export can render it, REC cannot."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "path": {"type": "string", "description": "Path to a .glb, .gltf or .obj file on this computer."},
                "track": {"type": "string", "description": "Track id to put it on, for example \"overlay\". Default \"video\"."},
                "start": {"type": "number", "description": "Start time in seconds. Default: the first free spot on that track."},
                "duration": {"type": "number", "description": "Length in seconds. Default 6."},
            },
            "required": ["path"],
            "additionalProperties": False,
        },
    },
    {
        "name": "add_text",
        "description": "Add a text layer to the open project. One undo step in the tab.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "text": {"type": "string", "description": "The words to show."},
                "start": {"type": "number", "description": "Start time in seconds. Default 0."},
                "duration": {"type": "number", "description": "Length in seconds. Default 4."},
                "x": {"type": "number", "description": "Horizontal position, 0 is the left edge, 1 the right. Default 0.5."},
                "y": {"type": "number", "description": "Vertical position, 0 is the top edge, 1 the bottom. Default 0.5."},
            },
            "required": ["text"],
            "additionalProperties": False,
        },
    },
    {
        "name": "add_arrow",
        "description": "Add an arrow from one point of the frame to another. One undo step in the tab.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "fromX": {"type": "number", "description": "Arrow tail, 0 to 1 across the frame."},
                "fromY": {"type": "number", "description": "Arrow tail, 0 to 1 down the frame."},
                "toX": {"type": "number", "description": "Arrow head, 0 to 1 across the frame."},
                "toY": {"type": "number", "description": "Arrow head, 0 to 1 down the frame."},
                "start": {"type": "number", "description": "Start time in seconds. Default 0."},
                "duration": {"type": "number", "description": "Length in seconds. Default 4."},
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "set_camera",
        "description": (
            "Move the camera of a 3D layer. Give a start pose, an end pose, or both to animate "
            "the move. Azimuth and elevation are degrees; distance is a multiplier on the framed "
            "distance, so 0.8 is closer and 1.2 is further. One undo step in the tab."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "layerId": {"type": "string", "description": "Id of the 3D layer, from project_info."},
                "start": {
                    "type": "object",
                    "properties": {
                        "azimuth": {"type": "number"},
                        "elevation": {"type": "number"},
                        "distance": {"type": "number"},
                    },
                    "additionalProperties": False,
                },
                "end": {
                    "type": "object",
                    "properties": {
                        "azimuth": {"type": "number"},
                        "elevation": {"type": "number"},
                        "distance": {"type": "number"},
                    },
                    "additionalProperties": False,
                },
                "easing": {
                    "type": "string",
                    "enum": ["linear", "easeIn", "easeOut", "easeInOut", "smooth"],
                    "description": "How the move eases. Default easeInOut.",
                },
            },
            "required": ["layerId"],
            "additionalProperties": False,
        },
    },
    {
        "name": "set_turntable",
        "description": "Turn the turntable of a 3D layer on or off. One undo step in the tab.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "layerId": {"type": "string", "description": "Id of the 3D layer, from project_info."},
                "on": {"type": "boolean", "description": "true turns the turntable on, false turns it off."},
                "degreesPerSecond": {"type": "number", "description": "Speed in degrees per second. Default keeps the current speed."},
            },
            "required": ["layerId", "on"],
            "additionalProperties": False,
        },
    },
    {
        "name": "render",
        "description": (
            "Render the open project on this machine with ffmpeg. With wait true (the default) "
            "the call returns when the MP4 is finished and gives its path. With wait false it "
            "returns at once and you poll render_progress. REFUSES a project that holds a 3D "
            "layer, because REC cannot draw WebGL; use the in-tab export for those."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "width": {"type": "number", "description": "Frame width in pixels. Default: the tab's pick."},
                "height": {"type": "number", "description": "Frame height in pixels. Default: the tab's pick."},
                "fps": {"type": "number", "description": "Frames per second. Default: the project's rate."},
                "quality": {"type": "number", "description": "0 to 1. Higher is larger and sharper. Default 0.65."},
                "output": {"type": "string", "description": "File name for the MP4, written inside REC's output folder."},
                "wait": {"type": "boolean", "description": "true waits for the file, false returns at once. Default true."},
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "render_progress",
        "description": "Report the state of the last agent render: state, percent, frame, ETA, output path and errors.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
        "annotations": {"readOnlyHint": True},
    },
    {
        "name": "cancel_render",
        "description": "Stop the running agent render. REC stops ffmpeg and deletes the half-written file.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
        "annotations": {"idempotentHint": True},
    },
]

HANDLERS = {
    "reedit_status": tool_reedit_status,
    "project_info": tool_project_info,
    "add_3d_layer": tool_add_3d_layer,
    "add_text": tool_add_text,
    "add_arrow": tool_add_arrow,
    "set_camera": tool_set_camera,
    "set_turntable": tool_set_turntable,
    "render": tool_render,
    "render_progress": tool_render_progress,
    "cancel_render": tool_cancel_render,
}


# ------------------------------------------------------------------ json-rpc

def reply(message_id, result=None, error=None) -> dict:
    payload: dict = {"jsonrpc": "2.0", "id": message_id}
    if error is not None:
        payload["error"] = error
    else:
        payload["result"] = result
    return payload


def handle(message: dict) -> dict | None:
    method = message.get("method")
    message_id = message.get("id")
    params = message.get("params") if isinstance(message.get("params"), dict) else {}

    if message_id is None and method and method.startswith("notifications/"):
        return None

    if method == "initialize":
        requested = params.get("protocolVersion")
        version = requested if requested in SUPPORTED_PROTOCOLS else DEFAULT_PROTOCOL
        return reply(
            message_id,
            {
                "protocolVersion": version,
                "capabilities": {"tools": {"listChanged": False}},
                "serverInfo": {"name": SERVER_NAME, "version": SERVER_VERSION},
                "instructions": INSTRUCTIONS,
            },
        )

    if method == "ping":
        return reply(message_id, {})

    if method == "tools/list":
        return reply(message_id, {"tools": TOOLS})

    if method == "tools/call":
        name = params.get("name")
        arguments = params.get("arguments") if isinstance(params.get("arguments"), dict) else {}
        handler = HANDLERS.get(str(name))
        if handler is None:
            return reply(message_id, error={"code": -32602, "message": f"Unknown tool: {name}"})
        try:
            result = handler(arguments)
        except ToolError as exc:
            text = f"{exc.message}\n\n(code: {exc.code})"
            return reply(
                message_id,
                {"content": [{"type": "text", "text": text}], "isError": True},
            )
        except Exception as exc:  # never crash the agent session
            log(f"tool {name} failed: {exc!r}")
            return reply(
                message_id,
                {"content": [{"type": "text", "text": f"REC hit an internal error: {exc}"}], "isError": True},
            )
        return reply(
            message_id,
            {"content": [{"type": "text", "text": json.dumps(result, indent=2, ensure_ascii=False)}]},
        )

    if method in ("resources/list", "prompts/list"):
        key = "resources" if method.startswith("resources") else "prompts"
        return reply(message_id, {key: []})

    if message_id is None:
        return None
    return reply(message_id, error={"code": -32601, "message": f"Method not found: {method}"})


def main(argv: list[str] | None = None) -> int:
    global agent
    parser = argparse.ArgumentParser(
        prog="rec-mcp",
        description="MCP server for ReEdit: talks to the REC running on this machine.",
    )
    parser.add_argument("--config-dir", default=None, help="REC's config folder (same one rec.py uses)")
    parser.add_argument("--no-start", action="store_true", help="never start REC; fail with a clear message")
    args = parser.parse_args(argv)

    config_dir = os.path.abspath(os.path.expanduser(args.config_dir or rec_main.default_config_dir()))
    agent = AgentClient(config_dir, allow_start=not args.no_start)
    log(f"MCP server ready. REC config: {config_dir}")

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except json.JSONDecodeError:
            print(json.dumps(reply(None, error={"code": -32700, "message": "Parse error"})), flush=True)
            continue
        if not isinstance(message, dict):
            print(json.dumps(reply(None, error={"code": -32600, "message": "Invalid request"})), flush=True)
            continue
        response = handle(message)
        if response is not None:
            print(json.dumps(response, ensure_ascii=False), flush=True)
    return 0


agent: AgentClient


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(0)
