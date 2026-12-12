import { buildFilter, lookById, type TransitionKind } from '../lib/looks'
import { fxState } from '../lib/animations'
import { fontStack } from '../lib/fonts'
import { drawGraphic } from '../lib/graphics'
import { drawPoster } from '../lib/posters'
import { drawSvgGraphic } from '../lib/svg'
import { addGrain, addVignette, addWash } from '../lib/render'
import { DEFAULT_MODEL, drawModelLayer } from '../lib/model3d'
import { isLite } from '../lib/lite'
import { clamp, makeCanvas } from '../lib/utils'
import type { Asset, Clip, Project } from './model'
import { activeClipsAt, previousClip, transitionProgress } from './model'

export type MediaGetter = (assetId: string) => CanvasImageSource | null

const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3)
const smooth = (t: number) => {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}

/* ------------------------------------------------------------------ text */

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const paragraphs = text.split('\n')
  const lines: string[] = []
  for (const paragraph of paragraphs) {
    const words = paragraph.split(/\s+/).filter(Boolean)
    if (!words.length) {
      lines.push('')
      continue
    }
    let line = ''
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word
      if (ctx.measureText(candidate).width > maxWidth && line) {
        lines.push(line)
        line = word
      } else {
        line = candidate
      }
    }
    if (line) lines.push(line)
  }
  return lines
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.max(0, Math.min(r, Math.min(w, h) / 2))
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function paintText(ctx: CanvasRenderingContext2D, clip: Clip, time: number, W: number, H: number) {
  const t = clip.text
  if (!t) return
  const local = time - clip.start
  const p = clamp(local / 0.7, 0, 1)
  const out = clamp((clip.duration - local) / 0.35, 0, 1)
  const size = Math.max(8, (t.fontSize / 100) * H)
  const family = fontStack(t.fontFamily)
  const weight = t.fontWeight
  const eased = easeOut(p)
  const anim = t.animation

  let extraTracking = 0
  if (anim === 'trackIn') extraTracking = (1 - eased) * size * 0.55
  const spacing = t.letterSpacing + extraTracking

  ctx.save()
  ctx.font = `${t.italic ? 'italic ' : ''}${weight} ${size}px ${family}`
  ctx.textBaseline = 'middle'
  ctx.fillStyle = t.color
  const spacingCtx = ctx as CanvasRenderingContext2D & { letterSpacing?: string }
  if ('letterSpacing' in ctx) spacingCtx.letterSpacing = `${spacing}px`

  const lines = wrapText(ctx, (t.uppercase ? t.text.toUpperCase() : t.text) || ' ', W * 0.86)
  const lineHeight = size * t.lineHeight
  const totalHeight = Math.max(lineHeight, lines.length * lineHeight)
  const widest = Math.max(...lines.map((l) => ctx.measureText(l).width), 1)

  let alpha = out
  let offsetX = 0
  let offsetY = 0
  let scale = 1
  let scaleX = 1
  let rotate = 0
  let blur = 0
  let reveal = 1
  let mask = 1
  let maskUp = false
  let underline = 0
  let shimmer = false
  let glitch = false
  let flimmer = 1

  switch (anim) {
    case 'fade':
      alpha *= eased
      break
    case 'slideUp':
      alpha *= eased
      offsetY = (1 - eased) * size * 0.8
      break
    case 'slideDown':
      alpha *= eased
      offsetY = -(1 - eased) * size * 0.8
      break
    case 'slideLeft':
      alpha *= eased
      offsetX = (1 - eased) * W * 0.16
      break
    case 'slideRight':
      alpha *= eased
      offsetX = -(1 - eased) * W * 0.16
      break
    case 'pop':
      scale = 0.82 + 0.18 * eased
      alpha *= smooth(p * 1.6)
      break
    case 'typewriter':
      reveal = p
      break
    case 'words':
      break
    case 'blur':
      alpha *= eased
      blur = (1 - eased) * 10
      break
    case 'trackIn':
      alpha *= eased
      break
    case 'riseBlur':
      alpha *= eased
      offsetY = (1 - eased) * size * 0.55
      blur = (1 - eased) * 8
      break
    case 'wipe':
      mask = eased
      break
    case 'maskUp':
      mask = eased
      maskUp = true
      break
    case 'maskDown':
      mask = eased
      break
    case 'shimmer':
      alpha *= eased
      shimmer = true
      break
    case 'glitch':
      alpha *= Math.min(1, p * 3)
      glitch = p < 0.62
      break
    case 'bounce': {
      const over = 1 + Math.sin(Math.min(1, p) * Math.PI) * 0.18
      scale = 0.55 + 0.45 * eased
      scale *= over
      alpha *= Math.min(1, p * 2.2)
      break
    }
    case 'rotateIn':
      alpha *= eased
      rotate = (1 - eased) * -9
      offsetY = (1 - eased) * size * 0.3
      break
    case 'scaleIn':
      alpha *= eased
      scale = 0.7 + 0.3 * eased
      break
    case 'flip':
      alpha *= eased
      scaleX = Math.max(0.02, Math.cos((1 - eased) * (Math.PI / 2)))
      break
    case 'neon':
      alpha *= Math.min(1, p * 2)
      break
    case 'wave':
      alpha *= eased
      break
    case 'split':
      alpha *= eased
      break
    case 'underline':
      alpha *= eased
      underline = eased
      break
    case 'stamp':
      alpha *= Math.min(1, p * 3)
      scale = 1.45 - 0.45 * eased
      offsetY = -(1 - eased) * size * 0.7
      break
    case 'zoomOut':
      alpha *= eased
      scale = 1.3 - 0.3 * eased
      break
    case 'flicker':
      flimmer = 0.45 + 0.55 * Math.abs(Math.sin(Math.floor(local * 22) * 12.9898))
      alpha *= flimmer
      break
    default:
      alpha *= 1
  }
  alpha = clamp(alpha * (clip.opacity / 100), 0, 1)

  const pivotX = t.x * W
  const pivotY = t.y * H
  ctx.globalAlpha = alpha
  if (blur > 0.1) ctx.filter = `blur(${blur.toFixed(2)}px)`
  ctx.translate(pivotX + offsetX, pivotY + offsetY)
  ctx.rotate((rotate * Math.PI) / 180)
  ctx.scale(scale * scaleX, scale)
  ctx.translate(-pivotX, -pivotY)

  if (t.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,0.5)'
    ctx.shadowBlur = size * 0.18
    ctx.shadowOffsetY = size * 0.04
  }
  if (anim === 'neon') {
    ctx.shadowColor = t.color
    ctx.shadowBlur = size * 0.55
  }

  const padX = size * 0.34
  const padY = size * 0.2
  const boxW = widest + padX * 2
  const boxH = totalHeight + padY * 2
  const blockLeft =
    t.align === 'left' ? pivotX - padX : t.align === 'right' ? pivotX - widest - padX : pivotX - boxW / 2
  const blockTop = pivotY - boxH / 2

  if (t.background !== 'transparent') {
    ctx.filter = 'none'
    ctx.save()
    ctx.shadowColor = 'transparent'
    ctx.fillStyle = t.background
    roundRect(ctx, blockLeft, blockTop, boxW, boxH, size * 0.16)
    ctx.fill()
    ctx.restore()
    ctx.shadowColor = anim === 'neon' ? t.color : 'transparent'
  }

  if (mask < 1) {
    ctx.save()
    ctx.beginPath()
    if (maskUp) ctx.rect(blockLeft - padX, blockTop + boxH * (1 - mask), boxW + padX * 2, boxH * mask + padY)
    else if (anim === 'maskDown') ctx.rect(blockLeft - padX, blockTop - padY, boxW + padX * 2, boxH * mask + padY)
    else ctx.rect(blockLeft - padX, blockTop - padY, boxW * mask + padX, boxH + padY * 2)
    ctx.clip()
  }

  ctx.textAlign = t.align === 'left' ? 'left' : t.align === 'right' ? 'right' : 'center'
  const x = pivotX
  const startY = pivotY - totalHeight / 2 + lineHeight / 2

  lines.forEach((line, i) => {
    let content = line
    if (anim === 'typewriter') {
      const totalChars = lines.reduce((n, l) => n + l.length, 0)
      const shown = Math.floor(reveal * totalChars)
      const before = lines.slice(0, i).reduce((n, l) => n + l.length, 0)
      content = line.slice(0, Math.max(0, shown - before))
      if (!content) return
    }
    let lineAlpha = alpha
    let lineX = x
    let lineY = startY + i * lineHeight
    if (anim === 'words') lineAlpha = alpha * clamp((p - i * 0.12) / 0.6, 0, 1)
    if (anim === 'wave') lineY += Math.sin(local * 3.2 + i * 0.9) * size * 0.1
    if (anim === 'split') {
      const dir = i % 2 === 0 ? -1 : 1
      lineX += (1 - eased) * W * 0.34 * dir
      lineAlpha = alpha * eased
    }
    if (anim === 'underline' || anim === 'neon' || anim === 'shimmer') ctx.globalAlpha = lineAlpha
    else ctx.globalAlpha = lineAlpha
    ctx.fillText(content, lineX, lineY)
    if (glitch) {
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      const shift = size * 0.06
      ctx.globalAlpha = 0.45
      ctx.fillStyle = '#ff2d95'
      ctx.fillText(content, lineX - shift, lineY)
      ctx.fillStyle = '#2df2ff'
      ctx.fillText(content, lineX + shift, lineY)
      ctx.restore()
      ctx.fillStyle = t.color
    }
    if (shimmer) {
      const band = ((local * 0.75) % 1.6) - 0.3
      const grad = ctx.createLinearGradient(x - widest / 2, 0, x + widest / 2, 0)
      const start = clamp(band - 0.18, 0, 1)
      const mid = clamp(band, 0, 1)
      const end = clamp(band + 0.18, 0, 1)
      grad.addColorStop(0, 'rgba(255,255,255,0)')
      grad.addColorStop(start, 'rgba(255,255,255,0)')
      grad.addColorStop(mid, 'rgba(255,255,255,0.85)')
      grad.addColorStop(end, 'rgba(255,255,255,0)')
      grad.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = lineAlpha * 0.75
      ctx.fillStyle = grad
      ctx.fillText(content, lineX, lineY)
      ctx.restore()
      ctx.fillStyle = t.color
    }
  })

  if (underline > 0) {
    const y = pivotY + totalHeight / 2 + size * 0.22
    ctx.globalAlpha = alpha * 0.9
    ctx.strokeStyle = t.color
    ctx.lineWidth = Math.max(1.5, size * 0.045)
    ctx.beginPath()
    const startX = t.align === 'left' ? x : t.align === 'right' ? x - widest : x - widest / 2
    ctx.moveTo(startX, y)
    ctx.lineTo(startX + widest * underline, y)
    ctx.stroke()
  }

  if (mask < 1) ctx.restore()
  ctx.restore()
}

