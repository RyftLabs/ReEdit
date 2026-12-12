import { useSyncExternalStore } from 'react'
import { toast } from '../ui/kit'
import { isLite } from '../lib/lite'
import { loadImage, seekVideo, uid } from '../lib/utils'
import type { Asset, Clip, Project, TextProps } from './model'
import type { ProjectArchiveAsset } from './projectArchive'
import {
  canPlaceClip,
  clipEnd,
  clipsOnTrack,
  createProject,
  makeArrowClip,
  makeGraphicClip,
  makeMediaClip,
  makeModelClip,
  makeShapeClip,
  makeSvgClip,
  makeTextClip,
  nextFreeStart,
  type ArrowProps,
  type ShapeProps,
} from './model'
import {
  forgetModelSource,
  isModelFilename,
  primeModel,
  registerModelSource,
  type ModelInfo,
} from '../lib/model3d'
import type { GraphicProps } from '../lib/graphics'
import type { SvgProps } from '../lib/svg'
import { clearSession, forgetAsset, loadSession, saveAsset, saveProject } from './session'

export type EditorState = {
  project: Project
  assets: Record<string, Asset>
  selectedId: string | null
  selectedTrackId: string | null
  playhead: number
  playing: boolean
  zoom: number
  importing: boolean
  ready: boolean
}

const listeners = new Set<() => void>()
const undoStack: Project[] = []
const redoStack: Project[] = []
let lastCommitLabel = ''
let lastCommitAt = 0
let hydrated = false
let autosaveStarted = false
let saveTimer: ReturnType<typeof setTimeout> | null = null
let lastSavedStamp = -1
let saveForce = false
const savedAssetIds = new Set<string>()

let state: EditorState = {
  project: createProject(),
  assets: {},
  selectedId: null,
  selectedTrackId: 'video',
  playhead: 0,
  playing: false,
  zoom: 90,
  importing: false,
  ready: true,
}

const emit = () => listeners.forEach((l) => l())

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useEditorState(): EditorState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  )
}

export const getState = () => state

function setState(patch: Partial<EditorState>) {
  state = { ...state, ...patch }
  emit()
}

export function setUI(patch: Partial<Pick<EditorState, 'playhead' | 'playing' | 'zoom' | 'selectedId' | 'selectedTrackId' | 'importing'>>) {
  setState(patch)
}

export function commit(mutator: (project: Project) => void, label = 'edit') {
  const now = Date.now()
  const shouldPush = !(label === lastCommitLabel && now - lastCommitAt < 650)
  if (shouldPush) {
    undoStack.push(structuredClone(state.project))
    if (undoStack.length > 60) undoStack.shift()
    redoStack.length = 0
  }
  lastCommitLabel = label
  lastCommitAt = now
  const next = structuredClone(state.project)
  mutator(next)
  next.updatedAt = now
  state = { ...state, project: next }
  emit()
}

/** Replace the whole project from a Director plan as a single undo step. */
export function applyProjectEdit(next: Project) {
  undoStack.push(structuredClone(state.project))
  if (undoStack.length > 60) undoStack.shift()
  redoStack.length = 0
  lastCommitLabel = ''
  lastCommitAt = 0
  const project = { ...structuredClone(next), updatedAt: Date.now() }
  state = {
    ...state,
    project,
    selectedId: null,
    selectedTrackId: 'video',
    playhead: 0,
    playing: false,
  }
  emit()
  scheduleSave(80, true)
}

export function undo() {
  const prev = undoStack.pop()
  if (!prev) return
  redoStack.push(structuredClone(state.project))
  state = { ...state, project: prev, selectedId: null, playing: false }
  lastCommitLabel = ''
  lastSavedStamp = -1
  emit()
  scheduleSave(120)
}

export function redo() {
  const next = redoStack.pop()
  if (!next) return
  undoStack.push(structuredClone(state.project))
  state = { ...state, project: next, selectedId: null, playing: false }
  lastCommitLabel = ''
  lastSavedStamp = -1
  emit()
  scheduleSave(120)
}

export const canUndo = () => undoStack.length > 0
export const canRedo = () => redoStack.length > 0

let gestureSnapshot: Project | null = null

/** Snapshot before a drag so the whole gesture becomes one undo step. */
export function beginGesture() {
  gestureSnapshot = structuredClone(state.project)
}

export function endGesture() {
  if (!gestureSnapshot) return
  if (JSON.stringify(gestureSnapshot.clips) !== JSON.stringify(state.project.clips)) {
    undoStack.push(gestureSnapshot)
    if (undoStack.length > 60) undoStack.shift()
    redoStack.length = 0
    lastCommitLabel = ''
  }
  gestureSnapshot = null
  scheduleSave(80, true)
}

