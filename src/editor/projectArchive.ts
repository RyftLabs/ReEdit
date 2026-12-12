import type { ArrowProps, Asset, AssetKind, Clip, Project, TextProps, TrackKind } from './model'
import { DEFAULT_ARROW, DEFAULT_SHAPE, DEFAULT_TEXT, DEFAULT_TRANSFORM } from './model'
import {
  DEFAULT_MODEL,
  MODEL_BACKGROUNDS,
  MODEL_EASINGS,
  type CameraPose,
  type ModelProps,
} from '../lib/model3d'
import { ASPECTS, NEUTRAL_ADJUST, TRANSITIONS, type AspectId, type TransitionKind } from '../lib/looks'
import { DEFAULT_FX, FX_IDS, TEXT_ANIMATIONS, type ClipFx, type FxId } from '../lib/animations'
import { DEFAULT_GRAPHIC, GRAPHIC_IDS, type GraphicProps } from '../lib/graphics'
import {
  DEFAULT_POSTER,
  POSTER_STYLE_IDS,
  type PosterSpec,
} from '../lib/posters'
import {
  DEFAULT_SVG,
  SVG_ANIMATION_IDS,
  SVG_TEMPLATES,
  sanitizeSvg,
  type SvgAnimation,
  type SvgProps,
} from '../lib/svg'
import { resolveFontId } from '../lib/fonts'
import { RYF_MAX_BYTES, RyfError, openRyf, sealRyf, sanitizeRyfName } from '../lib/ryf'
import { createZip, readZip } from '../lib/zip'
import { clamp, formatBytes } from '../lib/utils'

export type ProjectArchiveAsset = {
  id: string
  name: string
  kind: AssetKind
  type: string
  entry: string
  bytes: number
  duration: number
  width: number
  height: number
  thumbs: string[]
  file: File
}

type ArchiveAssetMeta = Omit<ProjectArchiveAsset, 'file'>

type ProjectArchiveManifest = {
  format: 'reedit-project'
  version: 1
  app: 'ReEdit'
  createdAt: string
  project: Project
  assets: ArchiveAssetMeta[]
}

export type ArchivePhase = 'packing' | 'encrypting' | 'decrypting' | 'unpacking'

export class ProjectArchiveError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProjectArchiveError'
  }
}

const encoder = new TextEncoder()
const ARCHIVE_FORMAT = 'reedit-project'
const ARCHIVE_VERSION = 1
const PROJECT_ENTRY = 'project.json'

function extensionFor(asset: Asset): string {
  const named = asset.name.match(/\.([a-z0-9]{1,8})$/i)?.[1]
  if (named) return named.toLowerCase()
  const type = asset.file.type
  if (type === 'video/mp4') return 'mp4'
  if (type === 'video/webm') return 'webm'
  if (type === 'audio/mpeg') return 'mp3'
  if (type === 'audio/wav' || type === 'audio/x-wav') return 'wav'
  if (type === 'audio/webm') return 'webm'
  if (type === 'image/jpeg') return 'jpg'
  if (type === 'image/png') return 'png'
  if (type === 'image/webp') return 'webp'
  if (type === 'image/gif') return 'gif'
  return 'bin'
}

function archiveBase(name: string): string {
  return (
    name
      .trim()
      .replace(/\.ryf$/i, '')
      .replace(/[^a-z0-9-_]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 70) || 'reedit-project'
  )
}

export function projectArchiveFilename(name: string): string {
  return `${archiveBase(name)}.ryf`
}

