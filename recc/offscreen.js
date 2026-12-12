/* RECC offscreen document: the renderer.
 *
 * This is where the work happens, so a background tab is not throttled and the
 * render keeps going when the user switches tabs. It draws the frames described
 * by the same plan REC uses (companion/PROTOCOL.md), encodes H.264 + AAC with
 * WebCodecs, writes a regular MP4 with mp4-muxer, and hands the file to
 * chrome.downloads.
 *
 * Nothing here is a second export format: the plan, the sprites and the audio
 * clips are exactly what the page already builds for REC.
 */

import { ArrayBufferTarget, Muxer } from './vendor/mp4-muxer.mjs'

const api = globalThis.RECC
const port = chrome.runtime.connect({ name: 'recc-offscreen' })

const AVC_CODECS = ['avc1.640033', 'avc1.640028', 'avc1.4d401f', 'avc1.42001f']
const SAMPLE_RATE = 48000

let job = null // { id, session, cancelled, startedAt }

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function emit(id, session, kind, fields) {
  port.postMessage({ type: 'recc.event', session: session, message: api.event(id, kind, fields) })
}

/* ------------------------------------------------------------ host (tested) */

function hostFor(id, session) {
  return {
    status: () => ({ busy: !!job, route: 'recc' }),
    busy: () => !!job,
    start: (checked) => {
      // Start the job and answer the page at once: progress comes as events.
      void runJob(id, session, checked)
    },
    cancel: () => {
      if (!job) return false
      job.cancelled = true
      return true
    },
  }
}

port.onMessage.addListener((packet) => {
  if (!packet || typeof packet !== 'object') return
  if (packet.type === 'recc.run' && packet.message) {
    const id = String(packet.message.id || '')
    const session = String(packet.session || '')
    api.handleRequest(packet.message, hostFor(id, session)).then((reply) => {
      if (reply) port.postMessage({ type: 'recc.event', session: session, message: reply })
    })
    return
  }
  if (packet.type === 'recc.cancel') {
    if (job) job.cancelled = true
  }
})

/* ------------------------------------------------------------------- render */

async function runJob(id, session, checked) {
  const startedAt = Date.now()
  job = { id: id, session: session, cancelled: false, startedAt: startedAt }
  let video = null
  try {
    emit(id, session, 'started', { output: checked.output, frames: checked.frames })

    const visuals = await prepareVisuals(checked, (done, total) => {
      emit(id, session, 'progress', { phase: 'media', percent: (done / Math.max(1, total)) * 100 })
    })
    const audio = await mixAudio(checked.plan, visuals.audio, checked.duration)
    if (job.cancelled) throw cancelled()

    const produced = await encode(checked, visuals, audio, (percent, frame) => {
      emit(id, session, 'progress', { phase: 'render', percent: percent, frame: frame, totalFrames: checked.frames })
    })
    if (job.cancelled) throw cancelled()

    const blob = new Blob([produced.buffer], { type: 'video/mp4' })
    emit(id, session, 'progress', { phase: 'download', percent: 100 })

    video = URL.createObjectURL(blob)
    const downloadId = await chrome.downloads.download({
      url: video,
      filename: checked.output,
      saveAs: false,
      conflictAction: 'uniquify',
    })
    const state = await waitForDownload(downloadId)
    if (state !== 'complete') throw new Error('The download did not finish (' + state + ').')

    emit(id, session, 'done', {
      downloadId: downloadId,
      filename: checked.output,
      bytes: blob.size,
      frames: checked.frames,
      seconds: Math.round((Date.now() - startedAt) / 100) / 10,
      audio: produced.audioIncluded,
    })
  } catch (error) {
    const reason = error && error.code === 'recc_cancelled' ? 'cancelled' : 'error'
    emit(id, session, reason, { message: error && error.message ? error.message : String(error) })
  } finally {
    if (visualsCleanup) visualsCleanup()
    visualsCleanup = null
    if (video) {
      // The download has the bytes; the blob URL can go once it is done.
      setTimeout(() => URL.revokeObjectURL(video), 15000)
    }
    job = null
    port.postMessage({ type: 'recc.idle' })
  }
}

let visualsCleanup = null

function cancelled() {
  const error = new Error('Cancelled.')
  error.code = 'recc_cancelled'
  return error
}

function waitForDownload(downloadId) {
  return new Promise((resolve) => {
    const onChange = (delta) => {
      if (delta.id !== downloadId || !delta.state) return
      if (delta.state.current === 'complete' || delta.state.current === 'interrupted') {
        chrome.downloads.onChanged.removeListener(onChange)
        resolve(delta.state.current)
      }
    }
    chrome.downloads.onChanged.addListener(onChange)
    // A very small file can finish before the listener is attached.
    chrome.downloads.search({ id: downloadId }).then((items) => {
      const state = items && items[0] && items[0].state
      if (state === 'complete' || state === 'interrupted') {
        chrome.downloads.onChanged.removeListener(onChange)
        resolve(state)
      }
    })
  })
}

