/* ReEdit — the small pieces every tool and the editor share. */

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(n < 1024 ** 2 * 10 ? 2 : 1)} MB`
  return `${(n / 1024 ** 3).toFixed(2)} GB`
}

export function formatDuration(sec: number, withFrames?: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  const pad = (n: number) => String(n).padStart(2, '0')
  if (withFrames != null) {
    const f = Math.floor((sec % 1) * withFrames)
    return `${h > 0 ? pad(h) + ':' : ''}${pad(m)}:${pad(s)}:${pad(f)}`
  }
  return `${h > 0 ? pad(h) + ':' : ''}${pad(m)}:${pad(s)}`
}

export function formatShort(sec: number): string {
  if (!Number.isFinite(sec)) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

export const timecode = (sec: number, fps = 30) => formatDuration(Math.max(0, sec), fps)

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 20000)
}

export function downloadUrl(url: string, filename: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}

export function safeName(name: string, ext: string): string {
  const base = name.replace(/\.[^.]+$/, '').replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '')
  return `${base || 'reedit'}-${Date.now().toString(36).slice(-4)}.${ext}`
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  type = 'image/png',
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Export failed — the image may be too large.'))),
      type,
      quality,
    )
  })
}

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return c
}

export function ctx2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas 2D is unavailable in this browser.')
  return ctx
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('That image could not be decoded.'))
    img.src = src
  })
}

export async function imageFromFile(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  try {
    return await loadImage(url)
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 4000)
  }
}

export async function videoMeta(file: File): Promise<{
  duration: number
  width: number
  height: number
  url: string
}> {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.preload = 'metadata'
  video.muted = true
  video.src = url
  await new Promise<void>((resolve, reject) => {
    const done = () => resolve()
    video.onloadedmetadata = done
    video.onerror = () => reject(new Error('That video format could not be decoded by this browser.'))
    setTimeout(done, 6000)
  })
  const meta = { duration: video.duration || 0, width: video.videoWidth, height: video.videoHeight, url }
  video.removeAttribute('src')
  video.load()
  return meta
}

/** Seek a video element and resolve when a frame at `time` is actually ready. */
export function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve) => {
    const t = clamp(time, 0, Math.max(0, (video.duration || 0) - 0.001))
    if (Math.abs(video.currentTime - t) < 0.001 && video.readyState >= 2) return resolve()
    let settled = false
    const done = () => {
      if (settled) return
      settled = true
      video.removeEventListener('seeked', done)
      resolve()
    }
    video.addEventListener('seeked', done)
    try {
      video.currentTime = t
    } catch {
      done()
    }
    setTimeout(done, 2200)
  })
}

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function nextFrame(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => r()))
}

/** Fit `src` inside or cover `dst` — returns a rect centred in dst. */
export function fitRect(
  sw: number,
  sh: number,
  dw: number,
  dh: number,
  mode: 'contain' | 'cover' | 'stretch' = 'contain',
) {
  if (mode === 'stretch' || !sw || !sh) return { x: 0, y: 0, w: dw, h: dh }
  const scale = mode === 'cover' ? Math.max(dw / sw, dh / sh) : Math.min(dw / sw, dh / sh)
  const w = sw * scale
  const h = sh * scale
  return { x: (dw - w) / 2, y: (dh - h) / 2, w, h }
}

export function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '').trim()
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  const n = parseInt(h || '000000', 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function rgbToHex(r: number, g: number, b: number): string {
  const to = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')
  return `#${to(r)}${to(g)}${to(b)}`
}

export function relativeLuminance(r: number, g: number, b: number) {
  const f = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

export function isLight(hex: string) {
  const [r, g, b] = hexToRgb(hex)
  return relativeLuminance(r, g, b) > 0.55
}

/** Round a rect to whole pixels, avoiding seams when drawing scaled media. */
export function pixelRect(x: number, y: number, w: number, h: number) {
  const rx = Math.round(x)
  const ry = Math.round(y)
  return { x: rx, y: ry, w: Math.max(1, Math.round(w + x - rx)), h: Math.max(1, Math.round(h + y - ry)) }
}

export function compressNumber(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`
  return String(n)
}

/** Read a File as text with a sensible error. */
export function readText(file: File): Promise<string> {
  return file.text()
}

export function downloadJSON(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  downloadBlob(blob, filename)
}

export function readJSONFile<T>(file: File): Promise<T> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        resolve(JSON.parse(String(reader.result)) as T)
      } catch {
        reject(new Error('That file is not valid JSON.'))
      }
    }
    reader.onerror = () => reject(new Error('Could not read that file.'))
    reader.readAsText(file)
  })
}

export function pickFiles(accept: string, multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.onchange = () => resolve(Array.from(input.files ?? []))
    input.oncancel = () => resolve([])
    input.click()
  })
}
