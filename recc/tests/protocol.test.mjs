#!/usr/bin/env node
/* Test RECC's message handling without a browser.
 *
 *   node recc/tests/protocol.test.mjs
 *
 * Loads recc/lib/protocol.js the way the extension does (a plain script that
 * sets globalThis.RECC) and runs the checks the page, the service worker and
 * the offscreen document rely on: the channel guard, the job checks, the request
 * router and the piece-by-piece media transfer.
 */

import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../lib/protocol.js', import.meta.url), 'utf8')
const sandbox = {}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox)
const api = sandbox.RECC

const failures = []
const check = (ok, label, detail = '') => {
  if (ok) console.log(`  ok   ${label}`)
  else {
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`)
    failures.push(label)
  }
}

const b64 = (text) => Buffer.from(text).toString('base64')

const plan = (over = {}) => ({
  width: 320,
  height: 180,
  fps: 24,
  duration: 1,
  background: '#0b0b10',
  quality: 0.6,
  layers: [
    {
      id: 'bg',
      type: 'media',
      kind: 'video',
      assetId: 'a-video',
      start: 0,
      duration: 1,
      in: 0,
      speed: 1,
      opacity: 100,
      fadeIn: 0,
      fadeOut: 0,
      transform: { x: 0, y: 0, scale: 100, rotation: 0, cropTop: 0, cropRight: 0, cropBottom: 0, cropLeft: 0 },
      sourceWidth: 320,
      sourceHeight: 180,
    },
    {
      id: 'caption',
      type: 'sprite',
      assetId: 'a-sprite',
      start: 0.2,
      duration: 0.6,
      opacity: 100,
      fadeIn: 0.1,
      fadeOut: 0.1,
      transform: { x: 0, y: 0, scale: 100, rotation: 0, cropTop: 0, cropRight: 0, cropBottom: 0, cropLeft: 0 },
      sourceWidth: 320,
      sourceHeight: 180,
    },
  ],
  audio: { sampleRate: 48000, clips: [{ assetId: 'a-video', start: 0, in: 0, duration: 1, speed: 1, volume: 70, fadeIn: 0, fadeOut: 0 }] },
  ...over,
})

const job = (over = {}) => ({
  plan: plan(),
  output: 'my-cut',
  media: [
    { assetId: 'a-video', kind: 'video', role: 'media', mime: 'video/mp4', name: 'clip.mp4', base64: b64('video-bytes') },
    { assetId: 'a-sprite', kind: 'image', role: 'sprite', mime: 'image/png', name: 'caption.png', base64: b64('png-bytes') },
  ],
  ...over,
})

console.log('\nchannel and names\n')

check(api.VERSION === '1.0.0', 'the extension version is exposed', api.VERSION)
check(api.isMessage(api.make('hello')), 'a made message is a RECC message')
check(api.isMessage({ channel: api.CHANNEL, v: 1, type: 'status' }), 'the channel and version are checked')
check(!api.isMessage(null) && !api.isMessage('hello') && !api.isMessage({}), 'anything else is ignored')
check(!api.isMessage({ channel: 'other', v: 1, type: 'hello' }), 'another channel is ignored')
check(!api.isMessage({ channel: api.CHANNEL, v: 2, type: 'hello' }), 'another version is ignored')

check(api.outputName('my cut') === 'my cut.mp4', 'the file gets an .mp4 name', api.outputName('my cut'))
check(api.outputName('../../etc/passwd') === 'etc-passwd.mp4', 'path separators cannot leave the download folder', api.outputName('../../etc/passwd'))
check(!api.outputName('..\\..\\secret.mp4').includes('/') && !api.outputName('a/b.mp4').includes('/'), 'no output name keeps a slash', api.outputName('a/b.mp4'))
check(api.outputName('') === 'reedit-cut.mp4', 'an empty name gets a plain default')
check(api.outputName('a<b>c:d.mp4') === 'abcd.mp4', 'characters a file name cannot hold are dropped', api.outputName('a<b>c:d.mp4'))
check(api.outputName('.hidden') === 'hidden.mp4', 'a leading dot is dropped')

check(api.bitrateFor(1920, 1080, 30, 0.65) === Math.round(1920 * 1080 * 30 * (0.1 + 0.65 * 0.08)), 'the bitrate follows the same rule as the in-tab export')
check(api.bitrateFor(16, 16, 1, 0) === 1500000, 'the bitrate never drops below 1.5 Mbps')
check(api.bitrateFor(1920, 1080, 30, 4) === api.bitrateFor(1920, 1080, 30, 1), 'quality is clamped to 1')

console.log('\njob checks\n')

const good = api.validateJob(job())
check(good.ok === true, 'a normal job passes', JSON.stringify(good).slice(0, 160))
check(good.job.width === 320 && good.job.height === 180 && good.job.fps === 24, 'the size and rate are read')
check(good.job.frames === 24, 'the frame count comes from duration times fps', String(good.job.frames))
check(good.job.output === 'my-cut.mp4', 'the output name is cleaned')
check(good.job.media.length === 2 && good.job.media[0].assetId === 'a-video', 'the media is parsed')
check(good.job.bytes > 0, 'the media size is counted', String(good.job.bytes))

const bad = (over, code) => {
  const result = api.validateJob(job(over))
  return !result.ok && result.code === code ? '' : `expected ${code}, got ${result.ok ? 'ok' : result.code}`
}

check(bad({ plan: null }, 'bad_job') === '', 'a job without a plan is refused')
check(bad({ plan: plan({ width: 321 }) }, 'bad_size') === '', 'an odd frame width is refused')
check(bad({ plan: plan({ width: 8000, height: 4000 }) }, 'bad_size') === '', 'a frame wider than 4096 is refused')
check(bad({ plan: plan({ width: 4000, height: 2160 }) }, 'too_big') === '', 'a frame above 4K is refused')
check(bad({ plan: plan({ fps: 0 }) }, 'bad_fps') === '', 'a frame rate of zero is refused')
check(bad({ plan: plan({ duration: 0 }) }, 'bad_duration') === '', 'an empty timeline is refused')
check(bad({ plan: plan({ duration: 0.01, fps: 1 }) }, 'bad_duration') === '', 'a timeline under one frame is refused')
check(bad({ plan: plan({ duration: 20000, fps: 60 }) }, 'too_long') === '', 'more than 200,000 frames is refused')
check(bad({ plan: plan({ layers: null }) }, 'bad_plan') === '', 'a plan without a layer list is refused')
check(
  bad({ plan: plan({ layers: Array.from({ length: 41 }, () => plan().layers[0]) }) }, 'too_many_layers') === '',
  'more than 40 layers is refused',
)
check(
  bad({ plan: plan({ layers: [{ ...plan().layers[0], type: 'model' }] }) }, 'model_layer') === '',
  'a 3D layer is refused with a plain reason',
)
const model = api.validateJob(job({ plan: plan({ layers: [{ ...plan().layers[0], type: 'model' }] }) }))
check(model.message.includes('stays in the tab') && model.message.includes('WebGL'), 'the 3D message says why', model.message)
check(
  bad({ plan: plan({ layers: [{ ...plan().layers[0], type: 'graphic' }] }) }, 'bad_plan') === '',
  'an unknown layer type is refused',
)
check(bad({ media: [] }, 'missing_media') === '', 'missing media is refused')
check(
  bad({ media: [job().media[0]] }, 'missing_media') === '',
  'the sound file is checked as well',
)
check(bad({ media: [{ assetId: 'a-video', kind: 'video', base64: '' }] }, 'bad_media') === '', 'an empty file is refused')

const huge = b64('x').repeat(1) + 'A'.repeat(Math.ceil((api.MAX_MEDIA_BYTES * 4) / 3) + 16)
const tooMuch = api.validateJob(
  job({
    media: [
      { assetId: 'a-video', kind: 'video', role: 'media', mime: 'video/mp4', name: 'clip.mp4', base64: huge },
      { assetId: 'a-sprite', kind: 'image', role: 'sprite', mime: 'image/png', name: 'caption.png', base64: b64('x') },
    ],
  }),
)
check(!tooMuch.ok && tooMuch.code === 'media_too_big', 'media above 64 MB is refused, not attempted', JSON.stringify(tooMuch).slice(0, 120))
check(tooMuch.message.includes('64 MB') && tooMuch.message.includes('REC'), 'the refusal points at REC', tooMuch.message)

check(api.memoryHint(job()) > 0, 'the memory hint is a number for the options page', String(api.memoryHint(job())))

console.log('\nrequest router\n')

const makeHost = (over = {}) => {
  const calls = []
  return {
    calls,
    busy: () => false,
    status: () => ({ busy: false }),
    start: (checked) => {
      calls.push(checked)
    },
    cancel: () => false,
    ...over,
  }
}

const hello = await api.handleRequest(api.make('hello'), makeHost())
check(hello.type === 'ready' && hello.version === api.VERSION, 'hello answers ready', JSON.stringify(hello))
check(await api.handleRequest({ channel: 'other', v: 1, type: 'hello' }, makeHost()) === null, 'a foreign channel gets no answer')

const status = await api.handleRequest(api.make('status', { id: 'q1' }), makeHost())
check(status.type === 'reply' && status.ok && status.result.version === api.VERSION, 'status answers with the version')
check(status.id === 'q1', 'the answer carries the request id')

const host = makeHost()
const accepted = await api.handleRequest(api.make('render', { id: 'r1', job: job() }), host)
check(accepted.ok === true && accepted.result.accepted === true, 'a good job is accepted', JSON.stringify(accepted))
check(accepted.result.frames === 24, 'the answer says how many frames')
check(host.calls.length === 1 && host.calls[0].output === 'my-cut.mp4', 'the host was given the checked job')

const rejected = await api.handleRequest(api.make('render', { id: 'r2', job: job({ plan: plan({ fps: 0 }) }) }), makeHost())
check(rejected.ok === false && rejected.code === 'bad_fps', 'a bad job is refused before any work', JSON.stringify(rejected))

const busyHost = makeHost({ busy: () => true })
const busy = await api.handleRequest(api.make('render', { id: 'r3', job: job() }), busyHost)
check(busy.ok === false && busy.code === 'busy', 'a second job while busy is refused', JSON.stringify(busy))
check(busyHost.calls.length === 0, 'the busy host was not asked to start anything')

const failed = await api.handleRequest(
  api.make('render', { id: 'r4', job: job() }),
  makeHost({
    start: () => {
      throw new Error('the encoder said no')
    },
  }),
)
check(failed.ok === false && failed.code === 'render_failed' && failed.message.includes('encoder said no'), 'a failed start is reported', JSON.stringify(failed))

const noCancel = await api.handleRequest(api.make('cancel', { id: 'c1' }), makeHost())
check(noCancel.ok === false && noCancel.code === 'no_job', 'cancel with nothing running is refused')
const cancelled = await api.handleRequest(api.make('cancel', { id: 'c2' }), makeHost({ cancel: () => true }))
check(cancelled.ok === true && cancelled.result.cancelled === true, 'cancel reaches the host')

const unknown = await api.handleRequest(api.make('nonsense', { id: 'n1' }), makeHost())
check(unknown.ok === false && unknown.code === 'unknown_message', 'an unknown message is refused')

console.log('\nmedia transfer\n')

const transfer = api.planTransfer(api.make('render', { id: 't1', job: job() }))
check(transfer.head.type === 'render.begin' && transfer.head.id === 't1', 'the head names the job')
check(transfer.head.job.media.length === 2, 'the head lists the files')
check(transfer.head.job.media[0].chunks === 1, 'a small file is one piece')
check(transfer.head.job.media[0].base64 === undefined, 'the head carries no file bytes')
check(transfer.pieces.length === 2 && transfer.end.type === 'render.end', 'the pieces and the end follow')

const assembler = api.createAssembler()
assembler.begin('t1', transfer.head.job)
for (const piece of [...transfer.pieces].reverse()) assembler.chunk('t1', piece.assetId, piece.index, piece.data)
const rebuilt = assembler.end('t1')
check(!rebuilt.error && rebuilt.job.media.length === 2, 'the job comes back out of the pieces', JSON.stringify(rebuilt).slice(0, 120))
check(
  Buffer.from(rebuilt.job.media[0].base64, 'base64').toString() === 'video-bytes',
  'the bytes survive the round trip',
)
check(rebuilt.job.media[1].base64 === b64('png-bytes'), 'the second file survives too')

const cut = api.planTransfer(
  api.make('render', {
    id: 't2',
    job: job({
      media: [{ assetId: 'a-video', kind: 'video', role: 'media', mime: 'video/mp4', name: 'clip.mp4', base64: 'A'.repeat(7 * 1024 * 1024) }],
      plan: plan({ layers: [plan().layers[0]], audio: { sampleRate: 48000, clips: [] } }),
    }),
  }),
)
check(cut.pieces.length === 3, 'a 7 MB file is cut into three messages', String(cut.pieces.length))
check(cut.pieces.every((piece) => piece.data.length <= api.CHUNK_CHARS), 'no piece is larger than the chunk size')

const partial = api.createAssembler()
partial.begin('t2', cut.head.job)
partial.chunk('t2', 'a-video', 0, cut.pieces[0].data)
const missing = partial.end('t2')
check(missing.error === 'media_incomplete', 'a missing piece is refused with a plain reason', JSON.stringify(missing))

const stray = api.createAssembler().end('nope')
check(stray.error === 'unknown_job', 'the end of an unknown job is refused')

console.log('')
if (failures.length) {
  console.log(`${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('RECC protocol checks passed')
