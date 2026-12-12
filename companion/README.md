# REC — ReEdit Companion

REC is a small local Python program that renders a ReEdit project on your own
computer. Press **Export → Render on device** in ReEdit and the job goes to REC,
which composites the layers and audio with ffmpeg and writes an MP4.

REC also carries a second entry point: `companion/mcp.py`, a Model Context
Protocol server, so an AI agent such as Freebuff Desktop can look at the open
project, add layers and start a render. It is the same program and the same data
— no account, no cloud. See [Use ReEdit from an AI agent](#use-reedit-from-an-ai-agent-mcp).

The browser export still works exactly as it did. REC is a second path, for when
the tab runs out of memory on a long or heavy cut. The tab has a memory limit; a
local program does not.

> **Only local data is touched.** REC binds to `127.0.0.1`, talks only to the
> ReEdit page you opened, reads only the media you send it for one job, and writes
> only the MP4 you asked for (plus a temp folder it deletes). There is no
> telemetry, no account, no cloud call, and no upload anywhere.

## What you need

- Python 3.9 or newer (3.11 ships with Raspberry Pi OS bookworm; no pip install)
- `ffmpeg` on `PATH`, with `libx264` and `aac` (Debian: `sudo apt install ffmpeg`)
- No GPU, no extra RAM, no admin rights for REC itself

REC uses the Python standard library only. That is deliberate: nothing to
install, nothing to upgrade, nothing that can break on a phone or a Pi.

## Start

```bash
cd ReEdit
python3 companion/rec.py
```

```
  REC — ReEdit Companion 2.0.0  ·  protocol 2
  Local only: the server binds 127.0.0.1. No telemetry, no cloud calls.

  Listening on  http://127.0.0.1:6971
  Output folder /home/pi/Videos/ReEdit
  ffmpeg        5.1.6-0+deb12u1
  Config file   /home/pi/.config/reedit-companion/config.json

  Pairing code  K7QF-3MZ2   (one use, valid 10 minutes)

  In ReEdit: Export → Render on device → enter the pairing code above.
  Press Enter for a new pairing code.  Ctrl+C or SIGTERM stops REC.
  For an AI agent:  python3 companion/mcp.py  (it uses this same config file)
```

Useful flags:

| Flag | What it does |
| --- | --- |
| `--output-dir PATH` | where MP4 files land (default `~/Videos/ReEdit`, or `~` when there is no `Videos`) |
| `--port N` | preferred port; REC falls back to the next free one in 6971–6985 |
| `--threads N` | x264 threads (default 2 — fewer threads means less memory) |
| `--max-memory-mb N` | hard cap for one render; REC refuses jobs above it |
| `--ram-fraction F` | share of free RAM one render may plan for (default 0.55) |
| `--allow-origin URL` | extra page origin to accept (for a different dev port or host) |
| `--config-dir PATH` | where the config and lock file live |
| `--verbose` | print every HTTP request |

If a remembered port is taken, REC moves to the next free port and the ReEdit
panel finds it by itself.

## Pair

1. REC prints a pairing code, for example `K7QF-3MZ2`. It works once and only
   for ten minutes.
2. In ReEdit, open **Export → Video** and find **Render on device**.
3. Enter the port and the code, then press **Pair**.
4. The status line turns green: `Connected · REC 2.0.0 · port 6971 · 2.7 GB free`.

REC stores the token as a SHA-256 hash in `~/.config/reedit-companion/config.json`.
ReEdit stores the token in this browser's `localStorage`, so each browser or
phone pairs once. Need a code for a second device? Press **Enter** in the REC
terminal to print a new one.

## Render

1. Pair as above.
2. Choose resolution, frame rate, quality and file name in the Export dialog.
3. Press **Render on device**.

REC reports real progress (percent, frame, ETA, speed) from ffmpeg, and **Cancel**
stops ffmpeg with `SIGTERM` and deletes the half-written file. The finished path
is printed in the panel and in the REC terminal.

### What renders natively

- layer order, positions, scale, rotation, crop, opacity
- fades, opacity keyframes
- video speed, audio volume, audio mixing, audio fades
- the project background colour
- titles, shapes, arrows, graphics, SVG marks and posters as one PNG "sprite"
  per clip, painted by the page and composited by ffmpeg

### What does not

REC is not a second copy of ReEdit's canvas renderer. These are listed as warnings
in the Export dialog before you render, and they change on device:

| Feature | On device |
| --- | --- |
| Transitions | hard cut |
| Looks (colour grades), colour adjustments | not applied |
| Clip motion effects (in / out / loop) | not applied |
| Animated titles | still title with a short fade |
| Motion graphics, SVG, posters, arrows | a still picture |
| Blurred background | solid background colour |
| Shape blend modes | normal blend |

### 3D layers: they stay in the tab

ReEdit has a 3D layer type (glTF, GLB or OBJ drawn by three.js and WebGL). REC
cannot draw WebGL, and protocol 2 has no way to receive rendered frames from the
page. So:

- REC reports `"3d": "none"` in its capabilities.
- If the project has a 3D layer, the Export dialog says **“A 3D layer stays in the
tab for now”** and the Render on device button is off. Nothing is dropped in
silence.
- The 3D layer still renders in the tab, in the preview and in the in-tab export
  (MP4, WebM, GIF), with its transparent background over the video below.

That is the honest answer for this version. A later protocol can add a `frames`
layer and stream rendered 3D frames to REC; `PROTOCOL.md` describes how.

## Use ReEdit from an AI agent (MCP)

`companion/mcp.py` is a Model Context Protocol server on stdio. An agent program
starts it, and every tool call travels this way:

```
Freebuff Desktop  →  stdio  →  mcp.py  →  127.0.0.1  →  REC  →  WebSocket  →  your open ReEdit tab
```

REC stays the single local program. `mcp.py` is a second door into it: it reads
the same config file, uses the same port, and reuses REC's token. If REC is not
running it starts it for you; if no ReEdit tab is open, the tools say so instead
of inventing a project.

The project and its media stay in the browser (IndexedDB). An agent never gets a
copy of them: REC asks the tab, the tab answers, and a change to the project is
one undo step — press Ctrl+Z in the tab to take an agent's edit back.

### Tools

| Tool | What it does |
| --- | --- |
| `reedit_status` | REC version and protocol, output folder, the connected tab: page title, project name, length, layer count |
| `project_info` | every layer: id, type, track, start, duration, name |
| `add_3d_layer` | add a `.glb`, `.gltf` or `.obj` file from this computer (REC reads it and sends it to the tab) |
| `add_text` | add a text layer: text, start, duration, x, y |
| `add_arrow` | add an arrow between two points of the frame |
| `set_camera` | move a 3D layer's camera: start pose, end pose, easing |
| `set_turntable` | turn a 3D layer's turntable on or off, with degrees per second |
| `render` | render the open project with ffmpeg: size, fps, quality, file name, wait or not |
| `render_progress` | state, percent, frame, ETA, output path of the last agent render |
| `cancel_render` | stop ffmpeg and delete the half-written file |

`render` refuses a project that holds a 3D layer, for the same reason the Export
dialog does: REC cannot draw WebGL. Use the in-tab export for those.

### Freebuff Desktop setup

Add this to the MCP server settings of Freebuff Desktop (change the paths to your
checkout):

```json
{
  "mcpServers": {
    "reedit": {
      "command": "python3",
      "args": ["/home/pi/ReEdit/companion/mcp.py"],
      "cwd": "/home/pi/ReEdit",
      "env": {}
    }
  }
}
```

| Field | Value |
| --- | --- |
| `command` | `python3` (on Windows: `python` or `py -3`) |
| `args` | the path to `companion/mcp.py` |
| `cwd` | the ReEdit checkout, so relative model paths are found where you expect |
| `env` | empty. `PATH` must already hold `ffmpeg` for rendering |

Flags if you need them: `--config-dir PATH` (a second REC) and `--no-start`
(never start REC; fail with a message instead).

### What it needs, and what it does not do

- **REC and a paired tab must be open.** The tools that read or change a project
  go through the tab. With no tab: `No ReEdit tab is connected to REC…`.
- **Only the file paths you pass.** `add_3d_layer` opens exactly that path and
  nothing else, only `.glb`, `.gltf` or `.obj`, at most 256 MB.
- **No shell.** No command line is built from tool input anywhere.
- **No network.** `mcp.py` speaks to `127.0.0.1` only; the page never leaves the
  browser.
- **It is a thin client.** Quitting `mcp.py` does not stop REC or the tab.

## No Python? The browser version (RECC)

[`../recc/`](../recc/) is the same idea as a Chrome/Edge extension: **Render with
RECC** in the Export dialog, and the export runs in an offscreen document so a
hidden tab does not slow it down. If REC is running and paired, RECC says
**Render with RECC (via REC)** and sends the job to REC instead, because REC
streams the media from disk. Same protocol, same plan, no second format.

RECC cannot draw WebGL (so no 3D layers) and, without REC, keeps the whole job
in memory and stops at 64 MB of media. Steps, permissions and the full list of
limits: [`../recc/README.md`](../recc/README.md).

An agent can also reach RECC with no Python at all. An MV3 extension cannot hold
an MCP server, so [`../tools/mcp-bridge/bridge.mjs`](../tools/mcp-bridge/bridge.mjs)
is the server: it finds the open tab over `127.0.0.1:6972`, and the tab hands
each request to RECC. The tools are the same ten as `mcp.py`.

## Limits (it fails instead of dying)

REC refuses a job, with a plain message, when:

- the output is above 3840×2160,
- the job has more than 200,000 frames,
- the estimated peak memory is more than 55% of free RAM (or `--max-memory-mb`),
- less than 220 MB of RAM is free,
- the temp folder or the output folder is too small for the media plus 400 MB.

Media is streamed from the page in 256 KB slices and written straight to a temp
file, so neither the tab nor REC holds a whole video in memory. The temp folder is
deleted when the job ends, finishes or is cancelled.

## On a Raspberry Pi 5 (4 GB, ARM64, Debian 12)

```bash
# 1. ffmpeg
sudo apt update && sudo apt install -y ffmpeg

# 2. get the project (or copy the folder over)
cd ~ && git clone <your ReEdit repo> ReEdit && cd ReEdit

# 3. start REC
python3 companion/rec.py --output-dir ~/Videos/ReEdit --threads 2
```

Copy the pairing code into ReEdit, pick **720p** or **1080p**, and render. Keep
`--threads 2` on a Pi 5: two threads use less memory and are barely slower.

Optional: start REC automatically at login (a user service, no root):

```bash
mkdir -p ~/.config/systemd/user
cat > ~/.config/systemd/user/rec.service <<'UNIT'
[Unit]
Description=ReEdit Companion (REC)
After=default.target

[Service]
Type=simple
WorkingDirectory=%h/ReEdit
ExecStart=/usr/bin/python3 %h/ReEdit/companion/rec.py --threads 2
Restart=on-failure

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now rec.service
journalctl --user -u rec.service -f     # the pairing code is in this log
```

## Uninstall

```bash
# stop REC: Ctrl+C in its terminal, or
kill "$(python3 -c "import json;print(json.load(open('$HOME/.config/reedit-companion/rec.lock'))['pid'])")"

# remove the config, token hash, lock file and any remembered port
rm -rf ~/.config/reedit-companion

# remove the program
rm -rf ~/ReEdit/companion        # or delete the whole checkout

# optional: remove finished renders
rm -rf ~/Videos/ReEdit
```

To forget REC in a browser: clear that site's storage (the token lives in
`localStorage`), or just pair again — an old token stops working as soon as REC
gets a new config.

