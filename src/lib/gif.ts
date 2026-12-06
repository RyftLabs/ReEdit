/* GIF encoding and decoding, entirely local.
   - Encoder: median-cut palette + optional Floyd–Steinberg dithering + LZW.
   - Decoder: uses the browser's ImageDecoder (WebCodecs image decoding).
   No worker, no dependency, no upload. */

export type GifFrameInput = {
  /** RGBA pixels, width*height*4. */
  data: Uint8ClampedArray
  /** Frame delay in milliseconds. */
  delay: number
}

type Box = { colors: number[]; rMin: number; rMax: number; gMin: number; gMax: number; bMin: number; bMax: number }

const rgbOf = (packed: number) => [(packed >> 16) & 255, (packed >> 8) & 255, packed & 255] as const

function medianCut(samples: number[], count: number): Uint8Array {
  if (samples.length === 0) return new Uint8Array([0, 0, 0])
  const makeBox = (colors: number[]): Box => {
    let rMin = 255,
      rMax = 0,
      gMin = 255,
      gMax = 0,
      bMin = 255,
      bMax = 0
    for (const c of colors) {
      const [r, g, b] = rgbOf(c)
      if (r < rMin) rMin = r
      if (r > rMax) rMax = r
      if (g < gMin) gMin = g
      if (g > gMax) gMax = g
      if (b < bMin) bMin = b
      if (b > bMax) bMax = b
    }
    return { colors, rMin, rMax, gMin, gMax, bMin, bMax }
  }

  let boxes: Box[] = [makeBox(samples)]
  while (boxes.length < count) {
    let bestIdx = -1
    let bestRange = -1
    boxes.forEach((box, i) => {
      if (box.colors.length < 2) return
      const range = Math.max(box.rMax - box.rMin, box.gMax - box.gMin, box.bMax - box.bMin)
      // prefer splitting boxes with many pixels too
      const score = range * Math.log2(box.colors.length + 1)
      if (score > bestRange) {
        bestRange = score
        bestIdx = i
      }
    })
    if (bestIdx < 0) break
    const box = boxes[bestIdx]
    const rr = box.rMax - box.rMin
    const gr = box.gMax - box.gMin
    const br = box.bMax - box.bMin
    const channel = rr >= gr && rr >= br ? 0 : gr >= br ? 1 : 2
    const sorted = box.colors
      .slice()
      .sort((a, b) => rgbOf(a)[channel] - rgbOf(b)[channel])
    const mid = Math.floor(sorted.length / 2)
    boxes.splice(bestIdx, 1, makeBox(sorted.slice(0, mid)), makeBox(sorted.slice(mid)))
  }

  const palette = new Uint8Array(boxes.length * 3)
  boxes.forEach((box, i) => {
    let r = 0,
      g = 0,
      b = 0
    for (const c of box.colors) {
      const cc = rgbOf(c)
      r += cc[0]
      g += cc[1]
      b += cc[2]
    }
    const n = Math.max(1, box.colors.length)
    palette[i * 3] = Math.round(r / n)
    palette[i * 3 + 1] = Math.round(g / n)
    palette[i * 3 + 2] = Math.round(b / n)
  })
  return palette
}

/** 32×32×32 nearest-colour cache — fast enough for megapixel frames. */
function buildLut(palette: Uint8Array): Uint8Array {
  const size = palette.length / 3
  const lut = new Uint8Array(32768)
  for (let r = 0; r < 32; r++) {
    for (let g = 0; g < 32; g++) {
      for (let b = 0; b < 32; b++) {
        const tr = r * 8 + 4
        const tg = g * 8 + 4
        const tb = b * 8 + 4
        let best = 0
        let bestD = Infinity
        for (let i = 0; i < size; i++) {
          const dr = tr - palette[i * 3]
          const dg = tg - palette[i * 3 + 1]
          const db = tb - palette[i * 3 + 2]
          // weighted to approximate perception
          const d = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11
          if (d < bestD) {
            bestD = d
            best = i
          }
        }
        lut[(r << 10) | (g << 5) | b] = best
      }
    }
  }
  return lut
}

class ByteWriter {
  private buf = new Uint8Array(1 << 16)
  private len = 0
  byte(v: number) {
    if (this.len >= this.buf.length) {
      const next = new Uint8Array(this.buf.length * 2)
      next.set(this.buf)
      this.buf = next
    }
    this.buf[this.len++] = v & 255
  }
  bytes(arr: Uint8Array | number[]) {
    for (let i = 0; i < arr.length; i++) this.byte(arr[i])
  }
  short(v: number) {
    this.byte(v & 255)
    this.byte((v >> 8) & 255)
  }
  string(s: string) {
    for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i))
  }
  finish(): Uint8Array {
    return this.buf.slice(0, this.len)
  }
}