/* ----------------------------------------------------------------- shape */

function paintShape(ctx: CanvasRenderingContext2D, clip: Clip, W: number, H: number) {
  const s = clip.shape
  if (!s) return
  const w = (s.width / 100) * W
  const h = (s.height / 100) * H
  ctx.save()
  ctx.globalAlpha = (s.opacity / 100) * (clip.opacity / 100)
  ctx.globalCompositeOperation = s.blend === 'normal' ? 'source-over' : s.blend
  ctx.fillStyle = s.color
  ctx.strokeStyle = s.color
  ctx.translate(s.x * W, s.y * H)
  ctx.rotate((s.rotation * Math.PI) / 180)
  if (s.kind === 'rect') {
    roundRect(ctx, -w / 2, -h / 2, w, h, (s.radius / 100) * Math.min(w, h) * 0.5)
    ctx.fill()
  } else if (s.kind === 'ellipse') {
    ctx.beginPath()
    ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2)
    ctx.fill()
  } else if (s.kind === 'line') {
    ctx.lineCap = 'round'
    ctx.lineWidth = Math.max(2, h)
    ctx.beginPath()
    ctx.moveTo(-w / 2, 0)
    ctx.lineTo(w / 2, 0)
    ctx.stroke()
  } else if (s.kind === 'triangle') {
    ctx.beginPath()
    ctx.moveTo(0, -h / 2)
    ctx.lineTo(w / 2, h / 2)
    ctx.lineTo(-w / 2, h / 2)
    ctx.closePath()
    ctx.fill()
  } else if (s.kind === 'ring') {
    ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.14)
    ctx.beginPath()
    ctx.ellipse(0, 0, Math.max(1, w / 2 - ctx.lineWidth / 2), Math.max(1, h / 2 - ctx.lineWidth / 2), 0, 0, Math.PI * 2)
    ctx.stroke()
  } else if (s.kind === 'pill') {
    roundRect(ctx, -w / 2, -h / 2, w, h, Math.min(w, h) / 2)
    ctx.fill()
  } else if (s.kind === 'cross') {
    const t = Math.min(w, h) * 0.3
    ctx.fillRect(-w / 2, -t / 2, w, t)
    ctx.fillRect(-t / 2, -h / 2, t, h)
  } else if (s.kind === 'diamond') {
    ctx.beginPath()
    ctx.moveTo(0, -h / 2)
    ctx.lineTo(w / 2, 0)
    ctx.lineTo(0, h / 2)
    ctx.lineTo(-w / 2, 0)
    ctx.closePath()
    ctx.fill()
  } else if (s.kind === 'hexagon') {
    ctx.beginPath()
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 2
      const px = Math.cos(a) * (w / 2)
      const py = Math.sin(a) * (h / 2)
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.fill()
  } else if (s.kind === 'burst') {
    const spikes = 12
    const outer = Math.min(w, h) / 2
    ctx.beginPath()
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outer : outer * (i % 4 === 1 ? 0.55 : 0.72)
      const a = (i * Math.PI) / spikes - Math.PI / 2
      const px = Math.cos(a) * r * (w / Math.min(w, h))
      const py = Math.sin(a) * r * (h / Math.min(w, h))
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.fill()
  } else {
    const spikes = 5
    const outer = Math.min(w, h) / 2
    const inner = outer * 0.45
    ctx.beginPath()
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outer : inner
      const a = (i * Math.PI) / spikes - Math.PI / 2
      const px = Math.cos(a) * r
      const py = Math.sin(a) * r
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}

