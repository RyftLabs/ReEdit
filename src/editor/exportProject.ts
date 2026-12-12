import type { Asset, Project } from './model'
import { outputSize, projectDuration } from './model'
import { activeClipsAt } from './model'
import { renderFrame } from './render'
import { preloadSvgs } from '../lib/svg'
import { ensureProjectFonts } from '../lib/fonts'
import { lockModelLayerVisible, preloadProjectModels, unlockModelLayerVisible } from '../lib/model3d'
import { mediaPool, setExporting } from './store'
import { autoBitrate, recordCanvasSequence } from '../lib/videoCapture'
import { decodeAudioBlob, mixOffline } from '../lib/audio'
import { canEncodeMp4, recordCanvasMp4 } from '../lib/mp4Export'
import { canvasToBlob, clamp, makeCanvas, seekVideo } from '../lib/utils'
import { encodeGif } from '../lib/gif'

const HIDDEN =
  'position:fixed;left:-10000px;top:0;width:2px;height:2px;opacity:0;pointer-events:none;overflow:hidden;'

function waitReady(el: HTMLMediaElement, timeout = 12000): Promise<void> {
  if (el.readyState >= 2) return Promise.resolve()
  return new Promise((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      el.removeEventListener('loadeddata', finish)
      el.removeEventListener('canplay', finish)
      el.removeEventListener('error', finish)
      resolve()
    }
    el.addEventListener('loadeddata', finish)
    el.addEventListener('canplay', finish)
    el.addEventListener('error', finish)
    setTimeout(finish, timeout)
  })
}

function getMediaSource(assets: Record<string, Asset>) {
  return (assetId: string): CanvasImageSource | null => {
    const asset = assets[assetId]
    if (!asset) return null
    if (asset.kind === 'video') {
      const el = mediaPool.peekVideo(assetId)
      return el && el.readyState >= 2 ? el : null
    }
    if (asset.kind === 'image') {
      const img = mediaPool.peekImage(assetId)
      return img && img.complete && img.naturalWidth > 0 ? img : null
    }
    return null
  }
}

function abortError() {
  return new DOMException('Export cancelled', 'AbortError')
}

export type VideoExportRequest = {
  project: Project
  assets: Record<string, Asset>
  height: 720 | 1080 | 1440 | 2160
  fps: number
  quality: number
  mimeType?: string
  onProgress?: (progress: number) => void
  signal?: AbortSignal
}

/** Decode every audible source once, then mix the timeline offline. This keeps
 *  MP4 audio deterministic and independent of the live recorder's clock. */
async function mixProjectAudio(
  project: Project,
  assets: Record<string, Asset>,
  duration: number,
): Promise<{ audio: AudioBuffer | null; decoded: number }> {
  const parts: {
    clip: Project['clips'][number]
    asset: Asset
  }[] = []
  const unique = new Map<string, Asset>()
  for (const clip of project.clips) {
    if (clip.kind !== 'media' || !clip.assetId || clip.volume <= 0) continue
    const asset = assets[clip.assetId]
    if (!asset || (asset.kind !== 'audio' && asset.kind !== 'video')) continue
    const track = project.tracks.find((t) => t.id === clip.trackId)
    if (track?.muted) continue
    parts.push({ clip, asset })
    unique.set(asset.id, asset)
  }
  if (!parts.length) return { audio: null, decoded: 0 }

  const decoded = new Map<string, AudioBuffer | null>()
  await Promise.all(
    Array.from(unique.values()).map(async (asset) => {
      try {
        decoded.set(asset.id, await decodeAudioBlob(asset.file))
      } catch {
        decoded.set(asset.id, null)
      }
    }),
  )

  const mix = parts.flatMap(({ clip, asset }) => {
    const buffer = decoded.get(asset.id)
    if (!buffer) return []
    return [
      {
        buffer,
        start: clip.start,
        offset: clamp(clip.in, 0, Math.max(0, buffer.duration - 0.01)),
        duration: clip.duration,
        gain: clamp(clip.volume / 100, 0, 1),
        speed: clamp(clip.speed, 0.0625, 16),
      },
    ]
  })
  if (!mix.length) return { audio: null, decoded: 0 }
  try {
    return { audio: await mixOffline(duration, 48_000, mix, 2), decoded: mix.length }
  } catch {
    return { audio: null, decoded: mix.length }
  }
}