/** Build the complete project bundle and seal it as an RYF v1 archive. */
export async function createProjectArchive(
  project: Project,
  assets: Record<string, Asset>,
  passphrase: string,
  onPhase?: (phase: ArchivePhase) => void,
): Promise<{ blob: Blob; filename: string; fileCount: number }> {
  onPhase?.('packing')
  const list = Object.values(assets)
  const entries: { name: string; data: Uint8Array }[] = []
  const metas: ArchiveAssetMeta[] = []
  let sourceBytes = 0

  for (let i = 0; i < list.length; i++) {
    const asset = list[i]
    const bytes = new Uint8Array(await asset.file.arrayBuffer())
    sourceBytes += bytes.length
    if (sourceBytes > RYF_MAX_BYTES - 2 * 1024 * 1024) {
      throw new RyfError(
        'FILE_TOO_LARGE',
        `This project's source media is ${formatBytes(sourceBytes)}. An RYF archive must stay under 256 MB; remove unused media and try again.`,
      )
    }
    const safeId = asset.id.replace(/[^a-z0-9]/gi, '') || `asset-${i}`
    const entry = `media/${safeId}.${extensionFor(asset)}`
    entries.push({ name: entry, data: bytes })
    metas.push({
      id: asset.id,
      name: sanitizeRyfName(asset.name),
      kind: asset.kind,
      type: asset.file.type || '',
      entry,
      bytes: bytes.length,
      duration: asset.duration,
      width: asset.width,
      height: asset.height,
      thumbs: asset.thumbs,
    })
  }

  const manifest: ProjectArchiveManifest = {
    format: ARCHIVE_FORMAT,
    version: ARCHIVE_VERSION,
    app: 'ReEdit',
    createdAt: new Date().toISOString(),
    project,
    assets: metas,
  }
  entries.unshift({ name: PROJECT_ENTRY, data: encoder.encode(JSON.stringify(manifest)) })
  const zip = createZip(entries)
  if (zip.size > RYF_MAX_BYTES) {
    throw new RyfError('FILE_TOO_LARGE', 'This project archive would be larger than 256 MB.')
  }

  onPhase?.('encrypting')
  const sealed = await sealRyf(
    zip,
    passphrase,
    `${archiveBase(project.name)}.reedit.zip`,
    'application/zip',
  )
  return {
    blob: sealed,
    filename: projectArchiveFilename(project.name),
    fileCount: list.length,
  }
}

/* ------------------------------------------------------------------ import */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function asKind(value: unknown): AssetKind | null {
  return value === 'video' || value === 'image' || value === 'audio' || value === 'model'
    ? value
    : null
}

function asTrackKind(value: unknown): TrackKind | null {
  return value === 'video' || value === 'audio' || value === 'text' ? value : null
}

function normalizeAssets(value: unknown): ArchiveAssetMeta[] {
  if (!Array.isArray(value)) throw new ProjectArchiveError('The project archive has no media list.')
  if (value.length > 2048) throw new ProjectArchiveError('The project archive has too many media files.')

  const seen = new Set<string>()
  const seenEntries = new Set<string>()
  return value.map((raw) => {
    if (!isRecord(raw)) throw new ProjectArchiveError('The project archive has invalid media data.')
    const id = asString(raw.id)
    const kind = asKind(raw.kind)
    const entry = asString(raw.entry)
    if (!id || !kind || !entry || !entry.startsWith('media/')) {
      throw new ProjectArchiveError('The project archive has invalid media data.')
    }
    if (seen.has(id) || seenEntries.has(entry)) {
      throw new ProjectArchiveError('The project archive has duplicate media entries.')
    }
    seen.add(id)
    seenEntries.add(entry)
    const bytes = asNumber(raw.bytes, -1)
    if (!Number.isSafeInteger(bytes) || bytes < 0) {
      throw new ProjectArchiveError('The project archive has an invalid media length.')
    }
    const rawType = asString(raw.type).slice(0, 255)
    const safeType = /^[a-z0-9.+-]+\/[a-z0-9.+-]+(?:\s*;.*)?$/i.test(rawType) ? rawType : ''
    return {
      id,
      name: sanitizeRyfName(asString(raw.name, 'media')),
      kind,
      type: safeType,
      entry,
      bytes,
      duration: Math.max(0, asNumber(raw.duration, 0)),
      width: Math.max(0, asNumber(raw.width, 0)),
      height: Math.max(0, asNumber(raw.height, 0)),
      thumbs: Array.isArray(raw.thumbs)
        ? raw.thumbs.filter((t): t is string => typeof t === 'string').slice(0, 24)
        : [],
    }
  })
}

const DEFAULT_CLIP: Omit<Clip, 'id' | 'trackId' | 'kind' | 'name' | 'start' | 'duration'> = {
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
}

function transitionKind(value: unknown): TransitionKind {
  return TRANSITIONS.some((t) => t.id === value) ? (value as TransitionKind) : 'none'
}