export function seek(time: number) {
  setState({ playhead: Math.max(0, time), playing: false })
}

export function newProject() {
  const assets = state.assets
  Object.values(assets).forEach((a) => URL.revokeObjectURL(a.url))
  mediaPool.clear()
  undoStack.length = 0
  redoStack.length = 0
  sessionGeneration++
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = null
  savedAssetIds.clear()
  lastSavedStamp = 0
  const generation = sessionGeneration
  writeQueue = writeQueue
    .then(async () => {
      const cleared = await clearSession()
      if (!cleared) warnStorage()
      if (generation === sessionGeneration) lastSavedStamp = 0
    })
    .catch(() => undefined)
  setState({
    project: createProject(),
    assets: {},
    selectedId: null,
    playhead: 0,
    playing: false,
    selectedTrackId: 'video',
  })
}

/* ------------------------------------------------------------------ assets */

let hiddenHost: HTMLDivElement | null = null
function host() {
  if (!hiddenHost) {
    hiddenHost = document.createElement('div')
    hiddenHost.id = 'reedit-media-host'
    hiddenHost.setAttribute('aria-hidden', 'true')
    hiddenHost.style.cssText =
      'position:fixed;left:-10000px;top:0;width:2px;height:2px;overflow:hidden;opacity:0;pointer-events:none;'
    document.body.appendChild(hiddenHost)
  }
  return hiddenHost
}

class MediaPool {
  private videos = new Map<string, HTMLVideoElement>()
  private images = new Map<string, HTMLImageElement>()
  private audios = new Map<string, HTMLAudioElement>()

  video(asset: Asset): HTMLVideoElement {
    let el = this.videos.get(asset.id)
    if (!el) {
      el = document.createElement('video')
      el.src = asset.url
      el.preload = 'auto'
      el.playsInline = true
      el.muted = true
      el.crossOrigin = 'anonymous'
      el.load()
      host().appendChild(el)
      this.videos.set(asset.id, el)
    }
    return el
  }

  image(asset: Asset): HTMLImageElement {
    let el = this.images.get(asset.id)
    if (!el) {
      el = new Image()
      el.src = asset.url
      this.images.set(asset.id, el)
    }
    return el
  }

  audio(asset: Asset): HTMLAudioElement {
    let el = this.audios.get(asset.id)
    if (!el) {
      el = document.createElement('audio')
      el.src = asset.url
      el.preload = 'auto'
      host().appendChild(el)
      this.audios.set(asset.id, el)
    }
    return el
  }

  peekVideo(id: string) {
    return this.videos.get(id) ?? null
  }

  peekImage(id: string) {
    return this.images.get(id) ?? null
  }

  peekAudio(id: string) {
    return this.audios.get(id) ?? null
  }

  forEachVideo(cb: (el: HTMLVideoElement, id: string) => void) {
    this.videos.forEach((el, id) => cb(el, id))
  }

  forEachAudio(cb: (el: HTMLAudioElement, id: string) => void) {
    this.audios.forEach((el, id) => cb(el, id))
  }

  clear() {
    this.videos.forEach((v) => {
      v.pause()
      v.removeAttribute('src')
      v.load()
      v.remove()
    })
    this.audios.forEach((a) => {
      a.pause()
      a.removeAttribute('src')
      a.load()
      a.remove()
    })
    this.videos.clear()
    this.audios.clear()
    this.images.clear()
  }
}

export const mediaPool = new MediaPool()

let exportingProject = false
/** While true, the preview loop pauses so an export owns the media elements. */
export const isExporting = () => exportingProject
export const setExporting = (value: boolean) => {
  exportingProject = value
}

let planPreviewActive = false
/** While true, the editor monitor yields the media elements to Director's preview. */
export const isPreviewingPlan = () => planPreviewActive
export const setPreviewingPlan = (value: boolean) => {
  planPreviewActive = value
}

/** Browsers sometimes report `Infinity`/`0` for WebM recordings until the file
 *  has been seeked. Force the duration to resolve so clips are not one frame long. */
async function resolveDuration(el: HTMLMediaElement): Promise<number> {
  if (Number.isFinite(el.duration) && el.duration > 0) return el.duration
  await new Promise<void>((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      el.removeEventListener('durationchange', onDuration)
      el.removeEventListener('seeked', finish)
      resolve()
    }
    const onDuration = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) finish()
    }
    el.addEventListener('durationchange', onDuration)
    el.addEventListener('seeked', finish, { once: true })
    try {
      el.currentTime = 1e7
    } catch {
      finish()
      return
    }
    setTimeout(finish, 2500)
  })
  return Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0
}

