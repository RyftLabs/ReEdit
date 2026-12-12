# REC protocol 2

This document describes the messages between ReEdit (the browser tab) and REC
(the local Python program), and between REC and a local agent program
(`companion/mcp.py`). Both sides check `protocol: 2`. If the numbers do not
match, the page refuses to use REC and says so.

Transport: HTTP/1.1 and one WebSocket, both on `127.0.0.1` only.

- The page finds REC by asking `http://127.0.0.1:<port>/rec/info` for ports
  6971 to 6985 and remembering the port it found.
- Text frames are JSON objects with a `type` field.
- Binary frames carry media bytes.
- Sizes are bytes. Times are seconds with decimals. Colours are `#rrggbb` or
  `#rrggbbaa`. Positions are percentages of the frame; `0,0` is the centre.

Every request must carry an `Origin` header from the allowed list. Every
WebSocket must also carry the pairing token.

## HTTP

### `GET /rec/info`

No token needed. Answers with what REC is and what it can do. The page uses this
for the status line and the protocol check.

```json
{
  "app": "rec",
  "version": "2.0.0",
  "protocol": 2,
  "capabilities": {
    "protocol": 2,
    "video": "ffmpeg",
    "audio": "aac",
    "text": "sprite",
    "shapes": "sprite",
    "arrows": "sprite",
    "keyframes": "opacity",
    "3d": "none",
    "transitions": "none"
  },
  "ffmpeg": { "found": true, "version": "7.0.2", "missingEncoders": [] },
  "host": { "freeRamMB": 2810, "platform": "x86_64", "cpuCount": 4 },
  "limits": { "maxPixels": 8294400, "maxFrames": 200000, "threads": 2 },
  "output": { "dir": "/home/pi/Videos/ReEdit", "writable": true },
  "paired": true
}
```

`3d` is `"none"`: REC cannot draw WebGL. See “3D layers” at the end.

### `POST /rec/pair`

```json
{ "code": "ABCD-1234", "protocol": 1, "app": "reedit" }
```

- `200` → `{ "ok": true, "token": "<64 hex>", "protocol": 2, "version": "2.0.0",
  "capabilities": {...}, "outputDir": "/home/pi/Videos/ReEdit" }`
- `403` → `{ "ok": false, "error": "bad" | "used" | "expired" | "locked", "message": "..." }`
- `409` → `{ "ok": false, "error": "protocol_mismatch", "protocol": 2, "version": "2.0.0" }`

The code works once, and only for ten minutes. Five wrong codes lock pairing for
a minute. The token is stored by the page in `localStorage` and by REC as a
SHA-256 hash in its config file.

### `GET /rec/verify`

Header `x-rec-token: <token>`. `200` when the token is the current one, `401`
when it is not. Used to tell “paired” apart from “a stale token”.

## WebSocket

`GET /rec/ws?token=<token>` with `Upgrade: websocket`. The handshake is refused
with `401` when the token is wrong, and with `403` when the origin is not
allowed.

### Handshake

Page → REC:

```json
{ "type": "hello", "protocol": 2, "app": "reedit", "appVersion": "2.0.0", "role": "page" }
```

`role` is `"page"` for the tab's agent bridge (it answers agent requests) and
`"render"` for a socket that only carries a job. A hello without `role` counts as
`"render"`, so a render client is never asked to change the project.

REC → page:

```json
{
  "type": "welcome",
  "app": "rec",
  "protocol": 2,
  "version": "2.0.0",
  "capabilities": { ... },
  "ffmpeg": { ... },
  "host": { ... },
  "limits": { ... },
  "output": { ... }
}
```

On a protocol mismatch REC sends `{"type":"error","code":"protocol_mismatch",...}`
then `{"type":"hello.rejected","protocol":2,"version":"2.0.0"}`, then closes with
code 1002. A `role: "page"` session is remembered as the open tab; the last one
to say hello is the one REC asks.

### Job

1. `job.prepare`

```json
{
  "type": "job.prepare",
  "jobId": "job-1",
  "plan": { ...see below... },
  "media": [
    { "assetId": "a1", "kind": "video", "size": 5242880, "role": "media" },
    { "assetId": "sprite-c7", "kind": "image", "size": 0, "role": "sprite" }
  ]
}
```

REC checks the plan, the media list, free memory and free disk, makes a temp
folder, and answers:

```json
{
  "type": "job.ready",
  "jobId": "job-1",
  "summary": { "width": 1280, "height": 720, "fps": 30, "duration": 2, "frames": 60, "layers": 3, "audioClips": 1 },
  "estimate": { "estimatedPeakMB": 190, "availableMB": 2810, "mediaMB": 6 },
  "uploads": [ { "assetId": "a1", "size": 5242880 } ]
}
```

Errors (all `{"type":"error", code, message, jobId}`):
`bad_plan`, `missing_media`, `media_kind_mismatch`, `job_too_big`,
`ffmpeg_missing`, `ffmpeg_limited`.

2. Upload each file

