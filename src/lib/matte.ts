/* Local background removal — no model download, no server.
   A background colour model is learned from the frame border, a foreground
   model from the inner region, then labels are refined with an MRF-style
   smoothing pass, border-connected flood fill and connected-component cleanup.
   Chroma mode adds a classic key + spill suppression. Brushes let you fix
   anything the automatic pass misses. */

export type MatteMode = 'auto' | 'chroma'

export type MatteParams = {
  mode: MatteMode
  tolerance: number // 0..100
  feather: number // 0..100 → px
  edge: number // -50..50 → grow / shrink
  keyColor: string
  decontaminate: boolean
}

export type MatteResult = {
  width: number
  height: number
  alpha: Uint8ClampedArray
  /** milliseconds spent computing */
  ms: number
}

export type BrushStroke = { x: number; y: number; radius: number; mode: 'keep' | 'remove' }

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v)
const hexRgb = (hex: string) => {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const
}

type Cluster = { r: number; g: number; b: number }

function kmeans(samples: Float32Array, k: number, iterations = 8): Cluster[] {
  const n = samples.length / 3
  if (!n) return [{ r: 0, g: 0, b: 0 }]
  const centers: Cluster[] = []
  for (let i = 0; i < k; i++) {
    const idx = Math.floor((i + 0.5) * (n / k)) * 3
    centers.push({ r: samples[idx], g: samples[idx + 1], b: samples[idx + 2] })
  }
  const counts = new Int32Array(k)
  for (let it = 0; it < iterations; it++) {
    const sums = new Float64Array(k * 3)
    counts.fill(0)
    for (let i = 0; i < n; i++) {
      const r = samples[i * 3]
      const g = samples[i * 3 + 1]
      const b = samples[i * 3 + 2]
      let best = 0
      let bestD = Infinity
      for (let c = 0; c < centers.length; c++) {
        const dr = r - centers[c].r
        const dg = g - centers[c].g
        const db = b - centers[c].b
        const d = dr * dr * 0.3 + dg * dg * 0.5 + db * db * 0.2
        if (d < bestD) {
          bestD = d
          best = c
        }
      }
      sums[best * 3] += r
      sums[best * 3 + 1] += g
      sums[best * 3 + 2] += b
      counts[best]++
    }
    for (let c = 0; c < centers.length; c++) {
      if (!counts[c]) continue
      centers[c] = {
        r: sums[c * 3] / counts[c],
        g: sums[c * 3 + 1] / counts[c],
        b: sums[c * 3 + 2] / counts[c],
      }
    }
  }
  return centers
}

function boxBlurAlpha(alpha: Uint8ClampedArray, w: number, h: number, radius: number) {
  if (radius <= 0) return alpha
  const tmp = new Float32Array(w * h)
  const out = new Uint8ClampedArray(w * h)
  const r = Math.round(radius)
  const win = r * 2 + 1
  for (let y = 0; y < h; y++) {
    let sum = 0
    for (let x = -r; x <= r; x++) sum += alpha[y * w + Math.min(w - 1, Math.max(0, x))]
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = sum / win
      sum += alpha[y * w + Math.min(w - 1, x + r + 1)] - alpha[y * w + Math.max(0, x - r)]
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0
    for (let y = -r; y <= r; y++) sum += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / win
      sum += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]
    }
  }
  return out
}

