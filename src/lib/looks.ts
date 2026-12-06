/* Cinematic looks and transitions shared by the editor and the filter tool.
   A look is a CSS filter recipe plus optional colour wash, grain and vignette.
   Intensity blends every parameter back toward neutral. */

export type Look = {
  id: string
  name: string
  group: 'Cinematic' | 'Film' | 'Mono' | 'Vivid' | 'Clean' | 'Vintage' | 'Effect'
  filter: { brightness?: number; contrast?: number; saturate?: number; sepia?: number; hue?: number; blur?: number; grayscale?: number }
  wash?: { color: string; opacity: number; mode?: 'overlay' | 'soft-light' | 'screen' | 'multiply' }
  vignette?: number
  grain?: number
}

export const LOOKS: Look[] = [
  {
    id: 'none',
    name: 'Original',
    group: 'Clean',
    filter: {},
  },
  {
    id: 'cine-teal',
    name: 'Teal & Amber',
    group: 'Cinematic',
    filter: { contrast: 1.12, saturate: 1.08, brightness: 1.02 },
    wash: { color: '#0e5a63', opacity: 0.16, mode: 'soft-light' },
    vignette: 0.28,
  },
  {
    id: 'cine-noir',
    name: 'Midnight',
    group: 'Cinematic',
    filter: { contrast: 1.3, saturate: 0.35, brightness: 0.94 },
    wash: { color: '#1b2a4a', opacity: 0.24, mode: 'soft-light' },
    vignette: 0.42,
    grain: 0.05,
  },
  {
    id: 'cine-gold',
    name: 'Golden Hour',
    group: 'Cinematic',
    filter: { contrast: 1.06, saturate: 1.22, brightness: 1.05, sepia: 0.12 },
    wash: { color: '#ff9a3c', opacity: 0.14, mode: 'overlay' },
    vignette: 0.2,
  },
  {
    id: 'cine-desat',
    name: 'Studio Desat',
    group: 'Cinematic',
    filter: { contrast: 1.14, saturate: 0.68, brightness: 1.02 },
    wash: { color: '#9fb2c8', opacity: 0.08, mode: 'soft-light' },
    vignette: 0.18,
  },
  {
    id: 'film-portra',
    name: 'Portra 400',
    group: 'Film',
    filter: { contrast: 0.96, saturate: 1.04, brightness: 1.06, sepia: 0.08 },
    wash: { color: '#ffd6b0', opacity: 0.12, mode: 'overlay' },
    grain: 0.08,
    vignette: 0.16,
  },
  {
    id: 'film-8mm',
    name: 'Super 8',
    group: 'Film',
    filter: { contrast: 1.08, saturate: 1.16, brightness: 0.98, sepia: 0.2 },
    wash: { color: '#d68b45', opacity: 0.18, mode: 'overlay' },
    grain: 0.22,
    vignette: 0.5,
  },
  {
    id: 'film-faded',
    name: 'Faded Print',
    group: 'Film',
    filter: { contrast: 0.82, saturate: 0.78, brightness: 1.1, sepia: 0.14 },
    wash: { color: '#cbb89a', opacity: 0.12, mode: 'soft-light' },
    grain: 0.1,
  },
  {
    id: 'mono-classic',
    name: 'Silver',
    group: 'Mono',
    filter: { grayscale: 1, contrast: 1.18, brightness: 1.02 },
    vignette: 0.25,
  },
  {
    id: 'mono-selenium',
    name: 'Selenium',
    group: 'Mono',
    filter: { grayscale: 1, contrast: 1.24, brightness: 0.98 },
    wash: { color: '#6d6f8a', opacity: 0.22, mode: 'soft-light' },
    vignette: 0.32,
    grain: 0.06,
  },
  {
    id: 'vivid-pop',
    name: 'Hyper Pop',
    group: 'Vivid',
    filter: { saturate: 1.55, contrast: 1.14, brightness: 1.03 },
  },
  {
    id: 'vivid-candy',
    name: 'Candy',
    group: 'Vivid',
    filter: { saturate: 1.35, contrast: 1.06, brightness: 1.08, hue: 8 },
    wash: { color: '#ff7ab8', opacity: 0.1, mode: 'overlay' },
  },
  {
    id: 'vivid-neon',
    name: 'Neon Night',
    group: 'Vivid',
    filter: { saturate: 1.5, contrast: 1.22, brightness: 0.98, hue: -12 },
    wash: { color: '#4d2bff', opacity: 0.16, mode: 'screen' },
    vignette: 0.3,
  },
  {
    id: 'vintage-70s',
    name: '70s Kodak',
    group: 'Vintage',
    filter: { saturate: 1.1, contrast: 0.95, brightness: 1.06, sepia: 0.28 },
    wash: { color: '#e8b56a', opacity: 0.16, mode: 'overlay' },
    grain: 0.12,
    vignette: 0.24,
  },
  {
    id: 'vintage-vhs',
    name: 'VHS',
    group: 'Vintage',
    filter: { saturate: 1.15, contrast: 1.05, brightness: 1.03, hue: 6, blur: 0.35 },
    wash: { color: '#3a7bd5', opacity: 0.12, mode: 'screen' },
    grain: 0.28,
    vignette: 0.22,
  },
  {
    id: 'vintage-fade',
    name: 'Polaroid',
    group: 'Vintage',
    filter: { saturate: 0.86, contrast: 0.9, brightness: 1.12, sepia: 0.06 },
    wash: { color: '#e8e0c8', opacity: 0.14, mode: 'soft-light' },
    vignette: 0.2,
  },
  {
    id: 'clean-soft',
    name: 'Soft Skin',
    group: 'Clean',
    filter: { saturate: 1.02, contrast: 1.04, brightness: 1.06, blur: 0.15 },
  },
  {
    id: 'clean-crisp',
    name: 'Crisp HDR',
    group: 'Clean',
    filter: { saturate: 1.12, contrast: 1.2, brightness: 1.02 },
  },
  {
    id: 'cine-bleach',
    name: 'Bleach bypass',
    group: 'Cinematic',
    filter: { contrast: 1.38, saturate: 0.55, brightness: 1.04 },
    vignette: 0.24,
  },
  {
    id: 'cine-cross',
    name: 'Cross process',
    group: 'Film',
    filter: { contrast: 1.18, saturate: 1.32, hue: -18, sepia: 0.1 },
    wash: { color: '#19e0c8', opacity: 0.14, mode: 'soft-light' },
    grain: 0.07,
  },
  {
    id: 'cine-daynight',
    name: 'Day for night',
    group: 'Cinematic',
    filter: { brightness: 0.72, contrast: 1.24, saturate: 0.62, hue: -14 },
    wash: { color: '#1b3cff', opacity: 0.28, mode: 'multiply' },
    vignette: 0.4,
  },
  {
    id: 'cine-sunset',
    name: 'Sunset burn',
    group: 'Cinematic',
    filter: { brightness: 1.06, contrast: 1.12, saturate: 1.28, sepia: 0.16 },
    wash: { color: '#ff5e3a', opacity: 0.2, mode: 'overlay' },
    vignette: 0.26,
  },
  {
    id: 'clean-arctic',
    name: 'Arctic',
    group: 'Clean',
    filter: { brightness: 1.1, contrast: 1.1, saturate: 0.86, hue: 178 },
    wash: { color: '#b8e6ff', opacity: 0.16, mode: 'soft-light' },
  },
  {
    id: 'clean-forest',
    name: 'Forest',
    group: 'Clean',
    filter: { brightness: 0.98, contrast: 1.06, saturate: 1.12, hue: -12 },
    wash: { color: '#1c6b4a', opacity: 0.18, mode: 'soft-light' },
    vignette: 0.2,
  },
  {
    id: 'vintage-autumn',
    name: 'Autumn',
    group: 'Vintage',
    filter: { brightness: 1.04, contrast: 1.02, saturate: 1.22, sepia: 0.26 },
    wash: { color: '#b34a12', opacity: 0.18, mode: 'overlay' },
    grain: 0.1,
  },
  {
    id: 'vivid-pink',
    name: 'Neon pink',
    group: 'Vivid',
    filter: { saturate: 1.42, contrast: 1.16, brightness: 1.02, hue: 312 },
    wash: { color: '#ff2d95', opacity: 0.18, mode: 'screen' },
    vignette: 0.24,
  },
  {
    id: 'vivid-cyber',
    name: 'Cyber',
    group: 'Vivid',
    filter: { saturate: 1.55, contrast: 1.28, brightness: 0.98, hue: 128 },
    wash: { color: '#00ffc8', opacity: 0.18, mode: 'screen' },
    grain: 0.05,
  },
  {
    id: 'vintage-sepia',
    name: 'Archive sepia',
    group: 'Vintage',
    filter: { sepia: 0.72, contrast: 0.94, brightness: 1.08, saturate: 0.8 },
    grain: 0.16,
    vignette: 0.32,
  },
  {
    id: 'mono-noir',
    name: 'Hard noir',
    group: 'Mono',
    filter: { grayscale: 1, contrast: 1.55, brightness: 0.92 },
    vignette: 0.5,
    grain: 0.12,
  },
  {
    id: 'clean-underwater',
    name: 'Underwater',
    group: 'Effect',
    filter: { hue: 168, saturate: 1.2, brightness: 1 },
    wash: { color: '#0a6b8a', opacity: 0.26, mode: 'soft-light' },
    vignette: 0.3,
  },
  {
    id: 'vivid-infrared',
    name: 'Infrared',
    group: 'Effect',
    filter: { hue: 286, saturate: 1.7, contrast: 1.24, brightness: 1.02 },
    wash: { color: '#ff4de0', opacity: 0.2, mode: 'overlay' },
  },
  {
    id: 'clean-pastel',
    name: 'Pastel',
    group: 'Clean',
    filter: { brightness: 1.12, contrast: 0.9, saturate: 1.08 },
    wash: { color: '#ffd9e8', opacity: 0.16, mode: 'soft-light' },
  },
  {
    id: 'clean-chrome',
    name: 'Chrome',
    group: 'Effect',
    filter: { brightness: 1.04, contrast: 1.34, saturate: 1.18, hue: 190 },
    wash: { color: '#9fd8ff', opacity: 0.12, mode: 'overlay' },
  },
  {
    id: 'film-dreamy',
    name: 'Dreamy',
    group: 'Film',
    filter: { brightness: 1.1, contrast: 0.92, saturate: 1.06, blur: 0.25 },
    wash: { color: '#ffd3f0', opacity: 0.14, mode: 'screen' },
    vignette: 0.12,
  },
  {
    id: 'film-green',
    name: 'Matrix green',
    group: 'Film',
    filter: { grayscale: 0.5, contrast: 1.2, sepia: 0.12, hue: 78, brightness: 1.02 },
    wash: { color: '#0f9b4a', opacity: 0.26, mode: 'overlay' },
    vignette: 0.3,
  },
  {
    id: 'vivid-technicolor',
    name: 'Technicolor',
    group: 'Vintage',
    filter: { saturate: 1.65, contrast: 1.18, brightness: 1.02, sepia: 0.06 },
    grain: 0.08,
    vignette: 0.2,
  },
  {
    id: 'vintage-brass',
    name: 'Brass',
    group: 'Vintage',
    filter: { sepia: 0.34, saturate: 1.14, brightness: 1.02, contrast: 1.06 },
    wash: { color: '#c9973a', opacity: 0.18, mode: 'overlay' },
    grain: 0.12,
  },
  {
    id: 'cine-midnight',
    name: 'Midnight sun',
    group: 'Effect',
    filter: { hue: 224, saturate: 1.2, contrast: 1.14, brightness: 0.94 },
    wash: { color: '#3d4bff', opacity: 0.2, mode: 'screen' },
    vignette: 0.34,
  },
]