```
→ { "type": "upload.begin", "jobId": "job-1", "assetId": "a1", "size": 5242880 }
→ <binary frame>            (256 KiB slices, as many as needed)
→ { "type": "upload.end", "jobId": "job-1", "assetId": "a1" }
← { "type": "upload.done", "jobId": "job-1", "assetId": "a1", "bytes": 5242880 }
```

REC writes each slice straight to a temp file, so no file is ever held in
memory. Uploading a file that already arrived gives `duplicate_media`; a size
that does not match gives `upload_incomplete`.

3. `job.start`

```json
{ "type": "job.start", "jobId": "job-1", "output": "my-cut-720p", "threads": 2 }
```

REC adds `.mp4` when it is missing, keeps the name inside its output folder, and
avoids overwriting by adding `-2`, `-3`, and so on. It answers:

```json
{ "type": "job.started", "jobId": "job-1", "path": "/home/pi/Videos/ReEdit/my-cut-720p.mp4", "totalFrames": 60 }
```

Then real progress from ffmpeg's own `-progress` output, about four times a
second:

```json
{
  "type": "progress",
  "jobId": "job-1",
  "frame": 37,
  "totalFrames": 60,
  "percent": 61.67,
  "fps": 44.1,
  "speed": 1.47,
  "elapsedSeconds": 0.84,
  "etaSeconds": 0.52,
  "bytes": 91234
}
```

`frame` and `percent` come from ffmpeg. `etaSeconds` is measured elapsed time
divided by frames done, multiplied by frames left — not a guess from the project
length.

4. End of job

```json
{ "type": "job.done", "jobId": "job-1", "path": "...", "bytes": 193202, "seconds": 0.9, "frames": 60, "width": 1280, "height": 720, "duration": 2, "fps": 30 }
```

```json
{ "type": "job.error", "jobId": "job-1", "code": "ffmpeg_failed", "message": "ffmpeg could not finish this job.", "detail": "..." }
```

5. Cancel

```json
{ "type": "job.cancel", "jobId": "job-1" }
← { "type": "job.cancelled", "jobId": "job-1" }
```

REC sends `SIGTERM` to ffmpeg, waits three seconds, then sends `SIGKILL`, and
deletes the half-written file. Closing the WebSocket does the same.

## The agent channel (MCP)

An AI agent never talks to the page directly. `companion/mcp.py` speaks MCP on
stdio and calls REC over HTTP; REC asks the open tab over the same WebSocket.

### `POST /rec/agent`

Header `x-rec-agent: <agentToken>` — a 256-bit value REC writes into its config
file (mode 600) at startup, so it never leaves the machine and cannot be lost.
This endpoint ignores `Origin` and never sends CORS headers, so a web page can
neither forge a call nor read an answer.

```json
{ "op": "addtext", "args": { "text": "Hello", "start": 0.5 } }
```

```json
{ "ok": true, "result": { "changed": "Text layer added.", "layer": { ... }, "undo": "One undo step." } }
{ "ok": false, "error": "no_tab", "message": "No ReEdit tab is connected to REC. ..." }
```

Status codes: `401` wrong or missing agent token, `400` bad body, `200` for both
an answered request and a request REC understood but refused (check `ok`).

Operations, and the page operation each one becomes: `status`, `project`,
`addtext`, `addarrow`, `add3d`, `setcamera`, `setturntable`, `render`,
`render.state`, `render.cancel`, `ping`. `add3d` carries `path`, and REC reads
that file itself (`.glb`, `.gltf`, `.obj`, at most 256 MB). Everything else
needs an open tab; without one the answer is `no_tab`, never a made-up project.

Errors: `no_tab`, `timeout`, `busy` (a render is already running), `no_render`,
`file_missing`, `bad_file_type`, `file_empty`, `file_too_big`, `unknown_op`, and
the page's own `bad_args`, `not_found`, `not_3d`, `blocked`, `not_paired`.

### Page requests, over the WebSocket

REC → tab:

```json
{ "type": "page.request", "id": "r1a2b3", "op": "project", "args": {} }
```

Tab → REC:

```json
{ "type": "page.response", "id": "r1a2b3", "ok": true, "result": { "project": { ... }, "layers": [ ... ] } }
{ "type": "page.response", "id": "r1a2b3", "ok": false, "error": "bad_args", "message": "text must be some text." }
```

One file, when `op` is `add3d`. The tab asks for it, REC answers with the bytes:

```
← { "type": "page.request", "id": "r1a2b3", "op": "add3d", "args": { "name": "robot.glb", "size": 90432 } }
→ { "type": "page.file.pull", "id": "r1a2b3" }
← { "type": "page.file.begin", "id": "r1a2b3", "name": "robot.glb", "size": 90432 }
← <binary frames, 256 KB each>
← { "type": "page.file.end", "id": "r1a2b3", "bytes": 90432 }
→ { "type": "page.response", "id": "r1a2b3", "ok": true, "result": { ... } }
```

Render progress goes the other way, unsolicited, and REC keeps the last state so
`render_progress` can answer without the tab:

