# RECC — ReEdit Companion for the browser

RECC is the same idea as REC, built into the browser instead of Python. It is a
Chrome/Edge extension (Manifest V3) that ReEdit can talk to. Press **Render with
RECC** in ReEdit's Export dialog and the work happens in an **offscreen
document**, not in the tab, so the render keeps going when the tab is in the
background or the user switches away.

There is nothing to install except the folder itself, and no build step.

## Install (load unpacked)

1. Get the ZIP from the release:
   `https://github.com/RyftLabs/ReEdit/releases/download/v1.0.0/recc-v1.0.0.zip`
   (or use this `recc/` folder from a checkout). Unzip it.
2. Start ReEdit, either from `https://edit.freebuff.site` or a local build
   (`npm run dev`, usually `http://localhost:5173`).
3. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge.
4. Turn on **Developer mode** (top right).
5. Press **Load unpacked** and choose the `recc/` folder.
6. Reload the ReEdit tab. In **Export → Video → Render on device** a second
   button appears: **Render with RECC**.

No store, no signing, no account. To remove it, press **Remove** on the same
page. If RECC is not installed, ReEdit looks exactly as it did before: one
quiet check, then nothing. No error is shown.

## How it works

```
ReEdit page  ──window message──▶  content script  ──port──▶  service worker
                                                                    │
                                                              offscreen document
                                                          (draws frames → H.264 + AAC
                                                           → MP4 → chrome.downloads)
```

- The content script offers itself on ReEdit pages only. The page finds it with
  one `hello` message and shows the button.
- The service worker moves messages; it does no rendering.
- The offscreen document does all the work: it decodes the media, draws every
  frame from the same plan REC uses, encodes H.264 + AAC with WebCodecs, writes a
  regular MP4 with `mp4-muxer`, and hands it to `chrome.downloads`.
- The MP4 lands in your Downloads folder. Chrome adds a number if the name is
  taken.

### REC comes first

If REC (the Python program) is running on the same machine and paired with the
tab, the button says **Render with RECC (via REC)** and the job goes to REC,
because REC streams media from disk and has far more room. RECC stays out of the
way. Same protocol, same pairing, same plan — RECC has no format of its own.

## An AI agent through RECC (MCP)

RECC cannot hold an MCP server: a Manifest V3 service worker is stopped when it
is idle, and it cannot listen on a port. So the MCP server is a small Node
program, [`../tools/mcp-bridge/bridge.mjs`](../tools/mcp-bridge/bridge.mjs). It
finds the open ReEdit tab over `127.0.0.1:6972`, and the tab hands each request
to RECC. No Python and no ffmpeg are needed.

```bash
node tools/mcp-bridge/bridge.mjs
```

Then point Freebuff Desktop at it:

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

The agent gets the same ten tools as with REC: status, project info, text,
arrows, 3D layers, camera, turntable, render, progress and cancel. RECC renders
in its offscreen document and saves the MP4 to your Downloads folder. The RECC
limits below still apply: no 3D layer in a render, and 64 MB of media per job.

## The plan is the same plan

RECC renders the plan described in [`../companion/PROTOCOL.md`](../companion/PROTOCOL.md):
size, frame rate, background, layers with position, scale, rotation, crop,
opacity and fades, plus audio volume, speed and fades. Titles, shapes, arrows,
graphics, SVG marks and posters arrive as one transparent PNG per clip, painted
by the page — exactly what REC receives.

## What RECC cannot do

Read this before you rely on it.

- **No 3D layers.** three.js needs WebGL, and an offscreen document has no
  drawable WebGL surface. A project with a 3D layer is refused with a plain
  message. Use the in-tab export for those. (Same answer as REC.)
- **No streaming from disk.** Without REC, RECC holds the media in memory. A job
  is refused above **64 MB of media**. Long cuts and big camera files need REC or
  the in-tab export.
- **Memory is the real limit.** 4K frames are about 8 MB each, and the encoder
  keeps a few in hand. A 4K render can still fail on a small laptop even under
  the media limit. 1080p is the safe choice.
- **WebCodecs is required.** Chrome and Edge 94+ have it. A browser without
  H.264 encoding says so and stops; there is no silent fallback to WebM.
- **Video frames are seeked one by one.** That is correct but slower than
  playback. Expect a render to take longer than the cut, especially with several
  video layers.
- **Audio needs `AudioContext`.** If the browser refuses to decode a file, the
  MP4 is written without sound and the panel says so.
- **The download is a download.** RECC cannot write to a folder it chooses; the
  file goes where your browser puts downloads, and "Ask where to save each file"
  in Chrome still applies.
- **No progress while the tab is closed.** The render finishes and the file is
  saved, but the panel cannot report it: reopening the page finds nothing. RECC
  does not keep a job list.
- **No queue.** One job at a time. A second tab that asks is told RECC is busy.

## Where it works

Built in: `https://edit.freebuff.site`, and a local build on ports 3000, 4173 and
5173 (both `localhost` and `127.0.0.1`). Everything else is off.

For another port or your own copy, open the extension's **Options** (right-click
the puzzle icon → Options, or `chrome://extensions` → Details → Extension
options) and add the origin. Chrome asks for permission for that one origin, and
only then. Remove it the same way; the permission goes with it.

The options page also carries the size warning.

## Permissions, and why

| Permission | Why |
| --- | --- |
| `offscreen` | one offscreen document does the drawing and encoding |
| `downloads` | the finished MP4 is handed to Chrome as a normal download |
| `storage` | remembers the origins you add, and nothing else |
| `scripting` | puts the content script on origins **you** add; the built-in ones are in the manifest |
| host: ReEdit origins | the seven origins above, and nothing more |

`https://*/*` and `http://*/*` are listed as **optional** only: nothing is
granted until you add an origin yourself.

RECC has no network code. There is no remote script, no `eval`, no `new
Function`, no `fetch`, no analytics, and no storage of your project. The only
data it touches is the job you ask it to render, held in memory for that job.

## Files

```
recc/
  manifest.json        Manifest V3, load-unpacked ready
  background.js        service worker: switchboard, offscreen lifecycle, download
  content.js           content script: the page↔extension door
  offscreen.html       the hidden page that does the work
  offscreen.js         compositor, audio mix, H.264 + AAC encode, mux, download
  lib/protocol.js      messages, job checks, request router, media transfer
  vendor/              mp4-muxer 5.2.2 (MIT, licence included)
  options.html/.js/.css  allowed origins and the size warning
  tests/               protocol.test.mjs, manifest.test.mjs
```

## Tests

```bash
node recc/tests/protocol.test.mjs    # message handling, job checks, media transfer
node recc/tests/manifest.test.mjs    # manifest, permissions, no remote or inline code
```

Neither test needs Chrome, and neither test renders anything. See
[`../companion/README.md`](../companion/README.md) for the REC tests.

## What only a real install can confirm

These were **not** run when RECC was written, because the machine could not load
an unpacked extension: the offscreen document, WebCodecs encoding, the audio
mix, `chrome.downloads`, the permission prompt for an added origin, and the button
appearing in the page. Install it, render a short clip, and check the result in
your Downloads folder.