async function probeVideo(url: string) {
  const el = document.createElement('video')
  el.src = url
  el.preload = 'metadata'
  el.muted = true
  el.playsInline = true
  await new Promise<void>((resolve) => {
    const done = () => resolve()
    el.onloadedmetadata = done
    el.onerror = done
    setTimeout(done, 8000)
  })
  const duration = await resolveDuration(el)
  return {
    duration,
    width: el.videoWidth,
    height: el.videoHeight,
    el,
  }
}

async function makeThumbs(url: string, duration: number, count = 6): Promise<string[]> {
  if (!duration) return []
  const el = document.createElement('video')
  el.src = url
  el.preload = 'auto'
  el.muted = true
  el.playsInline = true
  el.crossOrigin = 'anonymous'
  document.body.appendChild(el)
  el.style.cssText = 'position:fixed;left:-10000px;width:2px;height:2px;opacity:0;'
  const thumbs: string[] = []
  const canvas = document.createElement('canvas')
  canvas.width = 160
  canvas.height = 90
  const ctx = canvas.getContext('2d')
  try {
    await new Promise<void>((resolve) => {
      el.onloadeddata = () => resolve()
      setTimeout(resolve, 4000)
    })
    for (let i = 0; i < count; i++) {
      await seekVideo(el, (duration * (i + 0.5)) / count)
      if (!ctx) break
      const s = Math.max(160 / (el.videoWidth || 160), 90 / (el.videoHeight || 90))
      ctx.fillStyle = '#111'
      ctx.fillRect(0, 0, 160, 90)
      ctx.drawImage(
        el,
        (160 - el.videoWidth * s) / 2,
        (90 - el.videoHeight * s) / 2,
        el.videoWidth * s,
        el.videoHeight * s,
      )
      thumbs.push(canvas.toDataURL('image/jpeg', 0.6))
    }
  } catch {
    /* thumbnails are a nicety */
  } finally {
    el.pause()
    el.removeAttribute('src')
    el.load()
    el.remove()
  }
  return thumbs
}

export async function importFiles(files: File[], options?: { at?: number; trackId?: string }): Promise<number> {
  const media = files.filter(
    (f) =>
      f.type.startsWith('video/') ||
      f.type.startsWith('image/') ||
      f.type.startsWith('audio/') ||
      isModelFilename(f.name),
  )
  if (!media.length) {
    if (files.length) toast('Drop video, image, audio or 3D files to import.', { error: true })
    return 0
  }
  setState({ importing: true })
  let added = 0
  const failed: string[] = []
  for (const file of media) {
    try {
      const url = URL.createObjectURL(file)
      const assetId = uid()
      const modelFile = isModelFilename(file.name)
      const kind: Asset['kind'] = modelFile
        ? 'model'
        : file.type.startsWith('video/')
          ? 'video'
          : file.type.startsWith('audio/')
            ? 'audio'
            : 'image'
      let width = 0
      let height = 0
      let duration = 5
      let thumbs: string[] = []
      if (kind === 'model') {
        // Parse the mesh now so a bad file fails at import, not at playback.
        const parsed = await primeModel({ id: assetId, name: file.name, file })
        if (!parsed) throw new Error('That 3D file could not be read.')
        duration = 6
      } else if (kind === 'video') {
        const meta = await probeVideo(url)
        width = meta.width
        height = meta.height
        if (!width || !height) throw new Error('That video has no decodable picture track.')
        duration = Math.max(0.2, meta.duration)
        meta.el.removeAttribute('src')
        meta.el.load()
        thumbs = await makeThumbs(url, duration, isLite() ? 3 : 6)
      } else if (kind === 'image') {
        const img = await loadImage(url)
        width = img.naturalWidth
        height = img.naturalHeight
        if (!width || !height) throw new Error('That image has no pixels to work with.')
        duration = 5
      } else {
        const audio = document.createElement('audio')
        audio.src = url
        await new Promise<void>((resolve) => {
          audio.onloadedmetadata = () => resolve()
          audio.onerror = () => resolve()
          setTimeout(resolve, 4000)
        })
        duration = await resolveDuration(audio)
        if (!duration || duration <= 0.02) throw new Error('That audio file has no readable duration.')
      }
      const asset: Asset = {
        id: assetId,
        name: file.name,
        kind,
        url,
        file,
        duration,
        width,
        height,
        thumbs,
      }
      state = { ...state, assets: { ...state.assets, [asset.id]: asset } }
      if (kind === 'model') {
        registerModelSource({ id: asset.id, name: asset.name, file: asset.file })
        void primeModel({ id: asset.id, name: asset.name, file: asset.file })
      }
      const project = state.project
      const targetTrack =
        kind === 'audio'
          ? 'audio'
          : options?.trackId && project.tracks.find((t) => t.id === options.trackId && t.kind === 'video')
            ? options.trackId
            : 'video'
      const clipDuration = kind === 'image' ? 5 : Math.min(asset.duration || 5, 600)
      const start = nextFreeStart(project, targetTrack, options?.at ?? state.playhead, clipDuration)
      const clip =
        kind === 'model'
          ? makeModelClip(asset, start, targetTrack, Math.max(6, clipDuration))
          : makeMediaClip(asset, targetTrack, start, { duration: clipDuration })
      commit((p) => {
        p.clips.push(clip)
      }, 'import')
      setState({ selectedId: clip.id, selectedTrackId: targetTrack, assets: state.assets })
      added++
    } catch {
      failed.push(file.name)
    }
  }
  setState({ importing: false })
  if (failed.length) {
    const advice = failed.some((name) => isModelFilename(name))
      ? 'Check that each 3D file is a valid GLB, GLTF or OBJ.'
      : 'Try MP4 (H.264) or WebM.'
    toast(
      `Could not read ${failed[0]}${failed.length > 1 ? ` and ${failed.length - 1} more file${failed.length > 2 ? 's' : ''}` : ''}. ${advice}`,
      { error: true },
    )
  }
  return added
}