function lzwEncode(indices: Uint8Array, minCodeSize: number): Uint8Array {
  const clearCode = 1 << minCodeSize
  const eoi = clearCode + 1
  let codeSize = minCodeSize + 1
  let nextCode = eoi + 1
  let dict = new Map<number, number>()
  const out = new ByteWriter()
  let bitBuf = 0
  let bitCount = 0

  const emit = (code: number) => {
    bitBuf |= code << bitCount
    bitCount += codeSize
    while (bitCount >= 8) {
      out.byte(bitBuf & 255)
      bitBuf >>= 8
      bitCount -= 8
    }
  }

  emit(clearCode)
  let prefix = indices[0]
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i]
    const key = (prefix << 8) | k
    const found = dict.get(key)
    if (found !== undefined) {
      prefix = found
    } else {
      emit(prefix)
      if (nextCode < 4096) {
        dict.set(key, nextCode)
        nextCode++
        if (nextCode === 1 << codeSize && codeSize < 12) codeSize++
      } else {
        emit(clearCode)
        dict = new Map()
        codeSize = minCodeSize + 1
        nextCode = eoi + 1
      }
      prefix = k
    }
  }
  emit(prefix)
  emit(eoi)
  if (bitCount > 0) out.byte(bitBuf & 255)

  // sub-block packaging
  const raw = out.finish()
  const packed = new ByteWriter()
  for (let i = 0; i < raw.length; i += 255) {
    const chunk = raw.subarray(i, Math.min(i + 255, raw.length))
    packed.byte(chunk.length)
    packed.bytes(chunk)
  }
  packed.byte(0)
  return packed.finish()
}

export type GifOptions = {
  width: number
  height: number
  frames: GifFrameInput[]
  loop?: boolean
  dither?: boolean
  maxColors?: number
  transparent?: boolean
}

export function encodeGif({ width, height, frames, loop = true, dither = false, maxColors = 256 }: GifOptions): Blob {
  if (!frames.length) throw new Error('There are no frames to encode.')
  const w = Math.max(1, Math.round(width))
  const h = Math.max(1, Math.round(height))
  const hasAlpha = frames.some((f) => {
    for (let i = 3; i < f.data.length; i += 4 * 13) if (f.data[i] < 120) return true
    return false
  })
  const reserved = hasAlpha ? 1 : 0
  const colorCount = Math.max(2, Math.min(256 - reserved, maxColors))

  // Sample pixels across every frame for a stable global palette.
  const sampleStride = Math.max(1, Math.floor((w * h * frames.length) / 24000))
  const samples: number[] = []
  for (const frame of frames) {
    const px = frame.data
    for (let p = 0, i = 0; i < w * h; i += sampleStride, p += 4 * sampleStride) {
      if (px[p + 3] < 120) continue
      // 5-bit bucket to keep the palette balanced
      samples.push(((px[p] & 248) << 16) | ((px[p + 1] & 248) << 8) | (px[p + 2] & 248))
    }
  }
  const palette = medianCut(samples.length ? samples : [0x101010], colorCount)
  const paletteSize = palette.length / 3
  const lut = buildLut(palette)
  const transparentIndex = hasAlpha ? Math.min(255, paletteSize) : -1

  // GIF color table must be a power of two.
  let tableBits = 1
  while (1 << tableBits < paletteSize + reserved) tableBits++
  const tableSize = 1 << tableBits
  const table = new Uint8Array(tableSize * 3)
  table.set(palette)
  if (hasAlpha) {
    table[transparentIndex * 3] = 0
    table[transparentIndex * 3 + 1] = 0
    table[transparentIndex * 3 + 2] = 0
  }

  const out = new ByteWriter()
  out.string('GIF89a')
  out.short(w)
  out.short(h)
  out.byte(0x80 | ((tableBits - 1) << 4) | (tableBits - 1))
  out.byte(hasAlpha ? transparentIndex : 0)
  out.byte(0)
  out.bytes(table)

  if (loop) {
    out.byte(0x21)
    out.byte(0xff)
    out.byte(0x0b)
    out.string('NETSCAPE2.0')
    out.byte(0x03)
    out.byte(0x01)
    out.short(0) // infinite
    out.byte(0)
  }

  for (const frame of frames) {
    const delay = Math.max(2, Math.round(frame.delay / 10))
    out.byte(0x21)
    out.byte(0xf9)
    out.byte(0x04)
    out.byte(0x08 | (hasAlpha ? 1 : 0)) // disposal: restore to background + transparency flag
    out.short(delay)
    out.byte(hasAlpha ? transparentIndex : 0)
    out.byte(0)

    out.byte(0x2c)
    out.short(0)
    out.short(0)
    out.short(w)
    out.short(h)
    out.byte(0)

    const indices = new Uint8Array(w * h)
    const px = frame.data
    if (dither) {
      const errR = new Float32Array(w + 2)
      const errG = new Float32Array(w + 2)
      const errB = new Float32Array(w + 2)
      let nextR = new Float32Array(w + 2)
      let nextG = new Float32Array(w + 2)
      let nextB = new Float32Array(w + 2)
      for (let y = 0; y < h; y++) {
        nextR.fill(0)
        nextG.fill(0)
        nextB.fill(0)
        for (let x = 0; x < w; x++) {
          const p = (y * w + x) * 4
          if (hasAlpha && px[p + 3] < 120) {
            indices[y * w + x] = transparentIndex
            continue
          }
          const r = Math.max(0, Math.min(255, px[p] + errR[x + 1]))
          const g = Math.max(0, Math.min(255, px[p + 1] + errG[x + 1]))
          const b = Math.max(0, Math.min(255, px[p + 2] + errB[x + 1]))
          const idx = lut[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)]
          indices[y * w + x] = idx
          const dr = r - palette[idx * 3]
          const dg = g - palette[idx * 3 + 1]
          const db = b - palette[idx * 3 + 2]
          const spread = (arr: Float32Array, delta: number, i: number) => {
            arr[i] += delta * 0.4375
            arr[i + 1] += delta * 0.1875
          }
          spread(nextR, dr, x)
          spread(nextG, dg, x)
          spread(nextB, db, x)
          errR[x + 2] += dr * 0.3125
          errG[x + 2] += dg * 0.3125
          errB[x + 2] += db * 0.3125
          errR[x + 1] += dr * 0.0625
          errG[x + 1] += dg * 0.0625
          errB[x + 1] += db * 0.0625
        }
        errR.set(nextR)
        errG.set(nextG)
        errB.set(nextB)
      }
    } else {
      for (let i = 0, p = 0; i < w * h; i++, p += 4) {
        if (hasAlpha && px[p + 3] < 120) {
          indices[i] = transparentIndex
          continue
        }
        indices[i] = lut[((px[p] >> 3) << 10) | ((px[p + 1] >> 3) << 5) | (px[p + 2] >> 3)]
      }
    }
    out.byte(8)
    out.bytes(lzwEncode(indices, 8))
  }

  out.byte(0x3b)
  return new Blob([out.finish() as unknown as BlobPart], { type: 'image/gif' })
}