export const lookById = (id: string) => LOOKS.find((l) => l.id === id) ?? LOOKS[0]

export type Adjustments = {
  brightness: number // -100..100
  contrast: number
  saturation: number
  warmth: number
  fade: number
  vignette: number
}

export const NEUTRAL_ADJUST: Adjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  fade: 0,
  vignette: 0,
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t

/** Build a CSS filter string for canvas `ctx.filter`. */
export function buildFilter(lookId: string, intensity: number, adj: Adjustments = NEUTRAL_ADJUST): string {
  const look = lookById(lookId)
  const t = Math.max(0, Math.min(1, intensity))
  const f = look.filter
  const brightness = mix(1, f.brightness ?? 1, t) + adj.brightness / 320 + adj.fade / 900
  const contrast = mix(1, f.contrast ?? 1, t) + adj.contrast / 320 - adj.fade / 700
  const saturate = mix(1, f.saturate ?? 1, t) + adj.saturation / 200
  const sepia = mix(0, f.sepia ?? 0, t) + adj.warmth / 900
  const hue = mix(0, f.hue ?? 0, t) - adj.warmth / 22
  const blur = mix(0, f.blur ?? 0, t)
  const grayscale = mix(0, f.grayscale ?? 0, t)
  const parts = [
    `brightness(${brightness.toFixed(3)})`,
    `contrast(${contrast.toFixed(3)})`,
    `saturate(${saturate.toFixed(3)})`,
  ]
  if (sepia > 0.001) parts.push(`sepia(${Math.min(1, sepia).toFixed(3)})`)
  if (Math.abs(hue) > 0.1) parts.push(`hue-rotate(${hue.toFixed(1)}deg)`)
  if (grayscale > 0.001) parts.push(`grayscale(${Math.min(1, grayscale).toFixed(3)})`)
  if (blur > 0.001) parts.push(`blur(${blur.toFixed(2)}px)`)
  return parts.join(' ')
}