export function removeAsset(assetId: string) {
  const asset = state.assets[assetId]
  if (!asset) return
  const used = state.project.clips.some((c) => c.assetId === assetId)
  if (used) return
  URL.revokeObjectURL(asset.url)
  forgetModelSource(assetId)
  const assets = { ...state.assets }
  delete assets[assetId]
  savedAssetIds.delete(assetId)
  void forgetAsset(assetId)
  setState({ assets })
}

/* ------------------------------------------------------------------- clips */

export function selectClip(id: string | null) {
  const clip = state.project.clips.find((c) => c.id === id)
  setState({ selectedId: id, selectedTrackId: clip?.trackId ?? state.selectedTrackId })
}

let lastCollisionAt = 0
function warnCollision() {
  const now = Date.now()
  if (now - lastCollisionAt < 1200) return
  lastCollisionAt = now
  toast('That would overlap another clip on this track. Move it to a clear spot first.', {
    error: true,
  })
}

export function updateClip(id: string, patch: Partial<Clip> | ((clip: Clip) => void), label = 'clip') {
  const current = state.project.clips.find((c) => c.id === id)
  if (!current) return
  if (typeof patch === 'object') {
    const next = { ...current, ...patch }
    const moves = 'start' in patch || 'duration' in patch || 'trackId' in patch
    if (
      moves &&
      !canPlaceClip(state.project, next.trackId, next.start, Math.max(0.1, next.duration), id)
    ) {
      warnCollision()
      return
    }
  }
  commit((project) => {
    const clip = project.clips.find((c) => c.id === id)
    if (!clip) return
    if (typeof patch === 'function') patch(clip)
    else Object.assign(clip, patch)
  }, label)
}

export function updateClipSilent(id: string, patch: Partial<Clip> | ((clip: Clip) => void)) {
  const next = structuredClone(state.project)
  const clip = next.clips.find((c) => c.id === id)
  if (!clip) return
  if (typeof patch === 'function') patch(clip)
  else Object.assign(clip, patch)
  state = { ...state, project: next }
  emit()
}

export function deleteClip(id: string) {
  commit((project) => {
    project.clips = project.clips.filter((c) => c.id !== id)
  }, 'delete')
  if (state.selectedId === id) setState({ selectedId: null })
}

export function duplicateClip(id: string) {
  const source = state.project.clips.find((c) => c.id === id)
  if (!source) return
  const start = nextFreeStart(
    state.project,
    source.trackId,
    source.start + source.duration,
    source.duration,
  )
  let newId = ''
  commit((project) => {
    const clip = project.clips.find((c) => c.id === id)
    if (!clip) return
    const copy = structuredClone(clip)
    copy.id = uid()
    copy.start = start
    copy.transition = { ...copy.transition, type: 'none' }
    newId = copy.id
    project.clips.push(copy)
  }, 'duplicate')
  if (newId) setState({ selectedId: newId })
}