export function computeMatte(source: ImageData, params: MatteParams): MatteResult {
  const t0 = performance.now()
  const { width: w, height: h, data } = source
  const n = w * h
  const rArr = new Uint8Array(n)
  const gArr = new Uint8Array(n)
  const bArr = new Uint8Array(n)
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    rArr[i] = data[p]
    gArr[i] = data[p + 1]
    bArr[i] = data[p + 2]
  }

  const alpha = new Uint8ClampedArray(n)
  const tol = Math.max(0, Math.min(100, params.tolerance)) / 100

  if (params.mode === 'chroma') {
    const [kr, kg, kb] = hexRgb(params.keyColor)
    const sigma = 18 + tol * 150
    const keepSpill = params.decontaminate
    for (let i = 0; i < n; i++) {
      const r = rArr[i]
      const g = gArr[i]
      const b = bArr[i]
      const dr = r - kr
      const dg = g - kg
      const db = b - kb
      const dist = Math.sqrt(dr * dr + dg * dg + db * db)
      let a = Math.max(0, Math.min(1, (dist - sigma * 0.45) / (sigma * 0.55)))
      // soft chroma comparison catches shaded parts of a coloured screen
      const y = 0.299 * r + 0.587 * g + 0.114 * b
      const ky = 0.299 * kr + 0.587 * kg + 0.114 * kb
      const chromaDist = Math.hypot(r - kr - (y - ky) * 0.7, b - kb - (y - ky) * 0.7)
      a = Math.min(a, Math.max(0, Math.min(1, (chromaDist - sigma * 0.3) / (sigma * 0.6))))
      alpha[i] = Math.round(a * 255)
      if (keepSpill && a > 0.02 && a < 0.98) {
        const p = i * 4
        // pull the key hue out of semi-transparent edge pixels
        const spill = Math.min(data[p + 1], data[p] * 0.9 + data[p + 2] * 0.9)
        if (kg > kr && kg > kb) data[p + 1] = Math.max(data[p], data[p + 2], spill)
      }
    }
    const featherPx = (params.feather / 100) * Math.min(24, Math.max(2, w * 0.01))
    if (featherPx > 0.4) {
      const blurred = boxBlurAlpha(alpha, w, h, featherPx)
      for (let i = 0; i < n; i++) {
        alpha[i] = clamp255(((blurred[i] / 255 - 0.45) / 0.35) * 255)
      }
    }
    return { width: w, height: h, alpha, ms: performance.now() - t0 }
  }

  // ---- learn the background from the border ----
  const border = Math.max(2, Math.min(16, Math.round(Math.min(w, h) * 0.025)))
  const borderSamples: number[] = []
  const step = Math.max(1, Math.floor(Math.min(w, h) / 220))
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      if (x < border || x >= w - border || y < border || y >= h - border) {
        const i = y * w + x
        borderSamples.push(rArr[i], gArr[i], bArr[i])
      }
    }
  }
  const bgClusters = kmeans(new Float32Array(borderSamples), 5)

  // ---- foreground samples from the middle, excluding background-like pixels ----
  const innerX0 = Math.floor(w * 0.22)
  const innerX1 = Math.ceil(w * 0.78)
  const innerY0 = Math.floor(h * 0.18)
  const innerY1 = Math.ceil(h * 0.82)
  const bgDist = (r: number, g: number, b: number) => {
    let best = Infinity
    for (const c of bgClusters) {
      const dr = r - c.r
      const dg = g - c.g
      const db = b - c.b
      const d = Math.sqrt(dr * dr * 0.3 + dg * dg * 0.5 + db * db * 0.2)
      if (d < best) best = d
    }
    return best
  }
  const fgSamples: number[] = []
  const innerStep = Math.max(2, Math.floor(Math.min(w, h) / 160))
  for (let y = innerY0; y < innerY1; y += innerStep) {
    for (let x = innerX0; x < innerX1; x += innerStep) {
      const i = y * w + x
      if (bgDist(rArr[i], gArr[i], bArr[i]) > 55) fgSamples.push(rArr[i], gArr[i], bArr[i])
    }
  }
  const fgClusters = kmeans(
    new Float32Array(fgSamples.length ? fgSamples : borderSamples),
    fgSamples.length > 60 ? 5 : 2,
  )
  const fgDist = (r: number, g: number, b: number) => {
    let best = Infinity
    for (const c of fgClusters) {
      const dr = r - c.r
      const dg = g - c.g
      const db = b - c.b
      const d = Math.sqrt(dr * dr * 0.3 + dg * dg * 0.5 + db * db * 0.2)
      if (d < best) best = d
    }
    return best
  }

  const sigma = 12 + tol * 90
  const labels = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const r = rArr[i]
    const g = gArr[i]
    const b = bArr[i]
    const db = bgDist(r, g, b)
    const df = fgDist(r, g, b)
    // background wins when the pixel is closer to the border model
    const bgScore = Math.exp(-(db * db) / (2 * sigma * sigma))
    const fgScore = Math.exp(-(df * df) / (2 * 62 * 62))
    labels[i] = fgScore * 0.92 > bgScore ? 1 : 0
  }

  // ---- smoothing (ICM on a 4-neighbour MRF, colour-aware) ----
  const smooth = new Uint8Array(labels)
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x
        const r = rArr[i]
        const g = gArr[i]
        const b = bArr[i]
        let fgVotes = 0
        let bgVotes = 0
        const neigh = [i - 1, i + 1, i - w, i + w]
        for (const j of neigh) {
          const dr = r - rArr[j]
          const dg = g - gArr[j]
          const db = b - bArr[j]
          const similar = Math.sqrt(dr * dr + dg * dg + db * db) < 70
          const weight = similar ? 2.4 : 0.55
          if (smooth[j]) fgVotes += weight
          else bgVotes += weight
        }
        if (fgVotes > bgVotes * 1.12) smooth[i] = 1
        else if (bgVotes > fgVotes * 1.12) smooth[i] = 0
      }
    }
  }

  // ---- flood fill background from the frame border ----
  const visited = new Uint8Array(n)
  const queue = new Int32Array(n)
  let qHead = 0
  let qTail = 0
  const pushBorder = (i: number) => {
    if (!visited[i] && !smooth[i]) {
      visited[i] = 1
      queue[qTail++] = i
    }
  }
  for (let x = 0; x < w; x++) {
    pushBorder(x)
    pushBorder((h - 1) * w + x)
  }
  for (let y = 0; y < h; y++) {
    pushBorder(y * w)
    pushBorder(y * w + w - 1)
  }
  while (qHead < qTail) {
    const i = queue[qHead++]
    const x = i % w
    const y = (i / w) | 0
    if (x > 0) pushBorder(i - 1)
    if (x < w - 1) pushBorder(i + 1)
    if (y > 0) pushBorder(i - w)
    if (y < h - 1) pushBorder(i + w)
  }
  for (let i = 0; i < n; i++) if (!smooth[i] && visited[i]) labels[i] = 0

  // ---- keep meaningful foreground regions ----
  const comp = new Int32Array(n).fill(-1)
  const sizes: number[] = []
  const keep: boolean[] = []
  const minArea = n * 0.0012
  for (let start = 0; start < n; start++) {
    if (!smooth[start] || comp[start] >= 0) continue
    const id = sizes.length
    let count = 0
    let touchesCenter = false
    qHead = 0
    qTail = 0
    queue[qTail++] = start
    comp[start] = id
    const cx0 = w * 0.2
    const cx1 = w * 0.8
    const cy0 = h * 0.15
    const cy1 = h * 0.85
    while (qHead < qTail) {
      const i = queue[qHead++]
      count++
      const x = i % w
      const y = (i / w) | 0
      if (x > cx0 && x < cx1 && y > cy0 && y < cy1) touchesCenter = true
      const neigh = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]
      for (const j of neigh) {
        if (j >= 0 && smooth[j] && comp[j] < 0) {
          comp[j] = id
          queue[qTail++] = j
        }
      }
    }
    sizes.push(count)
    keep.push(touchesCenter || count >= minArea)
  }
  for (let i = 0; i < n; i++) {
    if (smooth[i]) {
      const id = comp[i]
      if (id >= 0 && keep[id]) alpha[i] = 255
      else if (id >= 0) alpha[i] = 0
    }
  }
  // tiny isolated islands inside the subject (holes) get filled back in
  const filled = new Uint8ClampedArray(alpha)
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x
      if (filled[i] === 0) {
        const around =
          filled[i - 1] + filled[i + 1] + filled[i - w] + filled[i + w] + filled[i - w - 1] + filled[i + w + 1]
        if (around >= 255 * 5) filled[i] = 255
      }
    }
  }

  // ---- edge grow / shrink ----
  let mask: Uint8ClampedArray = filled
  const px = (params.tolerance / 100) * 6
  const edgePx = Math.round((params.edge / 50) * Math.min(24, px + 4))
  if (edgePx > 0) {
    const blurred = boxBlurAlpha(mask, w, h, edgePx)
    for (let i = 0; i < n; i++) mask[i] = blurred[i] > 70 ? 255 : 0
  } else if (edgePx < 0) {
    const blurred = boxBlurAlpha(mask, w, h, -edgePx)
    for (let i = 0; i < n; i++) mask[i] = blurred[i] > 185 ? 255 : 0
  }

  // ---- feather + contrast curve ----
  const featherPx = Math.max(0, (params.feather / 100) * Math.min(30, Math.max(2, w * 0.012)))
  const soft = featherPx > 0.4 ? boxBlurAlpha(mask, w, h, featherPx) : mask
  for (let i = 0; i < n; i++) {
    const v = soft[i] / 255
    const curved = v <= 0.35 ? 0 : v >= 0.62 ? 1 : (v - 0.35) / 0.27
    alpha[i] = clamp255(curved * 255)
  }

  // ---- decontaminate colour fringes ----
  if (params.decontaminate) {
    const rgb = new Uint8ClampedArray(data)
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x
        const a = alpha[i]
        if (a === 0 || a === 255) continue
        let r = 0
        let g = 0
        let b = 0
        let count = 0
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const j = (y + dy) * w + (x + dx)
            if (alpha[j] > 230) {
              r += rgb[j * 4]
              g += rgb[j * 4 + 1]
              b += rgb[j * 4 + 2]
              count++
            }
          }
        }
        if (count > 0) {
          const blend = 0.7
          data[i * 4] = data[i * 4] * (1 - blend) + (r / count) * blend
          data[i * 4 + 1] = data[i * 4 + 1] * (1 - blend) + (g / count) * blend
          data[i * 4 + 2] = data[i * 4 + 2] * (1 - blend) + (b / count) * blend
        }
      }
    }
  }

  return { width: w, height: h, alpha, ms: performance.now() - t0 }
}