/* --------------------------------- decoding -------------------------------- */

type DecodedImage = { displayWidth: number; displayHeight: number; close: () => void }
type DecoderLike = {
  tracks: { ready: Promise<void>; selectedTrack?: { frameCount: number } }
  decode: (opts: { frameIndex: number }) => Promise<{ image: DecodedImage }>
  close: () => void
}
type DecoderCtor = new (init: { data: ArrayBuffer | Uint8Array; type: string }) => DecoderLike

export async function decodeAnimatedImage(
  file: Blob,
  onFrame?: (canvas: HTMLCanvasElement, index: number, total: number) => void,
): Promise<{ frames: { canvas: HTMLCanvasElement; delay: number }[]; width: number; height: number }> {
  const Ctor = (window as unknown as { ImageDecoder?: DecoderCtor }).ImageDecoder
  if (!Ctor) {
    throw new Error(
      'This browser cannot decode animated GIF frames. Chrome, Edge or Opera support this tool — everything still runs locally.',
    )
  }
  const buffer = await file.arrayBuffer()
  const decoder = new Ctor({ data: buffer, type: file.type || 'image/gif' })
  await decoder.tracks.ready
  const total = decoder.tracks.selectedTrack?.frameCount ?? 1
  const frames: { canvas: HTMLCanvasElement; delay: number }[] = []
  let width = 0
  let height = 0

  for (let i = 0; i < total; i++) {
    const { image } = await decoder.decode({ frameIndex: i })
    width = image.displayWidth || width
    height = image.displayHeight || height
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas is unavailable.')
    ctx.drawImage(image as unknown as CanvasImageSource, 0, 0)
    const delay = Math.max(20, Math.round((image as unknown as { duration?: number }).duration ?? 100) / 1000)
    image.close()
    frames.push({ canvas, delay })
    onFrame?.(canvas, i, total)
  }
  decoder.close()
  return { frames, width, height }
}

/** Draw a still (or first frame) of any image, including animated formats. */
export async function firstFrameCanvas(blob: Blob, maxDim = 2400): Promise<HTMLCanvasElement> {
  const Ctor = (window as unknown as { ImageDecoder?: DecoderCtor }).ImageDecoder
  if (Ctor && /gif|webp|apng/i.test(blob.type)) {
    try {
      const decoder = new Ctor({ data: await blob.arrayBuffer(), type: blob.type })
      await decoder.tracks.ready
      const { image } = await decoder.decode({ frameIndex: 0 })
      const scale = Math.min(1, maxDim / Math.max(image.displayWidth, image.displayHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.displayWidth * scale))
      canvas.height = Math.max(1, Math.round(image.displayHeight * scale))
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(image as unknown as CanvasImageSource, 0, 0, canvas.width, canvas.height)
      image.close()
      decoder.close()
      return canvas
    } catch {
      /* fall through to <img> decoding */
    }
  }
  const url = URL.createObjectURL(blob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('That image could not be decoded.'))
      el.src = url
    })
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas
  } finally {
    URL.revokeObjectURL(url)
  }
}