export function addTextClip(text: Partial<TextProps>, duration = 4) {
  const start = nextFreeStart(state.project, 'text', state.playhead, duration)
  const clip = makeTextClip(start, text, duration)
  commit((p) => {
    p.clips.push(clip)
  }, 'text')
  setState({ selectedId: clip.id, selectedTrackId: 'text' })
}

export function addArrowClip(arrow: Partial<ArrowProps> = {}, duration = 4): string {
  const start = nextFreeStart(state.project, 'overlay', state.playhead, duration)
  const clip = makeArrowClip(start, arrow, duration)
  commit((p) => {
    p.clips.push(clip)
  }, 'arrow')
  setState({ selectedId: clip.id, selectedTrackId: 'overlay' })
  return clip.id
}

/* ------------------------------------------------------------------ agents */

// Every agent (MCP) change gets its own label, so `commit` always pushes a new
// undo step and one tool call is exactly one Ctrl+Z.
let agentSeq = 0
const agentLabel = () => `agent-${++agentSeq}`

/** Add a clip an agent built, as one undo step. */
export function addAgentClip(clip: Clip): void {
  commit((p) => {
    p.clips.push(clip)
  }, agentLabel())
  setState({ selectedId: clip.id, selectedTrackId: clip.trackId })
}

/** Change a clip an agent found, as one undo step. Returns false when it is gone. */
export function updateAgentClip(id: string, patch: (clip: Clip) => void): boolean {
  if (!state.project.clips.some((c) => c.id === id)) return false
  commit((project) => {
    const clip = project.clips.find((c) => c.id === id)
    if (clip) patch(clip)
  }, agentLabel())
  return true
}

/**
 * Add a 3D model file an agent pointed at, as one undo step. The file is parsed
 * before the clip exists, so a bad mesh fails without touching the timeline.
 */
export async function addAgentModel(
  file: File,
  options: { trackId?: string; start?: number; duration?: number } = {},
): Promise<{ clip: Clip; assetId: string; parsed: ModelInfo } | null> {
  if (!isModelFilename(file.name)) return null
  const assetId = uid()
  const loaded = await primeModel({ id: assetId, name: file.name, file })
  if (!loaded) return null
  const parsed: ModelInfo = loaded.info
  const url = URL.createObjectURL(file)
  const asset: Asset = {
    id: assetId,
    name: file.name,
    kind: 'model',
    url,
    file,
    duration: 6,
    width: 0,
    height: 0,
    thumbs: [],
  }
  state = { ...state, assets: { ...state.assets, [asset.id]: asset } }
  registerModelSource({ id: asset.id, name: asset.name, file: asset.file })
  const project = state.project
  const trackId =
    options.trackId && project.tracks.some((t) => t.id === options.trackId && t.kind === 'video')
      ? options.trackId
      : 'video'
  const duration = Math.max(0.2, options.duration ?? 6)
  const start = nextFreeStart(project, trackId, options.start ?? 0, duration)
  const clip = makeModelClip(asset, start, trackId, duration)
  commit((p) => {
    p.clips.push(clip)
  }, agentLabel())
  setState({ selectedId: clip.id, selectedTrackId: trackId })
  return { clip, assetId, parsed }
}

export function addShapeClip(shape: Partial<ShapeProps>, duration = 4) {
  const start = nextFreeStart(state.project, 'overlay', state.playhead, duration)
  const clip = makeShapeClip(start, shape, duration)
  commit((p) => {
    p.clips.push(clip)
  }, 'shape')
  setState({ selectedId: clip.id, selectedTrackId: clip.trackId })
}

/* ------------------------------------------------------- generated graphics */

export function addGraphicClip(graphic: Partial<GraphicProps>, duration = 6): string {
  const start = nextFreeStart(state.project, 'overlay', state.playhead, duration)
  const clip = makeGraphicClip(start, graphic, duration, 'overlay')
  commit((p) => {
    p.clips.push(clip)
  }, 'graphic')
  setState({ selectedId: clip.id, selectedTrackId: 'overlay' })
  return clip.id
}

export function addSvgClip(svg: Partial<SvgProps>, duration = 5): string {
  const start = nextFreeStart(state.project, 'overlay', state.playhead, duration)
  const clip = makeSvgClip(start, svg, duration, 'overlay')
  commit((p) => {
    p.clips.push(clip)
  }, 'svg')
  setState({ selectedId: clip.id, selectedTrackId: 'overlay' })
  return clip.id
}