function normalizeText(value: Record<string, unknown>): TextProps {
  const align = value.align
  const animation = value.animation
  return {
    text: asString(value.text, DEFAULT_TEXT.text),
    fontFamily: resolveFontId(asString(value.fontFamily, 'sans')),
    fontSize: clamp(asNumber(value.fontSize, DEFAULT_TEXT.fontSize), 1, 30),
    fontWeight: clamp(asNumber(value.fontWeight, DEFAULT_TEXT.fontWeight), 300, 800),
    color: asString(value.color, DEFAULT_TEXT.color),
    align: align === 'left' || align === 'right' ? align : 'center',
    x: clamp(asNumber(value.x, DEFAULT_TEXT.x), 0, 1),
    y: clamp(asNumber(value.y, DEFAULT_TEXT.y), 0, 1),
    background: asString(value.background, DEFAULT_TEXT.background),
    shadow: value.shadow !== false,
    uppercase: value.uppercase === true,
    letterSpacing: clamp(asNumber(value.letterSpacing, DEFAULT_TEXT.letterSpacing), 0, 30),
    lineHeight: clamp(asNumber(value.lineHeight, DEFAULT_TEXT.lineHeight), 0.8, 2),
    animation: TEXT_ANIMATIONS.some((a) => a.id === animation)
      ? (animation as TextProps['animation'])
      : 'fade',
    italic: value.italic === true,
  }
}

function normalizeShape(value: Record<string, unknown>): NonNullable<Clip['shape']> {
  const kind = value.kind
  const blend = value.blend
  return {
    kind:
      kind === 'ellipse' ||
      kind === 'line' ||
      kind === 'star' ||
      kind === 'triangle' ||
      kind === 'hexagon' ||
      kind === 'diamond' ||
      kind === 'ring' ||
      kind === 'cross' ||
      kind === 'burst' ||
      kind === 'pill'
        ? kind
        : 'rect',
    color: asString(value.color, DEFAULT_SHAPE.color),
    width: clamp(asNumber(value.width, DEFAULT_SHAPE.width), 1, 150),
    height: clamp(asNumber(value.height, DEFAULT_SHAPE.height), 1, 150),
    x: clamp(asNumber(value.x, DEFAULT_SHAPE.x), 0, 1),
    y: clamp(asNumber(value.y, DEFAULT_SHAPE.y), 0, 1),
    rotation: clamp(asNumber(value.rotation, DEFAULT_SHAPE.rotation), -180, 180),
    opacity: clamp(asNumber(value.opacity, DEFAULT_SHAPE.opacity), 0, 100),
    radius: clamp(asNumber(value.radius, DEFAULT_SHAPE.radius), 0, 50),
    blend:
      blend === 'screen' || blend === 'multiply' || blend === 'overlay' ? blend : 'normal',
  }
}

function normalizePose(value: unknown, fallback: CameraPose): CameraPose {
  const raw = isRecord(value) ? value : {}
  return {
    azimuth: clamp(asNumber(raw.azimuth, fallback.azimuth), -180, 180),
    elevation: clamp(asNumber(raw.elevation, fallback.elevation), -85, 85),
    distance: clamp(asNumber(raw.distance, fallback.distance), 0.2, 4),
  }
}