/* ---------------------------------------------------------------- arrow */

function paintArrow(ctx: CanvasRenderingContext2D, clip: Clip, W: number, H: number) {
  const a = clip.arrow
  if (!a) return
  const rotation = (a.rotation * Math.PI) / 180
  const cos = Math.cos(rotation)
  const sin = Math.sin(rotation)
  const startX = a.x1 * W
  const startY = a.y1 * H
  // The end point swings around the start point with the rotation value.
  const dxRaw = a.x2 * W - startX
  const dyRaw = a.y2 * H - startY
  const endX = startX + dxRaw * cos - dyRaw * sin
  const endY = startY + dxRaw * sin + dyRaw * cos
  const length = Math.hypot(endX - startX, endY - startY)
  if (length < 2) return

  const thickness = Math.max(1, (a.thickness / 100) * H)
  const head = Math.max(thickness * 1.6, (a.headSize / 100) * H)
  const ux = (endX - startX) / length
  const uy = (endY - startY) / length
  const shaft = Math.max(0, length - head * 0.82)
  const half = head * 0.42

  ctx.save()
  ctx.globalAlpha *= (a.opacity / 100) * (clip.opacity / 100)
  ctx.strokeStyle = a.color
  ctx.fillStyle = a.color
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = thickness
  ctx.beginPath()
  ctx.moveTo(startX, startY)
  ctx.lineTo(startX + ux * shaft, startY + uy * shaft)
  ctx.stroke()

  ctx.beginPath()
  ctx.moveTo(endX, endY)
  ctx.lineTo(endX - ux * head - uy * half, endY - uy * head + ux * half)
  ctx.lineTo(endX - ux * head + uy * half, endY - uy * head - ux * half)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

/* ----------------------------------------------------------------- media */

function drawMedia(
  ctx: CanvasRenderingContext2D,
  clip: Clip,
  asset: Asset,
  source: CanvasImageSource,
  W: number,
  H: number,
) {
  const c = clip.transform
  const cropL = (asset.width * c.cropLeft) / 100
  const cropR = (asset.width * c.cropRight) / 100
  const cropT = (asset.height * c.cropTop) / 100
  const cropB = (asset.height * c.cropBottom) / 100
  const sw = Math.max(1, asset.width - cropL - cropR)
  const sh = Math.max(1, asset.height - cropT - cropB)

  ctx.save()
  ctx.globalAlpha = clamp(clip.opacity / 100, 0, 1)
  ctx.filter = buildFilter(clip.look, clip.lookIntensity / 100, clip.adjustments)
  ctx.translate(W / 2 + (c.x / 100) * W, H / 2 + (c.y / 100) * H)
  ctx.rotate((c.rotation * Math.PI) / 180)
  const cover = Math.max(W / sw, H / sh) * (c.scale / 100)
  const dw = sw * cover
  const dh = sh * cover
  try {
    ctx.drawImage(source, cropL, cropT, sw, sh, -dw / 2, -dh / 2, dw, dh)
  } catch {
    /* frame not ready yet */
  }
  ctx.restore()
}

function paintClipContent(
  ctx: CanvasRenderingContext2D,
  clip: Clip,
  time: number,
  assets: Record<string, Asset>,
  getMedia: MediaGetter,
  W: number,
  H: number,
) {
  if (clip.kind === 'text') {
    paintText(ctx, clip, time, W, H)
    return
  }
  if (clip.kind === 'shape') {
    paintShape(ctx, clip, W, H)
    return
  }
  if (clip.kind === 'graphic' && clip.graphic) {
    drawGraphic(ctx, clip.graphic, time - clip.start, clip.duration, W, H)
    return
  }
  if (clip.kind === 'svg' && clip.svg) {
    drawSvgGraphic(ctx, clip.svg, time - clip.start, clip.duration, W, H)
    return
  }
  if (clip.kind === 'poster' && clip.poster) {
    ctx.save()
    drawPoster(ctx, W, H, clip.poster)
    ctx.restore()
    return
  }
  if (clip.kind === 'arrow') {
    paintArrow(ctx, clip, W, H)
    return
  }
  if (clip.kind === 'model' && clip.assetId) {
    drawModelLayer(ctx, {
      assetId: clip.assetId,
      props: clip.model ?? DEFAULT_MODEL,
      local: Math.max(0, time - clip.start),
      duration: clip.duration,
      W,
      H,
      opacity: clip.opacity,
      lite: isLite(),
    })
    return
  }
  const asset = clip.assetId ? assets[clip.assetId] : null
  if (!asset) return
  if (asset.kind === 'audio') return
  const source = getMedia(asset.id)
  if (!source) return
  drawMedia(ctx, clip, asset, source, W, H)

  const look = lookById(clip.look)
  const t = clip.lookIntensity / 100
  if (look.wash) addWash(ctx, W, H, look.wash.color, look.wash.opacity * t, look.wash.mode)
  if (look.grain) addGrain(ctx, W, H, look.grain * t)
  if (look.vignette) addVignette(ctx, W, H, look.vignette * t)
  if (clip.adjustments.vignette > 0) addVignette(ctx, W, H, (clip.adjustments.vignette / 100) * 0.7)
}

/** Paint any clip with its entrance, exit and loop motion applied. */
function paintClip(
  ctx: CanvasRenderingContext2D,
  clip: Clip,
  time: number,
  assets: Record<string, Asset>,
  getMedia: MediaGetter,
  W: number,
  H: number,
) {
  const state = fxState(clip.fx, time - clip.start, clip.duration)
  if (state.alpha <= 0.001) return
  const flat =
    Math.abs(state.dx) < 0.0001 &&
    Math.abs(state.dy) < 0.0001 &&
    Math.abs(state.scale - 1) < 0.0001 &&
    Math.abs(state.rotate) < 0.01 &&
    Math.abs(state.flip) < 0.01 &&
    state.alpha > 0.999 &&
    state.blur < 0.1
  if (flat) {
    paintClipContent(ctx, clip, time, assets, getMedia, W, H)
    return
  }

  if (state.blur > 0.1) {
    const buffer = bufferFor('fx', W, H)
    const bctx = buffer.getContext('2d')
    if (bctx) {
      bctx.setTransform(1, 0, 0, 1, 0, 0)
      bctx.clearRect(0, 0, W, H)
      bctx.filter = 'none'
      bctx.globalAlpha = 1
      bctx.globalCompositeOperation = 'source-over'
      paintClipContent(bctx, clip, time, assets, getMedia, W, H)
      ctx.save()
      ctx.globalAlpha *= state.alpha
      ctx.filter = `blur(${state.blur.toFixed(2)}px)`
      ctx.translate(W / 2 + state.dx * W, H / 2 + state.dy * H)
      ctx.rotate((state.rotate * Math.PI) / 180)
      ctx.scale(state.scale, state.scale)
      ctx.translate(-W / 2, -H / 2)
      ctx.drawImage(buffer, 0, 0)
      ctx.restore()
      return
    }
  }

  ctx.save()
  ctx.globalAlpha *= state.alpha
  ctx.translate(W / 2 + state.dx * W, H / 2 + state.dy * H)
  ctx.rotate((state.rotate * Math.PI) / 180)
  const flipScale = state.flip > 0.1 ? Math.max(0.02, Math.cos((state.flip * Math.PI) / 180)) : 1
  ctx.scale(state.scale * flipScale, state.scale)
  ctx.translate(-W / 2, -H / 2)
  paintClipContent(ctx, clip, time, assets, getMedia, W, H)
  ctx.restore()
}

/* ----------------------------------------------------------- transitions */

function bufferFor(slot: 'a' | 'b' | 'fx', W: number, H: number) {
  const key = slot === 'a' ? '__reedit_buf_a' : slot === 'b' ? '__reedit_buf_b' : '__reedit_buf_fx'
  let canvas = (bufferFor as unknown as Record<string, HTMLCanvasElement>)[key]
  if (!canvas) {
    canvas = makeCanvas(W, H)
    ;(bufferFor as unknown as Record<string, HTMLCanvasElement>)[key] = canvas
  }
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W
    canvas.height = H
  }
  return canvas
}

