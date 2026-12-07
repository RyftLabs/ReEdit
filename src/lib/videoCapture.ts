/* Canvas → video recording. MediaRecorder captures the canvas plus an optional
   WebAudio mix, so exports are encoded by the browser itself. No ffmpeg, no WASM,
   no upload. */

import { AudioRouter, decodeAudioBlob, mixOffline } from './audio'
import { repairMp4Duration } from './mp4Duration'
import { canEncodeMp4, recordCanvasMp4 } from './mp4Export'

export type VideoFormat = { mimeType: string; ext: 'mp4' | 'webm'; label: string }

const CANDIDATES: { mimeType: string; ext: 'mp4' | 'webm'; label: string; preferMp4?: boolean }[] = [
  { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4', label: 'MP4 · H.264 + AAC', preferMp4: true },
  { mimeType: 'video/mp4;codecs=avc1', ext: 'mp4', label: 'MP4 · H.264 + Opus', preferMp4: true },
  { mimeType: 'video/mp4', ext: 'mp4', label: 'MP4', preferMp4: true },
  { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm', label: 'WebM · VP9 + Opus' },
  { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm', label: 'WebM · VP8 + Opus' },
  { mimeType: 'video/webm', ext: 'webm', label: 'WebM' },
]

let formatCache: VideoFormat[] | null = null

/** Some browsers advertise a codec but fail when the encoder is created.
 *  Probe with a 2px canvas so the format picker only offers what really works. */
function canConstructRecorder(mimeType: string): boolean {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 2
    canvas.height = 2
    const stream = canvas.captureStream(0)
    try {
      new MediaRecorder(stream, { mimeType })
      return true
    } finally {
      stream.getTracks().forEach((t) => t.stop())
    }
  } catch {
    return false
  }
}

export function supportedFormats(): VideoFormat[] {
  if (typeof MediaRecorder === 'undefined') return []
  if (formatCache) return formatCache
  const valid = CANDIDATES.filter((c) => {
    try {
      return MediaRecorder.isTypeSupported(c.mimeType) && canConstructRecorder(c.mimeType)
    } catch {
      return false
    }
  }).map(({ mimeType, ext, label }) => ({ mimeType, ext, label }))
  // One working flavour per container keeps the export picker honest and short.
  formatCache = valid.filter((f) => valid.findIndex((x) => x.ext === f.ext) === valid.indexOf(f))
  return formatCache
}

function createRecorder(stream: MediaStream, mimeType: string | undefined, bitrate: number): MediaRecorder {
  const options = { videoBitsPerSecond: Math.round(bitrate), audioBitsPerSecond: 192000 }
  const candidates = [mimeType, ...CANDIDATES.map((c) => c.mimeType), '']
  let lastError: unknown
  for (const type of candidates) {
    if (!type) {
      try {
        return new MediaRecorder(stream, options)
      } catch (err) {
        lastError = err
      }
      continue
    }
    if (type !== mimeType) {
      try {
        if (!MediaRecorder.isTypeSupported(type)) continue
      } catch {
        continue
      }
    }
    try {
      return new MediaRecorder(stream, { ...options, mimeType: type })
    } catch (err) {
      lastError = err
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('This browser has no working video encoder. Try Chrome, Edge or Firefox.')
}

export function pickFormat(preferMp4 = true): VideoFormat {
  const formats = supportedFormats()
  if (!formats.length) {
    return { mimeType: '', ext: 'webm', label: 'Browser default' }
  }
  if (preferMp4) {
    const mp4 = formats.find((f) => f.ext === 'mp4')
    if (mp4) return mp4
  }
  return formats[0]
}

export function canRecord(): boolean {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function'
  )
}

export type RecordOptions = {
  canvas: HTMLCanvasElement
  fps: number
  bitrate: number
  /** seconds of timeline to record */
  duration: number
  /** called with elapsed seconds; draw one frame */
  draw: (time: number) => void
  /** optional mixed audio track (from AudioRouter) */
  audioTrack?: MediaStreamTrack | null
  mimeType?: string
  onProgress?: (p: number, time: number) => void
  signal?: AbortSignal
}

/**
 * Records a deterministic-length canvas animation in realtime.
 * `draw` must be synchronous so frames never tear.
 */
export async function recordCanvasSequence({
  canvas,
  fps = 30,
  bitrate,
  duration,
  draw,
  audioTrack,
  mimeType,
  onProgress,
  signal,
}: RecordOptions): Promise<Blob> {
  if (!canRecord()) throw new Error('This browser cannot record canvas video. Try Chrome, Edge or Firefox.')
  const stream = canvas.captureStream(0)
  const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
  if (audioTrack) stream.addTrack(audioTrack)

  const type = mimeType ?? pickFormat(true).mimeType
  const recorder = createRecorder(stream, type, bitrate)
  const chunks: BlobPart[] = []
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size) chunks.push(e.data)
  }
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve()
  })

  let raf = 0
  recorder.start(500)
  const startedAt = performance.now()
  // The encoder gets exactly the requested cadence instead of one frame per
  // display refresh. A 24 fps export is 24 fps even on a 120 Hz monitor.
  const frameStep = 1 / Math.max(1, Math.min(60, fps))
  let nextFrameAt = 0
  let lastDrawnAt = -1

  try {
    await new Promise<void>((resolve, reject) => {
      const paint = (t: number) => {
        draw(t)
        track.requestFrame()
        lastDrawnAt = t
      }
      const tick = () => {
        if (signal?.aborted) {
          cancelAnimationFrame(raf)
          reject(new DOMException('Export cancelled', 'AbortError'))
          return
        }
        const t = Math.min(duration, (performance.now() - startedAt) / 1000)
        try {
          if (t + 0.0005 >= nextFrameAt) {
            paint(t)
            nextFrameAt += frameStep
            if (nextFrameAt <= t) nextFrameAt = t + frameStep
          }
        } catch (err) {
          cancelAnimationFrame(raf)
          reject(err)
          return
        }
        onProgress?.(duration > 0 ? t / duration : 1, t)
        if (t >= duration - 0.0005) {
          if (lastDrawnAt < duration - frameStep * 0.4) paint(duration)
          resolve()
          return
        }
        raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    })
  } catch (err) {
    cancelAnimationFrame(raf)
    if (recorder.state !== 'inactive') recorder.stop()
    stream.getTracks().forEach((t) => t.stop())
    await stopped
    throw err
  }

  // Give the encoder a beat to consume the final frame before closing.
  await new Promise((r) => setTimeout(r, 320))
  if (recorder.state !== 'inactive') recorder.stop()
  stream.getTracks().forEach((t) => t.stop())
  await stopped

  const blob = new Blob(chunks, { type: recorder.mimeType || type || 'video/webm' })
  if (!blob.size) throw new Error('The browser produced an empty recording. Try a smaller resolution.')
  return blob.type.includes('mp4') ? await repairMp4Duration(blob, duration) : blob
}

