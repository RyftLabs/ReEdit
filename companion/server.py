"""REC's local HTTP + WebSocket server.

Bound to 127.0.0.1 only. Every /rec/* request must carry an allowed Origin
header, and the WebSocket needs the pairing token as well.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import shutil
import socket
import string
import tempfile
import threading
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import compositor
import ws

PROTOCOL = 2
VERSION = "2.0.0"
APP = "rec"

# The largest file an agent may hand to the page (a .glb, .gltf or .obj).
MAX_AGENT_FILE = 256 * 1024 * 1024
# How long REC waits for the open tab to answer one page request.
AGENT_TIMEOUT = 25.0
# How long an agent render may take before the tool stops waiting.
AGENT_RENDER_TIMEOUT = 1800.0

NO_TAB = (
    "No ReEdit tab is connected to REC. Open ReEdit in a browser on this machine "
    "and pair it with REC (Export → Render on device), then try again."
)

DEFAULT_ORIGINS = (
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://edit.freebuff.site",
)

CODE_ALPHABET = "ACDEFGHJKLMNPQRTUVWXY34679"
PAIRING_TTL = 600.0
PAIRING_MAX_TRIES = 5
PAIRING_LOCKOUT = 60.0
MAX_UPLOAD_BYTES = 4 * 1024 * 1024 * 1024
MAX_BODY_BYTES = 64 * 1024
MAX_JSON_FRAME = 512 * 1024


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


class AgentError(Exception):
    """A request from a local agent (MCP) that REC cannot serve."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


class Pending:
    """One page request that is waiting for the tab to answer."""

    __slots__ = ("done", "response")

    def __init__(self):
        self.done = threading.Event()
        self.response = None


def _agent_model_file(path) -> tuple[str, str, int]:
    """Check a model path the user gave an agent, and return (path, name, size)."""
    if not isinstance(path, str) or not path.strip():
        raise AgentError("bad_args", "add_3d_layer needs a path to a .glb, .gltf or .obj file on this computer.")
    real = os.path.realpath(os.path.expanduser(path.strip()))
    if not os.path.isfile(real):
        raise AgentError("file_missing", f"There is no file at {path}.")
    extension = os.path.splitext(real)[1].lower()
    if extension not in (".glb", ".gltf", ".obj"):
        raise AgentError("bad_file_type", f"REC can only add .glb, .gltf and .obj files. {os.path.basename(real)} is not one.")
    try:
        size = os.path.getsize(real)
    except OSError as exc:
        raise AgentError("file_unreadable", f"REC could not read {path}: {exc}") from exc
    if size <= 0:
        raise AgentError("file_empty", f"{os.path.basename(real)} is empty.")
    if size > MAX_AGENT_FILE:
        raise AgentError(
            "file_too_big",
            f"{os.path.basename(real)} is larger than the {MAX_AGENT_FILE // (1024 * 1024)} MB limit for an agent import.",
        )
    return real, os.path.basename(real), size


class Pairing:
    """A one-time code. After a successful pair it never works again."""

    def __init__(self, on_new_code=None):
        self._on_new_code = on_new_code
        self._lock = threading.Lock()
        self.code = ""
        self.created = 0.0
        self.tries = 0
        self.locked_until = 0.0
        self.used = False
        self.rotate()

    def rotate(self, reason: str = "") -> None:
        with self._lock:
            raw = "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))
            self.code = f"{raw[:4]}-{raw[4:]}"
            self.created = time.time()
            self.tries = 0
            self.used = False
        if self._on_new_code:
            self._on_new_code(self.code, reason)

    def expired(self) -> bool:
        return time.time() - self.created > PAIRING_TTL

    def verify(self, attempt: str) -> tuple[bool, str]:
        """Returns (ok, reason). Reasons: ok, used, expired, locked, bad."""
        cleaned = "".join(ch for ch in str(attempt or "").upper() if ch.isalnum())
        with self._lock:
            if self.used:
                return False, "used"
            if time.time() < self.locked_until:
                return False, "locked"
            if self.expired():
                return False, "expired"
            wanted = "".join(ch for ch in self.code if ch.isalnum())
            if hmac.compare_digest(cleaned, wanted):
                self.used = True
                return True, "ok"
            self.tries += 1
            if self.tries >= PAIRING_MAX_TRIES:
                self.locked_until = time.time() + PAIRING_LOCKOUT
                self.tries = 0
                return False, "locked"
            return False, "bad"


