/* The render plan ReEdit sends to REC (ReEdit Companion).
 *
 * This module is deliberately free of runtime imports: the plan builder is a
 * pure function, so it can be compiled and tested outside the browser. See
 * companion/PROTOCOL.md for the message format.
 */

import type { Asset, Clip, Project } from '../model'

/** Bumped whenever the message format or the plan changes in a breaking way. */
export const REC_PROTOCOL = 1
/** First port REC tries. The page probes this range and remembers what it finds. */
export const REC_PORT_START = 6971
export const REC_PORT_END = 6985

export type RecLayerPlan = {
  id: string
  /** "media" is a real video or picture file; "sprite" is a PNG of a vector clip. */
  type: 'media' | 'sprite'
  kind?: 'video' | 'image'
  assetId: string
  start: number
  duration: number
  in: number
  speed: number
  opacity: number
  fadeIn: number
  fadeOut: number
  transform: {
    x: number
    y: number
    scale: number
    rotation: number
    cropTop: number
    cropRight: number
    cropBottom: number
    cropLeft: number
  }
  sourceWidth: number
  sourceHeight: number
  /** Optional linear opacity keyframes, in seconds from the layer start. */
  opacityKeyframes?: { t: number; v: number }[]
}

export type RecAudioPlan = {
  assetId: string
  start: number
  in: number
  duration: number
  speed: number
  volume: number
  fadeIn: number
  fadeOut: number
}

export type RecPlan = {
  width: number
  height: number
  fps: number
  duration: number
  background: string
  quality: number
  layers: RecLayerPlan[]
  audio: { sampleRate: number; clips: RecAudioPlan[] }
}

/** One file the page must stream to REC before the render can start. */
export type RecMediaRequest = {
  assetId: string
  /** The id inside ReEdit: an asset id for media, a clip id for a sprite. */
  sourceId: string
  kind: 'video' | 'image' | 'audio'
  /** Media files are uploaded as they are; sprites are painted by the page. */
  role: 'media' | 'sprite'
  name: string
  clipId?: string
  size: number
}

export type RecPlanResult = {
  plan: RecPlan
  media: RecMediaRequest[]
  /** Reasons REC cannot render everything exactly as the preview shows it. */
  warnings: string[]
  /** Set when there is nothing to render at all. */
  blocked: string | null
}

export type RecBuildOptions = {
  width: number
  height: number
  fps: number
  quality: number
}

const round = (value: number) => Math.round(value * 1000) / 1000
const sanitizeId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '') || 'asset'

const durationOf = (project: Project) =>
  project.clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0)

/** NEUTRAL_ADJUST, inlined so this module needs no runtime imports. */
const isNeutralAdjust = (clip: Clip) => {
  const a = clip.adjustments
  if (!a) return true
  return (
    a.brightness === 0 &&
    a.contrast === 0 &&
    a.saturation === 0 &&
    a.warmth === 0 &&
    a.fade === 0 &&
    a.vignette === 0
  )
}

