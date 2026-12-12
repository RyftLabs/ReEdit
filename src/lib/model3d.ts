/* ReEdit — on-device 3D layers.
   Three.js is loaded on demand: a project with no 3D layer never downloads it.
   Models are parsed from the local File object and drawn into a WebGL canvas
   that the frame renderer composites into the program monitor and the export.
   Nothing leaves the browser. */

import type {
  AnimationAction,
  AnimationClip,
  AnimationMixer,
  Group,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three'

/* ------------------------------------------------------------------ types */

export type ModelQuality = 'low' | 'medium' | 'high'
export type ModelLight = 'studio' | 'key' | 'flat'
export type ModelBackground = 'transparent' | 'ink' | 'paper' | 'dusk' | 'sea' | 'ember' | 'custom'
export type ModelEasing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'smooth'

export type CameraPose = {
  /** Degrees around the model. 0 looks at the front, 180 at the back. */
  azimuth: number
  /** Degrees above the horizon, -85 to 85. */
  elevation: number
  /** Multiplier on the framed distance. Smaller is closer. */
  distance: number
}

export type ModelProps = {
  positionX: number
  positionY: number
  rotationX: number
  rotationY: number
  rotationZ: number
  scale: number
  turntable: boolean
  /** Degrees per second. */
  turntableSpeed: number
  /** Index of a clip inside the file, or -1 for a still model. */
  animation: number
  animationSpeed: number
  /** Seconds into the animation where the layer starts. */
  animationOffset: number
  cameraMove: boolean
  cameraStart: CameraPose
  cameraEnd: CameraPose
  easing: ModelEasing
  light: ModelLight
  lightStrength: number
  background: ModelBackground
  bgColor: string
  quality: ModelQuality
}

export type ModelSource = { id: string; name: string; file: File }

export type ModelAnimationInfo = { name: string; duration: number }

export type ModelInfo = {
  animations: ModelAnimationInfo[]
  /** Bounding radius in model units — used to frame the camera. */
  radius: number
  meshes: number
  triangles: number
}

export const DEFAULT_MODEL: ModelProps = {
  positionX: 0,
  positionY: 0,
  rotationX: 0,
  rotationY: 0,
  rotationZ: 0,
  scale: 100,
  turntable: false,
  turntableSpeed: 12,
  animation: -1,
  animationSpeed: 1,
  animationOffset: 0,
  cameraMove: false,
  cameraStart: { azimuth: 24, elevation: 12, distance: 1 },
  cameraEnd: { azimuth: -28, elevation: 6, distance: 0.86 },
  easing: 'easeInOut',
  light: 'studio',
  lightStrength: 100,
  background: 'transparent',
  bgColor: '#16161f',
  quality: 'medium',
}

export const MODEL_BACKGROUNDS: {
  id: ModelBackground
  name: string
  from: string
  to: string | null
}[] = [
  { id: 'transparent', name: 'Transparent', from: '', to: null },
  { id: 'ink', name: 'Ink', from: '#0b0b10', to: null },
  { id: 'paper', name: 'Paper', from: '#f4f1ea', to: null },
  { id: 'dusk', name: 'Dusk', from: '#2a2a4a', to: '#0b0b10' },
  { id: 'sea', name: 'Deep sea', from: '#1b5560', to: '#060f14' },
  { id: 'ember', name: 'Ember', from: '#e2703a', to: '#2a0f08' },
  { id: 'custom', name: 'Custom colour', from: '#16161f', to: null },
]

export const LIGHT_PRESETS: { id: ModelLight; name: string; hint: string }[] = [
  { id: 'studio', name: 'Studio soft', hint: 'Soft key with fill and rim' },
  { id: 'key', name: 'Single key', hint: 'One hard light, deep shadows' },
  { id: 'flat', name: 'Flat', hint: 'Even light, no shading drama' },
]

export const MODEL_EASINGS: { id: ModelEasing; name: string }[] = [
  { id: 'linear', name: 'Linear' },
  { id: 'easeIn', name: 'Ease in' },
  { id: 'easeOut', name: 'Ease out' },
  { id: 'easeInOut', name: 'Ease in and out' },
  { id: 'smooth', name: 'Smooth' },
]

export const QUALITY_SCALE: Record<ModelQuality, number> = {
  low: 0.5,
  medium: 0.7,
  high: 1,
}

export const MODEL_EXTENSIONS = ['glb', 'gltf', 'obj'] as const

export function isModelFilename(name: string): boolean {
  return /\.(glb|gltf|obj)$/i.test(name)
}

export const isModelAsset = (asset: { name?: string; kind?: string; file?: File }) =>
  asset.kind === 'model' || (!!asset.name && isModelFilename(asset.name))

/* -------------------------------------------------------------- the stage */

type ThreeNS = typeof import('three')

let three: ThreeNS | null = null
let threePromise: Promise<ThreeNS> | null = null

function loadThree(): Promise<ThreeNS> {
  if (!threePromise) {
    threePromise = import('three').then((ns) => {
      three = ns
      return ns
    })
  }
  return threePromise
}

type LightRig = {
  hemisphere: import('three').HemisphereLight
  key: import('three').DirectionalLight
  fill: import('three').DirectionalLight
  rim: import('three').DirectionalLight
  ambient: import('three').AmbientLight
}

type Stage = {
  renderer: WebGLRenderer
  scene: Scene
  camera: PerspectiveCamera
  canvas: HTMLCanvasElement
  root: Group
  lights: LightRig
  width: number
  height: number
  failed: boolean
}

let stage: Stage | null = null
let visible = true
let locked = false

/** The editor tells the renderer when its monitor is on screen. */
export function setModelLayerVisible(on: boolean) {
  if (locked) return
  visible = on
}

/** An export owns the renderer: it must draw even if the monitor is scrolled away. */
export function lockModelLayerVisible() {
  locked = true
  visible = true
}

export function unlockModelLayerVisible() {
  locked = false
}

export const isModelLayerVisible = () => visible

function createStage(ns: ThreeNS): Stage {
  const canvas = document.createElement('canvas')
  canvas.width = 8
  canvas.height = 8
  const renderer = new ns.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    // Kept on so a WebGL canvas can always be copied with drawImage, including
    // in Safari where the drawing buffer is cleared more eagerly.
    preserveDrawingBuffer: true,
    powerPreference: 'low-power',
  })
  renderer.setPixelRatio(1)
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = ns.SRGBColorSpace

  const scene = new ns.Scene()
  const camera = new ns.PerspectiveCamera(35, 16 / 9, 0.01, 5000)
  const root = new ns.Group()
  scene.add(root)

  const hemisphere = new ns.HemisphereLight(0xffffff, 0x38383f, 1)
  const key = new ns.DirectionalLight(0xffffff, 1)
  key.position.set(3, 5, 4)
  const fill = new ns.DirectionalLight(0xdfe6ff, 0.6)
  fill.position.set(-4, 2, 3)
  const rim = new ns.DirectionalLight(0xffffff, 0.9)
  rim.position.set(-2, 3, -5)
  const ambient = new ns.AmbientLight(0xffffff, 0.2)
  scene.add(hemisphere, key, fill, rim, ambient)

  return { renderer, scene, camera, canvas, root, lights: { hemisphere, key, fill, rim, ambient }, width: 0, height: 0, failed: false }
}