class Job:
    def __init__(self, job_id: str):
        self.id = job_id
        self.plan = None
        self.media = {}  # assetId -> {"kind", "size", "path"}
        self.temp_dir = ""
        self.media_dir = ""
        self.upload = None  # (assetId, file object, received, declared)
        self.cancel = threading.Event()
        self.state = "idle"
        self.out_path = ""
        self.started = 0.0
        self.estimate = {}

    def cleanup(self) -> None:
        self.cancel.set()
        if self.upload:
            try:
                self.upload[1].close()
            except Exception:
                pass
            self.upload = None
        if self.temp_dir and os.path.isdir(self.temp_dir):
            shutil.rmtree(self.temp_dir, ignore_errors=True)


class Runtime:
    def __init__(
        self,
        *,
        output_dir: str,
        token_hash: str | None,
        allow_origins: list[str],
        threads: int = 2,
        ram_fraction: float = compositor.DEFAULT_RAM_FRACTION,
        ram_cap_mb: int | None = None,
        agent_token: str | None = None,
        on_token=None,
        on_event=None,
    ):
        self.output_dir = output_dir
        self.token_hash = token_hash
        # A local token for this machine's agent program (companion/mcp.py). It
        # lives in the config file, which only this user can read.
        self.agent_token = agent_token or ""
        self.pages: list[Session] = []
        self.pages_lock = threading.Lock()
        self.agent_render: dict | None = None
        self.allow_origins = [origin.rstrip("/") for origin in allow_origins]
        self.threads = threads
        self.ram_fraction = ram_fraction
        self.ram_cap_mb = ram_cap_mb
        self.on_token = on_token
        self.on_event = on_event or (lambda message: None)
        self._token_lock = threading.Lock()
        self.pair_lock = threading.Lock()
        self.latest_code = ""
        self.pairing = Pairing(on_new_code=self._code_changed)
        self.ffmpeg_version = compositor.ffmpeg_version()
        self.missing_encoders = compositor.missing_encoders()

    # ------------------------------------------------------------- events
    def _code_changed(self, code: str, reason: str) -> None:
        self.latest_code = code
        if reason == "requested":
            self.on_event(f"New pairing code: {code}   (one use, valid {int(PAIRING_TTL / 60)} minutes)")
        elif reason:
            self.on_event(f"Pairing code expired ({reason}). New code: {code}")

    # -------------------------------------------------------------- state
    def capabilities(self) -> dict:
        return {
            "protocol": PROTOCOL,
            "video": "ffmpeg",
            "audio": "aac",
            "text": "sprite",
            "shapes": "sprite",
            "arrows": "sprite",
            "keyframes": "opacity",
            # three.js draws the 3D layer in the page; REC has no WebGL and
            # protocol 1 cannot receive rendered frames.
            "3d": "none",
            "transitions": "none",
        }

    def info(self) -> dict:
        return {
            "app": APP,
            "version": VERSION,
            "protocol": PROTOCOL,
            "capabilities": self.capabilities(),
            "ffmpeg": {
                "found": bool(self.ffmpeg_version),
                "version": self.ffmpeg_version,
                "missingEncoders": self.missing_encoders,
            },
            "host": {
                "freeRamMB": compositor.mem_available_mb(),
                "platform": os.uname().machine if hasattr(os, "uname") else "",
                "cpuCount": os.cpu_count(),
            },
            "limits": {
                "maxPixels": compositor.MAX_PIXELS,
                "maxFrames": compositor.MAX_FRAMES,
                "threads": self.threads,
            },
            "output": {"dir": self.output_dir, "writable": os.access(self.output_dir, os.W_OK)},
            "paired": bool(self.token_hash),
        }

    def issue_token(self) -> str:
        token = secrets.token_hex(32)
        with self._token_lock:
            self.token_hash = sha256(token)
            if self.on_token:
                self.on_token(self.token_hash)
        return token

    def token_ok(self, token: str) -> bool:
        with self._token_lock:
            if not self.token_hash:
                return False
            return hmac.compare_digest(sha256(str(token or "")), self.token_hash)

    def agent_ok(self, token: str) -> bool:
        if not self.agent_token:
            return False
        return hmac.compare_digest(str(token or ""), self.agent_token)

    def origin_ok(self, origin: str) -> bool:
        return bool(origin) and origin.rstrip("/") in self.allow_origins

    # -------------------------------------------------- tabs and the agent
    def register_page(self, session: "Session") -> None:
        with self.pages_lock:
            self.pages = [page for page in self.pages if page is not session and not page.closed]
            self.pages.append(session)
        self.on_event(f"ReEdit tab connected for local agents. {len(self.pages)} tab(s) open.")

    def unregister_page(self, session: "Session") -> None:
        with self.pages_lock:
            before = len(self.pages)
            self.pages = [page for page in self.pages if page is not session]
        if len(self.pages) != before:
            state = (self.agent_render or {}).get("state")
            if state in ("starting", "running"):
                self.update_agent_render("render.error", {"message": "The ReEdit tab closed, so the render stopped."})
            self.on_event("ReEdit tab disconnected. Local agent tools that need the tab will say so.")

    def current_page(self) -> "Session | None":
        with self.pages_lock:
            alive = [page for page in self.pages if not page.closed]
            self.pages = alive
            return alive[-1] if alive else None

    def update_agent_render(self, kind: str, render: dict) -> None:
        current = dict(self.agent_render or {})
        current.update(render)
        current["state"] = {
            "render.starting": "starting",
            "render.progress": "running",
            "render.done": "done",
            "render.error": "error",
            "render.cancelled": "cancelled",
        }.get(kind, current.get("state") or "running")
        current["updated"] = round(time.time(), 3)
        self.agent_render = current

    def agent_status(self) -> dict:
        tab = None
        page = self.current_page()
        if page is not None:
            try:
                answer = page.page_request("status", {}, 8.0)
                tab = answer.get("tab") if isinstance(answer.get("tab"), dict) else answer
            except AgentError as exc:
                tab = {"error": exc.code, "message": exc.message}
        return {
            "rec": {
                "version": VERSION,
                "protocol": PROTOCOL,
                "port": getattr(self, "port", None),
                "outputDir": self.output_dir,
                "ffmpeg": {"found": bool(self.ffmpeg_version), "version": self.ffmpeg_version},
            },
            "tab": tab,
            "render": self.agent_render,
        }

    def agent_op(self, op: str, args: dict) -> dict:
        """Serve one request from the local agent program (companion/mcp.py)."""
        if op == "ping":
            return {"app": APP, "version": VERSION, "protocol": PROTOCOL}
        if op == "status":
            return self.agent_status()
        if op == "render.state":
            return {"render": self.agent_render}
        if op == "render.cancel":
            page = self.current_page()
            if page is None:
                raise AgentError("no_tab", NO_TAB)
            state = (self.agent_render or {}).get("state")
            if state not in ("starting", "running"):
                raise AgentError("no_render", "No render is running, so there is nothing to cancel.")
            page.page_request("render.cancel", {}, 15.0)
            return {"render": self.agent_render}

        page = self.current_page()
        if page is None:
            raise AgentError("no_tab", NO_TAB)

        if op == "render":
            state = (self.agent_render or {}).get("state")
            if state in ("starting", "running"):
                raise AgentError("busy", "REC is already rendering. Wait for it, or call cancel_render first.")
            page_args = {
                key: args[key]
                for key in ("width", "height", "fps", "quality", "output")
                if key in args
            }
            self.agent_render = None
            started = page.page_request("render", page_args, 120.0)
            current = dict(self.agent_render or {})
            current.setdefault("id", str(started.get("renderId") or "render"))
            current.setdefault("state", "starting")
            for key in ("width", "height", "fps", "quality", "output"):
                if key in started:
                    current.setdefault(key, started[key])
            current["updated"] = round(time.time(), 3)
            self.agent_render = current
            if args.get("wait"):
                deadline = time.monotonic() + AGENT_RENDER_TIMEOUT
                while time.monotonic() < deadline:
                    if (self.agent_render or {}).get("state") in ("done", "error", "cancelled"):
                        break
                    time.sleep(0.15)
            return {"render": self.agent_render}

        if op == "add3d":
            path, name, size = _agent_model_file(args.get("path"))
            extra = {key: args[key] for key in ("track", "start", "duration") if key in args}
            self.on_event(f"Agent adds 3D layer: {name} ({size / 1_000_000:.1f} MB)")
            return page.page_request(
                "add3d",
                {"name": name, "size": size, **extra},
                max(AGENT_TIMEOUT, 90.0),
                file=(path, name, size),
            )

        if op in ("project", "addtext", "addarrow", "setcamera", "setturntable"):
            return page.page_request(op, args, AGENT_TIMEOUT)

        raise AgentError("unknown_op", f"REC does not know the agent operation {op!r}.")

    def output_path(self, requested: str) -> str:
        name = os.path.basename(str(requested or "").replace("\\", "/")).strip()
        if not name:
            name = "reedit-cut.mp4"
        name = "".join(ch for ch in name if ch.isprintable())
        if not name.lower().endswith(".mp4"):
            name += ".mp4"
        os.makedirs(self.output_dir, exist_ok=True)
        candidate = os.path.join(self.output_dir, name)
        stem = candidate[:-4]
        counter = 2
        while os.path.exists(candidate):
            candidate = f"{stem}-{counter}.mp4"
            counter += 1
        return candidate