export type TransitionKind =
  | 'none'
  | 'crossfade'
  | 'dipBlack'
  | 'dipWhite'
  | 'slideLeft'
  | 'slideRight'
  | 'slideUp'
  | 'slideDown'
  | 'zoomIn'
  | 'zoomOut'
  | 'wipeLeft'
  | 'wipeRight'
  | 'circleWipe'
  | 'blurDissolve'
  | 'whipPan'
  | 'glitch'
  | 'flash'
  | 'spin'
  | 'squeeze'
  | 'mosaic'
  | 'liquid'
  | 'softEdge'
  | 'colorFade'
  | 'wipeUp'
  | 'wipeDown'
  | 'diagonalWipe'
  | 'blinds'
  | 'checker'
  | 'zoomBlur'
  | 'swirl'
  | 'fold'
  | 'pageTurn'
  | 'ripple'
  | 'chroma'
  | 'bars'
  | 'strips'
  | 'drop'
  | 'bounce'
  | 'irisClose'
  | 'radialWipe'
  | 'lumaWipe'
  | 'lightLeak'
  | 'tvOff'
  | 'tvOn'
  | 'stamp'
  | 'rotateWipe'
  | 'splitSlide'

export type Transition = { id: TransitionKind; name: string; hint: string }

export const TRANSITIONS: Transition[] = [
  { id: 'none', name: 'None', hint: 'Hard cut' },
  { id: 'crossfade', name: 'Crossfade', hint: 'Smooth dissolve' },
  { id: 'dipBlack', name: 'Dip to black', hint: 'Fade through black' },
  { id: 'dipWhite', name: 'Dip to white', hint: 'Fade through white' },
  { id: 'slideLeft', name: 'Slide left', hint: 'Push the frame left' },
  { id: 'slideRight', name: 'Slide right', hint: 'Push the frame right' },
  { id: 'slideUp', name: 'Slide up', hint: 'Push the frame up' },
  { id: 'slideDown', name: 'Slide down', hint: 'Push the frame down' },
  { id: 'zoomIn', name: 'Zoom in', hint: 'Punch into the next shot' },
  { id: 'zoomOut', name: 'Zoom out', hint: 'Reveal from the centre' },
  { id: 'wipeLeft', name: 'Wipe left', hint: 'Hard-edged reveal' },
  { id: 'wipeRight', name: 'Wipe right', hint: 'Hard-edged reveal' },
  { id: 'circleWipe', name: 'Iris', hint: 'Circular reveal' },
  { id: 'blurDissolve', name: 'Blur dissolve', hint: 'Soft focus blend' },
  { id: 'whipPan', name: 'Whip pan', hint: 'Fast directional blur' },
  { id: 'glitch', name: 'Glitch', hint: 'RGB channel slip' },
  { id: 'flash', name: 'Flash', hint: 'Light hit' },
  { id: 'spin', name: 'Spin', hint: 'Rotate into the shot' },
  { id: 'squeeze', name: 'Squeeze', hint: 'Scale through a slit' },
  { id: 'mosaic', name: 'Mosaic', hint: 'Pixel block dissolve' },
  { id: 'liquid', name: 'Liquid', hint: 'Wobbling warp' },
  { id: 'softEdge', name: 'Soft edge', hint: 'Gradient wipe' },
  { id: 'colorFade', name: 'Colour fade', hint: 'Warm colour wash cut' },
  { id: 'wipeUp', name: 'Wipe up', hint: 'Rise from the bottom' },
  { id: 'wipeDown', name: 'Wipe down', hint: 'Fall from the top' },
  { id: 'diagonalWipe', name: 'Diagonal wipe', hint: 'Corner-to-corner reveal' },
  { id: 'blinds', name: 'Blinds', hint: 'Slatted reveal' },
  { id: 'checker', name: 'Checker', hint: 'Tile-by-tile reveal' },
  { id: 'zoomBlur', name: 'Zoom blur', hint: 'Rush in with softness' },
  { id: 'swirl', name: 'Swirl', hint: 'Spiral into the shot' },
  { id: 'fold', name: 'Fold', hint: 'Centre fold reveal' },
  { id: 'pageTurn', name: 'Page turn', hint: 'Shadowed page flip' },
  { id: 'ripple', name: 'Ripple', hint: 'Wavy slice blend' },
  { id: 'chroma', name: 'Chroma split', hint: 'RGB displacement' },
  { id: 'bars', name: 'Bar wipe', hint: 'Vertical bands' },
  { id: 'strips', name: 'Strips', hint: 'Horizontal slats' },
  { id: 'drop', name: 'Drop in', hint: 'Falls with weight' },
  { id: 'bounce', name: 'Bounce', hint: 'Elastic overshoot' },
  { id: 'irisClose', name: 'Iris close', hint: 'Circle closes to the cut' },
  { id: 'radialWipe', name: 'Clock wipe', hint: 'Sweeps around the frame' },
  { id: 'lumaWipe', name: 'Soft wipe', hint: 'Feathered gradient edge' },
  { id: 'lightLeak', name: 'Light leak', hint: 'Warm flare bridge' },
  { id: 'tvOff', name: 'CRT off', hint: 'Collapse to a line' },
  { id: 'tvOn', name: 'CRT on', hint: 'Open from a line' },
  { id: 'stamp', name: 'Stamp', hint: 'Slams in from above' },
  { id: 'rotateWipe', name: 'Rotate wipe', hint: 'Rotating rectangle reveal' },
  { id: 'splitSlide', name: 'Split slide', hint: 'Halves swap place' },
]

