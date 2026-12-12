import { uid } from '../lib/utils'
import type { Adjustments, AspectId, TransitionKind } from '../lib/looks'
import { NEUTRAL_ADJUST, aspectRatio } from '../lib/looks'
import { DEFAULT_FX, type ClipFx, type TextAnimation } from '../lib/animations'
import { DEFAULT_GRAPHIC, type GraphicProps } from '../lib/graphics'
import { DEFAULT_POSTER, type PosterSpec } from '../lib/posters'
import { DEFAULT_SVG, type SvgProps } from '../lib/svg'
import { DEFAULT_MODEL, type ModelProps } from '../lib/model3d'

export type { TextAnimation }
export type { ModelProps }

/** The one file-picker contract for every media import path. */
export const MEDIA_ACCEPT =
  'video/*,image/*,audio/*,.glb,.gltf,.obj,model/gltf-binary,model/gltf+json'

export type AssetKind = 'video' | 'image' | 'audio' | 'model'

export type Asset = {
  id: string
  name: string
  kind: AssetKind
  url: string
  file: File
  duration: number
  width: number
  height: number
  thumbs: string[]
}

export type TrackKind = 'video' | 'audio' | 'text'

export type Track = {
  id: string
  name: string
  kind: TrackKind
  muted: boolean
  hidden: boolean
}

export type ClipTransform = {
  x: number
  y: number
  scale: number
  rotation: number
  cropTop: number
  cropRight: number
  cropBottom: number
  cropLeft: number
}

export type TextAnimationName = TextAnimation

export type TextProps = {
  text: string
  /** A font id from src/lib/fonts.ts. The old ids sans, serif and mono still work. */
  fontFamily: string
  fontSize: number
  fontWeight: number
  color: string
  align: 'left' | 'center' | 'right'
  x: number
  y: number
  background: string
  shadow: boolean
  uppercase: boolean
  letterSpacing: number
  lineHeight: number
  animation: TextAnimation
  italic: boolean
}

export type ShapeProps = {
  kind: 'rect' | 'ellipse' | 'line' | 'star' | 'triangle' | 'hexagon' | 'diamond' | 'ring' | 'cross' | 'burst' | 'pill'
  color: string
  width: number
  height: number
  x: number
  y: number
  rotation: number
  opacity: number
  radius: number
  blend: 'normal' | 'screen' | 'multiply' | 'overlay'
}

export type ArrowProps = {
  /** Start and end in frame fractions: 0 is the left/top edge, 1 the right/bottom. */
  x1: number
  y1: number
  x2: number
  y2: number
  color: string
  /** Percent of the frame height. */
  thickness: number
  /** Percent of the frame height. */
  headSize: number
  opacity: number
  /** Degrees around the start point. */
  rotation: number
}

export type ClipKind = 'media' | 'text' | 'shape' | 'graphic' | 'svg' | 'poster' | 'model' | 'arrow'

export type Clip = {
  id: string
  trackId: string
  kind: ClipKind
  assetId?: string
  name: string
  start: number
  duration: number
  /** source offset in seconds */
  in: number
  speed: number
  volume: number
  opacity: number
  look: string
  lookIntensity: number
  adjustments: Adjustments
  transform: ClipTransform
  transition: { type: TransitionKind; duration: number }
  /** Entrance, exit and loop motion for the whole clip. */
  fx: ClipFx
  text?: TextProps
  shape?: ShapeProps
  graphic?: GraphicProps
  svg?: SvgProps
  /** A deterministic still rendered locally — Director's Motion Lab output. */
  poster?: PosterSpec
  /** A 3D model layer, rendered live and into the export. */
  model?: ModelProps
  /** A line plus head drawn over anything below it. */
  arrow?: ArrowProps
}

export type Project = {
  version: 1
  name: string
  aspect: AspectId
  fps: number
  bg: { kind: 'color' | 'blur'; color: string }
  tracks: Track[]
  clips: Clip[]
  updatedAt: number
}