function normalizeModel(value: Record<string, unknown>): ModelProps {
  const pick = <T extends string>(raw: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(raw as T) ? (raw as T) : fallback
  const light = pick(value.light, ['studio', 'key', 'flat'] as const, DEFAULT_MODEL.light)
  const background = pick(
    value.background,
    MODEL_BACKGROUNDS.map((bg) => bg.id),
    DEFAULT_MODEL.background,
  )
  const quality = pick(value.quality, ['low', 'medium', 'high'] as const, DEFAULT_MODEL.quality)
  const easing = pick(
    value.easing,
    MODEL_EASINGS.map((curve) => curve.id),
    DEFAULT_MODEL.easing,
  )
  const colour = asString(value.bgColor, DEFAULT_MODEL.bgColor)
  return {
    positionX: clamp(asNumber(value.positionX, 0), -400, 400),
    positionY: clamp(asNumber(value.positionY, 0), -400, 400),
    rotationX: clamp(asNumber(value.rotationX, 0), -360, 360),
    rotationY: clamp(asNumber(value.rotationY, 0), -360, 360),
    rotationZ: clamp(asNumber(value.rotationZ, 0), -360, 360),
    scale: clamp(asNumber(value.scale, 100), 5, 800),
    turntable: value.turntable === true,
    turntableSpeed: clamp(asNumber(value.turntableSpeed, DEFAULT_MODEL.turntableSpeed), 0.5, 180),
    animation: Math.round(asNumber(value.animation, -1)),
    animationSpeed: clamp(asNumber(value.animationSpeed, 1), 0.05, 8),
    animationOffset: Math.max(0, asNumber(value.animationOffset, 0)),
    cameraMove: value.cameraMove === true,
    cameraStart: normalizePose(value.cameraStart, DEFAULT_MODEL.cameraStart),
    cameraEnd: normalizePose(value.cameraEnd, DEFAULT_MODEL.cameraEnd),
    easing,
    light,
    lightStrength: clamp(asNumber(value.lightStrength, 100), 0, 300),
    background,
    bgColor: /^#[0-9a-f]{3,8}$/i.test(colour) ? colour : DEFAULT_MODEL.bgColor,
    quality,
  }
}

function normalizeArrow(value: Record<string, unknown>): ArrowProps {
  const colour = asString(value.color, DEFAULT_ARROW.color)
  return {
    x1: clamp(asNumber(value.x1, DEFAULT_ARROW.x1), 0, 1),
    y1: clamp(asNumber(value.y1, DEFAULT_ARROW.y1), 0, 1),
    x2: clamp(asNumber(value.x2, DEFAULT_ARROW.x2), 0, 1),
    y2: clamp(asNumber(value.y2, DEFAULT_ARROW.y2), 0, 1),
    color: /^#[0-9a-f]{3,8}$/i.test(colour) ? colour : DEFAULT_ARROW.color,
    thickness: clamp(asNumber(value.thickness, DEFAULT_ARROW.thickness), 0.02, 6),
    headSize: clamp(asNumber(value.headSize, DEFAULT_ARROW.headSize), 0.2, 20),
    opacity: clamp(asNumber(value.opacity, DEFAULT_ARROW.opacity), 0, 100),
    rotation: clamp(asNumber(value.rotation, 0), -180, 180),
  }
}

function normalizeFx(value: unknown): ClipFx {
  const raw = isRecord(value) ? value : {}
  const pick = (key: string): FxId => {
    const id = asString(raw[key], 'none')
    return FX_IDS.has(id as FxId) ? (id as FxId) : 'none'
  }
  return {
    in: pick('in'),
    out: pick('out'),
    loop: pick('loop'),
    amount: clamp(asNumber(raw.amount, 100), 0, 200),
    speed: clamp(asNumber(raw.speed, 1), 0.1, 4),
  }
}

function normalizeGraphic(value: Record<string, unknown>): GraphicProps {
  const preset = asString(value.preset, DEFAULT_GRAPHIC.preset)
  const colorsRaw = Array.isArray(value.colors) ? value.colors : []
  const colors = colorsRaw.filter((c): c is string => typeof c === 'string')
  const blend = asString(value.blend, DEFAULT_GRAPHIC.blend)
  const allowedBlend = ['normal', 'screen', 'multiply', 'overlay', 'soft-light', 'lighten']
  return {
    preset: GRAPHIC_IDS.has(preset) ? (preset as GraphicProps['preset']) : DEFAULT_GRAPHIC.preset,
    colors: [colors[0] ?? DEFAULT_GRAPHIC.colors[0], colors[1] ?? DEFAULT_GRAPHIC.colors[1]],
    background: asString(value.background, DEFAULT_GRAPHIC.background),
    density: clamp(asNumber(value.density, DEFAULT_GRAPHIC.density), 1, 10),
    speed: clamp(asNumber(value.speed, DEFAULT_GRAPHIC.speed), 0.1, 4),
    seed: clamp(Math.round(asNumber(value.seed, DEFAULT_GRAPHIC.seed)), 0, 99999),
    x: clamp(asNumber(value.x, DEFAULT_GRAPHIC.x), 0, 1),
    y: clamp(asNumber(value.y, DEFAULT_GRAPHIC.y), 0, 1),
    width: clamp(asNumber(value.width, DEFAULT_GRAPHIC.width), 1, 400),
    height: clamp(asNumber(value.height, DEFAULT_GRAPHIC.height), 1, 400),
    rotation: clamp(asNumber(value.rotation, 0), -180, 180),
    opacity: clamp(asNumber(value.opacity, 100), 0, 100),
    blend: allowedBlend.includes(blend) ? (blend as GraphicProps['blend']) : DEFAULT_GRAPHIC.blend,
  }
}

function normalizePoster(value: Record<string, unknown>): PosterSpec {
  const style = value.style
  const colorsRaw = Array.isArray(value.colors) ? value.colors : []
  const colors = colorsRaw.filter((c): c is string => typeof c === 'string')
  return {
    title: asString(value.title, DEFAULT_POSTER.title).slice(0, 64) || DEFAULT_POSTER.title,
    subtitle: asString(value.subtitle, DEFAULT_POSTER.subtitle).slice(0, 120),
    colors: [colors[0] ?? DEFAULT_POSTER.colors[0], colors[1] ?? DEFAULT_POSTER.colors[1]],
    style:
      typeof style === 'string' && POSTER_STYLE_IDS.has(style as PosterSpec['style'])
        ? (style as PosterSpec['style'])
        : DEFAULT_POSTER.style,
    seed: Math.round(clamp(asNumber(value.seed, DEFAULT_POSTER.seed), 0, 99999)),
  }
}

function normalizeSvg(value: Record<string, unknown>): SvgProps {
  const template = asString(value.template, DEFAULT_SVG.template)
  const valid = template === 'custom' || SVG_TEMPLATES.some((t) => t.id === template)
  const animation = asString(value.animation, DEFAULT_SVG.animation)
  const blend = asString(value.blend, DEFAULT_SVG.blend)
  const allowedBlend = ['normal', 'screen', 'multiply', 'overlay', 'soft-light', 'lighten']
  return {
    template: valid ? template : DEFAULT_SVG.template,
    markup: sanitizeSvg(asString(value.markup, '')).slice(0, 16000),
    tint: asString(value.tint, DEFAULT_SVG.tint),
    accent: asString(value.accent, DEFAULT_SVG.accent),
    x: clamp(asNumber(value.x, DEFAULT_SVG.x), 0, 1),
    y: clamp(asNumber(value.y, DEFAULT_SVG.y), 0, 1),
    width: clamp(asNumber(value.width, DEFAULT_SVG.width), 1, 400),
    height: clamp(asNumber(value.height, DEFAULT_SVG.height), 1, 400),
    rotation: clamp(asNumber(value.rotation, 0), -180, 180),
    opacity: clamp(asNumber(value.opacity, 100), 0, 100),
    blend: allowedBlend.includes(blend) ? (blend as SvgProps['blend']) : DEFAULT_SVG.blend,
    animation: SVG_ANIMATION_IDS.has(animation) ? (animation as SvgAnimation) : DEFAULT_SVG.animation,
    speed: clamp(asNumber(value.speed, DEFAULT_SVG.speed), 0.1, 4),
  }
}

function normalizeClip(
  value: unknown,
  tracks: Map<string, TrackKind>,
  assets: Map<string, AssetKind>,
): Clip {
  if (!isRecord(value)) throw new ProjectArchiveError('The project archive has an invalid clip.')
  const id = asString(value.id)
  const trackId = asString(value.trackId)
  const kind = value.kind
  const trackKind = tracks.get(trackId)
  if (
    !id ||
    !trackKind ||
    (kind !== 'media' &&
      kind !== 'text' &&
      kind !== 'shape' &&
      kind !== 'graphic' &&
      kind !== 'svg' &&
      kind !== 'poster' &&
      kind !== 'model' &&
      kind !== 'arrow')
  ) {
    throw new ProjectArchiveError('The project archive has an invalid clip.')
  }
  const start = asNumber(value.start, -1)
  const duration = asNumber(value.duration, -1)
  if (start < 0 || duration <= 0) {
    throw new ProjectArchiveError('The project archive has a clip with invalid timing.')
  }

  const assetId = kind === 'media' || kind === 'model' ? asString(value.assetId) : undefined
  const assetKind = assetId ? assets.get(assetId) : undefined
  if (kind === 'model') {
    if (!assetId || assetKind !== 'model' || trackKind !== 'video') {
      throw new ProjectArchiveError('The project archive has a 3D layer without its model file.')
    }
  }
  if (kind === 'media') {
    if (!assetId || !assetKind) {
      throw new ProjectArchiveError('The project archive references media that is not inside it.')
    }
    if (assetKind === 'audio' ? trackKind !== 'audio' : trackKind !== 'video') {
      throw new ProjectArchiveError('The project archive has media on an incompatible track.')
    }
  } else if (kind === 'text' && trackKind === 'audio') {
    throw new ProjectArchiveError('The project archive has a title on an audio track.')
  } else if (
    (kind === 'shape' ||
      kind === 'graphic' ||
      kind === 'svg' ||
      kind === 'poster' ||
      kind === 'model' ||
      kind === 'arrow') &&
    trackKind !== 'video'
  ) {
    throw new ProjectArchiveError('The project archive has a graphic on an incompatible track.')
  }

  const transition = isRecord(value.transition) ? value.transition : {}
  const adjustments = isRecord(value.adjustments) ? value.adjustments : {}
  const transform = isRecord(value.transform) ? value.transform : {}
  const normalizedAdjustments = { ...NEUTRAL_ADJUST }
  for (const key of Object.keys(normalizedAdjustments) as (keyof typeof normalizedAdjustments)[]) {
    normalizedAdjustments[key] = asNumber(adjustments[key], normalizedAdjustments[key])
  }
  const normalizedTransform = { ...DEFAULT_TRANSFORM }
  for (const key of Object.keys(normalizedTransform) as (keyof typeof normalizedTransform)[]) {
    normalizedTransform[key] = asNumber(transform[key], normalizedTransform[key])
  }

  const clip: Clip = {
    ...DEFAULT_CLIP,
    id,
    trackId,
    kind,
    name: asString(
      value.name,
      kind === 'text'
        ? 'Title'
        : kind === 'shape'
          ? 'Shape'
          : kind === 'graphic'
            ? 'Motion graphic'
            : kind === 'svg'
              ? 'SVG mark'
              : kind === 'poster'
                ? 'Poster still'
                : kind === 'model'
                  ? '3D layer'
                  : kind === 'arrow'
                    ? 'Arrow'
                    : 'Clip',
    ),
    start,
    duration,
    in: Math.max(0, asNumber(value.in, 0)),
    speed: clamp(asNumber(value.speed, 1), 0.0625, 16),
    volume: clamp(asNumber(value.volume, 100), 0, 100),
    opacity: clamp(asNumber(value.opacity, 100), 0, 100),
    look: asString(value.look, 'none'),
    lookIntensity: clamp(asNumber(value.lookIntensity, 100), 0, 100),
    adjustments: normalizedAdjustments,
    transform: normalizedTransform,
    transition: {
      type: transitionKind(transition.type),
      duration: clamp(asNumber(transition.duration, 0.6), 0.05, 10),
    },
    fx: normalizeFx(value.fx),
    assetId,
  }

  if (kind === 'text') {
    if (!isRecord(value.text)) {
      throw new ProjectArchiveError('The project archive has a title without text.')
    }
    clip.text = normalizeText(value.text)
  }
  if (kind === 'shape') {
    if (!isRecord(value.shape)) {
      throw new ProjectArchiveError('The project archive has a shape without styling.')
    }
    clip.shape = normalizeShape(value.shape)
  }
  if (kind === 'graphic') {
    clip.graphic = normalizeGraphic(isRecord(value.graphic) ? value.graphic : {})
  }
  if (kind === 'svg') {
    clip.svg = normalizeSvg(isRecord(value.svg) ? value.svg : {})
  }
  if (kind === 'poster') {
    clip.poster = normalizePoster(isRecord(value.poster) ? value.poster : {})
  }
  if (kind === 'model') {
    clip.model = normalizeModel(isRecord(value.model) ? value.model : {})
  }
  if (kind === 'arrow') {
    clip.arrow = normalizeArrow(isRecord(value.arrow) ? value.arrow : {})
  }
  return clip
}

function normalizeProject(
  value: unknown,
  assetKinds: Map<string, AssetKind>,
): Project {
  if (!isRecord(value)) throw new ProjectArchiveError('The project archive has no timeline.')
  if (value.version !== 1) throw new ProjectArchiveError('This project version is not supported.')
  if (!Array.isArray(value.tracks) || value.tracks.length === 0) {
    throw new ProjectArchiveError('The project archive has no tracks.')
  }
  if (!Array.isArray(value.clips)) {
    throw new ProjectArchiveError('The project archive has no timeline clips.')
  }

  const trackIds = new Map<string, TrackKind>()
  const tracks = value.tracks.map((raw) => {
    if (!isRecord(raw)) throw new ProjectArchiveError('The project archive has an invalid track.')
    const id = asString(raw.id)
    const kind = asTrackKind(raw.kind)
    if (!id || !kind || trackIds.has(id)) {
      throw new ProjectArchiveError('The project archive has an invalid track.')
    }
    trackIds.set(id, kind)
    return {
      id,
      kind,
      name: asString(raw.name, 'Track'),
      muted: raw.muted === true,
      hidden: raw.hidden === true,
    }
  })

  const clipIds = new Set<string>()
  const clips = value.clips.map((raw) => {
    const clip = normalizeClip(raw, trackIds, assetKinds)
    if (clipIds.has(clip.id)) {
      throw new ProjectArchiveError('The project archive has duplicate clip ids.')
    }
    clipIds.add(clip.id)
    return clip
  })

  const bg = isRecord(value.bg) ? value.bg : {}
  const bgKind = bg.kind === 'blur' ? 'blur' : 'color'
  const aspect = ASPECTS.some((a) => a.id === value.aspect)
    ? (value.aspect as AspectId)
    : '16:9'

  return {
    version: 1,
    name: asString(value.name, 'Imported project').slice(0, 120) || 'Untitled cut',
    aspect,
    fps: clamp(asNumber(value.fps, 30), 1, 120),
    bg: {
      kind: bgKind,
      color: asString(bg.color, '#0b0b10'),
    },
    tracks,
    clips,
    updatedAt: Date.now(),
  }
}

/** Decrypt a `.ryf`, unpack its ZIP bundle, and validate it before touching the editor. */
export async function openProjectArchive(
  file: Blob,
  passphrase: string,
  sourceName: string,
  onPhase?: (phase: ArchivePhase) => void,
): Promise<{ project: Project; assets: ProjectArchiveAsset[] }> {
  onPhase?.('decrypting')
  const opened = await openRyf(file, passphrase, sourceName)
  onPhase?.('unpacking')

  let entries: { name: string; data: Uint8Array }[]
  try {
    entries = await readZip(opened.blob)
  } catch {
    throw new ProjectArchiveError('The decrypted file is not a readable ReEdit project bundle.')
  }

  const projectEntry = entries.find((entry) => entry.name === PROJECT_ENTRY)
  if (!projectEntry) throw new ProjectArchiveError('That archive is missing its project file.')

  let raw: unknown
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(projectEntry.data))
  } catch {
    throw new ProjectArchiveError('That archive has an unreadable project file.')
  }
  if (
    !isRecord(raw) ||
    raw.format !== ARCHIVE_FORMAT ||
    raw.version !== ARCHIVE_VERSION ||
    !isRecord(raw.project)
  ) {
    throw new ProjectArchiveError('That archive is not a ReEdit project file.')
  }

  const metas = normalizeAssets(raw.assets)
  const byEntry = new Map(entries.map((entry) => [entry.name, entry.data]))
  const assets: ProjectArchiveAsset[] = []
  const assetKinds = new Map<string, AssetKind>()

  for (const meta of metas) {
    const data = byEntry.get(meta.entry)
    if (!data) {
      throw new ProjectArchiveError('That archive is missing one of its source files.')
    }
    if (data.length !== meta.bytes) {
      throw new ProjectArchiveError('A source file in that archive has the wrong length.')
    }
    const file = new File([data as unknown as BlobPart], meta.name, { type: meta.type })
    assets.push({ ...meta, file })
    assetKinds.set(meta.id, meta.kind)
  }

  const project = normalizeProject(raw.project, assetKinds)
  return { project, assets }
}