export async function exportProjectVideo({
  project,
  assets,
  height,
  fps,
  quality,
  mimeType,
  onProgress,
  signal,
}: VideoExportRequest): Promise<{ blob: Blob; ext: 'mp4' | 'webm'; warning?: string }> {
  const duration = projectDuration(project)
  if (duration <= 0.05) throw new Error('Add at least one clip before exporting.')
  const { w, h } = outputSize(project.aspect, height)
  const canvas = makeCanvas(w, h)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is unavailable in this browser.')
  // MP4 gets the WebCodecs path: its duration metadata is written from the
  // project clock instead of Chrome's broken MediaRecorder MP4 header. Never
  // fall back to MediaRecorder for MP4 — that is what produced 3s files from
  // long cuts.
  const wantsMp4 = (mimeType ?? '').includes('mp4')
  if (wantsMp4 && !canEncodeMp4()) {
    throw new Error('MP4 export needs a browser with WebCodecs H.264 support. Choose WebM instead.')
  }
  const webCodecsMp4 = wantsMp4
  // The monitor may be scrolled out of view; the 3D layer must still draw.
  lockModelLayerVisible()
  setExporting(true)

  const videoEls = new Map<string, HTMLVideoElement>()
  const audioEls: { clipId: string; start: number; duration: number; volume: number; speed: number; in: number; el: HTMLAudioElement | HTMLVideoElement }[] = []
  let audioCtx: AudioContext | null = null
  let dest: MediaStreamAudioDestinationNode | null = null
  const clones: (HTMLAudioElement | HTMLVideoElement)[] = []

  try {
    await Promise.all([
      preloadSvgs(project),
      ensureProjectFonts(project),
      preloadProjectModels(project.clips, assets),
    ])
    // Load every picture the timeline uses.
    for (const clip of project.clips) {
      if (clip.kind !== 'media' || !clip.assetId) continue
      const asset = assets[clip.assetId]
      if (!asset) continue
      if (asset.kind === 'video') {
        const el = mediaPool.video(asset)
        el.muted = true
        el.playbackRate = 1
        await waitReady(el)
        videoEls.set(asset.id, el)
      } else if (asset.kind === 'image') {
        mediaPool.image(asset)
      }
    }

    const audibleClips = project.clips.filter((clip) => {
      if (clip.kind !== 'media' || !clip.assetId || clip.volume <= 0) return false
      const asset = assets[clip.assetId]
      if (!asset || (asset.kind !== 'audio' && asset.kind !== 'video')) return false
      const track = project.tracks.find((t) => t.id === clip.trackId)
      return !track?.muted
    })

    if (!webCodecsMp4 && audibleClips.length) {
      try {
        audioCtx = new AudioContext({ latencyHint: 'playback' })
        await audioCtx.resume()
        dest = audioCtx.createMediaStreamDestination()
        const master = audioCtx.createGain()
        master.connect(dest)
        for (const clip of audibleClips) {
          const asset = clip.assetId ? assets[clip.assetId] : null
          if (!asset) continue
          const el = asset.kind === 'video' ? document.createElement('video') : document.createElement('audio')
          el.src = asset.url
          el.preload = 'auto'
          el.crossOrigin = 'anonymous'
          el.style.cssText = HIDDEN
          document.body.appendChild(el)
          if (el instanceof HTMLVideoElement) {
            el.playsInline = true
            el.muted = false
          }
          el.volume = 1
          await waitReady(el)
          const src = audioCtx.createMediaElementSource(el)
          const gain = audioCtx.createGain()
          gain.gain.value = clamp(clip.volume / 100, 0, 1)
          src.connect(gain)
          gain.connect(master)
          el.playbackRate = clamp(clip.speed, 0.0625, 16)
          audioEls.push({
            clipId: clip.id,
            start: clip.start,
            duration: clip.duration,
            volume: clip.volume,
            speed: clip.speed,
            in: clip.in,
            el,
          })
          clones.push(el)
        }
      } catch {
        audioCtx = null
        dest = null
        audioEls.length = 0
      }
    }

    // Park videos on their first frame so the first recorded frame is real.
    for (const clip of activeClipsAt(project, 0)) {
      if (!clip.clip.assetId) continue
      const asset = assets[clip.clip.assetId]
      const el = asset ? videoEls.get(asset.id) : null
      if (el && Number.isFinite(el.duration)) {
        try {
          el.currentTime = clamp(clip.clip.in, 0, Math.max(0, el.duration - 0.05))
        } catch {
          /* ignore */
        }
      }
    }

    const pictureFor = (assetId: string) => {
      const el = videoEls.get(assetId)
      return el && el.readyState >= 2 ? el : null
    }

    const draw = (t: number) => {
      const entries = activeClipsAt(project, t)
      const targets = new Map<string, number>()
      for (const entry of entries) {
        if (!entry.clip.assetId) continue
        const asset = assets[entry.clip.assetId]
        if (!asset || asset.kind !== 'video') continue
        if (!targets.has(asset.id)) {
          targets.set(asset.id, Math.max(0, entry.clip.in + (t - entry.clip.start) * entry.clip.speed))
        }
      }
      videoEls.forEach((el, assetId) => {
        const target = targets.get(assetId)
        if (target == null) {
          if (!el.paused) el.pause()
          return
        }
        if (el.paused) {
          try {
            el.currentTime = target
          } catch {
            /* ignore */
          }
          void el.play().catch(() => undefined)
        } else if (Math.abs(el.currentTime - target) > 0.34) {
          try {
            el.currentTime = target
          } catch {
            /* ignore */
          }
        }
      })
      for (const a of audioEls) {
        const inside = t >= a.start - 0.02 && t < a.start + a.duration
        if (!inside) {
          if (!a.el.paused) a.el.pause()
          continue
        }
        const target = Math.max(0, a.in + (t - a.start) * a.speed)
        if (a.el.paused) {
          try {
            a.el.currentTime = target
          } catch {
            /* ignore */
          }
          void a.el.play().catch(() => undefined)
        } else if (Math.abs(a.el.currentTime - target) > 0.34) {
          a.el.currentTime = target
        }
      }

      renderFrame(
        ctx,
        project,
        t,
        assets,
        (assetId) => {
          const asset = assets[assetId]
          if (!asset) return null
          if (asset.kind === 'video') return pictureFor(assetId)
          if (asset.kind === 'image') {
            const img = mediaPool.peekImage(assetId)
            return img && img.complete && img.naturalWidth ? img : null
          }
          return null
        },
        w,
        h,
      )
    }

    const bitrate = autoBitrate(w, h, fps, quality)
    if (webCodecsMp4) {
      const mixed = audibleClips.length
        ? await mixProjectAudio(project, assets, duration)
        : { audio: null, decoded: 0 }
      if (signal?.aborted) throw abortError()
      const result = await recordCanvasMp4({
        canvas,
        fps,
        bitrate,
        duration,
        draw,
        audio: mixed.audio,
        onProgress,
        signal,
      })
      let warning: string | undefined
      // A video with no audio track also has nothing to decode; only warn when
      // we did decode audible media but the MP4 encoder could not carry it.
      if (mixed.decoded > 0 && !result.audioIncluded) {
        warning = 'The audio track could not be encoded, so this MP4 is silent.'
      }
      return { blob: result.blob, ext: 'mp4', warning }
    }

    const audioTrack = dest && audioEls.length ? dest.stream.getAudioTracks()[0] : null
    const blob = await recordCanvasSequence({
      canvas,
      fps,
      bitrate,
      duration,
      draw,
      audioTrack,
      mimeType,
      onProgress,
      signal,
    })
    const type = blob.type || mimeType || ''
    return { blob, ext: type.includes('mp4') ? 'mp4' : 'webm' }
  } finally {
    for (const el of clones) {
      try {
        el.pause()
        el.removeAttribute('src')
        el.load()
        el.remove()
      } catch {
        /* ignore */
      }
    }
    for (const el of videoEls.values()) {
      el.pause()
      el.playbackRate = 1
    }
    await audioCtx?.close().catch(() => undefined)
    unlockModelLayerVisible()
    setExporting(false)
  }
}