/* ------------------------------------------------------------------ prepare */

function base64ToBytes(text) {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function prepareVisuals(checked, onStep) {
  const bitmaps = new Map()
  const videos = new Map()
  const audio = new Map()
  const urls = []
  const total = checked.media.length
  let done = 0

  for (const item of checked.media) {
    const bytes = base64ToBytes(item.base64)
    if (item.role === 'sprite' || item.kind === 'image') {
      bitmaps.set(item.assetId, await createImageBitmap(new Blob([bytes], { type: item.mime || 'image/png' })))
    } else if (item.kind === 'video') {
      const url = URL.createObjectURL(new Blob([bytes], { type: item.mime || 'video/mp4' }))
      urls.push(url)
      const el = document.createElement('video')
      el.src = url
      el.muted = true
      el.playsInline = true
      el.preload = 'auto'
      await new Promise((resolve) => {
        el.onloadeddata = () => resolve()
        el.onerror = () => resolve()
        setTimeout(resolve, 15000)
        el.load()
      })
      if (!el.videoWidth) {
        throw new Error('RECC could not read the picture in ' + (item.name || item.assetId) + '. Try the in-tab export for that file.')
      }
      videos.set(item.assetId, el)
    } else if (item.kind === 'audio') {
      const context = new AudioContext()
      try {
        audio.set(item.assetId, await context.decodeAudioData(bytes.buffer.slice(0)))
      } finally {
        context.close().catch(() => undefined)
      }
    }
    done += 1
    onStep(done, total)
  }

  visualsCleanup = () => {
    for (const [, bitmap] of bitmaps) bitmap.close && bitmap.close()
    for (const [, el] of videos) {
      el.pause()
      el.removeAttribute('src')
      el.load()
    }
    for (const url of urls) URL.revokeObjectURL(url)
  }

  return { bitmaps: bitmaps, videos: videos, audio: audio }
}

async function mixAudio(plan, buffers, duration) {
  const clips = plan.audio && Array.isArray(plan.audio.clips) ? plan.audio.clips : []
  if (!clips.length || !buffers.size) return null
  const frames = Math.max(1, Math.ceil(duration * SAMPLE_RATE))
  const context = new OfflineAudioContext(2, frames, SAMPLE_RATE)
  let used = 0

  for (const clip of clips) {
    const buffer = buffers.get(String(clip.assetId))
    if (!buffer) continue
    const start = Math.max(0, clip.start || 0)
    const span = Math.min(clip.duration || 0, duration - start)
    if (span <= 0.001) continue

    const source = context.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = clip.speed > 0 ? clip.speed : 1
    const gain = context.createGain()
    const volume = Math.min(1, Math.max(0, (typeof clip.volume === 'number' ? clip.volume : 100) / 100))
    const fadeIn = Math.max(0, Math.min(clip.fadeIn || 0, span))
    const fadeOut = Math.max(0, Math.min(clip.fadeOut || 0, span))

    gain.gain.setValueAtTime(fadeIn > 0 ? 0 : volume, start)
    if (fadeIn > 0) gain.gain.linearRampToValueAtTime(volume, start + fadeIn)
    if (fadeOut > 0) {
      gain.gain.setValueAtTime(volume, Math.max(start, start + span - fadeOut))
      gain.gain.linearRampToValueAtTime(0, start + span)
    }

    source.connect(gain).connect(context.destination)
    source.start(start, Math.max(0, clip.in || 0), span)
    used += 1
  }

  if (!used) return null
  return context.startRendering()
}

/* --------------------------------------------------------------------- draw */

function keyframeValue(points, time) {
  if (!points.length) return 100
  if (time <= points[0].t) return points[0].v
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    if (time <= b.t) {
      const span = b.t - a.t
      if (span <= 0) return b.v
      return a.v + ((b.v - a.v) * (time - a.t)) / span
    }
  }
  return points[points.length - 1].v
}

function alphaAt(layer, local, duration) {
  let alpha = (typeof layer.opacity === 'number' ? layer.opacity : 100) / 100
  const fadeIn = layer.fadeIn || 0
  const fadeOut = layer.fadeOut || 0
  if (fadeIn > 0 && local < fadeIn) alpha *= local / fadeIn
  if (fadeOut > 0 && local > duration - fadeOut) alpha *= Math.max(0, (duration - local) / fadeOut)
  if (Array.isArray(layer.opacityKeyframes) && layer.opacityKeyframes.length) {
    alpha = keyframeValue(layer.opacityKeyframes, local) / 100
  }
  return Math.min(1, Math.max(0, alpha))
}

