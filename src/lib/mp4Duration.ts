/* MediaRecorder's MP4 muxer leaves the movie header's duration at zero and
   writes a bogus ~3.36s track duration. Players that trust the header then
   stop a long recording after a few seconds. Patch those duration fields in
   place (the box layout does not move) so tool exports stay full length. */

type Box = { type: string; start: number; content: number; end: number }

function readBoxes(view: DataView, start: number, end: number): Box[] {
  const boxes: Box[] = []
  let at = start
  while (at + 8 <= end) {
    let size = view.getUint32(at)
    const type = String.fromCharCode(
      view.getUint8(at + 4),
      view.getUint8(at + 5),
      view.getUint8(at + 6),
      view.getUint8(at + 7),
    )
    let header = 8
    if (size === 1) {
      if (at + 16 > end) break
      const wide = view.getBigUint64(at + 8)
      if (wide > BigInt(Number.MAX_SAFE_INTEGER)) break
      size = Number(wide)
      header = 16
    } else if (size === 0) {
      size = end - at
    }
    if (size < header || at + size > end) break
    boxes.push({ type, start: at, content: at + header, end: at + size })
    at += size
  }
  return boxes
}

function childBoxes(view: DataView, parent: Box): Box[] {
  return readBoxes(view, parent.content, parent.end)
}

function findBox(boxes: Box[], type: string): Box | undefined {
  return boxes.find((b) => b.type === type)
}

function durationField(view: DataView, box: Box): { offset: number; wide: boolean } | null {
  if (box.content + 4 > box.end) return null
  const version = view.getUint8(box.content)
  if (box.type === 'mvhd' || box.type === 'mdhd') {
    const offset = version === 1 ? 24 : 16
    return box.content + offset + (version === 1 ? 8 : 4) <= box.end
      ? { offset, wide: version === 1 }
      : null
  }
  if (box.type === 'tkhd') {
    const offset = version === 1 ? 28 : 20
    return box.content + offset + (version === 1 ? 8 : 4) <= box.end
      ? { offset, wide: version === 1 }
      : null
  }
  if (box.type === 'mehd') {
    return box.content + 4 + (version === 1 ? 8 : 4) <= box.end
      ? { offset: 4, wide: version === 1 }
      : null
  }
  return null
}

function setDuration(view: DataView, box: Box, seconds: number, scale: number): void {
  if (!Number.isFinite(seconds) || seconds <= 0 || !Number.isFinite(scale) || scale <= 0) return
  const field = durationField(view, box)
  if (!field) return
  const ticks = Math.round(seconds * scale)
  if (field.wide) view.setBigUint64(box.content + field.offset, BigInt(ticks), false)
  else if (ticks <= 0xffffffff) view.setUint32(box.content + field.offset, ticks, false)
}

function readScale(view: DataView, box: Box): number {
  const version = view.getUint8(box.content)
  const at = box.content + (version === 1 ? 20 : 12)
  if (at + 4 > box.end) return 0
  return view.getUint32(at, false)
}

/**
 * Rewrite mvhd/tkhd/mdhd durations to the real export length. Best-effort:
 * an unexpected box layout leaves the original bytes untouched.
 */
export async function repairMp4Duration(blob: Blob, seconds: number): Promise<Blob> {
  if (!blob.size || !Number.isFinite(seconds) || seconds <= 0) return blob
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const view = new DataView(bytes.buffer)
    const top = readBoxes(view, 0, bytes.byteLength)
    const moov = findBox(top, 'moov')
    if (!moov) return blob
    const movieChildren = childBoxes(view, moov)
    const mvhd = findBox(movieChildren, 'mvhd')
    if (!mvhd) return blob
    const movieScale = readScale(view, mvhd)
    if (!movieScale) return blob

    setDuration(view, mvhd, seconds, movieScale)
    for (const trak of movieChildren.filter((b) => b.type === 'trak')) {
      const trakChildren = childBoxes(view, trak)
      const tkhd = findBox(trakChildren, 'tkhd')
      if (tkhd) setDuration(view, tkhd, seconds, movieScale)
      const mdia = findBox(trakChildren, 'mdia')
      if (mdia) {
        const mdhd = findBox(childBoxes(view, mdia), 'mdhd')
        if (mdhd) {
          const mediaScale = readScale(view, mdhd)
          if (mediaScale) setDuration(view, mdhd, seconds, mediaScale)
        }
      }
    }
    const mvex = findBox(movieChildren, 'mvex')
    if (mvex) {
      const mehd = findBox(childBoxes(view, mvex), 'mehd')
      if (mehd) setDuration(view, mehd, seconds, movieScale)
    }
    return new Blob([bytes], { type: blob.type || 'video/mp4' })
  } catch {
    return blob
  }
}