function renderToBuffer(
  slot: 'a' | 'b',
  clip: Clip,
  time: number,
  assets: Record<string, Asset>,
  getMedia: MediaGetter,
  W: number,
  H: number,
) {
  const canvas = bufferFor(slot, W, H)
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, W, H)
  ctx.filter = 'none'
  ctx.globalAlpha = 1
  paintClip(ctx, clip, time, assets, getMedia, W, H)
  return canvas
}

function drawTransition(
  ctx: CanvasRenderingContext2D,
  type: TransitionKind,
  p: number,
  W: number,
  H: number,
  clip: Clip,
  time: number,
  assets: Record<string, Asset>,
  getMedia: MediaGetter,
  drawBase: () => void,
) {
  const getIn = () => renderToBuffer('a', clip, time, assets, getMedia, W, H)
  const shifted = (dx: number, dy: number, draw: () => void) => {
    ctx.save()
    ctx.translate(dx, dy)
    draw()
    ctx.restore()
  }
  const eased = smooth(p)

  switch (type) {
    case 'crossfade': {
      drawBase()
      ctx.save()
      ctx.globalAlpha = eased
      getIn()
      ctx.drawImage(getIn(), 0, 0)
      ctx.restore()
      break
    }
    case 'dipBlack':
    case 'dipWhite': {
      const color = type === 'dipBlack' ? '#000000' : '#ffffff'
      if (p < 0.5) drawBase()
      else {
        ctx.drawImage(getIn(), 0, 0)
      }
      const a = p < 0.5 ? p * 2 : (1 - p) * 2
      ctx.save()
      ctx.globalAlpha = clamp(a, 0, 1)
      ctx.fillStyle = color
      ctx.fillRect(0, 0, W, H)
      ctx.restore()
      break
    }
    case 'slideLeft':
      shifted(-eased * W, 0, drawBase)
      shifted((1 - eased) * W, 0, () => ctx.drawImage(getIn(), 0, 0))
      break
    case 'slideRight':
      shifted(eased * W, 0, drawBase)
      shifted(-(1 - eased) * W, 0, () => ctx.drawImage(getIn(), 0, 0))
      break
    case 'slideUp':
      shifted(0, -eased * H, drawBase)
      shifted(0, (1 - eased) * H, () => ctx.drawImage(getIn(), 0, 0))
      break
    case 'slideDown':
      shifted(0, eased * H, drawBase)
      shifted(0, -(1 - eased) * H, () => ctx.drawImage(getIn(), 0, 0))
      break
    case 'zoomIn':
    case 'zoomOut': {
      const baseScale = type === 'zoomIn' ? 1 + eased * 0.14 : 1 + eased * 0.28
      ctx.save()
      ctx.translate(W / 2, H / 2)
      ctx.scale(baseScale, baseScale)
      ctx.translate(-W / 2, -H / 2)
      drawBase()
      ctx.restore()
      const inScale = type === 'zoomIn' ? 0.7 + eased * 0.3 : 1.45 - eased * 0.45
      ctx.save()
      ctx.globalAlpha = eased
      ctx.translate(W / 2, H / 2)
      ctx.scale(inScale, inScale)
      ctx.translate(-W / 2, -H / 2)
      ctx.drawImage(getIn(), 0, 0)
      ctx.restore()
      break
    }
    case 'wipeLeft': {
      drawBase()
      ctx.save()
      ctx.beginPath()
      ctx.rect(W * (1 - eased), 0, W * eased + 1, H)
      ctx.clip()
      ctx.drawImage(getIn(), 0, 0)
      ctx.restore()
      break
    }
    case 'wipeRight': {
      drawBase()
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, W * eased + 1, H)
      ctx.clip()
      ctx.drawImage(getIn(), 0, 0)
      ctx.restore()
      break
    }
    case 'circleWipe': {
      drawBase()
      const radius = Math.hypot(W, H) * 0.55 * eased
      ctx.save()
      ctx.beginPath()
      ctx.arc(W / 2, H / 2, radius, 0, Math.PI * 2)
      ctx.clip()
      ctx.drawImage(getIn(), 0, 0)
      ctx.restore()
      ctx.save()
      ctx.strokeStyle = 'rgba(200,255,77,0.5)'
      ctx.lineWidth = Math.max(1, W * 0.0015)
      ctx.beginPath()
      ctx.arc(W / 2, H / 2, radius, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
      break
    }
    case 'blurDissolve': {
      drawBase()
      ctx.save()
      ctx.globalAlpha = eased
      ctx.filter = `blur(${((1 - eased) * 18).toFixed(2)}px)`
      ctx.drawImage(getIn(), 0, 0)
      ctx.restore()
      break
    }
    case 'whipPan': {
      shifted(-eased * W * 0.85, 0, drawBase)
      ctx.save()
      ctx.globalAlpha = Math.min(1, eased * 1.4)
      ctx.filter = `blur(${((1 - eased) * 22).toFixed(1)}px)`
      shifted((1 - eased) * W * 0.85, 0, () => ctx.drawImage(getIn(), 0, 0))
      ctx.restore()
      break
    }
    case 'glitch': {
      drawBase()
      const buf = getIn()
      ctx.save()
      ctx.globalAlpha = 0.9
      const slices = 8
      for (let i = 0; i < slices; i++) {
        const h = H / slices
        const seed = Math.sin((i + 1) * (p * 12.9898 + 78.233)) * 43758.5453
        const rand = seed - Math.floor(seed)
        const dx = (rand - 0.5) * W * 0.18 * (1 - p)
        ctx.drawImage(buf, 0, i * h, W, h, dx, i * h, W, h)
      }
      ctx.globalAlpha = 0.35
      ctx.globalCompositeOperation = 'screen'
      ctx.drawImage(buf, -W * 0.012 * (1 - p), 0)
      ctx.globalCompositeOperation = 'multiply'
      ctx.drawImage(buf, W * 0.012 * (1 - p), 0)
      ctx.restore()
      break
    }
    case 'flash': {
      drawBase()
      ctx.save()
      ctx.globalAlpha = clamp((p - 0.1) / 0.45, 0, 1)
      ctx.drawImage(getIn(), 0, 0)
      ctx.restore()
      ctx.save()
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.9
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, W, H)
      ctx.restore()
      break
    }
    case 'spin': {
      drawBase()
      ctx.save()
      ctx.globalAlpha = eased
      ctx.translate(W / 2, H / 2)
      ctx.rotate((1 - eased) * 0.4)
      ctx.scale(0.7 + eased * 0.3, 0.7 + eased * 0.3)
      ctx.translate(-W / 2, -H / 2)
      ctx.drawImage(getIn(), 0, 0)
      ctx.restore()
      break
    }
    case 'squeeze': {
      drawBase()
      ctx.save()
      ctx.globalAlpha = eased
      ctx.translate(W / 2, H / 2)
      ctx.scale(Math.max(0.02, eased), 1)
      ctx.translate(-W / 2, -H / 2)
      ctx.drawImage(getIn(), 0, 0)
      ctx.restore()
      break
    }
    case 'mosaic': {
      drawBase()
      const buf = getIn()
      const block = Math.max(3, Math.round((1 - eased) * 90 + 2))
      const small = makeCanvas(Math.max(2, Math.round(W / block)), Math.max(2, Math.round(H / block)))
      const sctx = small.getContext('2d')!
      sctx.drawImage(buf, 0, 0, small.width, small.height)
      ctx.save()
      ctx.imageSmoothingEnabled = false
      ctx.globalAlpha = eased
      ctx.drawImage(small, 0, 0, W, H)
      ctx.restore()
      break
    }
    case 'liquid': {
      drawBase()
      const buf = getIn()
      const slices = 20
      ctx.save()
      ctx.globalAlpha = eased
      for (let i = 0; i < slices; i++) {
        const y = (i / slices) * H
        const offset = Math.sin(i * 0.7 + p * Math.PI * 4) * W * 0.025 * (1 - p)
        ctx.drawImage(buf, 0, (i / slices) * buf.height, buf.width, buf.height / slices, offset, y, W, H / slices + 1)
      }
      ctx.restore()
      break
    }
    case 'softEdge': {
      drawBase()
      const masked = getIn()
      const mctx = masked.getContext('2d')!
      mctx.save()
      mctx.setTransform(1, 0, 0, 1, 0, 0)
      mctx.globalCompositeOperation = 'destination-in'
      const g = mctx.createLinearGradient(W * (eased * 1.4 - 0.4), 0, W * (eased * 1.4 + 0.15), 0)
      g.addColorStop(0, 'rgba(0,0,0,1)')
      g.addColorStop(1, 'rgba(0,0,0,0)')
      mctx.fillStyle = g
      mctx.fillRect(0, 0, W, H)
      mctx.restore()
      ctx.drawImage(masked, 0, 0)
      break
    }
    case 'colorFade': {
      drawBase()
      ctx.save()
      ctx.globalAlpha = eased
      ctx.drawImage(getIn(), 0, 0)
      ctx.restore()
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      ctx.globalAlpha = (1 - eased) * 0.55
      ctx.fillStyle = '#3b6b5a'
      ctx.fillRect(0, 0, W, H)
      ctx.restore()
      break
    }
    case 'wipeUp': {
      drawBase()
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, H * (1 - eased), W, H * eased + 1)
      ctx.clip()
      ctx.drawImage(getIn(), 0, 0)
      ctx.restore()
      break
    }
    case 'wipeDown': {
      drawBase()
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, W, H * eased + 1)
      ctx.clip()
      ctx.drawImage(getIn(), 0, 0)
      ctx.restore()
      break
    }
    case 'diagonalWipe': {
      drawBase()
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(W * eased * 2, 0)
      ctx.lineTo(0, H * eased * 2)
      ctx.closePath()
      ctx.clip()
      ctx.drawImage(getIn(), 0, 0)
      ctx.restore()
      break
    }
    case 'blinds': {
      drawBase()
      const buf = getIn()
      const bands = 10
      const band = H / bands
      for (let i = 0; i < bands; i++) {
        const local = Math.max(0, Math.min(1, eased * 1.15 - (i / bands) * 0.35))
        if (local <= 0) continue
        ctx.drawImage(buf, 0, i * band, W, band, 0, i * band, W, band * local)
      }
      break
    }
    case 'strips': {
      drawBase()
      const buf = getIn()
      const bands = 12
      const band = W / bands
      for (let i = 0; i < bands; i++) {
        const local = Math.max(0, Math.min(1, eased * 1.2 - (i / bands) * 0.4))
        if (local <= 0) continue
        ctx.drawImage(buf, i * band, 0, band, H, i * band, 0, band * local, H)
      }
      break
    }
    case 'bars': {
      drawBase()
      const buf = getIn()
      const bars = 14
      const bw = W / bars
      for (let i = 0; i < bars; i++) {
        const local = Math.max(0, Math.min(1, eased * 1.4 - (i % 7) * 0.1))
        if (local <= 0) continue
        ctx.drawImage(buf, i * bw, 0, bw, H, i * bw, H * (1 - local), bw, H * local)
      }
      break
    }
    case 'checker': {
      drawBase()
      const buf = getIn()
      const cols = 8
      const rows = 6
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const order = ((r * 3 + c * 5) % 9) / 9
          if (eased * 1.2 < order) continue
          const x = (c * W) / cols
          const y = (r * H) / rows
          ctx.drawImage(buf, x, y, W / cols, H / rows, x, y, W / cols + 1, H / rows + 1)
        }
      }
      break
    }
    case 'zoomBlur': {
      ctx.save()
      ctx.translate(W / 2, H / 2)
      ctx.scale(1 + eased * 0.08, 1 + eased * 0.08)
      ctx.translate(-W / 2, -H / 2)
      drawBase()
      ctx.restore()
      const buf = getIn()
      ctx.save()
      ctx.globalAlpha = eased
      ctx.filter = `blur(${((1 - eased) * 16).toFixed(2)}px)`
      ctx.translate(W / 2, H / 2)
      ctx.scale(1.25 - eased * 0.25, 1.25 - eased * 0.25)
      ctx.translate(-W / 2, -H / 2)
      ctx.drawImage(buf, 0, 0)
      ctx.restore()
      break
    }
    case 'swirl': {
      drawBase()
      const buf = getIn()
      ctx.save()
      ctx.globalAlpha = eased
      ctx.translate(W / 2, H / 2)
      ctx.rotate((1 - eased) * 0.7)
      ctx.scale(0.65 + eased * 0.35, 0.65 + eased * 0.35)
      ctx.translate(-W / 2, -H / 2)
      ctx.drawImage(buf, 0, 0)
      ctx.restore()
      break
    }
    case 'fold': {
      drawBase()
      const buf = getIn()
      ctx.save()
      ctx.translate(W / 2, H / 2)
      ctx.scale(Math.max(0.02, eased), 1)
      ctx.translate(-W / 2, -H / 2)
      ctx.drawImage(buf, 0, 0)
      ctx.restore()
      const shade = ctx.createLinearGradient(W / 2, 0, W / 2 + W * 0.06, 0)
      shade.addColorStop(0, 'rgba(0,0,0,0.55)')
      shade.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.save()
      ctx.globalAlpha = 1 - eased
      ctx.fillStyle = shade
      ctx.fillRect(W / 2, 0, W * 0.06, H)
      ctx.restore()
      break
    }
    case 'pageTurn': {
      drawBase()
      const buf = getIn()
      const edge = W * (1 - eased)
      ctx.save()
      ctx.beginPath()
      ctx.rect(edge, 0, W - edge, H)
      ctx.clip()
      ctx.drawImage(buf, 0, 0)
      ctx.restore()
      const shade = ctx.createLinearGradient(edge, 0, edge + W * 0.09, 0)
      shade.addColorStop(0, 'rgba(0,0,0,0.62)')
      shade.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.save()
      ctx.fillStyle = shade
      ctx.fillRect(edge, 0, W * 0.09, H)
      ctx.restore()
      break
    }
    case 'ripple': {
      drawBase()
      const buf = getIn()
      const slices = 24
      ctx.save()
      ctx.globalAlpha = Math.min(1, eased * 1.5)
      for (let i = 0; i < slices; i++) {
        const y = (i / slices) * H
        const offset = Math.sin(i * 0.8 + p * Math.PI * 5) * W * 0.035 * (1 - eased)
        ctx.drawImage(buf, 0, (i / slices) * buf.height, buf.width, buf.height / slices, offset, y, W, H / slices + 1)
      }
      ctx.restore()
      break
    }
    case 'chroma': {
      drawBase()
      const buf = getIn()
      ctx.save()
      ctx.globalAlpha = eased
      ctx.drawImage(buf, 0, 0)
      ctx.globalCompositeOperation = 'screen'
      ctx.globalAlpha = 0.4 * (1 - eased)
      ctx.filter = 'hue-rotate(100deg)'
      ctx.drawImage(buf, -W * 0.018 * (1 - eased), 0)
      ctx.filter = 'hue-rotate(-100deg)'
      ctx.drawImage(buf, W * 0.018 * (1 - eased), 0)
      ctx.restore()
      break
    }
    case 'drop': {
      drawBase()
      const buf = getIn()
      ctx.drawImage(buf, 0, -H * (1 - eased))
      const shadeY = Math.max(0, H * eased - H * 0.02)
      const shade = ctx.createLinearGradient(0, shadeY - H * 0.08, 0, shadeY)
      shade.addColorStop(0, 'rgba(0,0,0,0)')
      shade.addColorStop(1, 'rgba(0,0,0,0.4)')
      ctx.save()
      ctx.globalAlpha = 1 - eased
      ctx.fillStyle = shade
      ctx.fillRect(0, shadeY - H * 0.08, W, H * 0.08)
      ctx.restore()
      break
    }
    case 'bounce': {
      drawBase()
      const buf = getIn()
      const over = 1 + Math.sin(Math.min(1, p) * Math.PI) * 0.16
      ctx.save()
      ctx.globalAlpha = Math.min(1, p * 2.4)
      ctx.translate(W / 2, H / 2)
      ctx.scale(eased * over, eased * over)
      ctx.translate(-W / 2, -H / 2)
      ctx.drawImage(buf, 0, 0)
      ctx.restore()
      break
    }
    case 'irisClose': {
      if (p < 0.5) drawBase()
      else ctx.drawImage(getIn(), 0, 0)
      const radius = Math.hypot(W, H) * 0.62 * (1 - Math.abs(p * 2 - 1))
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, W, H)
      ctx.arc(W / 2, H / 2, Math.max(0.01, radius), 0, Math.PI * 2, true)
      ctx.clip('evenodd')
      ctx.fillStyle = '#000000'
      ctx.fillRect(0, 0, W, H)
      ctx.restore()
      break
    }
    case 'radialWipe': {
      drawBase()
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(W / 2, H / 2)
      ctx.arc(W / 2, H / 2, Math.hypot(W, H), -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * eased)
      ctx.closePath()
      ctx.clip()
      ctx.drawImage(getIn(), 0, 0)
      ctx.restore()
      break
    }
    case 'lumaWipe': {
      drawBase()
      const buf = getIn()
      ctx.save()
      ctx.globalAlpha = eased
      ctx.drawImage(buf, 0, 0)
      ctx.restore()
      const edge = W * eased
      const glow = ctx.createLinearGradient(edge - W * 0.14, 0, edge + W * 0.02, 0)
      glow.addColorStop(0, 'rgba(255,255,255,0)')
      glow.addColorStop(0.7, 'rgba(255,255,255,0.22)')
      glow.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      ctx.fillStyle = glow
      ctx.fillRect(Math.max(0, edge - W * 0.14), 0, W * 0.16, H)
      ctx.restore()
      break
    }
    case 'lightLeak': {
      drawBase()
      ctx.save()
      ctx.globalAlpha = eased
      ctx.drawImage(getIn(), 0, 0)
      ctx.restore()
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      const lx = W * (0.2 + eased * 0.8)
      const leak = ctx.createRadialGradient(lx, H * 0.5, 0, lx, H * 0.5, W * 0.55)
      leak.addColorStop(0, `rgba(255,170,80,${0.45 * Math.sin(p * Math.PI)})`)
      leak.addColorStop(0.5, `rgba(255,80,60,${0.22 * Math.sin(p * Math.PI)})`)
      leak.addColorStop(1, 'rgba(255,80,60,0)')
      ctx.fillStyle = leak
      ctx.fillRect(0, 0, W, H)
      ctx.restore()
      break
    }
    case 'tvOff':
    case 'tvOn': {
      ctx.fillStyle = '#000000'
      ctx.fillRect(0, 0, W, H)
      if (p < 0.5) {
        const squeeze = Math.max(0.004, 1 - p * 2)
        ctx.save()
        ctx.translate(W / 2, H / 2)
        ctx.scale(1 - p * 0.5, squeeze)
        ctx.translate(-W / 2, -H / 2)
        drawBase()
        ctx.restore()
      } else {
        const open = Math.max(0.004, (p - 0.5) * 2)
        ctx.save()
        ctx.translate(W / 2, H / 2)
        ctx.scale(0.5 + open * 0.5, open)
        ctx.translate(-W / 2, -H / 2)
        ctx.drawImage(getIn(), 0, 0)
        ctx.restore()
      }
      const line = Math.max(1, H * 0.006) * Math.sin(p * Math.PI)
      if (line > 0.5) {
        ctx.save()
        ctx.globalCompositeOperation = 'screen'
        ctx.fillStyle = type === 'tvOff' ? 'rgba(210,240,255,0.85)' : 'rgba(255,255,255,0.9)'
        ctx.fillRect(W * 0.5 - (W * 0.5) * Math.sin(p * Math.PI), H / 2 - line / 2, W * Math.sin(p * Math.PI), line)
        ctx.restore()
      }
      break
    }
    case 'stamp': {
      drawBase()
      const buf = getIn()
      ctx.save()
      ctx.globalAlpha = Math.min(1, p * 3)
      const scaleIn = 1.55 - eased * 0.55
      ctx.translate(W / 2, H / 2)
      ctx.scale(scaleIn, scaleIn)
      ctx.translate(-W / 2, -H / 2)
      ctx.shadowColor = 'rgba(0,0,0,0.55)'
      ctx.shadowBlur = 34 * (1 - eased)
      ctx.drawImage(buf, 0, 0)
      ctx.restore()
      break
    }
    case 'rotateWipe': {
      drawBase()
      ctx.save()
      ctx.translate(W / 2, H / 2)
      ctx.rotate((1 - eased) * -0.45)
      ctx.beginPath()
      ctx.rect(-W * eased * 0.75, -H * 0.75, W * eased * 1.5, H * 1.5)
      ctx.clip()
      ctx.drawImage(getIn(), -W / 2, -H / 2)
      ctx.restore()
      break
    }
    case 'splitSlide': {
      const buf = getIn()
      const half = W / 2
      drawBase()
      ctx.drawImage(buf, 0, 0, half, H, -half * eased, 0, half, H)
      ctx.drawImage(buf, half, 0, half, H, half + half * eased, 0, half, H)
      break
    }
    default: {
      ctx.drawImage(getIn(), 0, 0)
    }
  }
}