async function seek(el, time) {
  const target = Math.min(Math.max(0, time), Math.max(0, (el.duration || 0) - 0.001))
  if (Math.abs(el.currentTime - target) < 0.0005) return
  await new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      el.removeEventListener('seeked', finish)
      resolve()
    }
    el.addEventListener('seeked', finish)
    setTimeout(finish, 4000)
    try {
      el.currentTime = target
    } catch {
      finish()
    }
  })
}

/** Draw one layer at time t. Returns true when the layer is on screen. */
async function drawLayer(ctx, layer, visuals, t, width, height) {
  const start = layer.start || 0
  const duration = layer.duration || 0
  if (t < start - 1e-6 || t >= start + duration + 1e-6) return false
  const local = Math.max(0, t - start)
  const alpha = alphaAt(layer, local, duration)
  if (alpha <= 0.002) {
    // Still on screen: only the picture is invisible.
    return true
  }

  const tf = layer.transform || {}
  const scale = (typeof tf.scale === 'number' ? tf.scale : 100) / 100
  const cropLeft = Math.min(0.95, Math.max(0, (tf.cropLeft || 0) / 100))
  const cropTop = Math.min(0.95, Math.max(0, (tf.cropTop || 0) / 100))
  const cropRight = Math.min(0.95, Math.max(0, (tf.cropRight || 0) / 100))
  const cropBottom = Math.min(0.95, Math.max(0, (tf.cropBottom || 0) / 100))

  let source = null
  let sourceWidth = 0
  let sourceHeight = 0

  if (layer.type === 'media' && layer.kind === 'video') {
    const el = visuals.videos.get(String(layer.assetId))
    if (!el || !el.videoWidth) return true
    const speed = layer.speed > 0 ? layer.speed : 1
    await seek(el, (layer.in || 0) + local * speed)
    source = el
    sourceWidth = el.videoWidth
    sourceHeight = el.videoHeight
  } else {
    const bitmap = visuals.bitmaps.get(String(layer.assetId))
    if (!bitmap) return true
    source = bitmap
    sourceWidth = bitmap.width
    sourceHeight = bitmap.height
  }

  // Cover the frame, then scale — the same rule as REC's compositor.
  let drawWidth
  let drawHeight
  let sx = 0
  let sy = 0
  let sw = sourceWidth
  let sh = sourceHeight

  if (layer.type === 'media') {
    const cropWidth = Math.max(2, sourceWidth * (1 - cropLeft - cropRight))
    const cropHeight = Math.max(2, sourceHeight * (1 - cropTop - cropBottom))
    const cover = Math.max(width / cropWidth, height / cropHeight) * scale
    drawWidth = cropWidth * cover
    drawHeight = cropHeight * cover
    sx = sourceWidth * cropLeft
    sy = sourceHeight * cropTop
    sw = cropWidth
    sh = cropHeight
  } else {
    drawWidth = width * scale
    drawHeight = height * scale
  }

  const cx = width / 2 + ((tf.x || 0) / 100) * width
  const cy = height / 2 + ((tf.y || 0) / 100) * height

  ctx.save()
  ctx.globalAlpha = alpha
  ctx.translate(cx, cy)
  const rotation = tf.rotation || 0
  if (Math.abs(rotation) > 0.01) ctx.rotate((rotation * Math.PI) / 180)
  try {
    if (layer.type === 'media') ctx.drawImage(source, sx, sy, sw, sh, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight)
    else ctx.drawImage(source, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight)
  } catch {
    /* a frame that is not ready yet is simply skipped */
  }
  ctx.restore()
  return true
}

/* ------------------------------------------------------------------- encode */

async function pickAvcConfig(width, height, fps, bitrate) {
  for (const codec of AVC_CODECS) {
    const config = {
      codec: codec,
      width: width,
      height: height,
      bitrate: Math.round(bitrate),
      framerate: Math.max(1, Math.min(60, fps)),
      latencyMode: 'quality',
      avc: { format: 'avc' },
    }
    try {
      const support = await VideoEncoder.isConfigSupported(config)
      if (support.supported) return config
    } catch {
      /* try the next profile */
    }
  }
  throw new Error('This browser cannot encode H.264 for MP4.')
}

async function audioConfig(buffer, bitrate) {
  if (typeof AudioEncoder === 'undefined') return null
  const channels = Math.min(2, buffer.numberOfChannels)
  const aac = { codec: 'mp4a.40.2', sampleRate: buffer.sampleRate, numberOfChannels: channels, bitrate: Math.round(bitrate) }
  try {
    const support = await AudioEncoder.isConfigSupported(aac)
    if (support.supported && (await probeAudio(aac))) return { config: aac, codec: 'aac' }
  } catch {
    /* fall through */
  }
  const opus = { codec: 'opus', sampleRate: buffer.sampleRate, numberOfChannels: channels, bitrate: Math.round(bitrate) }
  try {
    const support = await AudioEncoder.isConfigSupported(opus)
    if (support.supported && (await probeAudio(opus))) return { config: opus, codec: 'opus' }
  } catch {
    /* export without audio */
  }
  return null
}