## What REC touches on disk

| Path | What |
| --- | --- |
| `~/.config/reedit-companion/config.json` | port, output folder, allowed origins, SHA-256 of the page token, the local agent token (mode 600) |
| `~/.config/reedit-companion/mcp-rec.log` | only when `mcp.py` had to start REC itself |
| `~/.config/reedit-companion/rec.lock` | pid + port while running, removed on exit |
| `$TMPDIR/rec-job-*/` | per-job media and temp files, deleted when the job ends |
| `--output-dir` (default `~/Videos/ReEdit`) | the MP4 files you asked for |

Nothing else is read or written. REC does not look at your media library, your
browser data or the network.

## Security model

- **127.0.0.1 only.** The socket is never bound to another interface.
- **Origin allowlist.** `http://localhost:3000`, `http://127.0.0.1:3000`,
  `:4173`, `:5173` for both names, and `https://edit.freebuff.site`. Any other
  origin gets no CORS header and no WebSocket. Add yours with `--allow-origin`.
- **One-use pairing code**, ten minutes, five wrong tries lock pairing for a minute.
- **Token** (256-bit) is required for the WebSocket and for `/rec/verify`; only its
  hash is stored in the config file.
- **Agent token** (256-bit) guards `/rec/agent`, the door `mcp.py` uses. It is a
  plain value in the config file (mode 600) because a local program must be able
  to read it. That door sends no CORS header, so a web page cannot use or read it
  even with the token.