/** Build the render description for one export. */
export function buildRecPlan(
  project: Project,
  assets: Record<string, Asset>,
  options: RecBuildOptions,
): RecPlanResult {
  const duration = durationOf(project)
  const media = new Map<string, RecMediaRequest>()
  const layers: RecLayerPlan[] = []
  const audio: RecAudioPlan[] = []
  const notes = new Map<string, number>()

  const warn = (message: string) => notes.set(message, (notes.get(message) ?? 0) + 1)

  if (duration <= 0.02) {
    return {
      plan: emptyPlan(options, duration),
      media: [],
      warnings: [],
      blocked: 'Add at least one clip to the timeline first.',
    }
  }

  // A 3D layer is drawn by three.js/WebGL in the page. REC has no WebGL and
  // protocol 1 has no way to receive rendered frames, so a project with a 3D
  // layer is not sent at all. Say so plainly instead of dropping the layer.
  const modelClips = project.clips.filter(
    (clip) => clip.kind === 'model' || (!!clip.assetId && assets[clip.assetId]?.kind === 'model'),
  )
  if (modelClips.length) {
    return {
      plan: emptyPlan(options, duration),
      media: [],
      warnings: [],
      blocked:
        (modelClips.length === 1 ? 'This project has a 3D layer.' : `This project has ${modelClips.length} 3D layers.`) +
        ' A 3D layer stays in the tab for now: REC cannot draw WebGL. Use the in-tab export, or remove the 3D layer.',
    }
  }

  if (project.bg.kind === 'blur') {
    warn('the blurred background is drawn as a solid colour on device')
  }

  const addMedia = (asset: Asset) => {
    if (media.has(asset.id)) return
    if (asset.kind === 'model') return // a 3D layer already blocked the plan
    const kind: 'video' | 'image' | 'audio' =
      asset.kind === 'video' ? 'video' : asset.kind === 'image' ? 'image' : 'audio'
    media.set(asset.id, {
      assetId: sanitizeId(asset.id),
      sourceId: asset.id,
      kind,
      role: 'media',
      name: asset.name,
      size: asset.file?.size ?? 0,
    })
  }

  // The canvas renderer paints the tracks in reverse order: index 0 of the
  // track list is the top lane, so it is drawn last.
  const paintOrder = [...project.tracks].reverse().filter((track) => track.kind !== 'audio' && !track.hidden)

  for (const track of paintOrder) {
    const clips = project.clips.filter((clip) => clip.trackId === track.id).sort((a, b) => a.start - b.start)
    for (const clip of clips) {
      if (clip.duration <= 0.01) continue

      if (clip.kind === 'media') {
        const asset = clip.assetId ? assets[clip.assetId] : null
        if (!asset) {
          warn('a clip has no media and was skipped')
          continue
        }
        if (asset.kind === 'audio') {
          warn('an audio clip is on a picture track and was skipped')
          continue
        }
        addMedia(asset)
        let span = clip.duration
        let speed = clip.speed > 0 ? clip.speed : 1
        if (asset.kind === 'video' && asset.duration > 0) {
          const available = Math.max(0.05, asset.duration - clip.in) / speed
          if (available < span) {
            span = Math.max(0.05, available)
            warn('a video clip is shorter than the timeline shows it')
          }
        }
        layers.push({
          id: clip.id,
          type: 'media',
          kind: asset.kind === 'video' ? 'video' : 'image',
          assetId: sanitizeId(asset.id),
          start: round(clip.start),
          duration: round(span),
          in: round(Math.max(0, clip.in)),
          speed,
          opacity: clip.opacity,
          fadeIn: 0,
          fadeOut: 0,
          transform: { ...clip.transform },
          sourceWidth: asset.width || options.width,
          sourceHeight: asset.height || options.height,
        })
        if (clip.look !== 'none') warn('looks (colour grades) are not applied on device')
        if (!isNeutralAdjust(clip)) warn('colour adjustments are not applied on device')
        if (clip.transition.type !== 'none') warn('transitions render as hard cuts on device')
        if (clip.fx && (clip.fx.in !== 'none' || clip.fx.out !== 'none' || clip.fx.loop !== 'none')) {
          warn('clip motion effects are not applied on device')
        }
        continue
      }

      if (clip.kind === 'svg' && clip.svg) warn('SVG marks render as a still image on device')
      if (clip.kind === 'graphic' && clip.graphic) warn('motion graphics render as a still image on device')
      if (clip.kind === 'poster' && clip.poster) warn('posters are not replicated exactly on device')
      if (clip.kind === 'arrow') warn('arrows render as a still picture on device')
      if (clip.kind === 'text' && clip.text && clip.text.animation !== 'fade') {
        warn('title animations render as a still title with a short fade')
      }

      const spriteId = sanitizeId(`sprite-${clip.id}`)
      if (!clip.text && !clip.shape && !clip.graphic && !clip.svg && !clip.poster && !clip.arrow) {
        warn('a clip type is not supported on device and was skipped')
        continue
      }
      if (clip.kind === 'shape') warn('shape blend modes are not applied on device')
      if (clip.kind === 'model') continue // blocked above; never streams a model file
      media.set(spriteId, {
        assetId: spriteId,
        sourceId: clip.id,
        kind: 'image',
        role: 'sprite',
        name: `${clip.name || clip.kind}.png`,
        clipId: clip.id,
        size: 0,
      })
      const isText = clip.kind === 'text'
      layers.push({
        id: clip.id,
        type: 'sprite',
        assetId: spriteId,
        start: round(clip.start),
        duration: round(clip.duration),
        in: 0,
        speed: 1,
        opacity: 100,
        fadeIn: isText ? 0.3 : 0,
        fadeOut: isText ? 0.3 : 0,
        transform: { x: 0, y: 0, scale: 100, rotation: 0, cropTop: 0, cropRight: 0, cropBottom: 0, cropLeft: 0 },
        sourceWidth: options.width,
        sourceHeight: options.height,
      })
    }
  }

  // Audio comes from video and audio clips on lanes that are not muted.
  for (const track of project.tracks) {
    if (track.muted) continue
    const clips = project.clips.filter((clip) => clip.trackId === track.id)
    for (const clip of clips) {
      if (clip.kind !== 'media' || !clip.assetId || clip.volume <= 0) continue
      const asset = assets[clip.assetId]
      if (!asset || (asset.kind !== 'video' && asset.kind !== 'audio')) continue
      addMedia(asset)
      let span = clip.duration
      if (asset.kind === 'audio' && asset.duration > 0) {
        const available = Math.max(0.05, asset.duration - clip.in) / Math.max(0.0625, clip.speed)
        span = Math.min(span, available)
      }
      audio.push({
        assetId: sanitizeId(asset.id),
        start: round(clip.start),
        in: round(Math.max(0, clip.in)),
        duration: round(span),
        speed: clip.speed > 0 ? clip.speed : 1,
        volume: clip.volume,
        fadeIn: 0,
        fadeOut: 0,
      })
    }
  }

  const warnings = [...notes.entries()].map(([message, count]) =>
    count > 1 ? `${message} (${count} clips)` : message,
  )

  return {
    plan: {
      width: options.width,
      height: options.height,
      fps: options.fps,
      duration: round(duration),
      background: project.bg.color || '#0b0b10',
      quality: options.quality,
      layers,
      audio: { sampleRate: 48000, clips: audio },
    },
    media: [...media.values()],
    warnings,
    blocked: null,
  }
}

function emptyPlan(options: RecBuildOptions, duration: number): RecPlan {
  return {
    width: options.width,
    height: options.height,
    fps: options.fps,
    duration: Math.max(0, round(duration)),
    background: '#0b0b10',
    quality: options.quality,
    layers: [],
    audio: { sampleRate: 48000, clips: [] },
  }
}

/* --------------------------------------------------------- client types */

export type RecCapabilities = {
  protocol: number
  video: string
  audio: string
  text: string
  shapes: string
  keyframes: string
  '3d': string
  transitions: string
}

export type RecInfo = {
  app: string
  version: string
  protocol: number
  capabilities: RecCapabilities
  ffmpeg: { found: boolean; version: string | null; missingEncoders: string[] }
  host: { freeRamMB: number | null; platform: string; cpuCount: number }
  limits: { maxPixels: number; maxFrames: number; threads: number }
  output: { dir: string; writable: boolean }
  paired: boolean
}

export type RecProgress = {
  frame: number
  totalFrames: number
  percent: number
  fps: number
  speed: number
  elapsedSeconds: number
  etaSeconds: number | null
  bytes: number
}

export type RecResult = {
  path: string
  bytes: number
  seconds: number
  frames: number
  width: number
  height: number
  duration: number
  fps: number
}