async function probeAudio(config) {
  let failed = false
  let encoder = null
  try {
    encoder = new AudioEncoder({
      output: () => undefined,
      error: () => {
        failed = true
      },
    })
    encoder.configure(config)
    const frames = 480
    const channels = config.numberOfChannels
    const data = new Float32Array(frames * channels)
    const audio = new AudioData({
      format: 'f32-planar',
      sampleRate: config.sampleRate,
      numberOfFrames: frames,
      numberOfChannels: channels,
      timestamp: 0,
      data: data,
    })
    encoder.encode(audio)
    audio.close()
    await encoder.flush()
    return !failed
  } catch {
    return false
  } finally {
    if (encoder && encoder.state !== 'closed') encoder.close()
  }
}

async function addAudioTrack(muxer, buffer, config) {
  let failure = null
  const encoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (error) => {
      failure = error instanceof Error ? error : new Error(String(error))
    },
  })
  encoder.configure(config)
  const channels = Math.min(2, buffer.numberOfChannels)
  const step = 4800
  try {
    for (let at = 0; at < buffer.length; at += step) {
      if (failure) throw failure
      const frames = Math.min(step, buffer.length - at)
      const data = new Float32Array(frames * channels)
      for (let ch = 0; ch < channels; ch++) {
        data.set(buffer.getChannelData(ch).subarray(at, at + frames), ch * frames)
      }
      const audio = new AudioData({
        format: 'f32-planar',
        sampleRate: buffer.sampleRate,
        numberOfFrames: frames,
        numberOfChannels: channels,
        timestamp: Math.round((at / buffer.sampleRate) * 1e6),
        data: data,
      })
      encoder.encode(audio)
      audio.close()
      while (encoder.encodeQueueSize > 24) await sleep(4)
    }
    await encoder.flush()
    if (failure) throw failure
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
}

async function encode(checked, visuals, audio, onProgress) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    throw new Error('This browser has no WebCodecs, so RECC cannot encode an MP4.')
  }
  const canvas = document.createElement('canvas')
  canvas.width = checked.width
  canvas.height = checked.height
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('RECC could not get a drawing surface.')

  const config = await pickAvcConfig(checked.width, checked.height, checked.fps, checked.bitrate)
  const audioChoice = audio ? await audioConfig(audio, 160000) : null

  const target = new ArrayBufferTarget()
  const muxer = new Muxer({
    target: target,
    video: {
      codec: 'avc',
      width: checked.width,
      height: checked.height,
      frameRate: Math.max(1, Math.min(60, checked.fps)),
    },
    audio: audioChoice
      ? {
          codec: audioChoice.codec,
          numberOfChannels: audioChoice.config.numberOfChannels || 2,
          sampleRate: audioChoice.config.sampleRate || SAMPLE_RATE,
        }
      : undefined,
    fastStart: 'in-memory',
    firstTimestampBehavior: 'strict',
  })

  let encoderError = null
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (error) => {
      encoderError = error instanceof Error ? error : new Error(String(error))
    },
  })
  encoder.configure(config)

  try {
    if (audioChoice && audio) await addAudioTrack(muxer, audio, audioChoice.config)

    const frameDuration = Math.max(1, Math.round(1e6 / checked.fps))
    const keyEvery = Math.max(1, Math.round(checked.fps * 2))
    const background = (checked.plan.background || '#000000')

    for (let i = 0; i < checked.frames; i++) {
      if (encoderError) throw encoderError
      const t = Math.min(checked.duration - 1 / checked.fps, i / checked.fps)
      ctx.globalAlpha = 1
      ctx.fillStyle = background
      ctx.fillRect(0, 0, checked.width, checked.height)
      for (const layer of checked.plan.layers) {
        await drawLayer(ctx, layer, visuals, t, checked.width, checked.height)
      }
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((i * 1e6) / checked.fps),
        duration: frameDuration,
      })
      encoder.encode(frame, { keyFrame: i % keyEvery === 0 })
      frame.close()
      if (i % 5 === 0) onProgress(((i + 1) / checked.frames) * 100, i + 1)
      while (encoder.encodeQueueSize > 6) {
        if (encoderError) throw encoderError
        await sleep(2)
      }
    }

    await encoder.flush()
    if (encoderError) throw encoderError
    muxer.finalize()
    return { buffer: target.buffer, audioIncluded: !!audioChoice }
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
}