- **No telemetry, no cloud calls.** There is no outbound request in the program.

Threads: each browser tab gets one thread, each render one more.

## Tests

```bash
python3 companion/tests/e2e.py          # pair, upload, render, cancel over the real socket
node companion/tests/plan.test.mjs      # the plan ReEdit builds, compiled and checked
node companion/tests/client.test.mjs    # the page client's discovery, status and errors
node companion/tests/agentops.test.mjs  # what an agent may ask the tab to do
python3 companion/tests/mcp_roundtrip.py  # MCP over stdio, with a stand-in tab
```

`e2e.py` starts its own REC with a throwaway config folder, renders a two second
project (video layer, image layer, caption sprite, audio), checks the MP4 with
ffprobe, cancels a long job, and prints the wall time and peak memory it measured.
It needs `ffmpeg` and `ffprobe` on `PATH`.

`mcp_roundtrip.py` plays both ends: it speaks MCP to `mcp.py` over stdio, and it
plays the ReEdit tab over the real WebSocket. It lists the tools, reads the
status, adds a text layer, sends a `.obj` file to the tab, renders one second
through the same REC and checks the MP4, and finally kills REC to watch `mcp.py`
start it again. What it cannot test is the real browser tab: the tab side is
`src/editor/companion/agentBridge.ts`, and the round trip in a browser needs a
browser on the same machine as REC.

