#!/usr/bin/env node
/* Test the agent operations (add_text, set_camera, render …) without a browser.
 *
 *   node companion/tests/agentops.test.mjs
 *
 * Compiles src/editor/companion/agentOps.ts with the project's TypeScript and
 * runs it against a fake host that records what it was asked to do. This covers
 * the checking and the answer shape that REC and an AI agent rely on. The real
 * host (src/editor/companion/agentBridge.ts), the store and the undo step run in
 * a browser, and the round trip through REC is covered by tests/mcp_roundtrip.py.
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const here = new URL('.', import.meta.url).pathname
const root = join(here, '..', '..')
const outDir = mkdtempSync(join(tmpdir(), 'rec-agent-'))

execFileSync(
  'npx',
  [
    'tsc',
    'src/editor/companion/agentOps.ts',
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

const findFile = (dir, name) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      const found = findFile(path, name)
      if (found) return found
    } else if (entry.name === name) {
      return path
    }
  }
  return null
}

const modulePath = findFile(outDir, 'agentOps.js')
if (!modulePath) throw new Error('tsc did not emit agentOps.js')
const { runAgentOp, describeLayers, AgentFailure } = await import(pathToFileURL(modulePath).href)

const failures = []
const check = (ok, label, detail = '') => {
  if (ok) console.log(`  ok   ${label}`)
  else {
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`)
    failures.push(label)
  }
}

const summary = { name: 'Agent test cut', aspect: '16:9', fps: 30, duration: 4, layerCount: 2 }
const layer = (id, type, extra = {}) => ({
  id,
  type,
  track: type === 'model' ? 'Video 1' : 'Text',
  start: 0.5,
  duration: 2,
  name: `${type} layer`,
  ...extra,
})

const calls = []
let nextRender = { id: 'r1', state: 'done', path: '/tmp/x.mp4', bytes: 10, seconds: 1 }
const host = {
  status: () => ({ title: 'Agent test cut · ReEdit', project: 'Agent test cut', summary }),
  layers: () => [layer('a', 'media'), layer('b', 'text')],
  addText: async (args) => {
    calls.push(['addText', args])
    return { changed: 'Text layer added.', layer: layer('t1', 'text'), undo: 'One undo step.' }
  },
  addArrow: async (args) => {
    calls.push(['addArrow', args])
    return { changed: 'Arrow added.', layer: layer('ar1', 'arrow'), undo: 'One undo step.' }
  },
  addModel: async (file, args) => {
    calls.push(['addModel', { name: file.name, size: file.size }, args])
    return { changed: '3D layer added.', layer: layer('m1', 'model'), undo: 'One undo step.' }
  },
  setCamera: async (args) => {
    calls.push(['setCamera', args])
    return { changed: 'Camera moved.', layer: layer('m1', 'model'), undo: 'One undo step.' }
  },
  setTurntable: async (args) => {
    calls.push(['setTurntable', args])
    return { changed: 'Turntable on.', layer: layer('m1', 'model'), undo: 'One undo step.' }
  },
  startRender: async (args) => {
    calls.push(['startRender', args])
    return nextRender
  },
  renderState: () => nextRender,
  cancelRender: () => ({ ...nextRender, state: 'cancelled' }),
}

const fails = async (op, args, code, file) => {
  try {
    await runAgentOp(op, args, host, file)
    return `no error for ${op}`
  } catch (error) {
    if (!(error instanceof AgentFailure)) return `wrong error type for ${op}: ${error}`
    return error.code === code ? '' : `expected ${code}, got ${error.code}`
  }
}

console.log('\nagent operations\n')

const status = await runAgentOp('status', {}, host)
check(status.tab.title === 'Agent test cut · ReEdit', 'status returns the page title', JSON.stringify(status))
check(status.tab.layerCount === 2, 'status returns the project facts')

const project = await runAgentOp('project', {}, host)
check(project.layers.length === 2 && project.project.name === 'Agent test cut', 'project returns the layers')

await runAgentOp('addtext', { text: 'Hello' }, host)
const textCall = calls.find((c) => c[0] === 'addText')
check(textCall[1].start === 0 && textCall[1].duration === 4, 'addtext has honest defaults', JSON.stringify(textCall[1]))
check(textCall[1].x === 0.5 && textCall[1].y === 0.5, 'text sits in the middle by default')
check(textCall[1].text === 'Hello', 'the text is passed through')

await runAgentOp('addtext', { text: 'Under', start: -5, duration: 9999, x: 4, y: '0.25' }, host)
const clamped = calls.filter((c) => c[0] === 'addText').at(-1)[1]
check(clamped.start === 0, 'a negative start is clamped to 0', String(clamped.start))
check(clamped.duration === 600, 'a silly duration is clamped', String(clamped.duration))
check(clamped.x === 1 && clamped.y === 0.25, 'positions are clamped and numbers as text are read', JSON.stringify(clamped))

check((await fails('addtext', { text: '   ' }, 'bad_args')) === '', 'empty text is refused')
check((await fails('addtext', { text: 'ok', start: 'soon' }, 'bad_args')) === '', 'a word where a number belongs is refused')

await runAgentOp('addarrow', {}, host)
const arrow = calls.find((c) => c[0] === 'addArrow')[1]
check(arrow.fromX === 0.3 && arrow.toX === 0.62, 'addarrow has honest defaults', JSON.stringify(arrow))
check(arrow.duration === 4, 'an arrow is four seconds by default')

check((await fails('add3d', { name: 'cube.obj' }, 'no_file')) === '', 'add3d without a file says so')
await runAgentOp('add3d', { name: 'cube.obj', duration: 3 }, host, { name: 'cube.obj', size: 120, blob: new Blob(['x']) })
const modelCall = calls.find((c) => c[0] === 'addModel')
check(modelCall[1].size === 120 && modelCall[2].duration === 3, 'add3d passes the file and the timing', JSON.stringify(modelCall))

check((await fails('setcamera', { layerId: 'm1' }, 'bad_args')) === '', 'set_camera without a pose is refused')
check((await fails('setcamera', { layerId: 'm1', start: {} }, 'bad_args')) === '', 'an empty pose is refused')
check((await fails('setcamera', { layerId: 'm1', end: { azimuth: 10 }, easing: 'spin' }, 'bad_args')) === '',
  'an unknown easing is refused')

await runAgentOp('setcamera', { layerId: 'm1', start: { azimuth: 500, elevation: -200, distance: 9 } }, host)
const camera = calls.find((c) => c[0] === 'setCamera')[1]
check(camera.start.azimuth === 180 && camera.start.elevation === -85, 'poses are clamped to the real range', JSON.stringify(camera.start))
check(camera.start.distance === 3, 'distance is clamped')

check((await fails('setturntable', { layerId: 'm1', on: 'yes' }, 'bad_args')) === '', 'set_turntable needs a real boolean')
await runAgentOp('setturntable', { layerId: 'm1', on: true, degreesPerSecond: 45 }, host)
const turntable = calls.find((c) => c[0] === 'setTurntable')[1]
check(turntable.on === true && turntable.degreesPerSecond === 45, 'set_turntable passes the speed')

const rendered = await runAgentOp('render', { width: 321, height: 181, fps: 30, quality: 2 }, host)
const renderCall = calls.find((c) => c[0] === 'startRender')[1]
check(renderCall.width === 322 && renderCall.height === 182, 'frame sizes are made even', JSON.stringify(renderCall))
check(renderCall.quality === 1, 'quality is clamped to 1')
check(renderCall.wait === true, 'render waits by default')
check(rendered.render.state === 'done' && rendered.render.path === '/tmp/x.mp4', 'render returns the state', JSON.stringify(rendered))

await runAgentOp('render', { wait: false }, host)
check(calls.filter((c) => c[0] === 'startRender').at(-1)[1].wait === false, 'wait false is passed on')

const state = await runAgentOp('render.state', {}, host)
check(state.render.path === '/tmp/x.mp4', 'render.state returns the last render')
const cancelled = await runAgentOp('render.cancel', {}, host)
check(cancelled.render.state === 'cancelled', 'render.cancel reaches the host')

check((await fails('nope', {}, 'unknown_op')) === '', 'an unknown operation is refused')

console.log('\nlayer list\n')
const layers = describeLayers({
  tracks: [
    { id: 'text', name: 'Text' },
    { id: 'video', name: 'Video 1' },
  ],
  clips: [
    { id: 'b', kind: 'text', trackId: 'text', name: 'Title', start: 2, duration: 1 },
    { id: 'a', kind: 'media', trackId: 'video', name: 'clip.mp4', start: 0, duration: 3 },
  ],
})
check(layers.length === 2, 'both clips are described')
check(layers[0].id === 'a', 'layers are sorted by start time', JSON.stringify(layers.map((l) => l.id)))
check(layers[0].track === 'Video 1', 'the track id becomes the track name', layers[0].track)
check(layers[1].type === 'text' && layers[1].duration === 1, 'type and duration are copied')

console.log('')
if (failures.length) {
  console.log(`${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('agent operation checks passed')