export const DEFAULT_TRANSFORM: ClipTransform = {
  x: 0,
  y: 0,
  scale: 100,
  rotation: 0,
  cropTop: 0,
  cropRight: 0,
  cropBottom: 0,
  cropLeft: 0,
}

export const DEFAULT_TEXT: TextProps = {
  text: 'Your title here',
  fontFamily: 'sans',
  fontSize: 8,
  fontWeight: 600,
  color: '#fdfaf2',
  align: 'center',
  x: 0.5,
  y: 0.5,
  background: 'transparent',
  shadow: true,
  uppercase: false,
  letterSpacing: 0,
  lineHeight: 1.12,
  animation: 'fade',
  italic: false,
}

export const DEFAULT_ARROW: ArrowProps = {
  x1: 0.3,
  y1: 0.42,
  x2: 0.62,
  y2: 0.58,
  color: '#c8ff4d',
  thickness: 0.5,
  headSize: 2.4,
  opacity: 100,
  rotation: 0,
}

export const DEFAULT_SHAPE: ShapeProps = {
  kind: 'rect',
  color: '#c8ff4d',
  width: 28,
  height: 18,
  x: 0.5,
  y: 0.5,
  rotation: 0,
  opacity: 100,
  radius: 12,
  blend: 'normal',
}

export const baseTracks = (): Track[] => [
  { id: 'text', name: 'Text', kind: 'text', muted: false, hidden: false },
  { id: 'overlay', name: 'Overlay', kind: 'video', muted: false, hidden: false },
  { id: 'video', name: 'Video 1', kind: 'video', muted: false, hidden: false },
  { id: 'audio', name: 'Audio', kind: 'audio', muted: false, hidden: false },
]

export function createProject(name = 'Untitled cut'): Project {
  return {
    version: 1,
    name,
    aspect: '16:9',
    fps: 30,
    bg: { kind: 'color', color: '#0b0b10' },
    tracks: baseTracks(),
    clips: [],
    updatedAt: Date.now(),
  }
}

export function makeMediaClip(
  asset: Asset,
  trackId: string,
  start: number,
  extras: Partial<Clip> = {},
): Clip {
  return {
    id: uid(),
    trackId,
    kind: 'media',
    assetId: asset.id,
    name: asset.name,
    start,
    duration: asset.kind === 'image' ? 5 : Math.min(asset.duration || 5, 600),
    in: 0,
    speed: 1,
    volume: 100,
    opacity: 100,
    look: 'none',
    lookIntensity: 100,
    adjustments: { ...NEUTRAL_ADJUST },
    transform: { ...DEFAULT_TRANSFORM },
    transition: { type: 'none', duration: 0.6 },
    fx: { ...DEFAULT_FX },
    ...extras,
  }
}

export function makeTextClip(start: number, text: Partial<TextProps> = {}, duration = 4): Clip {
  return {
    id: uid(),
    trackId: 'text',
    kind: 'text',
    name: (text.text ?? DEFAULT_TEXT.text).slice(0, 26) || 'Text',
    start,
    duration,
    in: 0,
    speed: 1,
    volume: 100,
    opacity: 100,
    look: 'none',
    lookIntensity: 100,
    adjustments: { ...NEUTRAL_ADJUST },
    transform: { ...DEFAULT_TRANSFORM },
    transition: { type: 'none', duration: 0.6 },
    fx: { ...DEFAULT_FX },
    text: { ...DEFAULT_TEXT, ...text },
  }
}

export function makeShapeClip(start: number, shape: Partial<ShapeProps> = {}, duration = 4): Clip {
  return {
    id: uid(),
    trackId: 'overlay',
    kind: 'shape',
    name: shape.kind ? `${shape.kind[0].toUpperCase()}${shape.kind.slice(1)}` : 'Shape',
    start,
    duration,
    in: 0,
    speed: 1,
    volume: 100,
    opacity: 100,
    look: 'none',
    lookIntensity: 100,
    adjustments: { ...NEUTRAL_ADJUST },
    transform: { ...DEFAULT_TRANSFORM },
    transition: { type: 'none', duration: 0.6 },
    fx: { ...DEFAULT_FX },
    shape: { ...DEFAULT_SHAPE, ...shape },
  }
}

