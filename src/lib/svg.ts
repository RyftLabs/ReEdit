/* Self-contained SVG graphics for titles, overlays and the Motion Lab.
 *
 * A clip stores plain SVG markup. We sanitise it, tint `currentColor`, cache a
 * rasterised image and animate the whole mark in canvas. No network, no font
 * CDN, no remote asset — the SVG travels inside the project file.
 */

export type SvgAnimation =
  | 'none'
  | 'float'
  | 'pulse'
  | 'spin'
  | 'swing'
  | 'drift'
  | 'breathe'
  | 'reveal'
  | 'wipeDown'
  | 'orbit'
  | 'flicker'
  | 'stamp'

export type SvgBlend = 'normal' | 'screen' | 'multiply' | 'overlay' | 'soft-light' | 'lighten'

export type SvgProps = {
  /** Built-in template id, or `custom`. */
  template: string
  markup: string
  tint: string
  accent: string
  x: number
  y: number
  width: number
  height: number
  rotation: number
  opacity: number
  blend: SvgBlend
  animation: SvgAnimation
  speed: number
}

export const DEFAULT_SVG: SvgProps = {
  template: 'star-badge',
  markup: '',
  tint: '#c8ff4d',
  accent: '#7b5cff',
  x: 0.5,
  y: 0.5,
  width: 36,
  height: 36,
  rotation: 0,
  opacity: 100,
  blend: 'normal',
  animation: 'float',
  speed: 1,
}

export const SVG_ANIMATIONS: { id: SvgAnimation; name: string }[] = [
  { id: 'none', name: 'Still' },
  { id: 'float', name: 'Float' },
  { id: 'pulse', name: 'Pulse' },
  { id: 'spin', name: 'Spin' },
  { id: 'swing', name: 'Swing' },
  { id: 'drift', name: 'Drift' },
  { id: 'breathe', name: 'Breathe' },
  { id: 'reveal', name: 'Scale reveal' },
  { id: 'wipeDown', name: 'Wipe down' },
  { id: 'orbit', name: 'Orbit' },
  { id: 'flicker', name: 'Flicker' },
  { id: 'stamp', name: 'Stamp' },
]