export const transitionById = (id: TransitionKind) => TRANSITIONS.find((t) => t.id === id) ?? TRANSITIONS[0]

export type AspectId = '16:9' | '9:16' | '1:1' | '4:5' | '4:3' | '21:9' | '2.39:1'

export const ASPECTS: { id: AspectId; name: string; ratio: number; hint: string }[] = [
  { id: '16:9', name: 'Landscape', ratio: 16 / 9, hint: 'YouTube · 1920×1080' },
  { id: '9:16', name: 'Vertical', ratio: 9 / 16, hint: 'Reels · 1080×1920' },
  { id: '1:1', name: 'Square', ratio: 1, hint: 'Feed · 1080×1080' },
  { id: '4:5', name: 'Portrait', ratio: 4 / 5, hint: 'Instagram · 1080×1350' },
  { id: '4:3', name: 'Classic', ratio: 4 / 3, hint: '1440×1080' },
  { id: '21:9', name: 'Cinema', ratio: 21 / 9, hint: 'Ultrawide · 2560×1080' },
  { id: '2.39:1', name: 'Anamorphic', ratio: 2.39, hint: 'Widescreen · 1920×804' },
]

export const aspectRatio = (id: AspectId) => ASPECTS.find((a) => a.id === id)?.ratio ?? 16 / 9
