/* Poster stills, rendered locally on canvas.
 *
 * The Motion Lab has always generated these in the browser. Director now
 * composes them too: a `poster` clip is a live, deterministic still drawn at
 * any output size, so it needs no asset, upload or network call. */

import { fontStack } from './fonts'

export type PosterStyle = 'mesh' | 'duotone' | 'scanline' | 'noir' | 'paper'

export type PosterSpec = {
  title: string
  subtitle: string
  colors: [string, string]
  style: PosterStyle
  seed: number
}

export const POSTER_STYLES: { id: PosterStyle; name: string; hint: string }[] = [
  { id: 'mesh', name: 'Gradient mesh', hint: 'Soft colour field' },
  { id: 'duotone', name: 'Duotone', hint: 'Two-colour poster' },
  { id: 'scanline', name: 'Scanline', hint: 'Retro screen' },
  { id: 'noir', name: 'Noir', hint: 'Hard shadow title' },
  { id: 'paper', name: 'Paper', hint: 'Print texture' },
]

export const POSTER_STYLE_IDS = new Set<PosterStyle>(POSTER_STYLES.map((s) => s.id))

export const DEFAULT_POSTER: PosterSpec = {
  title: 'AFTERGLOW',
  subtitle: 'A ReEdit motion still',
  colors: ['#ff8a3c', '#ff3d6e'],
  style: 'mesh',
  seed: 7,
}

export const POSTER_FONT_SPECS = [
  { id: 'bebas', weight: 400 },
  { id: 'space-grotesk', weight: 500 },
  { id: 'mono', weight: 500 },
]

function rgb(hex: string): [number, number, number] {
  const raw = hex.replace('#', '')
  if (/^[0-9a-f]{3}$/i.test(raw)) {
    return [
      parseInt(raw[0] + raw[0], 16),
      parseInt(raw[1] + raw[1], 16),
      parseInt(raw[2] + raw[2], 16),
    ]
  }
  if (/^[0-9a-f]{6}$/i.test(raw)) {
    return [
      parseInt(raw.slice(0, 2), 16),
      parseInt(raw.slice(2, 4), 16),
      parseInt(raw.slice(4, 6), 16),
    ]
  }
  return [255, 255, 255]
}

function alpha(hex: string, a: number) {
  const [r, g, b] = rgb(hex)
  return `rgba(${r},${g},${b},${a})`
}

/** Paint a complete poster still into the frame. Caller loads the fonts. */
export function drawPoster(ctx: CanvasRenderingContext2D, W: number, H: number, spec: PosterSpec) {
  const safe = spec && typeof spec === 'object' ? spec : DEFAULT_POSTER
  const [c1, c2] = safe.colors ?? DEFAULT_POSTER.colors
  const style = POSTER_STYLE_IDS.has(safe.style) ? safe.style : DEFAULT_POSTER.style
  const rand = (() => {
    let s = (safe.seed || 1) >>> 0
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0
      return s / 4294967296
    }
  })()

  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.filter = 'none'
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = '#07070b'
  ctx.fillRect(0, 0, W, H)

  if (style === 'mesh' || style === 'paper') {
    ctx.fillStyle = style === 'paper' ? '#efe7d4' : '#080811'
    ctx.fillRect(0, 0, W, H)
    for (let i = 0; i < 5; i++) {
      const x = W * (0.15 + rand() * 0.7)
      const y = H * (0.15 + rand() * 0.7)
      const radius = Math.max(W, H) * (0.24 + rand() * 0.28)
      const g = ctx.createRadialGradient(x, y, 0, x, y, radius)
      g.addColorStop(0, alpha(i % 2 ? c1 : c2, style === 'paper' ? 0.34 : 0.62))
      g.addColorStop(1, alpha(i % 2 ? c1 : c2, 0))
      ctx.fillStyle = g
      ctx.fillRect(0, 0, W, H)
    }
    if (style === 'paper') {
      ctx.fillStyle = 'rgba(20,16,10,0.1)'
      for (let i = 0; i < 400; i++) ctx.fillRect(rand() * W, rand() * H, 1.5, 1.5)
    }
  } else if (style === 'duotone') {
    ctx.fillStyle = c2
    ctx.fillRect(0, 0, W, H)
    ctx.fillStyle = c1
    ctx.beginPath()
    ctx.moveTo(0, H)
    ctx.lineTo(W, 0)
    ctx.lineTo(W, H)
    ctx.closePath()
    ctx.fill()
    ctx.globalAlpha = 0.24
    ctx.fillStyle = '#000000'
    for (let y = 0; y < H; y += 9) {
      for (let x = (y / 9) % 2 ? 4 : 0; x < W; x += 9) {
        ctx.beginPath()
        ctx.arc(x, y, 2.1, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    ctx.globalAlpha = 1
  } else if (style === 'scanline') {
    ctx.fillStyle = '#05060a'
    ctx.fillRect(0, 0, W, H)
    const glow = ctx.createRadialGradient(W / 2, H * 0.55, 0, W / 2, H * 0.55, W * 0.6)
    glow.addColorStop(0, alpha(c1, 0.45))
    glow.addColorStop(0.5, alpha(c2, 0.2))
    glow.addColorStop(1, alpha(c2, 0))
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, W, H)
    ctx.globalAlpha = 0.22
    for (let y = 0; y < H; y += 4) {
      ctx.fillStyle = y % 8 ? '#000000' : '#ffffff'
      ctx.fillRect(0, y, W, 1)
    }
    ctx.globalAlpha = 1
  } else {
    const g = ctx.createRadialGradient(W * 0.5, H * 0.4, 0, W * 0.5, H * 0.4, W * 0.75)
    g.addColorStop(0, '#f4f1ea')
    g.addColorStop(0.55, '#b9b4a8')
    g.addColorStop(1, '#4a4740')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
    ctx.fillStyle = 'rgba(0,0,0,0.45)'
    ctx.fillRect(0, 0, W, H * 0.18)
  }

  const ink = style === 'paper' ? '#14110b' : style === 'noir' ? '#0b0b10' : '#fdfaf2'
  const accent = c1
  const pad = W * 0.075
  const titleSize = Math.min(W * 0.155, H * 0.34)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = ink
  ctx.font = `400 ${titleSize}px ${fontStack('bebas')}`
  const title = (safe.title || DEFAULT_POSTER.title).toUpperCase()
  const maxWidth = W - pad * 2
  let shown = title
  if (ctx.measureText(shown).width > maxWidth) {
    while (shown.length > 1 && ctx.measureText(`${shown}…`).width > maxWidth) shown = shown.slice(0, -1)
    shown = `${shown}…`
  }
  ctx.fillText(shown, pad, H * 0.62)
  ctx.fillStyle = accent
  ctx.fillRect(pad, H * 0.66, W * 0.18, Math.max(2, H * 0.006))
  ctx.fillStyle = ink
  ctx.font = `500 ${Math.max(11, H * 0.028)}px ${fontStack('space-grotesk')}`
  ctx.globalAlpha = 0.82
  ctx.fillText((safe.subtitle || DEFAULT_POSTER.subtitle).slice(0, 90), pad, H * 0.74)
  ctx.globalAlpha = 0.6
  ctx.font = `500 ${Math.max(9, H * 0.017)}px ${fontStack('mono')}`
  ctx.fillText('REEDIT · MOTION LAB', pad, H * 0.9)
  ctx.globalAlpha = 1

  ctx.strokeStyle = alpha(ink, 0.35)
  ctx.lineWidth = Math.max(1, W * 0.0014)
  ctx.strokeRect(pad * 0.5, pad * 0.5, W - pad, H - pad)
}