const WRAP = (inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">${inner}</svg>`

export type SvgTemplate = {
  id: string
  name: string
  group: 'Marks' | 'Lines' | 'Frames' | 'Symbols'
  hint: string
  markup: string
}

export const SVG_TEMPLATES: SvgTemplate[] = [
  {
    id: 'star-badge',
    name: 'Star badge',
    group: 'Marks',
    hint: 'Five-point award star',
    markup: WRAP(
      '<path fill="currentColor" d="M100 16l20 56 59 2-46 37 16 58-49-34-49 34 16-58L21 74l59-2z"/>' +
        '<circle cx="100" cy="100" r="66" fill="none" stroke="currentColor" stroke-width="3" opacity=".5"/>',
    ),
  },
  {
    id: 'sparkle',
    name: 'Sparkle',
    group: 'Marks',
    hint: 'Four-point gleam',
    markup: WRAP(
      '<path fill="currentColor" d="M100 8l14 64 64 28-64 14-14 78-14-78-64-14 64-28z"/>' +
        '<path fill="currentColor" opacity=".55" d="M38 22l7 24 24 7-24 7-7 24-7-24-24-7 24-7z"/>',
    ),
  },
  {
    id: 'arrow-swish',
    name: 'Arrow',
    group: 'Lines',
    hint: 'Hand-drawn direction',
    markup: WRAP(
      '<path d="M20 140C60 90 100 70 168 54" fill="none" stroke="currentColor" stroke-width="11" stroke-linecap="round"/>' +
        '<path d="M128 34l44 18-26 39" fill="none" stroke="currentColor" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>',
    ),
  },
  {
    id: 'scribble-circle',
    name: 'Scribble circle',
    group: 'Lines',
    hint: 'Marker ring',
    markup: WRAP(
      '<path d="M52 74c18-30 72-38 94-8 22 30 2 74-34 80-40 7-78-24-66-56 8-22 40-34 68-24" fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round"/>',
    ),
  },
  {
    id: 'underline',
    name: 'Brush underline',
    group: 'Lines',
    hint: 'Two-stroke swipe',
    markup: WRAP(
      '<path d="M18 104c52-12 106-14 164-4" fill="none" stroke="currentColor" stroke-width="13" stroke-linecap="round"/>' +
        '<path d="M32 130c48-8 88-8 132-2" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" opacity=".5"/>',
    ),
  },
  {
    id: 'wave-lines',
    name: 'Wave lines',
    group: 'Lines',
    hint: 'Stacked sine strokes',
    markup: WRAP(
      '<path d="M12 76c30-28 56 28 88 0s58-28 88 0" fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round"/>' +
        '<path d="M12 108c30-28 56 28 88 0s58-28 88 0" fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round" opacity=".7"/>' +
        '<path d="M12 140c30-28 56 28 88 0s58-28 88 0" fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round" opacity=".4"/>',
    ),
  },
  {
    id: 'frame',
    name: 'Photo frame',
    group: 'Frames',
    hint: 'Corner brackets',
    markup: WRAP(
      '<g fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round">' +
        '<path d="M24 64V30h34M142 30h34v34M176 136v34h-34M58 170H24v-34"/></g>' +
        '<rect x="58" y="58" width="84" height="84" rx="10" fill="none" stroke="currentColor" stroke-width="3" opacity=".45"/>',
    ),
  },
  {
    id: 'circle-frame',
    name: 'Circle frame',
    group: 'Frames',
    hint: 'Double ring',
    markup: WRAP(
      '<circle cx="100" cy="100" r="76" fill="none" stroke="currentColor" stroke-width="8"/>' +
        '<circle cx="100" cy="100" r="60" fill="none" stroke="currentColor" stroke-width="2" opacity=".5"/>',
    ),
  },
  {
    id: 'banner',
    name: 'Banner',
    group: 'Frames',
    hint: 'Ribbon plate',
    markup: WRAP(
      '<path fill="currentColor" d="M24 72h152v56H24z"/>' +
        '<path fill="currentColor" opacity=".55" d="M24 72l-12 14 12 14zM176 72l12 14-12 14z"/>',
    ),
  },
  {
    id: 'crown',
    name: 'Crown',
    group: 'Symbols',
    hint: 'Winner mark',
    markup: WRAP(
      '<path fill="currentColor" d="M30 148l-10-86 46 38 34-58 34 58 46-38-10 86z"/>' +
        '<circle cx="100" cy="164" r="8" fill="currentColor" opacity=".55"/>',
    ),
  },
  {
    id: 'heart',
    name: 'Heart',
    group: 'Symbols',
    hint: 'Like mark',
    markup: WRAP(
      '<path fill="currentColor" d="M100 172S24 124 24 76c0-26 20-44 44-44 15 0 27 8 32 20 5-12 17-20 32-20 24 0 44 18 44 44 0 48-76 96-76 96z"/>',
    ),
  },
  {
    id: 'lightning',
    name: 'Lightning',
    group: 'Symbols',
    hint: 'Energy bolt',
    markup: WRAP('<path fill="currentColor" d="M112 12L40 112h46l-12 76 76-108h-46z"/>'),
  },
  {
    id: 'speech',
    name: 'Speech bubble',
    group: 'Symbols',
    hint: 'Comment card',
    markup: WRAP(
      '<path fill="currentColor" d="M28 34h144v100H96l-36 32 4-32H28z"/>' +
        '<g fill="#0b0b10" opacity=".65"><rect x="52" y="62" width="96" height="9" rx="4"/><rect x="52" y="84" width="68" height="9" rx="4"/></g>',
    ),
  },
  {
    id: 'check-badge',
    name: 'Check badge',
    group: 'Marks',
    hint: 'Verified seal',
    markup: WRAP(
      '<circle cx="100" cy="100" r="80" fill="currentColor"/>' +
        '<path d="M56 104l30 30 60-66" fill="none" stroke="#0b0b10" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>',
    ),
  },
  {
    id: 'quote-mark',
    name: 'Quote mark',
    group: 'Symbols',
    hint: 'Editorial quote',
    markup: WRAP(
      '<path fill="currentColor" d="M32 66h50v50c0 28-18 44-46 48v-20c14-4 22-12 22-26H32zM118 66h50v50c0 28-18 44-46 48v-20c14-4 22-12 22-26h-26z"/>',
    ),
  },
  {
    id: 'burst',
    name: 'Burst',
    group: 'Marks',
    hint: 'Comic starburst',
    markup: WRAP(
      '<path fill="currentColor" d="M100 8l12 34 30-20-8 36 36-6-24 26 32 20-36 12 18 32-34-12-4 38-22-30-22 30-4-38-34 12 18-32-36-12 32-20-24-26 36 6-8-36 30 20z"/>',
    ),
  },
]

export const svgTemplate = (id: string) => SVG_TEMPLATES.find((t) => t.id === id) ?? null

export const SVG_ANIMATION_IDS = new Set<string>(SVG_ANIMATIONS.map((a) => a.id))

/** Strip scripts, event handlers and remote references from untrusted SVG. */
export function sanitizeSvg(input: string): string {
  let markup = input.trim().slice(0, 16000)
  if (!markup) return ''
  markup = markup
    .replace(/<\s*script[\s\S]*?<\s*\/\s*script\s*>/gi, '')
    .replace(/<\s*script[^>]*\/?>/gi, '')
    .replace(/<\s*foreignObject[\s\S]*?<\s*\/\s*foreignObject\s*>/gi, '')
    .replace(/<\s*iframe[\s\S]*?<\s*\/\s*iframe\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, '')
    .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, '')
    .replace(/\son[a-z]+\s*=\s*[^\s>]+/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/(href|xlink:href)\s*=\s*"(?!#)[^"]*"/gi, '')
    .replace(/(href|xlink:href)\s*=\s*'(?!#)[^']*'/gi, '')
    .replace(/<\s*use[^>]*>/gi, '')
    .replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, 'none')
  if (!/^\s*<svg[\s>]/i.test(markup)) {
    markup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">${markup}</svg>`
  }
  return markup
}

