#!/usr/bin/env python3
"""REC — ReEdit Companion.

Runs a small render server on 127.0.0.1 so ReEdit can send a render job to this
machine instead of encoding it inside the browser tab.

    python3 rec.py                 # start, prints port and pairing code
    python3 rec.py --output-dir ~/Videos/ReEdit

Standard library plus the `ffmpeg` binary. Nothing leaves this computer.
"""

from __future__ import annotations

import argparse
import json
import os
import secrets
import signal
import sys
import threading
import time

import compositor
import server as rec_server

NAME = "REC — ReEdit Companion"
# The page probes the same range (see src/editor/companion/plan.ts).
PORT_RANGE = range(6971, 6986)


def default_config_dir() -> str:
    if os.name == "nt":
        base = os.environ.get("APPDATA") or os.path.expanduser("~")
        return os.path.join(base, "ReEditCompanion")
    base = os.environ.get("XDG_CONFIG_HOME") or os.path.join(os.path.expanduser("~"), ".config")
    return os.path.join(base, "reedit-companion")


def default_output_dir() -> str:
    home = os.path.expanduser("~")
    videos = os.path.join(home, "Videos")
    base = videos if os.path.isdir(videos) else home
    return os.path.join(base, "ReEdit")


def load_config(config_dir: str) -> dict:
    path = os.path.join(config_dir, "config.json")
    try:
        with open(path, "r", encoding="utf-8") as handle:
            data = json.load(handle)
        if isinstance(data, dict):
            return data
    except (OSError, json.JSONDecodeError):
        pass
    return {}


def save_config(config_dir: str, data: dict) -> None:
    os.makedirs(config_dir, exist_ok=True)
    path = os.path.join(config_dir, "config.json")
    tmp = f"{path}.{os.getpid()}.tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(data, handle, indent=2)
        handle.write("\n")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, path)


def read_lock(config_dir: str) -> dict | None:
    try:
        with open(os.path.join(config_dir, "rec.lock"), "r", encoding="utf-8") as handle:
            data = json.load(handle)
        return data if isinstance(data, dict) else None
    except (OSError, json.JSONDecodeError):
        return None


def pid_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except OSError:
        return False
    return True


def write_lock(config_dir: str, port: int) -> None:
    os.makedirs(config_dir, exist_ok=True)
    path = os.path.join(config_dir, "rec.lock")
    payload = {
        "pid": os.getpid(),
        "port": port,
        "protocol": rec_server.PROTOCOL,
        "version": rec_server.VERSION,
        "started": time.time(),
        "url": f"http://127.0.0.1:{port}",
    }
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, indent=2)
        handle.write("\n")


def clear_lock(config_dir: str) -> None:
    try:
        os.remove(os.path.join(config_dir, "rec.lock"))
    except OSError:
        pass


def pick_server(runtime, preferred: int | None, verbose: bool) -> tuple[rec_server.RECServer, int]:
    """Bind 127.0.0.1 on the remembered port, then a small range, then any port."""
    candidates: list[int] = []
    if preferred:
        candidates.append(int(preferred))
    candidates += [p for p in PORT_RANGE if p not in candidates]
    candidates.append(0)
    last_error: OSError | None = None
    for port in candidates:
        try:
            httpd = rec_server.RECServer(("127.0.0.1", port), runtime, verbose=verbose)
        except OSError as exc:
            last_error = exc
            continue
        return httpd, httpd.server_address[1]
    raise SystemExit(f"REC could not find a free port on 127.0.0.1: {last_error}")