export type GifExportRequest = {
  project: Project
  assets: Record<string, Asset>
  width: number
  fps: number
  maxSeconds?: number
  onProgress?: (progress: number) => void
  signal?: AbortSignal
}

export async function exportProjectGif({
  project,
  assets,
  width,
  fps,
  maxSeconds = 8,
  onProgress,
  signal,
}: GifExportRequest): Promise<Blob> {
  const duration = Math.min(projectDuration(project), maxSeconds)
  if (duration <= 0.05) throw new Error('Add at least one clip before exporting a GIF.')
  const { w } = outputSize(project.aspect, 1080)
  const outW = clamp(Math.round(width / 2) * 2, 120, 960)
  const outH = Math.max(2, Math.round((outW * outputSize(project.aspect, 1080).h) / w / 2) * 2)
  const canvas = makeCanvas(outW, outH)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is unavailable in this browser.')
  lockModelLayerVisible()
  setExporting(true)

  const videoEls = new Map<string, HTMLVideoElement>()
  try {
    await Promise.all([
      preloadSvgs(project),
      ensureProjectFonts(project),
      preloadProjectModels(project.clips, assets),
    ])
    for (const clip of project.clips) {
      if (clip.kind !== 'media' || !clip.assetId) continue
      const asset = assets[clip.assetId]
      if (asset?.kind === 'video') {
        const el = mediaPool.video(asset)
        el.muted = true
        await waitReady(el)
        videoEls.set(asset.id, el)
      } else if (asset?.kind === 'image') {
        mediaPool.image(asset)
      }
    }

    const frameCount = Math.max(1, Math.min(160, Math.round(duration * fps)))
    const frames: { data: Uint8ClampedArray; delay: number }[] = []
    const getMedia = getMediaSource(assets)

    for (let i = 0; i < frameCount; i++) {
      if (signal?.aborted) throw abortError()
      const t = i / fps
      const entries = activeClipsAt(project, t)
      const seeks = new Map<HTMLVideoElement, number>()
      for (const entry of entries) {
        if (!entry.clip.assetId) continue
        const asset = assets[entry.clip.assetId]
        if (asset?.kind !== 'video') continue
        const el = videoEls.get(asset.id)
        if (el) seeks.set(el, Math.max(0, entry.clip.in + (t - entry.clip.start) * entry.clip.speed))
      }
      for (const [el, target] of seeks) {
        try {
          el.pause()
          await seekVideo(el, target)
        } catch {
          /* draw whatever frame is there */
        }
      }
      renderFrame(ctx, project, t, assets, getMedia, outW, outH)
      const img = ctx.getImageData(0, 0, outW, outH)
      frames.push({ data: img.data, delay: 1000 / fps })
      onProgress?.((i + 1) / frameCount * 0.82)
    }

    if (signal?.aborted) throw abortError()
    onProgress?.(0.86)
    const blob = encodeGif({
      width: outW,
      height: outH,
      frames,
      loop: true,
      dither: false,
      maxColors: 256,
    })
    onProgress?.(1)
    return blob
  } finally {
    for (const el of videoEls.values()) el.pause()
    unlockModelLayerVisible()
    setExporting(false)
  }
}