class Session:
    """One WebSocket client: a render, or the tab's agent bridge."""

    def __init__(self, runtime: Runtime, sock: ws.WebSocket):
        self.runtime = runtime
        self.sock = sock
        self.send_lock = threading.Lock()
        self.job: Job | None = None
        self.thread: threading.Thread | None = None
        self.hello_done = False
        self.closed = False
        # "page" sessions answer agent (MCP) requests; "render" is a plain job.
        self.role = "render"
        self.pending: dict[str, Pending] = {}
        self.files: dict[str, tuple[str, str, int]] = {}
        self.pending_lock = threading.Lock()

    def send(self, payload: dict) -> None:
        with self.send_lock:
            if self.closed:
                return
            try:
                self.sock.send_text(json.dumps(payload, separators=(",", ":")))
            except ws.WSClosed:
                self.closed = True

    def send_error(self, code: str, message: str, *, job_id: str | None = None) -> None:
        payload = {"type": "error", "code": code, "message": message}
        if job_id:
            payload["jobId"] = job_id
        self.send(payload)

    # ------------------------------------------------- requests to the tab
    def page_request(self, op: str, args: dict, timeout: float, file=None) -> dict:
        """Ask the open tab to do one thing, and wait for its answer."""
        if self.closed:
            raise AgentError("no_tab", NO_TAB)
        request_id = "r" + secrets.token_hex(6)
        pending = Pending()
        with self.pending_lock:
            self.pending[request_id] = pending
            if file:
                self.files[request_id] = file
        try:
            self.send({"type": "page.request", "id": request_id, "op": op, "args": args or {}})
            deadline = time.monotonic() + max(1.0, float(timeout))
            while not pending.done.wait(0.1):
                if self.closed:
                    raise AgentError("no_tab", "The ReEdit tab closed before it answered.")
                if time.monotonic() > deadline:
                    raise AgentError(
                        "timeout",
                        f"The ReEdit tab did not answer {op!r} in {int(timeout)} seconds. "
                        "Reload the tab and try again.",
                    )
            response = pending.response or {}
        finally:
            with self.pending_lock:
                self.pending.pop(request_id, None)
                self.files.pop(request_id, None)
        if not response.get("ok"):
            raise AgentError(
                str(response.get("error") or "page_error"),
                str(response.get("message") or "The ReEdit tab refused that request."),
            )
        result = response.get("result")
        return result if isinstance(result, dict) else {}

    def stream_file(self, request_id: str, file: tuple[str, str, int]) -> None:
        """Send one local file to the tab in binary frames."""
        path, name, size = file
        self.send({"type": "page.file.begin", "id": request_id, "name": name, "size": size})
        sent = 0
        with self.send_lock:
            try:
                with open(path, "rb") as handle:
                    while True:
                        chunk = handle.read(256 * 1024)
                        if not chunk:
                            break
                        if self.closed:
                            return
                        self.sock.send_binary(chunk)
                        sent += len(chunk)
            except (OSError, ws.WSClosed):
                self.closed = True
                return
        self.send({"type": "page.file.end", "id": request_id, "bytes": sent})