def main(argv: list[str] | None = None) -> int:
    # Keep the banner readable when stdout is a pipe (systemd, nohup, tests).
    try:
        sys.stdout.reconfigure(line_buffering=True)
    except (AttributeError, ValueError):
        pass
    parser = argparse.ArgumentParser(
        prog="rec",
        description="REC — ReEdit Companion: render ReEdit projects on this machine.",
    )
    parser.add_argument("--port", type=int, default=None, help="preferred port (REC falls back to a free one)")
    parser.add_argument("--output-dir", default=None, help="where finished MP4 files are written")
    parser.add_argument("--config-dir", default=None, help="where REC keeps its config and lock file")
    parser.add_argument("--allow-origin", action="append", default=[], help="extra page origin REC accepts")
    parser.add_argument("--threads", type=int, default=None, help="encoder threads (default 2)")
    parser.add_argument("--max-memory-mb", type=int, default=None, help="hard cap for a single render")
    parser.add_argument("--ram-fraction", type=float, default=compositor.DEFAULT_RAM_FRACTION,
                        help="share of free RAM one render may use (default 0.55)")
    parser.add_argument("--verbose", action="store_true", help="print every HTTP request")
    args = parser.parse_args(argv)

    config_dir = os.path.abspath(os.path.expanduser(args.config_dir or default_config_dir()))
    os.makedirs(config_dir, exist_ok=True)
    config = load_config(config_dir)

    lock = read_lock(config_dir)
    if lock and isinstance(lock.get("pid"), int) and pid_alive(lock["pid"]) and lock["pid"] != os.getpid():
        print(f"REC is already running on port {lock.get('port')} (pid {lock['pid']}).")
        print(f"Stop it first, or use the running one. Lock file: {os.path.join(config_dir, 'rec.lock')}")
        return 1
    clear_lock(config_dir)

    output_dir = os.path.abspath(
        os.path.expanduser(args.output_dir or config.get("outputDir") or default_output_dir())
    )
    try:
        os.makedirs(output_dir, exist_ok=True)
    except OSError as exc:
        fallback = os.path.abspath(os.path.expanduser("~"))
        print(f"REC could not use {output_dir} ({exc}). Using {fallback} instead.")
        output_dir = fallback

    origins = list(rec_server.DEFAULT_ORIGINS)
    for extra in config.get("allowOrigins") or []:
        if isinstance(extra, str) and extra not in origins:
            origins.append(extra)
    origins += [origin for origin in args.allow_origin if origin not in origins]

    threads = args.threads if args.threads is not None else int(config.get("threads") or 2)
    threads = max(1, min(8, threads))
    token_hash = config.get("tokenHash") if isinstance(config.get("tokenHash"), str) else None
    # The local agent token lets companion/mcp.py reach REC. It is not a page
    # token: it lives in the config file (mode 600) and never leaves this disk.
    agent_token = config.get("agentToken")
    if not isinstance(agent_token, str) or len(agent_token) < 32:
        agent_token = secrets.token_hex(32)
        config["agentToken"] = agent_token

    print()
    print(f"  {NAME} {rec_server.VERSION}  ·  protocol {rec_server.PROTOCOL}")
    print("  Local only: the server binds 127.0.0.1. No telemetry, no cloud calls.")
    print()

    def config_saver(**changes):
        config.update(changes)
        try:
            save_config(config_dir, config)
        except OSError as exc:
            print(f"  ! could not save the config file: {exc}")

    runtime = rec_server.Runtime(
        output_dir=output_dir,
        token_hash=token_hash,
        allow_origins=origins,
        threads=threads,
        ram_fraction=max(0.1, min(0.9, args.ram_fraction)),
        ram_cap_mb=args.max_memory_mb,
        agent_token=agent_token,
        on_token=lambda digest: config_saver(tokenHash=digest),
        on_event=lambda message: print(f"  · {message}", flush=True),
    )

    httpd, port = pick_server(runtime, args.port or config.get("port"), args.verbose)
    runtime.port = port
    write_lock(config_dir, port)
    config_saver(port=port, outputDir=output_dir, threads=threads, allowOrigins=origins)

    print(f"  Listening on  http://127.0.0.1:{port}")
    print(f"  Output folder {output_dir}")
    ffmpeg_version = runtime.ffmpeg_version
    if ffmpeg_version:
        print(f"  ffmpeg        {ffmpeg_version}")
    else:
        print("  ffmpeg        NOT FOUND")
        print("    Rendering will not work until ffmpeg is on PATH.")
        print("    Debian / Raspberry Pi OS:  sudo apt install ffmpeg")
    if runtime.missing_encoders:
        print(f"  ffmpeg lacks: {', '.join(runtime.missing_encoders)} — install a full ffmpeg build.")
    print("  Config file   " + os.path.join(config_dir, "config.json"))
    print()
    if not runtime.token_hash:
        print(f"  Pairing code  {runtime.pairing.code}   (one use, valid 10 minutes)")
        print()
        print("  In ReEdit: Export → Render on device → enter the pairing code above.")
    else:
        print("  This machine is already paired with ReEdit.")
        print("  If ReEdit lost its token, stop REC and start it again for a new pairing code.")
    print("  Press Enter for a new pairing code.  Ctrl+C or SIGTERM stops REC.")
    print("  For an AI agent:  python3 companion/mcp.py  (it uses this same config file)")
    print()

    stop = threading.Event()

    def on_signal(signum, _frame):
        print(f"\n  Received signal {signum}. Stopping REC…", flush=True)
        stop.set()

    signal.signal(signal.SIGINT, on_signal)
    signal.signal(signal.SIGTERM, on_signal)
    try:
        signal.signal(signal.SIGHUP, on_signal)
    except (AttributeError, ValueError):
        pass

    def read_stdin() -> None:
        for line in sys.stdin:
            stripped = line.strip()
            if stripped.lower() in ("q", "quit", "exit"):
                stop.set()
                return
            runtime.pairing.rotate("requested")

    if sys.stdin and sys.stdin.isatty():
        threading.Thread(target=read_stdin, daemon=True, name="stdin").start()

    worker = threading.Thread(target=httpd.serve_forever, name="rec-http", daemon=True)
    worker.start()
    try:
        while not stop.wait(0.5):
            pass
    except KeyboardInterrupt:
        stop.set()
    print("  Shutting down…", flush=True)
    httpd.shutdown()
    httpd.server_close()
    clear_lock(config_dir)
    print("  Stopped. No render data is kept: unfinished jobs are deleted with their temp folder.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