/** Paint keep/remove strokes into an alpha mask. */
export function paintMask(
  alpha: Uint8ClampedArray,
  w: number,
  h: number,
  strokes: BrushStroke[],
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(alpha)
  for (const s of strokes) {
    const value = s.mode === 'keep' ? 255 : 0
    const soft = Math.max(1, s.radius * 0.28)
    const x0 = Math.max(0, Math.floor(s.x - s.radius))
    const x1 = Math.min(w - 1, Math.ceil(s.x + s.radius))
    const y0 = Math.max(0, Math.floor(s.y - s.radius))
    const y1 = Math.min(h - 1, Math.ceil(s.y + s.radius))
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - s.x, y - s.y)
        if (d > s.radius) continue
        const t = Math.min(1, Math.max(0, (s.radius - d) / soft))
        const i = y * w + x
        out[i] = Math.round(out[i] * (1 - t) + value * t)
      }
    }
  }
  return out
}

export function applyAlpha(source: ImageData, alpha: Uint8ClampedArray): ImageData {
  const out = new ImageData(
    new Uint8ClampedArray(source.data),
    source.width,
    source.height,
  )
  for (let i = 0, p = 3; i < alpha.length; i++, p += 4) {
    out.data[p] = Math.min(out.data[p], alpha[i])
  }
  return out
}

/** Composite subject pixels over a chosen backdrop. */
export function compositeOver(
  subject: ImageData,
  backdrop: HTMLCanvasElement | null,
  fill: string,
  fit: 'cover' | 'contain' = 'cover',
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = subject.width
  canvas.height = subject.height
  const ctx = canvas.getContext('2d')!
  if (backdrop) {
    const s = Math.max(canvas.width / backdrop.width, canvas.height / backdrop.height)
    if (fit === 'contain') {
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      const scale = Math.min(canvas.width / backdrop.width, canvas.height / backdrop.height)
      const w = backdrop.width * scale
      const h = backdrop.height * scale
      ctx.drawImage(backdrop, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
    } else {
      const w = backdrop.width * s
      const h = backdrop.height * s
      ctx.drawImage(backdrop, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
    }
  } else {
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  const tmp = document.createElement('canvas')
  tmp.width = subject.width
  tmp.height = subject.height
  tmp.getContext('2d')!.putImageData(subject, 0, 0)
  ctx.drawImage(tmp, 0, 0)
  return canvas
}