```json
{ "type": "page.event", "kind": "render.progress", "render": { "id": "agent-x", "state": "running", "percent": 41.7, "frame": 25, "totalFrames": 60, "etaSeconds": 0.9 } }
{ "type": "page.event", "kind": "render.done", "render": { "id": "agent-x", "state": "done", "path": "/home/pi/Videos/ReEdit/a-720p.mp4", "bytes": 193202, "seconds": 0.9 } }
{ "type": "page.event", "kind": "render.cancelled", "render": { "id": "agent-x", "state": "cancelled" } }
```
`kind` is one of `render.progress`, `render.done`, `render.error`,
`render.cancelled`.

### Undo

Every operation that changes the project is applied as one commit in the page,
so one Ctrl+Z takes the agent's whole change back. REC does not keep a copy of
the project: the tab is the only owner of it.

## The render plan

```json
{
  "width": 1280,
  "height": 720,
  "fps": 30,
  "duration": 2.0,
  "background": "#0b0b10",
  "quality": 0.65,
  "layers": [
    {
      "id": "clip-1",
      "type": "media",
      "kind": "video",
      "assetId": "a1",
      "start": 0,
      "duration": 2,
      "in": 0.5,
      "speed": 1,
      "opacity": 100,
      "fadeIn": 0,
      "fadeOut": 0,
      "transform": { "x": 0, "y": 0, "scale": 100, "rotation": 0, "cropTop": 0, "cropRight": 0, "cropBottom": 0, "cropLeft": 0 },
      "sourceWidth": 1920,
      "sourceHeight": 1080
    },
    {
      "id": "caption",
      "type": "sprite",
      "assetId": "sprite-c7",
      "start": 0.4,
      "duration": 1.4,
      "opacity": 100,
      "fadeIn": 0.3,
      "fadeOut": 0.3,
      "transform": { "x": 0, "y": 0, "scale": 100, "rotation": 0, "cropTop": 0, "cropRight": 0, "cropBottom": 0, "cropLeft": 0 },
      "sourceWidth": 1280,
      "sourceHeight": 720,
      "opacityKeyframes": [ { "t": 0, "v": 0 }, { "t": 0.4, "v": 100 } ]
    }
  ],
  "audio": {
    "sampleRate": 48000,
    "clips": [
      { "assetId": "a1", "start": 0, "in": 0, "duration": 2, "speed": 1, "volume": 70, "fadeIn": 0.2, "fadeOut": 0 }
    ]
  }
}
```

- `layers` are painted in array order: first is the bottom, last is the top.
  ReEdit sends its track list reversed, so the top lane is last.
- `type: "media"` keeps the original file: `kind` is `video` or `image`.
- `type: "sprite"` is a PNG with transparency that the page painted from a text,
  shape, graphic, SVG or poster clip. REC shows it for `duration`, with the
  given fades. Nothing in the page renders frames during a REC job.
- `fadeIn` / `fadeOut` are linear alpha ramps at the start and end of the layer.
- `opacityKeyframes` are optional linear opacity points in layer-local seconds.
  REC renders them with an ffmpeg `geq` expression, which is slower than the
  constant path, so the page only sends keyframes it actually needs.
- `in` is the source offset; `speed` changes playback rate (audio is time
  stretched to match).

## What REC renders, and what it does not

Native, pixel for pixel predictable:

- layer order, positions, cover-fit scale, crop, rotation, opacity, fades
- video speed, audio volume, audio mixing, audio fades
- the project background colour
- stills (PNG sprites) for every vector clip: text, shapes, arrows, graphics,
  SVG marks and posters

Not recreated (the page lists these as warnings before the render starts):
looks, colour adjustments, transitions, clip motion effects, animated titles,
blurred backgrounds, shape blend modes, SVG and graphic animation. On device
they become hard cuts, flat colour, and still pictures.

## 3D layers

ReEdit has a 3D layer type: `kind: "model"` with glTF, GLB or OBJ media, drawn
with three.js and WebGL. REC cannot draw WebGL, so protocol 2 says so and stops
there:

- `capabilities.3d` is `"none"`.
- The page does not send a project that holds a 3D layer. The Export dialog says
  plainly that a 3D layer stays in the tab for now, and points at the in-tab
  export. No layer is dropped in silence, and the job is never started.
- The 3D layer keeps working in the tab, including the in-tab export and the
  transparent background over the video below it.

A later protocol can add `"3d": "streamed"` and a `frames` layer: the page
renders the 3D layer with three.js, sends JPEG frames as `frame.begin`, binary,
`frame.end`, and REC writes them to an image sequence or a pipe that ffmpeg
muxes with the rest. It is not in protocol 2 because it could not be tested: the
test machine has no WebGL, and the test browser could not reach a local REC.
Shipping an untested frame path would be worse than saying "not yet".

## Not in protocol 2

- Multiple colours of the same file at different sizes: REC decodes each layer
  from its own input, which is slower but uses less memory than one big filter
  buffer.

## Version history

| Protocol | Change |
| --- | --- |
| 1 | First version: pairing, streamed media, PNG sprites, ffmpeg render, progress, cancel. |
| 2 | Adds the agent channel: `role` in the hello, `page.request` / `page.response`, streamed `page.file.*`, `page.event` render reports, and the local token door `POST /rec/agent` for `companion/mcp.py`. No plan field changed. |
