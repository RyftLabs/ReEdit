# ReEdit

ReEdit is a studio-grade video editor and creative tool suite that runs entirely in the browser. Import media, build a multi-track cut, add titles and effects, and export video without uploading a single file. There is no ReEdit backend, no account, and no media processing server.

The app combines a multi-track editor, an optional bring-your-own-key AI Director, a local Motion Lab for generated graphics and stills, and 27 photo, video and GIF utilities.

## Highlights

- **Multi-track editor** — video, overlay, text and audio tracks with trimming, splitting, magnetic snapping, per-clip transforms, crop, speed and volume.
- **Cinematic finishing** — 38 looks, 47 transitions, grain, vignette, colour adjustments, 11 shape primitives, arrows, animated titles and SVG marks.
- **3D layers** — import glTF, GLB or OBJ (three.js loads as a lazy chunk), animate the model with scale, position, rotation and a turntable, set Start and End camera poses with five easing curves, choose a light preset and strength, pick a background including transparent, and set quality to low, medium or high. Titles and arrows composite on top.
- **AI Director (optional)** — describe an edit and let a model you choose plan the cut. Requests go directly from the browser to your provider; ReEdit never proxies or stores the key.
- **Motion Lab** — generate motion graphics, SVG marks, titles and deterministic still posters locally, with an optional AI-assisted design brief.
- **Seven project aspect ratios and up to 4K export** — landscape, vertical, square, portrait, classic, ultrawide and anamorphic; 720p, 1080p, 1440p or 2160p MP4, WebM or GIF.
- **27 local tools** — 15 photo utilities, 8 video utilities and 4 GIF utilities, including background removal, image and video compression, trimming, speed changes, screen recording, frame extraction, meme captions, watermarking and PDF creation.
- **Portable projects** — export and import a complete project, including all source media, as an encrypted `.ryf` archive (AES-256-GCM, 256 MB limit).
- **Private by default** — decoding, effects, mixing and encoding all happen in the tab. Files never leave the device.

## Quick start

Requirements:

- Node.js 20 or newer
- npm (the repository includes `package-lock.json`)
- A modern browser; Chrome or Edge is recommended for MP4 export

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. The Vite dev server is configured for port `3000` with `strictPort`.

Build and preview the production bundle:

```bash
npm run build
npm run preview
```

The static build is written to `dist/`. Type-check without emitting:

```bash
npm run typecheck
```

## Routes

ReEdit uses hash routing, so the static build works on any host without rewrite rules.

| Route | Page |
| --- | --- |
| `/#/` | Home and suite overview |
| `/#/tools` | All 27 tools, searchable and filterable |
| `/#/tools/:id` | Individual tool |
| `/#/editor` | Video editor |

## Editor workflow

1. Open the editor and import video, images, audio or a 3D model (GLB, glTF or OBJ) into the media library.
2. Drag media to a track, or use the timeline tools to place clips.
3. Trim with in/out points, split at the playhead, and drag clips to reposition them.
4. Style clips in the inspector: transform, crop, speed, volume, look, adjustments, transitions and motion effects.
5. Add titles, shapes, arrows, graphics, SVG marks, 3D models or generated stills on the overlay and text tracks.
6. Open Export, choose MP4, WebM or GIF, set resolution, frame rate and quality, then render locally.

The current project is restored from browser storage on reload. Use **Export project** to create a portable `.ryf` archive; the passphrase is never stored and cannot be recovered.

### Export behaviour

- **MP4** is encoded with WebCodecs H.264 and muxed as a regular MP4 with `mp4-muxer`. This avoids the broken duration metadata produced by Chrome's MediaRecorder MP4 muxer, which could turn a 17-second recording into a 3-second file.
- MP4 export requires WebCodecs H.264 support. If it is unavailable, choose WebM.
- Audio is mixed offline from the project timeline. AAC is attempted first; if the browser advertises AAC but cannot encode it, ReEdit falls back to Opus inside MP4. Some external players may not play Opus audio in an MP4 container. WebM is the safest choice when maximum player compatibility matters.
- **WebM** uses the browser's MediaRecorder pipeline and is the widest fallback for browsers without MP4 encoding support.
- **GIF** covers the first 8 seconds and up to 160 frames.
- Speed-adjusted tool exports and screen recordings use MediaRecorder plus an in-place MP4 duration-header repair, so the container reports the real recording length.

## Render on device (REC)

The same guide is in the running app: open **#/companions**, or read <https://edit.freebuff.site/#/companions>. Download from GitHub:

- [REC source](https://github.com/RyftLabs/ReEdit/tree/main/companion)
- [RECC extension ZIP](https://github.com/RyftLabs/ReEdit/releases/download/v1.0.0/recc-v1.0.0.zip) ([release page](https://github.com/RyftLabs/ReEdit/releases/tag/v1.0.0))
- [Whole repository as a ZIP](https://github.com/RyftLabs/ReEdit/archive/refs/heads/main.zip)

The tab is limited by browser memory. For a long or heavy cut, ReEdit can hand the render to **REC (ReEdit Companion)** — a small Python program that runs on your own computer and encodes with ffmpeg. The in-tab export is unchanged; this is an extra option.

```bash
python3 companion/rec.py        # start it, then use the port and code it prints
```

Open **Export → Video → Render on device**, enter the port and the one-use pairing code, and press Render. REC composites the layers, positions, opacity, fades and audio mix with ffmpeg and writes MP4 (H.264 + AAC) into its output folder, reporting real progress from ffmpeg; Cancel stops it. It needs only Python 3 and ffmpeg.

- [companion/README.md](companion/README.md) — install, start, pair, Raspberry Pi 5 steps, limits, what data it touches, uninstall.
- [companion/PROTOCOL.md](companion/PROTOCOL.md) — every message, with examples.

**For an AI agent.** REC also runs a Model Context Protocol server: `python3 companion/mcp.py`. Connect Freebuff Desktop to it and the agent can read the open project, add text, arrows and 3D layers, set a 3D camera, and start or cancel a render on this machine. It is the same local program: the agent's requests go REC → your open tab, so the project never leaves the browser, and each agent change is one undo step. The tab must be open and paired, and `render` refuses a project with a 3D layer, like the panel does. The Freebuff Desktop config snippet is in [companion/README.md](companion/README.md#use-reedit-from-an-ai-agent-mcp).

A project that holds a 3D layer stays in the tab for now: REC says so plainly instead of dropping the layer, and you can still use the in-tab export.

**No Python? Use RECC.** [recc/](recc/) is the same idea as a Chrome/Edge extension (Manifest V3, load unpacked): a **Render with RECC** button next to Render on device. It renders in an offscreen document, so a background tab does not throttle the export, and it hands the MP4 to `chrome.downloads`. If REC is running on the machine, RECC says **Render with RECC (via REC)** and lets REC do the work. It has the same plan and no format of its own; it cannot draw 3D layers, and without REC it stops at 64 MB of media. Steps and limits: [recc/README.md](recc/README.md).

**An agent with no Python.** An MV3 extension cannot hold an MCP server, so [tools/mcp-bridge/bridge.mjs](tools/mcp-bridge/bridge.mjs) is the server: it finds the open tab over `127.0.0.1:6972`, and the tab hands each request to RECC. The agent gets the same ten tools, and RECC renders. See [tools/mcp-bridge/README.md](tools/mcp-bridge/README.md).

The RECC ZIP is a release asset, built by `node tools/release/recc_zip.mjs --check` and never committed. See [tools/release/README.md](tools/release/README.md).

REC binds to `127.0.0.1`, accepts only the ReEdit origin, and touches only local data: no telemetry, no cloud calls, no uploads. Titles, shapes, graphics, SVG marks and posters arrive as one PNG per clip, so ffmpeg does the compositing rather than per-frame canvas work.

## AI Director

The Director is optional. Open Settings → AI & keys, choose a provider, and add your own API key:

- OpenAI
- Anthropic
- Google Gemini
- Groq
- Mistral
- xAI
- DeepSeek
- OpenRouter
- Ollama / LM Studio (local)
- Any OpenAI-compatible endpoint

Keys can stay in memory for the session or be remembered in a browser-local vault. ReEdit sends requests directly to the provider endpoint you configure. Some providers block direct browser requests with CORS; a local OpenAI-compatible endpoint or OpenRouter usually works. The Director's suggestions are rendered locally as timeline clips — no generated media is fetched from a ReEdit service.

## Project structure

```
src/
  App.tsx                 Route shell
  router.ts               Hash router
  pages/                  Home and tools index
  components/             Shared site chrome
  editor/                 Editor UI, timeline, inspector, export, Director, Motion Lab
    director/             Provider adapters and request protocol
    settings/             Browser-local settings and key vault
    exportProject.ts      MP4/WebM/GIF project export pipeline
    projectArchive.ts     .ryf project archive import/export
  lib/                    Canvas rendering, audio, codecs, GIF, SVG, ZIP and crypto helpers
    mp4Export.ts          WebCodecs H.264/AAC/Opus MP4 encoder
    mp4Duration.ts        MediaRecorder MP4 duration repair
    videoCapture.ts       MediaRecorder and frame-accurate capture helpers
  tools/                  27 tool components and catalog
  styles/                 Global and feature styles
public/                   Static assets
```

The app is built with React 19, TypeScript, Vite, Canvas 2D, Web Audio, MediaRecorder, WebCodecs and `mp4-muxer`.

## Browser support and limitations

- **Recommended:** current Chrome or Edge for WebCodecs H.264 MP4 export and the broadest tool support.
- **WebM fallback:** available when MP4 encoding is unavailable.
- **Screen Recorder:** requires `getDisplayMedia` and a secure context; the browser owns the screen/window picker and microphone permission.
- **External players:** ReEdit writes standard MP4 files, but the audio codec depends on what the browser can actually encode. Chrome may produce Opus audio in MP4, which some hardware and desktop players reject. Test in your target player, or export WebM.
- **Local-first trade-offs:** large projects depend on available browser memory and storage. The `.ryf` archive is capped at 256 MB.
- **No cloud sync:** clearing browser storage removes the autosaved working project. Export a `.ryf` archive to keep a portable copy.

## Deployment

`npm run build` produces a fully static site in `dist/`. Deploy that directory to any static host; no server, environment variables or rewrite rules are required. All fonts and runtime code are bundled locally.

The site is currently published at <https://edit.freebuff.site>.

## Privacy

No analytics, telemetry, accounts or uploads are part of the app. AI requests are the only outbound network calls, and only when the user configures a provider and asks the Director or Motion Lab to use it. Your API key is sent only to the endpoint you selected.