type RangeMp4Options = ElementRecordOptions & {
  outputDuration: number
}

/** A regular (non-fragmented) MP4 for the single-source tools. Their draw
 *  callback paints the already-seeked source element, so the same real-time
 *  cadence produces deterministic H.264 frames. */
async function recordVideoRangeMp4({
  video,
  canvas,
  start,
  end,
  speed = 1,
  fps = 30,
  bitrate = 8_000_000,
  includeAudio = true,
  draw,
  onProgress,
  signal,
  outputDuration,
}: RangeMp4Options): Promise<{ blob: Blob; extension: string; mimeType: string }> {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is unavailable.')
  const sourceSrc = video.currentSrc || video.src
  if (!sourceSrc) throw new Error('The video source is no longer available.')

  const el = document.createElement('video')
  el.src = sourceSrc
  el.preload = 'auto'
  el.playsInline = true
  el.crossOrigin = 'anonymous'
  el.muted = true
  el.style.position = 'fixed'
  el.style.left = '-99999px'
  el.style.top = '0'
  el.style.width = '2px'
  el.style.height = '2px'
  el.style.opacity = '0'
  el.style.pointerEvents = 'none'
  document.body.appendChild(el)

  const cleanup = () => {
    try {
      el.pause()
      el.removeAttribute('src')
      el.load()
      el.remove()
    } catch {
      /* ignore */
    }
  }

  try {
    await new Promise<void>((resolve, reject) => {
      if (el.readyState >= 2) return resolve()
      el.onloadeddata = () => resolve()
      el.onerror = () => reject(new Error('The browser could not decode this video for export.'))
      setTimeout(() => (el.readyState >= 1 ? resolve() : reject(new Error('The video took too long to load.'))), 12_000)
    })
    el.currentTime = Math.max(0, Math.min(start, (el.duration || start) - 0.03))
    await new Promise<void>((resolve) => {
      const done = () => resolve()
      el.addEventListener('seeked', done, { once: true })
      setTimeout(done, 1600)
    })

    let audio: AudioBuffer | null = null
    if (includeAudio) {
      // Do not quietly turn an audio-bearing video into a silent MP4. If the
      // source audio cannot be decoded for WebCodecs, fall back to the live
      // recorder, which can still route it through WebAudio.
      const response = await fetch(sourceSrc)
      const sourceBlob = await response.blob()
      const decoded = await decodeAudioBlob(sourceBlob)
      const span = Math.max(0.05, (end - start) / Math.max(0.0625, Math.min(16, speed)))
      audio = await mixOffline(
        outputDuration,
        48_000,
        [
          {
            buffer: decoded,
            start: 0,
            offset: Math.max(0, start),
            duration: span,
            gain: 1,
            speed,
          },
        ],
        2,
      )
    }

    el.playbackRate = Math.max(0.0625, Math.min(16, speed))
    el.muted = true
    await el.play().catch(() => undefined)
    const result = await recordCanvasMp4({
      canvas,
      fps,
      bitrate,
      duration: outputDuration,
      audio,
      draw: (t) => {
        const target = Math.max(0, start + t * speed)
        if (Math.abs(el.currentTime - target) > 0.25) el.currentTime = target
        draw(ctx, el)
      },
      onProgress,
      signal,
    })
    return { blob: result.blob, mimeType: 'video/mp4', extension: 'mp4' }
  } finally {
    cleanup()
  }
}