/** Add a locally rendered image (poster, frame, generated still) to the pool. */
export async function addGeneratedAsset(
  blob: Blob,
  name: string,
  options: { at?: number; trackId?: string; duration?: number } = {},
): Promise<string | null> {
  try {
    const type = blob.type || 'image/png'
    const file = new File([blob], name, { type })
    const url = URL.createObjectURL(file)
    const image = await loadImage(url)
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('empty image')
    const asset: Asset = {
      id: uid(),
      name,
      kind: 'image',
      url,
      file,
      duration: 5,
      width: image.naturalWidth,
      height: image.naturalHeight,
      thumbs: [],
    }
    state = { ...state, assets: { ...state.assets, [asset.id]: asset } }
    const trackId =
      options.trackId && state.project.tracks.some((t) => t.id === options.trackId && t.kind === 'video')
        ? options.trackId
        : 'video'
    const duration = options.duration ?? 5
    const start = nextFreeStart(state.project, trackId, options.at ?? state.playhead, duration)
    const clip = makeMediaClip(asset, trackId, start, { duration })
    commit((p) => {
      p.clips.push(clip)
    }, 'generated-image')
    setState({ selectedId: clip.id, selectedTrackId: trackId, assets: state.assets })
    return clip.id
  } catch {
    toast('That generated image could not be added.', { error: true })
    return null
  }
}

/* ------------------------------------------------------- moving and swapping */

/** Every lane a clip can legally live on. */
export function compatibleTracksFor(clip: Clip): string[] {
  const asset = clip.assetId ? state.assets[clip.assetId] : null
  const audio = asset?.kind === 'audio' || state.project.tracks.find((t) => t.id === clip.trackId)?.kind === 'audio'
  if (audio) return state.project.tracks.filter((t) => t.kind === 'audio').map((t) => t.id)
  if (clip.kind === 'text') return state.project.tracks.filter((t) => t.kind !== 'audio').map((t) => t.id)
  return state.project.tracks.filter((t) => t.kind === 'video').map((t) => t.id)
}

/** The closest spot to `desired` where the clip fits without covering anything. */
export function nearestFreeStart(
  project: Project,
  trackId: string,
  desired: number,
  duration: number,
  excludeId?: string,
): number {
  const wanted = Math.max(0, desired)
  if (canPlaceClip(project, trackId, wanted, duration, excludeId)) return wanted
  const clips = clipsOnTrack(project, trackId).filter((c) => c.id !== excludeId)
  const candidates = [0]
  for (const clip of clips) {
    candidates.push(clipEnd(clip))
    candidates.push(Math.max(0, clip.start - duration))
  }
  let best = -1
  let bestDistance = Number.POSITIVE_INFINITY
  for (const candidate of candidates) {
    if (!canPlaceClip(project, trackId, candidate, duration, excludeId)) continue
    const distance = Math.abs(candidate - wanted)
    if (distance < bestDistance) {
      best = candidate
      bestDistance = distance
    }
  }
  if (best >= 0) return best
  return clips.reduce((max, c) => Math.max(max, clipEnd(c)), 0)
}

/** Move a clip to a time and lane, sliding to the nearest free gap if needed. */
export function moveClipSmart(id: string, start: number, trackId?: string): boolean {
  const clip = state.project.clips.find((c) => c.id === id)
  if (!clip) return false
  const targetTrack = trackId ?? clip.trackId
  if (!compatibleTracksFor(clip).includes(targetTrack)) {
    toast('That clip cannot live on that lane.', { error: true })
    return false
  }
  const targetStart = nearestFreeStart(
    state.project,
    targetTrack,
    Math.max(0, start),
    clip.duration,
    clip.id,
  )
  if (Math.abs(targetStart - clip.start) < 0.0005 && targetTrack === clip.trackId) return false
  commit((project) => {
    const current = project.clips.find((c) => c.id === id)
    if (!current) return
    current.start = targetStart
    current.trackId = targetTrack
  }, 'move')
  setState({ selectedId: id, selectedTrackId: targetTrack })
  return true
}

/** Nudge a clip, snapping into the nearest gap when it would collide. */
export function nudgeClip(id: string, delta: number): boolean {
  const clip = state.project.clips.find((c) => c.id === id)
  if (!clip) return false
  return moveClipSmart(id, Math.max(0, clip.start + delta))
}

/** Move a clip one compatible lane up or down. */
export function moveClipLane(id: string, direction: -1 | 1): boolean {
  const clip = state.project.clips.find((c) => c.id === id)
  if (!clip) return false
  const lanes = compatibleTracksFor(clip)
  const index = lanes.indexOf(clip.trackId)
  const next = lanes[index + direction]
  if (next == null) return false
  return moveClipSmart(id, clip.start, next)
}