function ensureStage(): Stage | null {
  if (stage) return stage.failed ? null : stage
  if (!three) return null
  try {
    stage = createStage(three)
    return stage
  } catch {
    stage = { failed: true } as unknown as Stage
    return null
  }
}

/* --------------------------------------------------------------- loading */

type Loaded = {
  container: Group
  pivot: Group
  clips: AnimationClip[]
  info: ModelInfo
  mixer: AnimationMixer | null
  action: AnimationAction | null
  actionIndex: number
}

type Entry = { status: 'loading' | 'ready' | 'error'; error?: string; info?: ModelInfo }

const cache = new Map<string, Promise<Loaded | null>>()
const loaded = new Map<string, Loaded>()
const entries = new Map<string, Entry>()

let version = 0
const modelListeners = new Set<() => void>()
const bump = () => {
  version++
  modelListeners.forEach((listener) => listener())
}

export function subscribeModels(listener: () => void): () => void {
  modelListeners.add(listener)
  return () => {
    modelListeners.delete(listener)
  }
}

export const modelVersion = () => version

export function modelEntry(assetId: string | undefined): Entry | undefined {
  return assetId ? entries.get(assetId) : undefined
}

export function modelInfo(assetId: string | undefined): ModelInfo | null {
  if (!assetId) return null
  return loaded.get(assetId)?.info ?? entries.get(assetId)?.info ?? null
}

