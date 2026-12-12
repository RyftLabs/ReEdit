#!/usr/bin/env node
/* Test the plan ReEdit sends to REC, without a browser.
 *
 *   node companion/tests/plan.test.mjs [out.json]
 *
 * Compiles src/editor/companion/plan.ts with the project's TypeScript, builds a
 * plan from a small fake project, then checks the result. With a path argument
 * it also writes { plan, media } to that file so a REC test client can render
 * exactly what the page would have sent.
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const here = new URL('.', import.meta.url).pathname
const root = join(here, '..', '..')
const outDir = mkdtempSync(join(tmpdir(), 'rec-plan-'))

execFileSync(
  'npx',
  [
    'tsc',
    'src/editor/companion/plan.ts',
    // The model types reach three.js and import.meta.env, so the test compile
    // needs the project's Vite type shim as well.
    'src/vite-env.d.ts',
    '--outDir',
    outDir,
    '--module',
    'es2022',
    '--target',
    'es2022',
    '--moduleResolution',
    'bundler',
    '--skipLibCheck',
    '--strict',
  ],
  { cwd: root, stdio: 'inherit' },
)

const findPlan = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      const found = findPlan(path)
      if (found) return found
    } else if (entry.name === 'plan.js') {
      return path
    }
  }
  return null
}

const planPath = findPlan(outDir)
if (!planPath) throw new Error('tsc did not emit plan.js')
const { buildRecPlan, REC_PROTOCOL } = await import(pathToFileURL(planPath).href)

const failures = []
const check = (ok, label, detail = '') => {
  if (ok) console.log(`  ok   ${label}`)
  else {
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`)
    failures.push(label)
  }
}

const neutral = { brightness: 0, contrast: 0, saturation: 0, warmth: 0, fade: 0, vignette: 0 }
const transform = { x: 0, y: 0, scale: 100, rotation: 0, cropTop: 0, cropRight: 0, cropBottom: 0, cropLeft: 0 }
const clipBase = {
  id: 'base',
  trackId: 'video',
  kind: 'media',
  name: 'clip',
  start: 0,
  duration: 2,
  in: 0.4,
  speed: 1,
  volume: 100,
  opacity: 100,
  look: 'none',
  lookIntensity: 100,
  adjustments: { ...neutral },
  transform: { ...transform },
  transition: { type: 'none', duration: 0.6 },
  fx: { in: 'none', out: 'none', loop: 'none', amount: 100, speed: 1 },
}

const videoAsset = {
  id: 'A1video',
  name: 'clip.mp4',
  kind: 'video',
  url: 'blob:fake-1',
  file: new File([new Uint8Array(1024)], 'clip.mp4', { type: 'video/mp4' }),
  duration: 3,
  width: 640,
  height: 360,
  thumbs: [],
}
const audioAsset = {
  id: 'A2audio',
  name: 'bed.mp3',
  kind: 'audio',
  url: 'blob:fake-2',
  file: new File([new Uint8Array(512)], 'bed.mp3', { type: 'audio/mpeg' }),
  duration: 2,
  width: 0,
  height: 0,
  thumbs: [],
}

const project = {
  version: 1,
  name: 'REC plan test',
  aspect: '16:9',
  fps: 30,
  bg: { kind: 'color', color: '#0b0b10' },
  tracks: [
    { id: 'text', name: 'Text', kind: 'text', muted: false, hidden: false },
    { id: 'overlay', name: 'Overlay', kind: 'video', muted: false, hidden: false },
    { id: 'video', name: 'Video 1', kind: 'video', muted: false, hidden: false },
    { id: 'audio', name: 'Audio', kind: 'audio', muted: false, hidden: false },
  ],
  clips: [
    {
      ...clipBase,
      id: 'clip-video',
      trackId: 'video',
      assetId: 'A1video',
      transition: { type: 'crossfade', duration: 0.6 },
      look: 'teal-amber',
    },
    {
      ...clipBase,
      id: 'clip-text',
      trackId: 'text',
      kind: 'text',
      assetId: undefined,
      start: 0.35,
      duration: 1.3,
      transform: { ...transform },
      text: {
        text: 'Made on device',
        fontFamily: 'sans',
        fontSize: 9,
        fontWeight: 700,
        color: '#fdfaf2',
        align: 'center',
        x: 0.5,
        y: 0.78,
        background: 'transparent',
        shadow: true,
        uppercase: false,
        letterSpacing: 0,
        lineHeight: 1.12,
        animation: 'typewriter',
        italic: false,
      },
    },
    {
      ...clipBase,
      id: 'clip-audio',
      trackId: 'audio',
      assetId: 'A2audio',
      volume: 80,
      start: 0,
      duration: 2,
    },
  ],
  updatedAt: Date.now(),
}

const assets = { A1video: videoAsset, A2audio: audioAsset }
const built = buildRecPlan(project, assets, { width: 640, height: 360, fps: 30, quality: 0.65 })

console.log(`\nplan for ${built.plan.width}x${built.plan.height} ${built.plan.fps}fps\n`)
check(REC_PROTOCOL === 1, 'protocol constant is 1')
check(built.blocked === null, 'the plan is not blocked', String(built.blocked))
check(built.plan.duration === 2, 'duration comes from the last clip end', String(built.plan.duration))
check(built.plan.layers.length === 2, 'two picture layers', String(built.plan.layers.length))
check(built.plan.layers[0].type === 'media' && built.plan.layers[0].assetId === 'A1video',
  'the video layer comes first (bottom)', JSON.stringify(built.plan.layers[0]))
check(built.plan.layers[1].type === 'sprite' && built.plan.layers[1].assetId.startsWith('sprite-'),
  'the title layer is a sprite', JSON.stringify(built.plan.layers[1]))
check(built.plan.layers[0].in === 0.4, 'the video keeps its source in-point')
check(built.plan.audio.clips.length === 2, 'both audible clips are mixed', JSON.stringify(built.plan.audio.clips))
check(
  built.plan.audio.clips.some((c) => c.assetId === 'A2audio' && c.volume === 80) &&
    built.plan.audio.clips.some((c) => c.assetId === 'A1video'),
  'the video keeps its own sound and the bed is added',
  JSON.stringify(built.plan.audio.clips),
)
check(
  built.plan.audio.clips.find((c) => c.assetId === 'A2audio').duration === 1.6,
  'audio past the end of the source is trimmed',
  JSON.stringify(built.plan.audio.clips),
)
check(built.media.length === 3, 'three files to send: video, audio and one sprite', String(built.media.length))
check(built.media.some((m) => m.role === 'sprite' && m.kind === 'image'), 'the sprite request is an image')
check(built.warnings.some((w) => w.includes('transitions render as hard cuts')), 'transitions warn', String(built.warnings))
check(built.warnings.some((w) => w.includes('looks')), 'looks warn', String(built.warnings))
check(built.warnings.some((w) => w.includes('title animations')), 'title animation warns', String(built.warnings))

const empty = buildRecPlan({ ...project, clips: [] }, {}, { width: 640, height: 360, fps: 30, quality: 0.65 })
check(empty.blocked !== null, 'an empty timeline is blocked with a message', String(empty.blocked))

// An arrow is a vector clip, so it arrives as one sprite.
const withArrow = buildRecPlan(
  {
    ...project,
    clips: [
      { ...clipBase, id: 'clip-video', trackId: 'video', assetId: 'A1video' },
      {
        ...clipBase,
        id: 'clip-arrow',
        trackId: 'overlay',
        kind: 'arrow',
        assetId: undefined,
        name: 'Arrow',
        start: 0.2,
        duration: 1.2,
        arrow: { x1: 0.3, y1: 0.4, x2: 0.6, y2: 0.55, color: '#c8ff4d', thickness: 0.5, headSize: 2.4, opacity: 100, rotation: 0 },
      },
    ],
  },
  assets,
  { width: 640, height: 360, fps: 30, quality: 0.65 },
)
check(withArrow.blocked === null, 'an arrow does not block the plan', String(withArrow.blocked))
check(
  withArrow.plan.layers.some((layer) => layer.type === 'sprite'),
  'the arrow is sent as a sprite',
  JSON.stringify(withArrow.plan.layers.map((l) => l.type)),
)
check(
  withArrow.warnings.some((w) => w.includes('arrows render as a still picture')),
  'the arrow still-picture warning is shown',
  String(withArrow.warnings),
)

// A 3D layer stays in the tab: no plan, a plain reason, nothing dropped.
const modelAsset = {
  id: 'A3model',
  name: 'robot.glb',
  kind: 'model',
  url: 'blob:fake-3',
  file: new File([new Uint8Array(256)], 'robot.glb', { type: 'model/gltf-binary' }),
  duration: 6,
  width: 0,
  height: 0,
  thumbs: [],
}
const withModel = buildRecPlan(
  {
    ...project,
    clips: [
      { ...clipBase, id: 'clip-video', trackId: 'video', assetId: 'A1video' },
      {
        ...clipBase,
        id: 'clip-model',
        trackId: 'overlay',
        kind: 'model',
        assetId: 'A3model',
        name: 'robot',
        start: 0.5,
        duration: 3,
      },
    ],
  },
  { ...assets, A3model: modelAsset },
  { width: 640, height: 360, fps: 30, quality: 0.65 },
)
check(withModel.blocked !== null, 'a 3D layer blocks the REC plan', String(withModel.blocked))
check(
  withModel.blocked.includes('stays in the tab') && withModel.blocked.includes('in-tab export'),
  'the 3D message says what to do instead',
  String(withModel.blocked),
)
check(withModel.media.length === 0, 'no model file is ever sent to REC', String(withModel.media.length))
check(withModel.plan.layers.length === 0, 'no layer is silently dropped from a half plan')

const out = process.argv[2]
if (out) {
  writeFileSync(out, JSON.stringify({ plan: built.plan, media: built.media }, null, 2))
  console.log(`\nwrote ${out}`)
}

console.log('')
if (failures.length) {
  console.log(`${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('plan checks passed')