export async function exportStillFrame(
  project: Project,
  assets: Record<string, Asset>,
  time: number,
  height: 1080 | 1440 | 2160 = 1080,
): Promise<Blob> {
  const { w, h } = outputSize(project.aspect, height)
  const canvas = makeCanvas(w, h)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is unavailable.')
  lockModelLayerVisible()
  setExporting(true)
  try {
    await Promise.all([
      preloadSvgs(project),
      ensureProjectFonts(project),
      preloadProjectModels(project.clips, assets),
    ])
    const entries = activeClipsAt(project, time)
    for (const entry of entries) {
      if (!entry.clip.assetId) continue
      const asset = assets[entry.clip.assetId]
      if (!asset) continue
      if (asset.kind === 'video') {
        const el = mediaPool.video(asset)
        el.muted = true
        await waitReady(el)
        const target = Math.max(0, entry.clip.in + (time - entry.clip.start) * entry.clip.speed)
        try {
          el.pause()
          await seekVideo(el, target)
        } catch {
          /* ignore */
        }
      } else if (asset.kind === 'image') {
        mediaPool.image(asset)
      }
    }
    renderFrame(ctx, project, time, assets, getMediaSource(assets), w, h)
    return await canvasToBlob(canvas, 'image/png')
  } finally {
    unlockModelLayerVisible()
    setExporting(false)
  }
}