export type ElementRecordOptions = {
  video: HTMLVideoElement
  canvas: HTMLCanvasElement
  start: number
  end: number
  speed?: number
  fps?: number
  bitrate?: number
  includeAudio?: boolean
  draw: (ctx: CanvasRenderingContext2D, video: HTMLVideoElement) => void
  onProgress?: (p: number) => void
  signal?: AbortSignal
  mimeType?: string
}

/** Record a range of one video through a canvas (trim, crop, scale, speed).
 *  A fresh element is used per pass so repeated exports never fight over an
 *  AudioContext (a MediaElementSource can only belong to one context). */
export async function recordVideoRange({
  video,
  canvas,
  start,
  end,
  speed = 1,
  fps = 30,
  bitrate = 8_000_000,
  includeAudio = true,
  draw,
  onProgress,
  signal,
  mimeType,
}: ElementRecordOptions): Promise<{ blob: Blob; extension: string; mimeType: string }> {
  if (!canRecord()) throw new Error('This browser cannot record canvas video. Try Chrome, Edge or Firefox.')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is unavailable.')
  const sourceSrc = video.currentSrc || video.src
  if (!sourceSrc) throw new Error('The video source is no longer available.')

  const requestedMime = mimeType ?? pickFormat(true).mimeType
  const outputDuration = Math.max(0.05, (end - start) / Math.max(0.0625, Math.min(16, speed)))
  // Speed-1 MP4 ranges can be encoded by WebCodecs, which writes a regular MP4
  // with exact duration. Slower/faster ranges retain their pitch-corrected
  // MediaRecorder audio and get the duration header repaired instead.
  if (requestedMime.includes('mp4') && Math.abs(speed - 1) < 0.001 && canEncodeMp4()) {
    try {
      return await recordVideoRangeMp4({
        video,
        canvas,
        start,
        end,
        speed,
        fps,
        bitrate,
        includeAudio,
        draw,
        onProgress,
        signal,
        outputDuration,
      })
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err
      // Fall through to the MediaRecorder + header repair path for an
      // encoder/config the browser cannot provide after all.
    }
  }

  const el = document.createElement('video')
  el.src = sourceSrc
  el.preload = 'auto'
  el.playsInline = true
  el.crossOrigin = 'anonymous'
  el.style.position = 'fixed'
  el.style.left = '-99999px'
  el.style.top = '0'
  el.style.width = '2px'
  el.style.height = '2px'
  el.style.opacity = '0'
  el.style.pointerEvents = 'none'
  document.body.appendChild(el)

  const cleanup = () => {
    try {
      el.pause()
      el.removeAttribute('src')
      el.load()
      el.remove()
    } catch {
      /* ignore */
    }
  }

  const router = includeAudio ? new AudioRouter() : null
  let recorder: MediaRecorder | null = null
  try {
    await new Promise<void>((resolve, reject) => {
      if (el.readyState >= 2) return resolve()
      el.onloadeddata = () => resolve()
      el.onerror = () => reject(new Error('The browser could not decode this video for export.'))
      setTimeout(() => (el.readyState >= 1 ? resolve() : reject(new Error('The video took too long to load.'))), 12000)
    })
    if (router) {
      await router.resume()
      router.setVolume(el, 1)
    }
    el.muted = !includeAudio
    el.playbackRate = Math.max(0.0625, Math.min(16, speed))
    el.currentTime = Math.max(0, Math.min(start, (el.duration || start) - 0.03))
    await new Promise<void>((resolve) => {
      const done = () => resolve()
      el.addEventListener('seeked', done, { once: true })
      setTimeout(done, 1600)
    })

    const format = pickFormat(true)
    const stream = canvas.captureStream(0)
    const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
    if (router) stream.addTrack(router.track())

    recorder = createRecorder(stream, mimeType ?? format.mimeType, bitrate)
    const chunks: BlobPart[] = []
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    const stopped = new Promise<void>((resolve) => {
      if (recorder) recorder.onstop = () => resolve()
      else resolve()
    })

    recorder.start(500)
    draw(ctx, el)
    track.requestFrame()
    let raf = 0
    let lastTime = performance.now()
    let stalled = 0
    const frameGap = 1000 / Math.max(1, Math.min(60, fps))
    let nextDrawAt = 0

    try {
      await el.play().catch(() => undefined)
      await new Promise<void>((resolve, reject) => {
        const tick = () => {
          if (signal?.aborted) {
            reject(new DOMException('Export cancelled', 'AbortError'))
            return
          }
          const now = performance.now()
          if (now - lastTime > 900) stalled++
          else stalled = 0
          lastTime = now
          if (stalled > 8) {
            resolve()
            return
          }
          if (el.ended || el.currentTime >= end - 0.015) {
            draw(ctx, el)
            track.requestFrame()
            resolve()
            return
          }
          if (now >= nextDrawAt) {
            draw(ctx, el)
            track.requestFrame()
            nextDrawAt = now + frameGap
          }
          const span = Math.max(0.001, end - start)
          onProgress?.(Math.min(1, Math.max(0, (el.currentTime - start) / span)))
          raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
      })
    } finally {
      cancelAnimationFrame(raf)
      el.pause()
    }

    await new Promise((r) => setTimeout(r, 320))
    if (recorder.state !== 'inactive') recorder.stop()
    stream.getTracks().forEach((t) => t.stop())
    await stopped

    const blob = new Blob(chunks, { type: recorder.mimeType || format.mimeType || 'video/webm' })
    if (!blob.size) throw new Error('Recording failed — the browser returned an empty file.')
    const mimeTypeOut = recorder.mimeType || format.mimeType
    const rate = Math.max(0.0625, Math.min(16, speed))
    const target = Math.max(0.05, (end - start) / rate)
    const played = el.ended || el.currentTime >= end - 0.05
    const captured = played
      ? target
      : Math.max(0.05, Math.min(target, (el.currentTime - start) / rate))
    const output = mimeTypeOut.includes('mp4')
      ? await repairMp4Duration(blob, captured)
      : blob
    return {
      blob: output,
      mimeType: mimeTypeOut,
      extension: mimeTypeOut.includes('mp4') ? 'mp4' : 'webm',
    }
  } finally {
    await router?.close()
    cleanup()
  }
}

/** Estimate a sensible bitrate for a resolution + fps. */
export function autoBitrate(width: number, height: number, fps: number, quality = 1) {
  const pixels = width * height * fps
  // ~0.1 bit per pixel at standard quality, up to ~0.18 at high quality
  return Math.round(Math.max(1_500_000, pixels * (0.1 + quality * 0.08)))
}