export const isModelReady = (assetId: string | undefined) =>
  !!assetId && loaded.has(assetId)

function measure(ns: ThreeNS, object: import('three').Object3D): ModelInfo {
  const box = new ns.Box3().setFromObject(object)
  const size = new ns.Vector3()
  box.getSize(size)
  const center = new ns.Vector3()
  box.getCenter(center)
  const radius = Math.max(0.0001, Math.max(size.x, size.y, size.z) / 2)
  let meshes = 0
  let triangles = 0
  object.traverse((child) => {
    const mesh = child as import('three').Mesh
    if (!(mesh as unknown as { isMesh?: boolean }).isMesh || !mesh.geometry) return
    meshes++
    const geometry = mesh.geometry as import('three').BufferGeometry
    if (geometry.index) triangles += geometry.index.count / 3
    else if (geometry.attributes.position) triangles += geometry.attributes.position.count / 3
  })
  return {
    animations: [],
    radius,
    meshes,
    triangles: Math.round(triangles),
  }
}

/** GLB and self-contained glTF load with GLTFLoader; OBJ with OBJLoader. */
async function parseModel(ns: ThreeNS, source: ModelSource): Promise<{
  object: import('three').Object3D
  clips: AnimationClip[]
}> {
  const name = source.name.toLowerCase()
  const buffer = await source.file.arrayBuffer()
  const baseUrl = `${import.meta.env.BASE_URL}3d/`

  if (name.endsWith('.obj')) {
    const [{ OBJLoader }] = await Promise.all([import('three/examples/jsm/loaders/OBJLoader.js')])
    const text = new TextDecoder().decode(buffer)
    const object = new OBJLoader().parse(text)
    // OBJ has no materials. Give every part a neutral, lit surface.
    object.traverse((child) => {
      const mesh = child as import('three').Mesh
      if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return
      mesh.material = new ns.MeshStandardMaterial({
        color: 0xbfc2c9,
        roughness: 0.86,
        metalness: 0.02,
      })
    })
    return { object, clips: [] }
  }

  const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/libs/meshopt_decoder.module.js'),
  ])
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  // Draco is the common compression for phone-scanned meshes. The decoder ships
  // with the app so a scan still works offline.
  try {
    const { DRACOLoader } = await import('three/examples/jsm/loaders/DRACOLoader.js')
    const draco = new DRACOLoader()
    draco.setDecoderPath(baseUrl)
    loader.setDRACOLoader(draco)
  } catch {
    /* decoding falls back to uncompressed meshes */
  }

  const data = name.endsWith('.gltf') ? new TextDecoder().decode(buffer) : buffer
  const gltf = await new Promise<{
    scene: import('three').Group
    animations: AnimationClip[]
  }>((resolve, reject) => {
    try {
      loader.parse(
        data as ArrayBuffer,
        '',
        (result) => resolve({ scene: result.scene, animations: result.animations ?? [] }),
        (error) => reject(error instanceof Error ? error : new Error('The model could not be parsed.')),
      )
    } catch (error) {
      reject(error instanceof Error ? error : new Error('The model could not be parsed.'))
    }
  })
  return { object: gltf.scene, clips: gltf.animations }
}

