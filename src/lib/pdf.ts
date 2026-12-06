/* A tiny PDF writer that embeds JPEG pages — no library, no upload.
   Enough for scans, portfolios, contact sheets and photo documents. */

export type PdfPageImage = { jpeg: Uint8Array; width: number; height: number }
export type PdfPageSize = 'a4' | 'letter' | 'fit'
export type PdfOptions = { pageSize: PdfPageSize; margin: number; landscape?: boolean }

const PAGE_SIZES: Record<'a4' | 'letter', { w: number; h: number }> = {
  a4: { w: 595.28, h: 841.89 },
  letter: { w: 612, h: 792 },
}

const encoder = new TextEncoder()

function bytesOf(text: string): Uint8Array {
  // PDF syntax is ASCII here; byte-wise keeps offsets exact.
  const out = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff
  return out
}

export function makeJpegPdf(pages: PdfPageImage[], options: PdfOptions): Blob {
  if (!pages.length) throw new Error('Add at least one image to build a PDF.')
  const chunks: Uint8Array[] = []
  let offset = 0
  const objectOffsets: number[] = []

  const push = (data: Uint8Array | string) => {
    const bytes = typeof data === 'string' ? bytesOf(data) : data
    chunks.push(bytes)
    offset += bytes.length
  }
  const startObject = (id: number) => {
    objectOffsets[id] = offset
    push(`${id} 0 obj\n`)
  }

  const totalObjects = 2 + pages.length * 3
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')

  // 1: catalog
  startObject(1)
  push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')

  // 2: pages
  startObject(2)
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')
  push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>\nendobj\n`)

  pages.forEach((page, index) => {
    const pageId = 3 + index * 3
    const contentId = pageId + 1
    const imageId = pageId + 2
    const base = PAGE_SIZES[options.pageSize === 'fit' ? 'a4' : options.pageSize]
    let pageW = base.w
    let pageH = base.h
    if (options.landscape) {
      pageW = base.h
      pageH = base.w
    }
    if (options.pageSize === 'fit') {
      // one point per pixel at 96dpi, clamped to a printable size
      pageW = Math.min(2000, page.width * 0.75)
      pageH = Math.min(2000, page.height * 0.75)
    }
    const margin = Math.min(options.margin, Math.min(pageW, pageH) / 3)
    const boxW = pageW - margin * 2
    const boxH = pageH - margin * 2
    const scale = Math.min(boxW / page.width, boxH / page.height)
    const imgW = page.width * scale
    const imgH = page.height * scale
    const x = (pageW - imgW) / 2
    const y = (pageH - imgH) / 2

    // page
    startObject(pageId)
    push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] ` +
        `/Resources << /XObject << /Im${index} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    )

    // content stream
    const content =
      `q\n${imgW.toFixed(2)} 0 0 ${imgH.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm\n/Im${index} Do\nQ\n`
    startObject(contentId)
    push(`<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`)

    // image XObject (JPEG data embedded verbatim)
    startObject(imageId)
    push(
      `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
    )
    push(page.jpeg)
    push('\nendstream\nendobj\n')
  })

  const xrefOffset = offset
  push(`xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`)
  for (let id = 1; id <= totalObjects; id++) {
    const off = objectOffsets[id] ?? 0
    push(`${String(off).padStart(10, '0')} 00000 n \n`)
  }
  push(`trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`)

  return new Blob(chunks as unknown as BlobPart[], { type: 'application/pdf' })
}

export function canvasToJpegBytes(canvas: HTMLCanvasElement, quality = 0.9): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) return reject(new Error('JPEG encoding failed.'))
        resolve(new Uint8Array(await blob.arrayBuffer()))
      },
      'image/jpeg',
      quality,
    )
  })
}

/** Re-encode any image to a JPEG-backed canvas for PDF embedding. */
export async function imageFileToJpegPage(file: File, maxDim = 2200, quality = 0.9) {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error(`Could not decode ${file.name}.`))
      el.src = url
    })
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight))
    const w = Math.max(1, Math.round(img.naturalWidth * scale))
    const h = Math.max(1, Math.round(img.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, w, h)
    return { jpeg: await canvasToJpegBytes(canvas, quality), width: w, height: h }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export const PDF_PAGE_SIZES = [
  { value: 'a4' as const, label: 'A4 · 210 × 297 mm' },
  { value: 'letter' as const, label: 'Letter · 8.5 × 11 in' },
  { value: 'fit' as const, label: 'Fit to image' },
]

export { encoder }
