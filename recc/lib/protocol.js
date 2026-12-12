/* RECC — the message protocol between a ReEdit page and the extension.
 *
 * One file, loaded three ways: as a content script (classic script), by the
 * service worker (importScripts) and by the offscreen page (<script src>). It
 * is also loaded by companion/tests in Node, so the checking has one home.
 *
 * The plan RECC renders is the same plan REC renders (companion/PROTOCOL.md).
 * There is no second format.
 */

;(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module && module.exports) module.exports = api
  root.RECC = api
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict'

  const VERSION = '1.0.0'
  const CHANNEL = 'recc/v1'

  /** Same ceiling as REC (companion/compositor.py). */
  const MAX_PIXELS = 8294400
  const MAX_FRAMES = 200000
  const MAX_LAYERS = 40
  /**
   * Media travels through extension messaging as base64, so a job without REC
   * holds a little more than this in memory. Above it, RECC says so instead of
   * running the machine out of memory.
   */
  const MAX_MEDIA_BYTES = 64 * 1024 * 1024
  /** One message to the worker. Chrome caps a message at 64 MB. */
  const CHUNK_CHARS = 3 * 1024 * 1024

  function make(type, fields) {
    return Object.assign({ channel: CHANNEL, v: 1, type: type }, fields || {})
  }

  function isMessage(data) {
    return !!data && typeof data === 'object' && data.channel === CHANNEL && data.v === 1 && typeof data.type === 'string'
  }

  function reply(id, result) {
    return make('reply', { id: String(id || ''), ok: true, result: result || {} })
  }

  function replyError(id, code, message) {
    return make('reply', { id: String(id || ''), ok: false, code: String(code || 'error'), message: String(message || 'RECC could not do that.') })
  }

  function event(id, kind, fields) {
    return make('event', Object.assign({ id: String(id || ''), kind: kind }, fields || {}))
  }

  const fail = (code, message) => ({ ok: false, code: code, message: message })

  const finite = (value) => typeof value === 'number' && Number.isFinite(value)

  /** Keep a download name to one plain file name. */
  function outputName(name) {
    let clean = String(name == null ? '' : name).replace(/[\\/]+/g, '-').replace(/[\u0000-\u001f<>:"|?*]+/g, '').trim()
    clean = clean.replace(/^[.\-\s]+/, '').slice(0, 90)
    if (!clean) clean = 'reedit-cut'
    if (!/\.mp4$/i.test(clean)) clean += '.mp4'
    return clean
  }

  /** The same bitrate rule the in-tab export uses (src/lib/videoCapture.ts). */
  function bitrateFor(width, height, fps, quality) {
    const q = finite(quality) ? Math.min(1, Math.max(0, quality)) : 0.65
    const pixels = width * height * fps
    return Math.round(Math.max(1500000, pixels * (0.1 + q * 0.08)))
  }

  /** A rough memory figure, for the size warning in the options page. */
  function memoryHint(job) {
    const plan = job && job.plan ? job.plan : {}
    const width = finite(plan.width) ? plan.width : 0
    const height = finite(plan.height) ? plan.height : 0
    const media = job && Array.isArray(job.media) ? job.media.reduce((sum, item) => sum + (item && item.base64 ? Math.floor(item.base64.length * 0.75) : 0), 0) : 0
    // One frame buffer for the canvas, one for the encoder, one decoded source,
    // plus the media itself and slack for the muxer.
    return Math.round(((width * height * 4 * 3) / 1048576 + (media * 2) / 1048576) * 1.5)
  }

  /**
   * Check one job from the page. Returns {ok:true, job} with the media parsed,
   * or {ok:false, code, message} with a plain reason.
   */
  function validateJob(job) {
    if (!job || typeof job !== 'object') return fail('bad_job', 'RECC did not get a render job.')
    const plan = job.plan
    if (!plan || typeof plan !== 'object') return fail('bad_job', 'That job has no plan.')

    const width = Math.round(plan.width)
    const height = Math.round(plan.height)
    const fps = Math.round(plan.fps)
    const duration = plan.duration

    if (!finite(width) || !finite(height) || width < 16 || height < 16 || width > 4096 || height > 4096) {
      return fail('bad_size', 'The frame size must be between 16 and 4096 pixels on each side.')
    }
    if (width % 2 || height % 2) return fail('bad_size', 'The frame size must be an even number of pixels.')
    if (width * height > MAX_PIXELS) return fail('too_big', 'That frame size is bigger than 4K. Choose a smaller one.')
    if (!finite(fps) || fps < 1 || fps > 120) return fail('bad_fps', 'The frame rate must be between 1 and 120 fps.')
    if (!finite(duration) || duration <= 0) return fail('bad_duration', 'The timeline is empty.')
    const frames = Math.round(duration * fps)
    if (frames < 1) return fail('bad_duration', 'The timeline is shorter than one frame.')
    if (frames > MAX_FRAMES) return fail('too_long', 'That is more than 200,000 frames. Split the cut.')

    const layers = Array.isArray(plan.layers) ? plan.layers : null
    if (!layers) return fail('bad_plan', 'The plan has no layers list.')
    if (layers.length > MAX_LAYERS) return fail('too_many_layers', 'RECC draws ' + MAX_LAYERS + ' layers at most.')
    for (const layer of layers) {
      if (!layer || typeof layer !== 'object') return fail('bad_plan', 'A layer in the plan is not an object.')
      if (layer.type === 'model') {
        return fail('model_layer', 'A 3D layer stays in the tab: RECC cannot draw WebGL in an offscreen document.')
      }
      if (layer.type !== 'media' && layer.type !== 'sprite') {
        return fail('bad_plan', 'RECC does not know the layer type ' + JSON.stringify(String(layer.type)) + '.')
      }
    }

    const media = Array.isArray(job.media) ? job.media : []
    const parsed = new Map()
    let bytes = 0
    for (const item of media) {
      if (!item || typeof item !== 'object') return fail('bad_media', 'One media entry is not an object.')
      const assetId = String(item.assetId || '')
      const base64 = typeof item.base64 === 'string' ? item.base64 : ''
      if (!assetId) return fail('bad_media', 'A media entry has no asset id.')
      if (!base64) return fail('bad_media', 'The file for ' + assetId + ' did not arrive.')
      const size = Math.floor((base64.length * 3) / 4)
      bytes += size
      parsed.set(assetId, {
        assetId: assetId,
        kind: String(item.kind || ''),
        role: String(item.role || 'media'),
        mime: String(item.mime || ''),
        name: String(item.name || assetId),
        base64: base64,
        bytes: size,
      })
    }

    if (bytes > MAX_MEDIA_BYTES) {
      return fail(
        'media_too_big',
        'This job has ' +
          Math.round(bytes / 1048576) +
          ' MB of media. RECC without REC holds it in memory and stops at ' +
          Math.round(MAX_MEDIA_BYTES / 1048576) +
          ' MB. Use REC (it streams from disk) or the in-tab export.',
      )
    }

    for (const layer of layers) {
      const assetId = layer.assetId
      if (!assetId) return fail('bad_plan', 'A layer in the plan has no asset.')
      if (!parsed.has(String(assetId))) {
        return fail('missing_media', 'The file for ' + String(assetId) + ' is missing from the job.')
      }
    }
    const audioClips = plan.audio && Array.isArray(plan.audio.clips) ? plan.audio.clips : []
    for (const clip of audioClips) {
      const assetId = clip && clip.assetId ? String(clip.assetId) : ''
      if (!assetId) return fail('bad_plan', 'An audio clip has no asset.')
      if (!parsed.has(assetId)) return fail('missing_media', 'The sound file for ' + assetId + ' is missing from the job.')
    }

    return {
      ok: true,
      job: {
        width: width,
        height: height,
        fps: fps,
        duration: duration,
        frames: frames,
        bitrate: bitrateFor(width, height, fps, plan.quality),
        output: outputName(job.output),
        plan: plan,
        media: Array.from(parsed.values()),
        bytes: bytes,
      },
    }
  }

  /** Cut one long base64 string into message-sized pieces. */
  function splitBase64(text, size) {
    const step = size || CHUNK_CHARS
    const out = []
    for (let at = 0; at < text.length; at += step) out.push(text.slice(at, at + step))
    return out.length ? out : ['']
  }

  /**
   * Turn one render request into the messages the content script sends: a small
   * head (plan + media names and sizes), then the file bytes in pieces, then an
   * end marker. Chrome refuses a single message above 64 MB, and a video can be
   * larger than that.
   */
  function planTransfer(message) {
    const id = String(message.id || '')
    const job = message.job || {}
    const media = Array.isArray(job.media) ? job.media : []
    const head = []
    const pieces = []
    for (const item of media) {
      const base64 = typeof item.base64 === 'string' ? item.base64 : ''
      const parts = splitBase64(base64)
      head.push({
        assetId: String(item.assetId || ''),
        kind: String(item.kind || ''),
        role: String(item.role || 'media'),
        mime: String(item.mime || ''),
        name: String(item.name || ''),
        size: base64.length,
        chunks: parts.length,
      })
      parts.forEach((data, index) => {
        pieces.push({ type: 'render.chunk', id: id, assetId: String(item.assetId || ''), index: index, data: data })
      })
    }
    return {
      head: {
        type: 'render.begin',
        id: id,
        job: { plan: job.plan, output: job.output, media: head },
      },
      pieces: pieces,
      end: { type: 'render.end', id: id },
    }
  }

  /** Put the pieces from planTransfer back together, in any order. */
  function createAssembler() {
    const jobs = new Map()
    return {
      begin: function (id, job) {
        const media = Array.isArray(job && job.media) ? job.media : []
        const expected = new Map()
        for (const item of media) expected.set(item.assetId, item.chunks)
        jobs.set(id, { meta: job, expected: expected, parts: new Map(), seen: new Map() })
      },
      chunk: function (id, assetId, index, data) {
        const entry = jobs.get(id)
        if (!entry) return false
        let parts = entry.parts.get(assetId)
        if (!parts) {
          parts = new Map()
          entry.parts.set(assetId, parts)
        }
        parts.set(index, String(data || ''))
        entry.seen.set(assetId, (entry.seen.get(assetId) || 0) + 1)
        return true
      },
      /** The whole job, or {error, message} when a piece never arrived. */
      end: function (id) {
        const entry = jobs.get(id)
        jobs.delete(id)
        if (!entry) return { error: 'unknown_job', message: 'RECC got the end of a job it never started.' }
        const media = []
        for (const item of entry.meta.media || []) {
          const parts = entry.parts.get(item.assetId) || new Map()
          if (parts.size !== item.chunks) {
            return {
              error: 'media_incomplete',
              message: 'The file for ' + item.assetId + ' arrived with ' + parts.size + ' of ' + item.chunks + ' pieces.',
            }
          }
          let base64 = ''
          for (let i = 0; i < item.chunks; i++) base64 += parts.get(i) || ''
          media.push({
            assetId: item.assetId,
            kind: item.kind,
            role: item.role,
            mime: item.mime,
            name: item.name,
            base64: base64,
          })
        }
        return {
          id: id,
          job: { plan: entry.meta.plan, output: entry.meta.output, media: media },
        }
      },
      drop: function (id) {
        jobs.delete(id)
      },
      size: function () {
        return jobs.size
      },
    }
  }

  /**
   * Answer one request from the page.
   *
   * host: {
   *   status()  -> { busy, version, ... }
   *   busy()    -> bool
   *   start(job) -> Promise (progress is reported through the page's emitter)
   *   cancel()  -> bool
   * }
   */
  async function handleRequest(message, host) {
    if (!isMessage(message)) return null
    const id = String(message.id || '')

    if (message.type === 'hello') {
      return make('ready', { version: VERSION, canRender: true })
    }
    if (message.type === 'status') {
      return reply(id, Object.assign({ version: VERSION }, host.status ? host.status() : {}))
    }
    if (message.type === 'render') {
      if (host.busy && host.busy()) {
        return replyError(id, 'busy', 'RECC is already rendering. Wait for that file, or cancel it first.')
      }
      const checked = validateJob(message.job)
      if (!checked.ok) return replyError(id, checked.code, checked.message)
      try {
        await host.start(checked.job)
      } catch (error) {
        return replyError(id, 'render_failed', error && error.message ? error.message : String(error))
      }
      return reply(id, {
        accepted: true,
        frames: checked.job.frames,
        mediaBytes: checked.job.bytes,
        output: checked.job.output,
      })
    }
    if (message.type === 'cancel') {
      const cancelled = host.cancel ? host.cancel() : false
      if (!cancelled) return replyError(id, 'no_job', 'Nothing is rendering, so there is nothing to cancel.')
      return reply(id, { cancelled: true })
    }
    return replyError(id, 'unknown_message', 'RECC does not know the message type ' + JSON.stringify(String(message.type)) + '.')
  }

  return {
    VERSION: VERSION,
    CHANNEL: CHANNEL,
    MAX_PIXELS: MAX_PIXELS,
    MAX_FRAMES: MAX_FRAMES,
    MAX_MEDIA_BYTES: MAX_MEDIA_BYTES,
    CHUNK_CHARS: CHUNK_CHARS,
    make: make,
    isMessage: isMessage,
    reply: reply,
    replyError: replyError,
    event: event,
    outputName: outputName,
    bitrateFor: bitrateFor,
    memoryHint: memoryHint,
    validateJob: validateJob,
    planTransfer: planTransfer,
    createAssembler: createAssembler,
    splitBase64: splitBase64,
    handleRequest: handleRequest,
  }
})
