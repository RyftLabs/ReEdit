/* Canvas rendering helpers shared by the tools. */

import { makeCanvas } from './utils'

export type ExportMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/avif'

export const mimeExt: Record<ExportMime, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/avif': 'avif',
}

export const mimeLabel: Record<ExportMime, string> = {
  'image/png': 'PNG · lossless + alpha',
  'image/jpeg': 'JPEG · smallest, no alpha',
  'image/webp': 'WebP · modern, small',
  'image/avif': 'AVIF · newest, tiny',
}

export function supportsMime(type: string): boolean {
  const c = document.createElement('canvas')
  c.width = 2
  c.height = 2
  return c.toDataURL(type).startsWith(`data:${type}`)
}

/** Draw with progressive halving for clean, alias-free downscales. */
export function drawHighQuality(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
  background?: string,
) {
  if (background) {
    ctx.save()
    ctx.fillStyle = background
    ctx.fillRect(0, 0, dw, dh)
    ctx.restore()
  }
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'

  if (sw > dw * 2 || sh > dh * 2) {
    let currentW = sw
    let currentH = sh
    let current: HTMLCanvasElement | CanvasImageSource = source
    while (currentW / 2 >= dw && currentH / 2 >= dh) {
      const nextW = Math.max(dw, Math.round(currentW / 2))
      const nextH = Math.max(dh, Math.round(currentH / 2))
      const step = makeCanvas(nextW, nextH)
      const sctx = step.getContext('2d')!
      sctx.imageSmoothingEnabled = true
      sctx.imageSmoothingQuality = 'high'
      if (background) {
        sctx.fillStyle = background
        sctx.fillRect(0, 0, nextW, nextH)
      }
      sctx.drawImage(current, 0, 0, currentW, currentH, 0, 0, nextW, nextH)
      current = step
      currentW = nextW
      currentH = nextH
    }
    ctx.drawImage(current, 0, 0, currentW, currentH, 0, 0, dw, dh)
  } else {
    ctx.drawImage(source, 0, 0, sw, sh, 0, 0, dw, dh)
  }
}

export function canvasFromSource(
  source: CanvasImageSource,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
  background?: string,
): HTMLCanvasElement {
  const c = makeCanvas(dw, dh)
  const ctx = c.getContext('2d')!
  drawHighQuality(ctx, source, sw, sh, dw, dh, background)
  return c
}

export function canvasFromImageData(data: ImageData): HTMLCanvasElement {
  const c = makeCanvas(data.width, data.height)
  c.getContext('2d')!.putImageData(data, 0, 0)
  return c
}

export function toBlob(canvas: HTMLCanvasElement, mime: ExportMime, quality?: number): Promise<Blob> {
  if (mime === 'image/png') {
    return new Promise((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('PNG encoding failed.'))),
        'image/png',
      ),
    )
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error(`${mimeExt[mime].toUpperCase()} encoding is not supported in this browser.`))),
      mime,
      quality,
    ),
  )
}

/** Render grain as a tiled noise canvas and blend it over the frame. */
export function addGrain(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number) {
  if (amount <= 0.001) return
  const tile = makeCanvas(160, 160)
  const tctx = tile.getContext('2d')!
  const img = tctx.createImageData(160, 160)
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 110 + Math.random() * 100
    img.data[i] = v
    img.data[i + 1] = v
    img.data[i + 2] = v
    img.data[i + 3] = 255
  }
  tctx.putImageData(img, 0, 0)
  const pattern = ctx.createPattern(tile, 'repeat')
  if (!pattern) return
  ctx.save()
  ctx.globalCompositeOperation = 'overlay'
  ctx.globalAlpha = Math.min(0.9, amount)
  ctx.fillStyle = pattern
  ctx.fillRect(0, 0, w, h)
  ctx.restore()
}

export function addVignette(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number) {
  if (amount <= 0.001) return
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.28, w / 2, h / 2, Math.max(w, h) * 0.75)
  g.addColorStop(0, 'rgba(0,0,0,0)')
  g.addColorStop(1, `rgba(0,0,0,${Math.min(0.92, amount)})`)
  ctx.save()
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  ctx.restore()
}

export function addWash(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  color: string,
  opacity: number,
  mode: GlobalCompositeOperation = 'soft-light',
) {
  if (opacity <= 0.001) return
  ctx.save()
  ctx.globalCompositeOperation = mode
  ctx.globalAlpha = opacity
  ctx.fillStyle = color
  ctx.fillRect(0, 0, w, h)
  ctx.restore()
}

/** Sharpen with a cheap unsharp mask (blurred overlay) — good for upscales. */
export function sharpen(ctx: CanvasRenderingContext2D, source: CanvasImageSource, w: number, h: number, amount = 0.35) {
  if (amount <= 0) return
  const blurred = makeCanvas(w, h)
  const bctx = blurred.getContext('2d')!
  bctx.filter = `blur(${Math.max(0.6, Math.min(w, h) / 900)}px)`
  bctx.drawImage(source, 0, 0, w, h)
  ctx.save()
  ctx.globalCompositeOperation = 'overlay'
  ctx.globalAlpha = Math.min(0.75, amount)
  ctx.drawImage(blurred, 0, 0)
  ctx.restore()
}