function fitsWithout(project: Project, clip: Clip, trackId: string, start: number, ignore: Set<string>): boolean {
  return !project.clips.some(
    (c) =>
      !ignore.has(c.id) &&
      c.trackId === trackId &&
      start < clipEnd(c) - 0.001 &&
      start + clip.duration > c.start + 0.001,
  )
}

/** True when two clips can genuinely trade lanes and slots. */
export function canSwapClips(idA: string, idB: string): boolean {
  const a = state.project.clips.find((c) => c.id === idA)
  const b = state.project.clips.find((c) => c.id === idB)
  if (!a || !b || a.id === b.id) return false
  if (!compatibleTracksFor(a).includes(b.trackId) || !compatibleTracksFor(b).includes(a.trackId)) {
    return false
  }
  const ignore = new Set([a.id, b.id])
  return (
    fitsWithout(state.project, a, b.trackId, b.start, ignore) &&
    fitsWithout(state.project, b, a.trackId, a.start, ignore)
  )
}

/** Trade places with another clip — the fastest way to reorder a cut. */
export function swapClips(idA: string, idB: string): boolean {
  const a = state.project.clips.find((c) => c.id === idA)
  const b = state.project.clips.find((c) => c.id === idB)
  if (!a || !b || a.id === b.id) return false
  if (!canSwapClips(idA, idB)) {
    toast('Those clips cannot swap places.', { error: true })
    return false
  }
  const aStart = a.start
  const aTrack = a.trackId
  commit((project) => {
    const first = project.clips.find((c) => c.id === idA)
    const second = project.clips.find((c) => c.id === idB)
    if (!first || !second) return
    first.start = second.start
    first.trackId = second.trackId
    second.start = aStart
    second.trackId = aTrack
  }, 'swap')
  setState({ selectedId: idA })
  return true
}

/** Swap with the previous/next clip on the same lane. */
export function swapWithNeighbour(id: string, direction: -1 | 1): boolean {
  const clip = state.project.clips.find((c) => c.id === id)
  if (!clip) return false
  const lane = clipsOnTrack(state.project, clip.trackId)
  const index = lane.findIndex((c) => c.id === id)
  const other = lane[index + direction]
  if (!other) return false
  return swapClips(id, other.id)
}

export function splitAt(time: number, clipId?: string) {
  const underPlayhead = state.project.clips.filter(
    (c) => time > c.start + 0.05 && time < c.start + c.duration - 0.05,
  )
  // If the selected clip is not under the playhead, split what the playhead is
  // actually over instead of silently doing nothing.
  const selected = clipId ? underPlayhead.find((c) => c.id === clipId) : undefined
  const targets = selected ? [selected] : underPlayhead
  if (!targets.length) return 0
  let newSelection: string | null = null
  commit((project) => {
    for (const target of targets) {
      const clip = project.clips.find((c) => c.id === target.id)
      if (!clip) continue
      const offset = time - clip.start
      const right: Clip = structuredClone(clip)
      right.id = uid()
      right.start = time
      right.duration = clip.duration - offset
      right.in = clip.in + offset * clip.speed
      right.transition = { ...right.transition, type: 'none', duration: 0.5 }
      clip.duration = offset
      project.clips.push(right)
      newSelection = right.id
    }
  }, 'split')
  setState({ selectedId: newSelection })
  return targets.length
}

export function appendAsset(assetId: string, trackId: string, time?: number) {
  const asset = state.assets[assetId]
  if (!asset) return
  if (asset.kind === 'model') {
    const lane = state.project.tracks.find((t) => t.id === trackId && t.kind === 'video')?.id ?? 'video'
    const start = nextFreeStart(state.project, lane, time ?? state.playhead, 6)
    const clip = makeModelClip(asset, start, lane, 6)
    commit((p) => {
      p.clips.push(clip)
    }, 'model')
    setState({ selectedId: clip.id, selectedTrackId: lane })
    return
  }
  const clipDuration = asset.kind === 'image' ? 5 : Math.min(asset.duration || 5, 600)
  const start = nextFreeStart(state.project, trackId, time ?? state.playhead, clipDuration)
  const clip = makeMediaClip(asset, trackId, start, { duration: clipDuration })
  commit((p) => {
    p.clips.push(clip)
  }, 'add')
  setState({ selectedId: clip.id, selectedTrackId: trackId })
}

export function addOverlayTrack() {
  const id = `overlay-${uid().slice(0, 4)}`
  commit((p) => {
    const count = p.tracks.filter((t) => t.kind === 'video').length + 1
    p.tracks.splice(1, 0, { id, name: `Overlay ${count}`, kind: 'video', muted: false, hidden: false })
  }, 'track')
  setState({ selectedTrackId: id })
}