export function makeGraphicClip(
  start: number,
  graphic: Partial<GraphicProps> = {},
  duration = 6,
  trackId = 'overlay',
): Clip {
  const props = { ...DEFAULT_GRAPHIC, ...graphic }
  return {
    id: uid(),
    trackId,
    kind: 'graphic',
    name: `${props.preset.replace(/-/g, ' ')}`,
    start,
    duration,
    in: 0,
    speed: 1,
    volume: 100,
    opacity: 100,
    look: 'none',
    lookIntensity: 100,
    adjustments: { ...NEUTRAL_ADJUST },
    transform: { ...DEFAULT_TRANSFORM },
    transition: { type: 'none', duration: 0.6 },
    fx: { ...DEFAULT_FX },
    graphic: props,
  }
}

export function makePosterClip(
  start: number,
  poster: Partial<PosterSpec> = {},
  duration = 5,
  trackId = 'overlay',
): Clip {
  const props: PosterSpec = { ...DEFAULT_POSTER, ...poster }
  return {
    id: uid(),
    trackId,
    kind: 'poster',
    name: (props.title || DEFAULT_POSTER.title).slice(0, 32),
    start,
    duration,
    in: 0,
    speed: 1,
    volume: 100,
    opacity: 100,
    look: 'none',
    lookIntensity: 100,
    adjustments: { ...NEUTRAL_ADJUST },
    transform: { ...DEFAULT_TRANSFORM },
    transition: { type: 'none', duration: 0.6 },
    fx: { ...DEFAULT_FX },
    poster: props,
  }
}

export function makeSvgClip(
  start: number,
  svg: Partial<SvgProps> = {},
  duration = 5,
  trackId = 'overlay',
): Clip {
  const props = { ...DEFAULT_SVG, ...svg }
  return {
    id: uid(),
    trackId,
    kind: 'svg',
    name: svg.template && svg.template !== 'custom' ? svg.template.replace(/-/g, ' ') : 'SVG mark',
    start,
    duration,
    in: 0,
    speed: 1,
    volume: 100,
    opacity: 100,
    look: 'none',
    lookIntensity: 100,
    adjustments: { ...NEUTRAL_ADJUST },
    transform: { ...DEFAULT_TRANSFORM },
    transition: { type: 'none', duration: 0.6 },
    fx: { ...DEFAULT_FX },
    svg: props,
  }
}

export function makeModelClip(
  asset: Asset,
  start: number,
  trackId = 'video',
  duration = 6,
): Clip {
  return {
    id: uid(),
    trackId,
    kind: 'model',
    assetId: asset.id,
    name: asset.name.replace(/\.[^.]+$/, '').slice(0, 32) || '3D model',
    start,
    duration,
    in: 0,
    speed: 1,
    volume: 100,
    opacity: 100,
    look: 'none',
    lookIntensity: 100,
    adjustments: { ...NEUTRAL_ADJUST },
    transform: { ...DEFAULT_TRANSFORM },
    transition: { type: 'none', duration: 0.6 },
    fx: { ...DEFAULT_FX },
    model: { ...DEFAULT_MODEL, cameraStart: { ...DEFAULT_MODEL.cameraStart }, cameraEnd: { ...DEFAULT_MODEL.cameraEnd } },
  }
}

export function makeArrowClip(start: number, arrow: Partial<ArrowProps> = {}, duration = 4): Clip {
  const shape = { ...DEFAULT_ARROW, ...arrow }
  return {
    id: uid(),
    trackId: 'overlay',
    kind: 'arrow',
    name: 'Arrow',
    start,
    duration,
    in: 0,
    speed: 1,
    volume: 100,
    opacity: 100,
    look: 'none',
    lookIntensity: 100,
    adjustments: { ...NEUTRAL_ADJUST },
    transform: { ...DEFAULT_TRANSFORM },
    transition: { type: 'none', duration: 0.6 },
    fx: { ...DEFAULT_FX },
    arrow: shape,
  }
}