### What was measured here

A 2 second, 60 frame project: one video layer, one image layer, one caption
sprite, one audio clip, 2 encoder threads, `--preset veryfast`.

| Output | Wall time | Peak RSS of ffmpeg | REC's own memory estimate |
| --- | --- | --- | --- |
| 640×360 | 0.44 s | 100 MB | 132 MB |
| 1280×720 | 0.87 s | 218 MB | 270 MB |
| 1920×1080 | 1.85 s | 430 MB | 501 MB |

Measured on an x86_64 Linux machine with the ffmpeg static build 7.0.2 and the
`e2e.py` project (REC plus ffmpeg peaked at 159 MB there). A Raspberry Pi 5 is
slower per frame and its ffmpeg build differs, so expect longer renders and
similar order-of-magnitude memory. Always try 720p first on a 4 GB machine; the
estimate column is what REC uses to refuse a job it cannot fit.

## Files

```
companion/
  rec.py            CLI, config, lock file, port choice, signals, banner
  server.py         HTTP + WebSocket server, pairing, job state machine, agent door
  mcp.py            MCP server on stdio for AI agents (calls REC, never renders)
  ws.py             RFC 6455 framing (text, binary, ping, close)
  compositor.py     plan → ffmpeg command, real progress, cancel, limits
  PROTOCOL.md       every message, with examples
  tests/            e2e.py, plan.test.mjs, client.test.mjs, agentops.test.mjs, mcp_roundtrip.py
```

ReEdit side: `src/editor/companion/` (`plan.ts`, `client.ts`, `sprite.ts`,
`RecPanel.tsx`, `agentOps.ts`, `agentBridge.ts`) and one panel in
`src/editor/ExportPanel.tsx`. `agentBridge.ts` is started by `EditorPage.tsx` and
stays idle until REC is paired.