/* --------------------------------------------------------------- persistence */

let sessionGeneration = 0
let writeQueue: Promise<void> = Promise.resolve()
let storageWarned = false

function warnStorage() {
  if (storageWarned) return
  storageWarned = true
  toast('Autosave could not finish. Keep this tab open and free up disk space, then edit again.', {
    error: true,
  })
}

function scheduleSave(delay = 350, force = false) {
  if (!autosaveStarted) return
  const pending = Object.values(state.assets).some((a) => !savedAssetIds.has(a.id))
  if (!force && state.project.updatedAt === lastSavedStamp && !pending) return
  if (force) saveForce = true
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    const forced = saveForce
    saveForce = false
    persistNow(forced)
  }, delay)
}

function persistNow(force = false) {
  if (!autosaveStarted) return
  const project = state.project
  const assets = Object.values(state.assets).filter((a) => !savedAssetIds.has(a.id))
  if (!force && project.updatedAt === lastSavedStamp && !assets.length) return
  const generation = sessionGeneration
  assets.forEach((a) => savedAssetIds.add(a.id))
  const task = async () => {
    if (generation !== sessionGeneration) return
    let failed = false
    await Promise.all(
      assets.map(async (asset) => {
        const saved = await saveAsset(asset)
        if (!saved) {
          failed = true
          savedAssetIds.delete(asset.id)
        }
      }),
    )
    if (generation !== sessionGeneration) return
    if (failed) {
      warnStorage()
      return
    }
    const saved = await saveProject(project)
    if (generation !== sessionGeneration) return
    if (!saved) {
      warnStorage()
      return
    }
    storageWarned = false
    lastSavedStamp = project.updatedAt
  }
  writeQueue = writeQueue.then(task, task).catch(() => undefined)
}

function startAutosave() {
  if (autosaveStarted) return
  autosaveStarted = true
  listeners.add(() => scheduleSave())
  window.addEventListener('pagehide', () => {
    if (saveTimer) clearTimeout(saveTimer)
    saveForce = false
    persistNow(true)
  })
}

/** Load the local cut before React paints. Safe to call more than once. */
export async function hydrateEditor(): Promise<void> {
  if (hydrated) return
  hydrated = true
  try {
    const saved = await loadSession()
    if (saved) {
      const assets: Record<string, Asset> = {}
      for (const asset of saved.assets) {
        assets[asset.id] = asset
        savedAssetIds.add(asset.id)
      }
      state = {
        ...state,
        project: saved.project,
        assets,
        selectedId: null,
        selectedTrackId: 'video',
        playhead: 0,
        playing: false,
        ready: true,
      }
      lastSavedStamp = saved.project.updatedAt
    }
  } catch {
    /* A private tab or blocked storage should still open an empty editor. */
  }
  startAutosave()
  emit()
}

/** Replace the live editor with a validated project archive, then persist it. */
export function installProjectArchive(archive: {
  project: Project
  assets: ProjectArchiveAsset[]
}): void {
  Object.values(state.assets).forEach((asset) => URL.revokeObjectURL(asset.url))
  mediaPool.clear()
  undoStack.length = 0
  redoStack.length = 0
  lastCommitLabel = ''
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = null
  saveForce = false
  sessionGeneration++
  savedAssetIds.clear()

  const assets: Record<string, Asset> = {}
  for (const { file, ...meta } of archive.assets) {
    assets[meta.id] = {
      ...meta,
      url: URL.createObjectURL(file),
      file,
    }
  }

  const project: Project = { ...archive.project, updatedAt: Date.now() }
  const generation = sessionGeneration
  const batch = Object.values(assets)
  Object.keys(assets).forEach((id) => savedAssetIds.add(id))
  lastSavedStamp = project.updatedAt
  state = {
    ...state,
    project,
    assets,
    selectedId: null,
    selectedTrackId: 'video',
    playhead: 0,
    playing: false,
  }

  const fail = () => {
    batch.forEach((asset) => savedAssetIds.delete(asset.id))
    lastSavedStamp = -1
    warnStorage()
  }

  writeQueue = writeQueue
    .then(async () => {
      if (generation !== sessionGeneration) return
      const cleared = await clearSession()
      if (!cleared) {
        fail()
        return
      }
      if (generation !== sessionGeneration) return
      for (const asset of batch) {
        const saved = await saveAsset(asset)
        if (!saved) {
          fail()
          return
        }
      }
      if (generation !== sessionGeneration) return
      const saved = await saveProject(project)
      if (!saved) {
        fail()
        return
      }
      storageWarned = false
    })
    .catch(() => fail())

  emit()
}