/* ------------------------------------------------------------------ frame */

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  project: Project,
  time: number,
  assets: Record<string, Asset>,
  getMedia: MediaGetter,
  W: number,
  H: number,
) {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  ctx.filter = 'none'

  if (project.bg.kind === 'color' || project.clips.length === 0) {
    ctx.fillStyle = project.bg.color
    ctx.fillRect(0, 0, W, H)
  } else {
    // blurred frame from the lowest visible picture
    const visible = activeClipsAt(project, time).filter(
      (x) => x.incoming && x.clip.kind === 'media' && x.clip.assetId,
    )
    const bottom = visible[visible.length - 1]
    ctx.fillStyle = project.bg.color
    ctx.fillRect(0, 0, W, H)
    if (bottom) {
      const asset = bottom.clip.assetId ? assets[bottom.clip.assetId] : null
      const src = bottom.clip.assetId ? getMedia(bottom.clip.assetId) : null
      if (asset && src) {
        ctx.save()
        ctx.filter = 'blur(34px) brightness(0.55) saturate(1.1)'
        const s = Math.max(W / asset.width, H / asset.height) * 1.14
        ctx.drawImage(src, (W - asset.width * s) / 2, (H - asset.height * s) / 2, asset.width * s, asset.height * s)
        ctx.restore()
        ctx.fillStyle = 'rgba(0,0,0,0.2)'
        ctx.fillRect(0, 0, W, H)
      }
    }
  }

  const entries = activeClipsAt(project, time)
  const tracks = [...project.tracks].reverse()
  for (const track of tracks) {
    if (track.kind === 'audio' || track.hidden) continue
    const onTrack = entries.filter((e) => e.clip.trackId === track.id)
    if (!onTrack.length) continue
    const incoming = onTrack.filter((e) => e.incoming)
    const outgoing = onTrack.find((e) => !e.incoming)
    for (const entry of incoming) {
      const clip = entry.clip
      const prev = outgoing?.clip ?? previousClip(project, clip)
      const p = transitionProgress(clip, time)
      if (prev && clip.transition.type !== 'none' && p < 1) {
        drawTransition(
          ctx,
          clip.transition.type,
          p,
          W,
          H,
          clip,
          time,
          assets,
          getMedia,
          () => paintClip(ctx, prev, time, assets, getMedia, W, H),
        )
      } else {
        paintClip(ctx, clip, time, assets, getMedia, W, H)
      }
    }
    if (outgoing && !incoming.length) {
      paintClip(ctx, outgoing.clip, time, assets, getMedia, W, H)
    }
  }
}