function prepare(ns: ThreeNS, object: import('three').Object3D, clips: AnimationClip[]): Loaded {
  const box = new ns.Box3().setFromObject(object)
  const center = new ns.Vector3()
  box.getCenter(center)
  // Centre the model on the origin so orbit and turntable spin in place.
  object.position.sub(center)

  const pivot = new ns.Group()
  pivot.add(object)
  const container = new ns.Group()
  container.add(pivot)

  const info = measure(ns, object)
  info.animations = clips.map((clip) => ({ name: clip.name || 'Animation', duration: clip.duration }))
  const mixer = clips.length ? new ns.AnimationMixer(pivot) : null
  return { container, pivot, clips, info, mixer, action: null, actionIndex: -1 }
}

export function primeModel(source: ModelSource): Promise<Loaded | null> {
  const existing = cache.get(source.id)
  if (existing) return existing
  entries.set(source.id, { status: 'loading' })
  bump()
  const task = (async () => {
    try {
      const ns = await loadThree()
      const parsed = await parseModel(ns, source)
      const result = prepare(ns, parsed.object, parsed.clips)
      loaded.set(source.id, result)
      entries.set(source.id, { status: 'ready', info: result.info })
      bump()
      return result
    } catch (error) {
      const message =
        error instanceof Error && error.message ? error.message : 'That model could not be read.'
      entries.set(source.id, { status: 'error', error: message })
      bump()
      cache.delete(source.id)
      return null
    }
  })()
  cache.set(source.id, task)
  return task
}

/** Await every 3D model a project uses. Used before export starts. */
export async function preloadProjectModels(
  clips: { kind: string; assetId?: string }[],
  assets: Record<string, { id: string; name: string; file: File }>,
): Promise<void> {
  const jobs: Promise<unknown>[] = []
  for (const clip of clips) {
    if (clip.kind !== 'model' || !clip.assetId) continue
    const asset = assets[clip.assetId]
    if (!asset) continue
    if (loaded.has(asset.id)) continue
    jobs.push(primeModel({ id: asset.id, name: asset.name, file: asset.file }))
  }
  if (jobs.length) await Promise.all(jobs)
}

/* -------------------------------------------------------------- drawing */

/* Which pose the monitor orbit edits. The inspector switches it. */
let cameraFocus: 'start' | 'end' = 'start'
export const getCameraFocus = () => cameraFocus
export const setCameraFocus = (focus: 'start' | 'end') => {
  cameraFocus = focus
}

export const focusKey = (props: ModelProps): 'cameraStart' | 'cameraEnd' =>
  props.cameraMove && cameraFocus === 'end' ? 'cameraEnd' : 'cameraStart'