def _asset_name(asset_id: str) -> str:
    allowed = string.ascii_letters + string.digits + "-_"
    cleaned = "".join(ch for ch in asset_id if ch in allowed)[:64]
    return cleaned or "asset"


class RECHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = f"REC/{VERSION}"
    sys_version = ""

    # ------------------------------------------------------------- helpers
    @property
    def runtime(self) -> Runtime:
        return self.server.runtime  # type: ignore[attr-defined]

    @property
    def verbose(self) -> bool:
        return self.server.verbose  # type: ignore[attr-defined]

    def log_message(self, fmt: str, *args) -> None:
        if self.verbose:
            print(f"  http {self.address_string()} {fmt % args}", flush=True)

    def _origin(self) -> str:
        return (self.headers.get("Origin") or "").strip()

    def _cors(self, origin: str) -> None:
        self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "content-type, x-rec-token")
        self.send_header("Access-Control-Max-Age", "600")
        # Chrome asks for this when a public page calls 127.0.0.1.
        if (self.headers.get("Access-Control-Request-Private-Network") or "").lower() == "true":
            self.send_header("Access-Control-Allow-Private-Network", "true")

    def _json(self, status: int, payload: dict, origin: str = "") -> None:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        if origin:
            self._cors(origin)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _reject_origin(self) -> None:
        # No CORS headers on purpose: a page from another origin cannot read this.
        self._json(HTTPStatus.FORBIDDEN, {"ok": False, "error": "origin", "message": "origin not allowed"})

    # -------------------------------------------------------------- routes
    def do_OPTIONS(self) -> None:  # noqa: N802
        origin = self._origin()
        if not self.runtime.origin_ok(origin):
            self._reject_origin()
            return
        self.send_response(HTTPStatus.NO_CONTENT)
        self._cors(origin)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        origin = self._origin()
        if not self.runtime.origin_ok(origin):
            self._reject_origin()
            return
        if parsed.path == "/rec/info":
            self._json(HTTPStatus.OK, self.runtime.info(), origin)
            return
        if parsed.path == "/rec/verify":
            token = self.headers.get("x-rec-token") or ""
            if self.runtime.token_ok(token):
                self._json(
                    HTTPStatus.OK,
                    {"ok": True, "protocol": PROTOCOL, "version": VERSION, "outputDir": self.runtime.output_dir},
                    origin,
                )
            else:
                self._json(
                    HTTPStatus.UNAUTHORIZED,
                    {"ok": False, "error": "token", "message": "Pair with REC again."},
                    origin,
                )
            return
        if parsed.path == "/rec/ws":
            self._websocket(parsed, origin)
            return
        self._json(HTTPStatus.NOT_FOUND, {"ok": False, "error": "not_found"}, origin)

    def do_POST(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        if parsed.path == "/rec/agent":
            self._agent_post()
            return
        origin = self._origin()
        if not self.runtime.origin_ok(origin):
            self._reject_origin()
            return
        if parsed.path != "/rec/pair":
            self._json(HTTPStatus.NOT_FOUND, {"ok": False, "error": "not_found"}, origin)
            return
        try:
            length = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY_BYTES:
            self._json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "body"}, origin)
            return
        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "json"}, origin)
            return
        if not isinstance(payload, dict):
            self._json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "json"}, origin)
            return
        client_protocol = payload.get("protocol")
        if client_protocol is not None and client_protocol != PROTOCOL:
            self._json(
                HTTPStatus.CONFLICT,
                {
                    "ok": False,
                    "error": "protocol_mismatch",
                    "message": f"REC speaks protocol {PROTOCOL}, this page asked for {client_protocol}.",
                    "protocol": PROTOCOL,
                    "version": VERSION,
                },
                origin,
            )
            return

        runtime = self.runtime
        with runtime.pair_lock:  # one pairing attempt at a time
            ok, reason = runtime.pairing.verify(payload.get("code", ""))
            if not ok:
                messages = {
                    "bad": "That pairing code is not right. Check the REC terminal.",
                    "used": "That pairing code was already used. Restart REC to get a new one.",
                    "expired": "That pairing code expired. A new one is shown in the REC terminal.",
                    "locked": "Too many wrong codes. Wait a minute and try again.",
                }
                if reason == "expired":
                    runtime.pairing.rotate("expired")
                self._json(
                    HTTPStatus.FORBIDDEN,
                    {"ok": False, "error": reason, "message": messages.get(reason, "Pairing failed.")},
                    origin,
                )
                return
            token = runtime.issue_token()

        self._json(
            HTTPStatus.OK,
            {
                "ok": True,
                "token": token,
                "protocol": PROTOCOL,
                "version": VERSION,
                "capabilities": runtime.capabilities(),
                "outputDir": runtime.output_dir,
            },
            origin,
        )
        if runtime.on_event:
            runtime.on_event("Paired with ReEdit. No more pairing codes are needed.")

    # -------------------------------------------------------------- agent
    def _agent_post(self) -> None:
        """One request from the local agent program (companion/mcp.py).

        The agent token from the config file is the only key, so a page cannot
        use this even if it runs on an allowed origin. No CORS headers are ever
        sent here, so a page cannot read the answer either.
        """
        runtime = self.runtime
        token = self.headers.get("x-rec-agent") or ""
        if not runtime.agent_ok(token):
            self._json(
                HTTPStatus.UNAUTHORIZED,
                {
                    "ok": False,
                    "error": "agent_token",
                    "message": "REC did not accept the agent token. Read agentToken from REC's config file.",
                },
            )
            return
        try:
            length = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY_BYTES:
            self._json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "body", "message": "Send a JSON body."})
            return
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "json", "message": "That body is not JSON."})
            return
        if not isinstance(payload, dict):
            self._json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "json", "message": "The body must be a JSON object."})
            return
        op = str(payload.get("op") or "")
        args = payload.get("args") if isinstance(payload.get("args"), dict) else {}
        try:
            result = runtime.agent_op(op, args)
        except AgentError as exc:
            self._json(HTTPStatus.OK, {"ok": False, "error": exc.code, "message": exc.message})
            return
        except Exception as exc:  # never leave the agent hanging
            runtime.on_event(f"Agent request {op!r} failed: {exc!r}")
            self._json(
                HTTPStatus.OK,
                {"ok": False, "error": "internal", "message": f"REC hit an internal error: {exc}"},
            )
            return
        self._json(HTTPStatus.OK, {"ok": True, "result": result})

    # ---------------------------------------------------------- websocket
    def _websocket(self, parsed, origin: str) -> None:
        upgrade = (self.headers.get("Upgrade") or "").lower()
        key = self.headers.get("Sec-WebSocket-Key")
        if upgrade != "websocket" or not key:
            self._json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "upgrade", "message": "expected a WebSocket handshake"}, origin)
            return
        query = parse_qs(parsed.query)
        token = (query.get("token") or [""])[0]
        if not self.runtime.token_ok(token):
            self._json(
                HTTPStatus.UNAUTHORIZED,
                {"ok": False, "error": "token", "message": "Pair with REC first."},
                origin,
            )
            return

        accept = ws.accept_key(key)
        self.send_response(HTTPStatus.SWITCHING_PROTOCOLS)
        self._cors(origin)
        self.send_header("Upgrade", "websocket")
        self.send_header("Connection", "Upgrade")
        self.send_header("Sec-WebSocket-Accept", accept)
        self.end_headers()
        self.wfile.flush()
        self.close_connection = True

        try:
            self.connection.settimeout(None)
        except OSError:
            pass

        socket = ws.WebSocket(self.rfile, self.wfile, max_frame=MAX_JSON_FRAME)
        session = Session(self.runtime, socket)
        self.runtime.on_event("ReEdit connected.")
        try:
            self._ws_loop(session)
        except (ws.WSClosed, ConnectionResetError, BrokenPipeError):
            pass
        except ws.WSError as exc:
            self.runtime.on_event(f"WebSocket protocol error: {exc}")
        finally:
            session.closed = True
            session.sock.closed = True
            self.runtime.unregister_page(session)
            if session.job:
                session.job.cleanup()
            if session.thread and session.thread.is_alive():
                session.thread.join(timeout=1)
            self.runtime.on_event("ReEdit disconnected.")

    def _ws_loop(self, session: Session) -> None:
        while True:
            opcode, data = session.sock.recv()
            if session.closed:
                return
            if opcode == ws.OP_BINARY:
                self._ws_binary(session, data)
                continue
            try:
                message = json.loads(data.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                session.send_error("bad_json", "REC could not read that message.")
                continue
            if not isinstance(message, dict):
                session.send_error("bad_json", "Messages must be JSON objects.")
                continue
            self._ws_message(session, message)
            if session.closed:
                return

    def _ws_binary(self, session: Session, chunk: bytes) -> None:
        job = session.job
        if not job or not job.upload:
            return
        asset_id, handle, received, declared = job.upload
        received += len(chunk)
        if declared and received > declared:
            job.upload = None
            handle.close()
            session.send_error("upload_too_big", f"The upload for {asset_id} is larger than it said it would be.")
            return
        if received > MAX_UPLOAD_BYTES:
            job.upload = None
            handle.close()
            session.send_error("upload_too_big", "That file is larger than REC accepts (4 GB).")
            return
        try:
            handle.write(chunk)
        except OSError as exc:
            job.upload = None
            session.send_error("upload_failed", f"Could not write to the temp folder: {exc}")
            return
        job.upload = (asset_id, handle, received, declared)

    def _ws_message(self, session: Session, message: dict) -> None:
        kind = message.get("type")
        job_id = str(message.get("jobId") or "")

        if kind == "hello":
            client_protocol = message.get("protocol")
            if client_protocol != PROTOCOL:
                session.send_error(
                    "protocol_mismatch",
                    f"REC {VERSION} speaks protocol {PROTOCOL}; this page speaks {client_protocol}. "
                    "Update ReEdit or the companion so the two match.",
                )
                session.send({"type": "hello.rejected", "protocol": PROTOCOL, "version": VERSION})
                session.sock.send_close(1002)
                session.closed = True
                return
            session.hello_done = True
            role = message.get("role")
            # Only a tab that says "page" serves agent requests. A plain render
            # client never gets asked to do anything except render.
            session.role = role if role in ("page", "render") else "render"
            info = self.runtime.info()
            session.send(
                {
                    "type": "welcome",
                    "app": APP,
                    "protocol": PROTOCOL,
                    "version": VERSION,
                    "capabilities": info["capabilities"],
                    "ffmpeg": info["ffmpeg"],
                    "host": info["host"],
                    "limits": info["limits"],
                    "output": info["output"],
                }
            )
            if session.role == "page":
                self.runtime.register_page(session)
            return

        if kind == "page.response":
            request_id = str(message.get("id") or "")
            with session.pending_lock:
                pending = session.pending.get(request_id)
            if pending:
                pending.response = message
                pending.done.set()
            return

        if kind == "page.file.pull":
            request_id = str(message.get("id") or "")
            with session.pending_lock:
                file = session.files.get(request_id)
            if file:
                session.stream_file(request_id, file)
            return

        if kind == "page.event":
            event = str(message.get("kind") or "")
            render = message.get("render")
            if event.startswith("render.") and isinstance(render, dict):
                self.runtime.update_agent_render(event, render)
            return

        if kind == "job.prepare":
            self._job_prepare(session, message, job_id)
            return

        if kind == "upload.begin":
            job = session.job
            if not job or job.state != "prepared":
                session.send_error("no_job", "Send job.prepare before uploading media.", job_id=job_id)
                return
            asset_id = str(message.get("assetId") or "")
            if asset_id not in job.media:
                session.send_error("unknown_media", f"The job does not list media {asset_id!r}.", job_id=job.id)
                return
            if os.path.exists(job.media[asset_id]["path"]):
                session.send_error("duplicate_media", f"{asset_id} was already uploaded.", job_id=job.id)
                return
            try:
                handle = open(job.media[asset_id]["path"], "wb")
            except OSError as exc:
                session.send_error("upload_failed", f"Could not open the temp file: {exc}", job_id=job.id)
                return
            declared = message.get("size")
            declared = int(declared) if isinstance(declared, (int, float)) and declared > 0 else 0
            job.upload = (asset_id, handle, 0, declared)
            return

        if kind == "upload.end":
            job = session.job
            if not job or not job.upload:
                session.send_error("no_upload", "There is no upload to finish.", job_id=job_id)
                return
            asset_id, handle, received, declared = job.upload
            job.upload = None
            handle.close()
            if declared and received != declared:
                try:
                    os.remove(job.media[asset_id]["path"])
                except OSError:
                    pass
                session.send_error(
                    "upload_incomplete",
                    f"{asset_id} arrived with {received} of {declared} bytes. Check the file and try again.",
                    job_id=job.id,
                )
                return
            job.media[asset_id]["size"] = received
            session.send({"type": "upload.done", "jobId": job.id, "assetId": asset_id, "bytes": received})
            return

        if kind == "job.start":
            self._job_start(session, message, job_id)
            return

        if kind == "job.cancel":
            job = session.job
            if not job or (job_id and job.id != job_id):
                session.send_error("no_job", "There is no job to cancel.", job_id=job_id)
                return
            job.cancel.set()
            self.runtime.on_event("Cancel requested. Stopping ffmpeg.")
            return

        if kind == "bye":
            session.sock.send_close()
            session.closed = True
            return

        session.send_error("unknown_message", f"REC does not know the message type {kind!r}.")

    # ----------------------------------------------------------- job steps
    def _job_prepare(self, session: Session, message: dict, job_id: str) -> None:
        runtime = self.runtime
        if session.job:
            session.job.cleanup()
            session.job = None
        if not runtime.ffmpeg_version:
            session.send_error(
                "ffmpeg_missing",
                "ffmpeg was not found on PATH. Install it (sudo apt install ffmpeg on Debian) and start REC again.",
                job_id=job_id,
            )
            return
        if runtime.missing_encoders:
            session.send_error(
                "ffmpeg_limited",
                "This ffmpeg has no " + " or ".join(runtime.missing_encoders) + " encoder. Install a full ffmpeg build.",
                job_id=job_id,
            )
            return
        job_id = job_id or secrets.token_hex(6)
        try:
            plan = compositor.normalize_plan(message.get("plan") or {})
        except compositor.BadPlan as exc:
            session.send_error("bad_plan", f"REC cannot use this render plan: {exc}", job_id=job_id)
            return

        media_in = message.get("media")
        if not isinstance(media_in, list):
            session.send_error("bad_plan", "The job must list the media files it needs.", job_id=job_id)
            return

        job = Job(job_id)
        job.plan = plan
        job.temp_dir = tempfile.mkdtemp(prefix="rec-job-")
        job.media_dir = os.path.join(job.temp_dir, "media")
        os.makedirs(job.media_dir, exist_ok=True)

        needed = {layer["assetId"] for layer in plan["layers"]}
        needed |= {clip["assetId"] for clip in plan["audio"]}
        declared_bytes = 0
        for item in media_in:
            if not isinstance(item, dict):
                continue
            asset_id = str(item.get("assetId") or "")
            if not asset_id:
                continue
            size = item.get("size") if isinstance(item.get("size"), (int, float)) else 0
            declared_bytes += int(size or 0)
            job.media[asset_id] = {
                "kind": str(item.get("kind") or ""),
                "size": int(size or 0),
                "path": os.path.join(job.media_dir, _asset_name(asset_id)),
            }
        clashes = sorted(
            asset_id
            for asset_id, item in job.media.items()
            if item["kind"] in ("video", "image")
            and any(
                layer["kind"] != item["kind"]
                for layer in plan["layers"]
                if layer["assetId"] == asset_id
            )
        )
        if clashes:
            job.cleanup()
            session.send_error(
                "media_kind_mismatch",
                f"The page says {clashes[0]} is a different kind of media than its layer uses.",
                job_id=job_id,
            )
            return

        missing = sorted(needed - set(job.media))
        if missing:
            job.cleanup()
            session.send_error(
                "missing_media",
                f"{len(missing)} media file(s) used by the timeline are not in the job: {', '.join(missing[:4])}.",
                job_id=job_id,
            )
            return

        try:
            estimate = compositor.check_limits(
                plan,
                job.temp_dir,
                runtime.output_dir,
                declared_bytes,
                runtime.ram_fraction,
                runtime.ram_cap_mb,
            )
        except compositor.JobTooBig as exc:
            job.cleanup()
            session.send_error("job_too_big", str(exc), job_id=job_id)
            return

        job.estimate = estimate
        job.state = "prepared"
        session.job = job
        session.send(
            {
                "type": "job.ready",
                "jobId": job_id,
                "summary": compositor.plan_summary(plan),
                "estimate": estimate,
                "uploads": [{"assetId": key, "size": job.media[key]["size"]} for key in job.media],
            }
        )

    def _job_start(self, session: Session, message: dict, job_id: str) -> None:
        runtime = self.runtime
        job = session.job
        if not job or job.state != "prepared":
            session.send_error("no_job", "Send job.prepare and upload the media first.", job_id=job_id)
            return
        if job.upload:
            session.send_error("upload_open", "Finish the current upload first.", job_id=job.id)
            return
        missing = [
            key
            for key, item in job.media.items()
            if not os.path.exists(item["path"]) or os.path.getsize(item["path"]) == 0
        ]
        if missing:
            session.send_error(
                "media_missing",
                f"{len(missing)} media file(s) never arrived: {', '.join(missing[:4])}.",
                job_id=job.id,
            )
            return

        job.out_path = runtime.output_path(message.get("output") or "reedit-cut.mp4")
        threads = message.get("threads")
        threads = int(threads) if isinstance(threads, int) and 1 <= threads <= 8 else runtime.threads
        job.state = "rendering"
        job.started = time.monotonic()
        job.cancel.clear()
        paths = {key: item["path"] for key, item in job.media.items()}
        session.send(
            {
                "type": "job.started",
                "jobId": job.id,
                "path": job.out_path,
                "totalFrames": job.plan["frames"],
            }
        )
        runtime.on_event(
            f"Render started: {job.id} · {job.plan['width']}x{job.plan['height']} "
            f"{job.plan['fps']:g} fps · {job.plan['duration']:.2f}s · {len(job.plan['layers'])} layers"
        )

        def work() -> None:
            stage = {"frame": 0}

            def on_progress(data: dict) -> None:
                stage["frame"] = data["frame"]
                if not session.closed:
                    payload = {"type": "progress", "jobId": job.id}
                    payload.update(data)
                    session.send(payload)

            try:
                result = compositor.render(
                    job.plan,
                    paths,
                    job.out_path,
                    on_progress=on_progress,
                    cancel=job.cancel,
                    threads=threads,
                )
            except compositor.RenderFailed as exc:
                message_text = str(exc)
                if job.cancel.is_set() or message_text == "cancelled":
                    job.state = "cancelled"
                    runtime.on_event(f"Render cancelled: {job.id}")
                    session.send({"type": "job.cancelled", "jobId": job.id})
                else:
                    job.state = "failed"
                    runtime.on_event(f"Render failed: {job.id} · {message_text}")
                    session.send(
                        {
                            "type": "job.error",
                            "jobId": job.id,
                            "code": "ffmpeg_failed",
                            "message": "ffmpeg could not finish this job.",
                            "detail": message_text,
                        }
                    )
            except Exception as exc:  # never leave the page waiting
                job.state = "failed"
                runtime.on_event(f"Render failed: {job.id} · {exc!r}")
                session.send(
                    {
                        "type": "job.error",
                        "jobId": job.id,
                        "code": "internal",
                        "message": "REC hit an internal error.",
                        "detail": repr(exc),
                    }
                )
            else:
                job.state = "done"
                runtime.on_event(
                    f"Render done: {result['path']} · {result['bytes'] / 1_000_000:.1f} MB "
                    f"in {result['seconds']:.1f}s"
                )
                session.send({"type": "job.done", "jobId": job.id, **result})
            finally:
                job.cleanup()

        thread = threading.Thread(target=work, daemon=True, name=f"render-{job.id}")
        session.thread = thread
        thread.start()


class RECServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, address, runtime: Runtime, verbose: bool = False):
        self.runtime = runtime
        self.verbose = verbose
        super().__init__(address, RECHandler)

    def handle_error(self, request, client_address) -> None:
        # A browser that drops the socket mid-upload is normal. Do not dump a
        # traceback for it.
        import sys

        exc = sys.exc_info()[1]
        if isinstance(exc, (ConnectionResetError, BrokenPipeError, socket.timeout)):
            return
        super().handle_error(request, client_address)
