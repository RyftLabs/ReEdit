# ReEdit MCP bridge — agents through RECC

This is the MCP server for a browser that has **RECC** and no Python. An agent
such as Freebuff Desktop starts it, and every tool call reaches the open ReEdit
tab, which hands the render to RECC.

```
Freebuff Desktop  →  stdio  →  bridge.mjs  →  127.0.0.1:6972  →  ReEdit tab  →  RECC (offscreen render)
```

## Why the MCP server is not inside the extension

RECC is a Manifest V3 extension. Its service worker is stopped when it is idle,
and it cannot listen on a port. An MCP client starts a program and speaks to it
on stdin and stdout, so the server must be a program. The extension keeps its
job: it renders in the background with WebCodecs and saves the MP4 to the
Downloads folder. This bridge is the small program in between.

## What works with RECC only

| Tool | Through RECC |
| --- | --- |
| `reedit_status` | yes |
| `project_info` | yes |
| `add_text`, `add_arrow` | yes, one undo step each |
| `add_3d_layer`, `set_camera`, `set_turntable` | yes, one undo step each |
| `render` | yes, in RECC's offscreen document, saved to Downloads |
| `render_progress`, `cancel_render` | yes |

Limits that come from RECC, not from this bridge:

- A project with a 3D layer is refused: RECC cannot draw WebGL. Use the in-tab
  export for those.
- Without REC, RECC holds the media in memory and stops at 64 MB per job.
- The file goes to the browser's Downloads folder. RECC cannot choose a folder.

## Start it

```bash
node tools/mcp-bridge/bridge.mjs
```

It prints `listening on http://127.0.0.1:6972`. Node 18 or newer, no packages.

Flags: `--port N` (default 6972, then the next free port up to 6979) and
`--token HEX` (printed only; it is not checked yet).

## Freebuff Desktop setup

```json
{
  "mcpServers": {
    "reedit": {
      "command": "node",
      "args": ["/path/to/ReEdit/tools/mcp-bridge/bridge.mjs"],
      "env": {}
    }
  }
}
```

Then:

1. Install RECC (see `recc/README.md`) and open ReEdit in that browser.
2. Keep the ReEdit tab open. The tab polls the bridge every two seconds.
3. Ask the agent to call `reedit_status`. It answers with the tab title, the
   project and the RECC version.

## The wire

The page and the bridge talk over `127.0.0.1` only. The bridge accepts a page
from the ReEdit origins and nothing else.

| Request | What it does |
| --- | --- |
| `POST /bridge/poll` | the tab registers and takes the waiting requests |
| `POST /bridge/answer` | the tab answers one request |
| `POST /bridge/event` | the tab reports render progress |
| `POST /bridge/status` | read-only state, for a check |

A request is `{type:"request", id, op, args, file?}`. The answer is
`{id, ok, result | error, message}`. `op` is one of `status`, `project`,
`addtext`, `addarrow`, `add3d`, `setcamera`, `setturntable`, `render`,
`render.state`, `render.cancel` — the same operations REC uses.

## Test

```bash
node tools/mcp-bridge/test.mjs
```

The test starts the bridge, plays the tab over HTTP, and checks the MCP
handshake, the tool list, a text layer, a model file, a render and a cancel. It
needs no browser and no RECC.