const ease = (id: ModelEasing, t: number) => {
  const x = Math.min(1, Math.max(0, t))
  switch (id) {
    case 'easeIn':
      return x * x * x
    case 'easeOut':
      return 1 - Math.pow(1 - x, 3)
    case 'easeInOut':
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
    case 'smooth':
      return x * x * (3 - 2 * x)
    default:
      return x
  }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

function poseAt(props: ModelProps, progress: number): CameraPose {
  if (!props.cameraMove) return props.cameraStart
  const t = ease(props.easing, progress)
  const start = props.cameraStart
  const end = props.cameraEnd
  // Take the short way round the orbit.
  let delta = end.azimuth - start.azimuth
  while (delta > 180) delta -= 360
  while (delta < -180) delta += 360
  return {
    azimuth: start.azimuth + delta * t,
    elevation: lerp(start.elevation, end.elevation, t),
    distance: lerp(start.distance, end.distance, t),
  }
}

export function backgroundFill(props: ModelProps): { from: string; to: string | null } | null {
  if (props.background === 'transparent') return null
  if (props.background === 'custom') return { from: props.bgColor, to: null }
  const preset = MODEL_BACKGROUNDS.find((b) => b.id === props.background)
  if (!preset || preset.id === 'transparent') return null
  return { from: preset.from, to: preset.to }
}

/**
 * The 3D canvas is sized from the frame it is composited into, never from the
 * screen's device pixel ratio. `setPixelRatio(1)` plus this pixel budget means a
 * 3x phone screen or a 4K export cannot multiply the work by nine.
 */
const MAX_PIXELS = 4_400_000

function canvasSize(props: ModelProps, W: number, H: number, lite: boolean) {
  const quality: ModelQuality = lite
    ? props.quality === 'high'
      ? 'medium'
      : 'low'
    : props.quality
  let scale = QUALITY_SCALE[quality]
  const area = Math.max(1, W * H) * scale * scale
  if (area > MAX_PIXELS) scale *= Math.sqrt(MAX_PIXELS / area)
  return {
    width: Math.max(2, Math.round(W * scale)),
    height: Math.max(2, Math.round(H * scale)),
  }
}

function applyLights(stage_: Stage, props: ModelProps) {
  const strength = Math.max(0, props.lightStrength) / 100
  const { hemisphere, key, fill, rim, ambient } = stage_.lights
  if (props.light === 'studio') {
    hemisphere.intensity = 1.1 * strength
    key.intensity = 2.1 * strength
    fill.intensity = 0.85 * strength
    rim.intensity = 1.1 * strength
    ambient.intensity = 0.12 * strength
    key.color.setHex(0xfff4e8)
    fill.color.setHex(0xdbe6ff)
  } else if (props.light === 'key') {
    hemisphere.intensity = 0.22 * strength
    key.intensity = 3.6 * strength
    fill.intensity = 0.1 * strength
    rim.intensity = 0.25 * strength
    ambient.intensity = 0.06 * strength
    key.color.setHex(0xffffff)
    fill.color.setHex(0xffffff)
  } else {
    hemisphere.intensity = 1.5 * strength
    key.intensity = 0.5 * strength
    fill.intensity = 0.9 * strength
    rim.intensity = 0.4 * strength
    ambient.intensity = 1.5 * strength
    key.color.setHex(0xffffff)
    fill.color.setHex(0xffffff)
  }
}

type DrawOptions = {
  assetId: string
  props: ModelProps
  /** Seconds since the layer started. */
  local: number
  /** Length of the layer, so the camera move can run from start to end. */
  duration: number
  W: number
  H: number
  opacity?: number
  lite?: boolean
}

/**
 * Render one 3D layer and composite it into a 2D canvas. Synchronous by design:
 * the same call paints the live preview and every exported frame.
 * Returns false when the model is not ready yet.
 */
export function drawModelLayer(ctx: CanvasRenderingContext2D, options: DrawOptions): boolean {
  const { props, W, H, opacity } = options
  const alpha = Math.max(0, Math.min(1, (opacity ?? 100) / 100))
  const fill = backgroundFill(props)
  if (fill) {
    ctx.save()
    ctx.globalAlpha *= alpha
    if (fill.to) {
      const gradient = ctx.createLinearGradient(0, 0, 0, H)
      gradient.addColorStop(0, fill.from)
      gradient.addColorStop(1, fill.to)
      ctx.fillStyle = gradient
    } else {
      ctx.fillStyle = fill.from
    }
    ctx.fillRect(0, 0, W, H)
    ctx.restore()
  }

  if (!visible) return false
  const model = loaded.get(options.assetId)
  const ns = three
  if (!model || !ns) {
    // Kick off the download the first time this layer is seen.
    const source = pendingSources.get(options.assetId)
    if (source) void primeModel(source)
    return false
  }
  const stage_ = ensureStage()
  if (!stage_) return false

  const size = canvasSize(props, W, H, options.lite ?? false)
  if (stage_.canvas.width !== size.width || stage_.canvas.height !== size.height) {
    stage_.canvas.width = size.width
    stage_.canvas.height = size.height
    stage_.renderer.setSize(size.width, size.height, false)
  }

  // Reparent the model for this layer.
  if (stage_.root.children[0] !== model.container) {
    stage_.root.clear()
    stage_.root.add(model.container)
  }

  const pose = poseAt(props, clamp01(options.local / Math.max(0.001, options.duration)))

  const spin = props.turntable ? (props.turntableSpeed * Math.PI * options.local) / 180 : 0
  model.container.rotation.set(
    (props.rotationX * Math.PI) / 180,
    (props.rotationY * Math.PI) / 180 + spin,
    (props.rotationZ * Math.PI) / 180,
  )

  const camera = stage_.camera
  camera.aspect = W / H
  const fov = camera.fov * (Math.PI / 180)
  // Frame the model with breathing room: the widest edge takes about two
  // thirds of the frame at distance 1.
  const base = (model.info.radius / Math.sin(fov / 2)) * 2
  const distance = Math.max(0.05, base * pose.distance)
  const azimuth = (pose.azimuth * Math.PI) / 180
  const elevation = (Math.max(-85, Math.min(85, pose.elevation)) * Math.PI) / 180
  camera.position.set(
    distance * Math.cos(elevation) * Math.sin(azimuth),
    distance * Math.sin(elevation),
    distance * Math.cos(elevation) * Math.cos(azimuth),
  )
  camera.near = Math.max(0.01, distance * 0.02)
  camera.far = distance * 12 + 100
  camera.lookAt(0, 0, 0)
  camera.updateProjectionMatrix()

  // Move the model in the frame: percent of the visible area at the model.
  const visibleHeight = 2 * distance * Math.tan(fov / 2)
  const visibleWidth = visibleHeight * (W / H)
  const scale = Math.max(0.01, props.scale / 100)
  model.container.scale.setScalar(scale)
  model.container.position.set(
    (props.positionX / 100) * visibleWidth * 0.5,
    -(props.positionY / 100) * visibleHeight * 0.5,
    0,
  )

  applyLights(stage_, props)

  // In-file animation, driven by the layer clock so a frame is repeatable.
  if (model.mixer && props.animation >= 0 && props.animation < model.clips.length) {
    if (model.actionIndex !== props.animation) {
      model.mixer.stopAllAction()
      model.action = model.mixer.clipAction(model.clips[props.animation])
      model.action.loop = ns.LoopRepeat
      model.action.play()
      model.actionIndex = props.animation
    }
    model.mixer.setTime(
      Math.max(0, props.animationOffset) + options.local * Math.max(0.05, props.animationSpeed),
    )
  } else if (model.action) {
    model.mixer?.stopAllAction()
    model.action = null
    model.actionIndex = -1
  }

  try {
    stage_.renderer.render(stage_.scene, camera)
  } catch {
    return false
  }

  ctx.save()
  ctx.globalAlpha *= alpha
  ctx.drawImage(stage_.canvas, 0, 0, W, H)
  ctx.restore()
  return true
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

/* Sources are kept so a layer can trigger its own load from the frame loop. */
const pendingSources = new Map<string, ModelSource>()

export function registerModelSource(source: ModelSource) {
  pendingSources.set(source.id, source)
}

export function forgetModelSource(id: string) {
  pendingSources.delete(id)
  cache.delete(id)
  loaded.delete(id)
  entries.delete(id)
  bump()
}

/** Centre and refit: clears a model's transform back to the framed view. */
export function resetModelTransform(source: ModelSource) {
  cache.delete(source.id)
  loaded.delete(source.id)
  entries.delete(source.id)
  void primeModel(source)
}

/** Blend a start and end gesture into a single pose string for the inspector. */
export function poseSummary(props: ModelProps) {
  if (!props.cameraMove) return `Fixed · ${Math.round(props.cameraStart.azimuth)}°`
  return `${Math.round(props.cameraStart.azimuth)}° → ${Math.round(props.cameraEnd.azimuth)}°`
}