export const projectDuration = (project: Project) =>
  project.clips.reduce((max, c) => Math.max(max, c.start + c.duration), 0)

export const clipEnd = (clip: Clip) => clip.start + clip.duration

export const trackById = (project: Project, id: string) => project.tracks.find((t) => t.id === id)

export const clipsOnTrack = (project: Project, trackId: string) =>
  project.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start)

/** Where the next clip should land on a track without covering anything. */
export function nextFreeStart(
  project: Project,
  trackId: string,
  at?: number,
  duration = 0.25,
) {
  const clips = clipsOnTrack(project, trackId)
  const lastEnd = clips.reduce((max, c) => Math.max(max, clipEnd(c)), 0)
  if (at == null) return lastEnd
  let candidate = Math.max(0, at)
  // If the requested spot is taken, slide past the blocking clip and try the
  // next gap. Check the full duration, not just the first quarter second.
  for (let guard = 0; guard <= clips.length; guard++) {
    const collision = clips.find(
      (c) => candidate < clipEnd(c) - 0.001 && candidate + duration > c.start + 0.001,
    )
    if (!collision) return candidate
    candidate = Math.max(candidate + 0.01, clipEnd(collision))
  }
  return Math.max(candidate, lastEnd)
}

/** True when a clip can occupy this lane without covering another clip. */
export function canPlaceClip(
  project: Project,
  trackId: string,
  start: number,
  duration: number,
  excludeId?: string,
) {
  if (duration <= 0) return true
  return !project.clips.some(
    (c) =>
      c.trackId === trackId &&
      c.id !== excludeId &&
      start < clipEnd(c) - 0.001 &&
      start + duration > c.start + 0.001,
  )
}

export function outputSize(aspect: AspectId, quality: 720 | 1080 | 1440 | 2160) {
  const ratio = aspectRatio(aspect)
  const h = quality
  const w = Math.round((h * ratio) / 2) * 2
  return { w, h }
}

/** Which clips contribute a frame at `time`, including the outgoing clip of a transition. */
export function activeClipsAt(project: Project, time: number): { clip: Clip; incoming: boolean }[] {
  const result: { clip: Clip; incoming: boolean }[] = []
  for (const track of project.tracks) {
    if (track.kind === 'audio' || track.hidden) continue
    const clips = clipsOnTrack(project, track.id)
    for (let i = 0; i < clips.length; i++) {
      const clip = clips[i]
      if (time >= clip.start && time < clipEnd(clip) - 0.0001) {
        result.push({ clip, incoming: true })
      }
      // outgoing clip during the next clip's transition
      const next = clips[i + 1]
      if (
        next &&
        next.transition.type !== 'none' &&
        next.transition.duration > 0 &&
        Math.abs(next.start - clipEnd(clip)) < 0.08 &&
        time >= next.start &&
        time < next.start + next.transition.duration
      ) {
        result.push({ clip, incoming: false })
      }
    }
  }
  return result
}

/** Audio-only clips under the playhead. Visual rendering ignores these lanes. */
export function audioClipsAt(project: Project, time: number): Clip[] {
  const result: Clip[] = []
  for (const track of project.tracks) {
    if (track.kind !== 'audio' || track.hidden) continue
    for (const clip of clipsOnTrack(project, track.id)) {
      if (time >= clip.start && time < clipEnd(clip) - 0.0001) result.push(clip)
    }
  }
  return result
}

export function sourceTimeAt(clip: Clip, time: number) {
  return Math.max(0, clip.in + (time - clip.start) * clip.speed)
}

export function transitionProgress(clip: Clip, time: number) {
  if (clip.transition.type === 'none' || clip.transition.duration <= 0) return 1
  return Math.min(1, Math.max(0, (time - clip.start) / clip.transition.duration))
}

export function previousClip(project: Project, clip: Clip): Clip | null {
  const clips = clipsOnTrack(project, clip.trackId)
  const idx = clips.findIndex((c) => c.id === clip.id)
  if (idx <= 0) return null
  const prev = clips[idx - 1]
  return Math.abs(clipEnd(prev) - clip.start) < 0.12 ? prev : null
}