export function svgForClip(props: Pick<SvgProps, 'template' | 'markup'>): string {
  if (props.template && props.template !== 'custom') {
    const template = svgTemplate(props.template)
    if (template) return template.markup
  }
  return sanitizeSvg(props.markup)
}

/* ---------------------------------------------------------------- rasteriser */

type Cached = { image: HTMLImageElement; ready: boolean; key: string }
const cache = new Map<string, Cached>()
const MAX_CACHE = 40

function keyFor(markup: string, tint: string, accent: string) {
  return `${tint}|${accent}|${markup}`
}

function tinted(markup: string, tint: string, accent: string) {
  return markup
    .replace(/currentColor/g, tint)
    .replace(/%ACCENT%/g, accent)
    .replace(/#ACCENT%/g, accent)
}

/** Kick off rasterisation; safe to call every frame (it only decodes once). */
export function ensureSvg(markup: string, tint: string, accent: string): HTMLImageElement | null {
  const sanitized = sanitizeSvg(markup)
  if (!sanitized) return null
  const key = keyFor(sanitized, tint, accent)
  const found = cache.get(key)
  if (found) return found.ready ? found.image : null
  const image = new Image()
  const entry: Cached = { image, ready: false, key }
  cache.set(key, entry)
  if (cache.size > MAX_CACHE) {
    const oldest = cache.keys().next().value
    if (oldest) cache.delete(oldest)
  }
  const svg = tinted(sanitized, tint, accent)
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  image.onload = () => {
    entry.ready = true
    URL.revokeObjectURL(url)
  }
  image.onerror = () => {
    entry.ready = false
    URL.revokeObjectURL(url)
  }
  image.src = url
  return null
}

/** Resolve and decode every SVG in a project before an export begins. */
export async function preloadSvgs(project: { clips: { kind: string; svg?: SvgProps }[] }): Promise<void> {
  const jobs: Promise<void>[] = []
  for (const clip of project.clips) {
    if (clip.kind !== 'svg' || !clip.svg) continue
    const markup = svgForClip(clip.svg)
    const tint = clip.svg.tint
    const accent = clip.svg.accent
    if (!markup) continue
    ensureSvg(markup, tint, accent)
    const key = keyFor(markup, tint, accent)
    const entry = cache.get(key)
    if (entry?.ready) continue
    jobs.push(
      new Promise<void>((resolve) => {
        const started = Date.now()
        const tick = () => {
          const current = cache.get(key)
          if (current?.ready || Date.now() - started > 4000) resolve()
          else window.setTimeout(tick, 40)
        }
        tick()
      }),
    )
  }
  await Promise.all(jobs)
}

/** Draw an SVG clip with its motion preset. */
export function drawSvgGraphic(
  ctx: CanvasRenderingContext2D,
  props: SvgProps,
  time: number,
  duration: number,
  frameW: number,
  frameH: number,
) {
  const markup = svgForClip(props)
  if (!markup) return
  const image = ensureSvg(markup, props.tint, props.accent)
  if (!image) return
  const boxW = Math.max(4, (props.width / 100) * frameW)
  const boxH = Math.max(4, (props.height / 100) * frameH)
  const t = Math.max(0, time) * Math.max(0.1, props.speed)
  const pin = Math.min(1, Math.max(0, t / 0.55))
  const ease = 1 - Math.pow(1 - pin, 3)
  const pout = Math.min(1, Math.max(0, (duration - time) / 0.4))
  let alpha = Math.max(0, Math.min(1, props.opacity / 100)) * Math.min(1, pout * 1.4)
  let dx = 0
  let dy = 0
  let scale = 1
  let rotate = 0
  let wipe = 1
  let blur = 0

  switch (props.animation) {
    case 'float':
      dy = Math.sin(t * 1.6) * frameH * 0.012
      break
    case 'pulse':
      scale = 1 + Math.sin(t * 2.6) * 0.05
      break
    case 'spin':
      rotate = t * 22
      break
    case 'swing':
      rotate = Math.sin(t * 1.8) * 9
      break
    case 'drift':
      dx = Math.sin(t * 0.8) * frameW * 0.025
      dy = Math.cos(t * 0.6) * frameH * 0.02
      break
    case 'breathe':
      scale = 1 + Math.sin(t * 0.8) * 0.035
      break
    case 'reveal':
      alpha *= ease
      scale = 0.72 + ease * 0.28
      break
    case 'wipeDown':
      wipe = ease
      break
    case 'orbit':
      dx = Math.cos(t * 1.4) * frameW * 0.03
      dy = Math.sin(t * 1.4) * frameH * 0.03
      break
    case 'flicker': {
      const flick = Math.sin(t * 21.3) * Math.sin(t * 5.1)
      alpha *= 0.65 + Math.max(0, flick) * 0.35
      break
    }
    case 'stamp': {
      const over = 1 + Math.sin(Math.min(1, pin) * Math.PI) * 0.12
      scale = pin < 1 ? 1.8 - 0.8 * ease : 1
      alpha *= ease
      scale *= over
      blur = (1 - ease) * 6
      break
    }
    default:
      break
  }

  const fit = Math.min(boxW / image.naturalWidth, boxH / image.naturalHeight)
  const dw = image.naturalWidth * fit
  const dh = image.naturalHeight * fit

  ctx.save()
  ctx.globalAlpha *= alpha
  if (props.blend !== 'normal') ctx.globalCompositeOperation = props.blend
  if (blur > 0.1) ctx.filter = `blur(${blur.toFixed(2)}px)`
  ctx.translate(props.x * frameW + dx, props.y * frameH + dy)
  ctx.rotate(((props.rotation + rotate) * Math.PI) / 180)
  ctx.scale(scale, scale)
  if (wipe < 1) {
    ctx.beginPath()
    ctx.rect(-dw / 2, -dh / 2, dw, dh * wipe)
    ctx.clip()
  }
  try {
    ctx.drawImage(image, -dw / 2, -dh / 2, dw, dh)
  } catch {
    /* decode not ready */
  }
  ctx.restore()
}

/** A data URL for the exact asset, used by the image generator preview. */
export function svgDataUrl(markup: string, tint: string, accent: string): string {
  const svg = tinted(sanitizeSvg(markup), tint, accent)
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export const SVG_GROUPS: SvgTemplate['group'][] = ['Marks', 'Lines', 'Frames', 'Symbols']
