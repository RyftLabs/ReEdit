import { useEffect, useMemo, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { mimeExt, toBlob, type ExportMime } from '../lib/render'
import { clamp, downloadBlob, formatBytes, makeCanvas, safeName } from '../lib/utils'
import { Icon, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import {
  Dropzone,
  ExportCard,
  Note,
  NumberField,
  Panel,
  SelectField,
  Stage,
  useImageFile,
} from './ui'

const tool = getTool('image-crop')!

type Crop = { x: number; y: number; w: number; h: number }
type Handle = 'move' | 'nw' | 'ne' | 'sw' | 'se'
type Drag = { kind: Handle; sx: number; sy: number; crop: Crop }

const FULL: Crop = { x: 0, y: 0, w: 1, h: 1 }

const RATIOS: { id: string; label: string; ratio: number | null }[] = [
  { id: 'free', label: 'Free', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '3:2', label: '3:2', ratio: 3 / 2 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '3:4', label: '3:4', ratio: 3 / 4 },
]

export default function ImageCropTool() {
  const { data, load, reset, error } = useImageFile()
  const [rotation, setRotation] = useState(0)
  const [straighten, setStraighten] = useState(0)
  const [flipH, setFlipH] = useState(false)
  const [flipV, setFlipV] = useState(false)
  const [bg, setBg] = useState('#0b0b0f')
  const [ratioId, setRatioId] = useState('free')
  const [crop, setCrop] = useState<Crop>(FULL)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [format, setFormat] = useState<ExportMime>('image/png')
  const [quality, setQuality] = useState(92)
  const [busy, setBusy] = useState(false)
  const [filename, setFilename] = useState('cropped-image')
  const [lastSize, setLastSize] = useState<number | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const work = useMemo(() => {
    if (!data) return null
    const img = data.img
    const angle = ((rotation + straighten) * Math.PI) / 180
    const cos = Math.abs(Math.cos(angle))
    const sin = Math.abs(Math.sin(angle))
    const rawW = img.naturalWidth
    const rawH = img.naturalHeight
    const boundsW = rawW * cos + rawH * sin
    const boundsH = rawW * sin + rawH * cos
    const cap = 4096
    const scale = Math.min(1, cap / Math.max(boundsW, boundsH))
    const outW = Math.max(1, Math.round(boundsW * scale))
    const outH = Math.max(1, Math.round(boundsH * scale))
    const canvas = makeCanvas(outW, outH)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, outW, outH)
    ctx.imageSmoothingQuality = 'high'
    ctx.translate(outW / 2, outH / 2)
    ctx.rotate(angle)
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1)
    const w = rawW * scale
    const h = rawH * scale
    ctx.drawImage(img, -w / 2, -h / 2, w, h)
    return { canvas, width: outW, height: outH }
  }, [data, rotation, straighten, flipH, flipV, bg])

  useEffect(() => {
    setCrop(FULL)
  }, [rotation, flipH, flipV])

  useEffect(() => {
    if (!work) return
    const canvas = canvasRef.current
    if (!canvas) return
    const maxW = 1000
    const maxH = 640
    const scale = Math.min(maxW / work.width, maxH / work.height, 1)
    const w = Math.max(60, Math.round(work.width * scale))
    const h = Math.max(60, Math.round(work.height * scale))
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(work.canvas, 0, 0, w, h)
  }, [work])

  useEffect(() => {
    if (!data) return
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-cropped')
    setLastSize(null)
  }, [data])

  const ratio = RATIOS.find((r) => r.id === ratioId)?.ratio ?? null

  const fitRatio = (c: Crop, r: number): Crop => {
    if (!work) return c
    // pixel aspect: (w*W) / (h*H) = r
    let w = c.w
    let h = (w * work.width) / (r * work.height)
    if (h > 1) {
      h = 1
      w = (h * r * work.height) / work.width
    }
    if (w > 1) {
      w = 1
      h = (w * work.width) / (r * work.height)
    }
    return {
      x: clamp(c.x, 0, 1 - w),
      y: clamp(c.y, 0, 1 - h),
      w,
      h,
    }
  }

  const applyRatio = (id: string) => {
    setRatioId(id)
    const r = RATIOS.find((x) => x.id === id)?.ratio ?? null
    if (!r) return
    setCrop((c) => fitRatio({ x: 0.5 - Math.min(1, c.w) / 2, y: c.y, w: c.w, h: c.h }, r))
  }

  useEffect(() => {
    if (!drag || !work) return
    const onMove = (e: PointerEvent) => {
      const el = wrapRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const dx = (e.clientX - drag.sx) / rect.width
      const dy = (e.clientY - drag.sy) / rect.height
      let next: Crop
      if (drag.kind === 'move') {
        next = {
          ...drag.crop,
          x: clamp(drag.crop.x + dx, 0, 1 - drag.crop.w),
          y: clamp(drag.crop.y + dy, 0, 1 - drag.crop.h),
        }
      } else {
        let x0 = drag.crop.x
        let y0 = drag.crop.y
        let x1 = drag.crop.x + drag.crop.w
        let y1 = drag.crop.y + drag.crop.h
        if (drag.kind.includes('w')) x0 = clamp(drag.crop.x + dx, 0, x1 - 0.04)
        if (drag.kind.includes('e')) x1 = clamp(x1 + dx, x0 + 0.04, 1)
        if (drag.kind.includes('n')) y0 = clamp(drag.crop.y + dy, 0, y1 - 0.04)
        if (drag.kind.includes('s')) y1 = clamp(y1 + dy, y0 + 0.04, 1)
        next = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
      }
      if (ratio) {
        if (drag.kind === 'move') next = fitRatio(next, ratio)
        else {
          const anchorX = drag.kind.includes('w') ? drag.crop.x + drag.crop.w : drag.crop.x
          const anchorY = drag.kind.includes('n') ? drag.crop.y + drag.crop.h : drag.crop.y
          let targetH = (next.w * work.width) / (ratio * work.height)
          if (drag.kind.includes('n') || drag.kind.includes('s')) {
            targetH = next.h
          }
          const w = (targetH * ratio * work.height) / work.width
          next = {
            x: drag.kind.includes('w') ? anchorX - w : anchorX,
            y: drag.kind.includes('n') ? anchorY - targetH : anchorY,
            w,
            h: targetH,
          }
          if (next.x < 0) next.x = 0
          if (next.y < 0) next.y = 0
          if (next.x + next.w > 1) next.w = 1 - next.x
          if (next.y + next.h > 1) next.h = 1 - next.y
        }
      }
      setCrop(next)
    }
    const onUp = () => setDrag(null)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [drag, ratio, work])

  const startDrag = (kind: Handle) => (e: React.PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDrag({ kind, sx: e.clientX, sy: e.clientY, crop })
  }

  const cropPx = work
    ? {
        w: Math.max(1, Math.round(crop.w * work.width)),
        h: Math.max(1, Math.round(crop.h * work.height)),
      }
    : { w: 0, h: 0 }

  const exportImage = async () => {
    if (!work) return
    setBusy(true)
    try {
      const sx = Math.round(crop.x * work.width)
      const sy = Math.round(crop.y * work.height)
      const sw = Math.max(1, Math.round(crop.w * work.width))
      const sh = Math.max(1, Math.round(crop.h * work.height))
      const out = makeCanvas(sw, sh)
      const ctx = out.getContext('2d')!
      if (format === 'image/jpeg') {
        ctx.fillStyle = bg
        ctx.fillRect(0, 0, sw, sh)
      }
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(work.canvas, sx, sy, sw, sh, 0, 0, sw, sh)
      const blob = await toBlob(out, format, quality / 100)
      setLastSize(blob.size)
      downloadBlob(blob, safeName(filename, mimeExt[format]))
      toast(`Cropped to ${sw}×${sh}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export failed.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <ToolPage
      tool={tool}
      badges={[
        { label: 'Visual crop', icon: 'crop' },
        { label: 'Straighten', icon: 'rotate' },
        { label: 'No upload', icon: 'shield' },
      ]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          {!data || !work ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="image/*"
                title="Drop an image to crop"
                hint="Drag the selection corners, pick a ratio, and straighten a tilted horizon before exporting."
                formats={['PNG', 'JPG', 'WEBP']}
                icon="crop"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="crop" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge">
                      {cropPx.w}×{cropPx.h}
                    </span>
                    <button className="btn btn-ghost btn-sm" onClick={reset}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">
                      <Icon name="crop" size={11} /> Selection {cropPx.w}×{cropPx.h}
                    </span>
                    <span className="tl-dot" />
                    <span>{(cropPx.w / cropPx.h).toFixed(2)}:1</span>
                    <span className="spacer" />
                    <span>
                      source {work.width}×{work.height}
                    </span>
                  </>
                }
              >
                <div className="crop-shell">
                  <div className="crop-wrap" ref={wrapRef}>
                    <canvas ref={canvasRef} className="crop-canvas" />
                    <div
                      className="crop-rect"
                      style={{
                        left: `${crop.x * 100}%`,
                        top: `${crop.y * 100}%`,
                        width: `${crop.w * 100}%`,
                        height: `${crop.h * 100}%`,
                      }}
                      onPointerDown={startDrag('move')}
                    >
                      <div className="crop-thirds">
                        <i />
                        <i />
                        <i />
                        <i />
                      </div>
                      {(['nw', 'ne', 'sw', 'se'] as Handle[]).map((h) => (
                        <span
                          key={h}
                          className={`crop-handle ${h}`}
                          onPointerDown={startDrag(h)}
                        />
                      ))}
                      <span className="crop-size">
                        {cropPx.w} × {cropPx.h}
                      </span>
                    </div>
                  </div>
                  <div className="tl-chips" style={{ marginTop: 12, justifyContent: 'center' }}>
                    {RATIOS.map((r) => (
                      <button
                        key={r.id}
                        className={`tl-chip ${ratioId === r.id ? 'on' : ''}`}
                        onClick={() => applyRatio(r.id)}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>
              </Stage>
              <Note icon="info">
                Rotate in quarter turns for a lossless orientation change, or use straighten for a
                few degrees. The source is processed at up to 4096 px for speed and memory safety.
              </Note>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Transform" icon="rotate">
            <div className="tl-3col">
              {[0, 90, 180, 270].map((deg) => (
                <button
                  key={deg}
                  className={`tl-chip ${rotation === deg ? 'on' : ''}`}
                  onClick={() => setRotation(deg)}
                >
                  {deg}°
                </button>
              ))}
            </div>
            <Slider
              label="Straighten"
              value={straighten}
              min={-20}
              max={20}
              step={0.5}
              onChange={setStraighten}
              format={(v) => `${v.toFixed(1)}°`}
            />
            <div className="tl-2col">
              <button
                className={`tl-chip ${flipH ? 'on' : ''}`}
                onClick={() => setFlipH((v) => !v)}
              >
                <Icon name="flip" size={12} /> Mirror
              </button>
              <button
                className={`tl-chip ${flipV ? 'on' : ''}`}
                onClick={() => setFlipV((v) => !v)}
              >
                <Icon name="flip" size={12} style={{ transform: 'rotate(90deg)' }} /> Flip
              </button>
            </div>
            <div className="tl-color" style={{ marginTop: 2 }}>
              <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} />
              <span>{bg}</span>
              <span style={{ marginLeft: 'auto', fontSize: 9.5, color: 'var(--muted-2)' }}>
                fill for rotated corners
              </span>
            </div>
            <button className="btn btn-outline btn-sm" onClick={() => { setCrop(FULL); setRotation(0); setStraighten(0); setFlipH(false); setFlipV(false) }}>
              <Icon name="rotate" size={13} /> Reset transform
            </button>
          </Panel>

          <Panel title="Export" icon="settings">
            <div className="tl-2col">
              <NumberField label="Width" value={cropPx.w} onChange={() => undefined} disabled suffix="px" />
              <NumberField label="Height" value={cropPx.h} onChange={() => undefined} disabled suffix="px" />
            </div>
            <SelectField
              label="Format"
              value={format}
              onChange={setFormat}
              options={[
                { value: 'image/png', label: 'PNG · lossless' },
                { value: 'image/jpeg', label: 'JPEG · small' },
                { value: 'image/webp', label: 'WebP' },
              ]}
            />
            {format !== 'image/png' && (
              <Slider
                label="Quality"
                value={quality}
                min={40}
                max={100}
                onChange={setQuality}
                format={(v) => `${v}%`}
              />
            )}
          </Panel>

          <ExportCard
            filename={filename}
            onFilename={setFilename}
            ext={mimeExt[format]}
            onExport={exportImage}
            busy={busy}
            disabled={!data}
            sizeHint={lastSize ? formatBytes(lastSize) : undefined}
            label="Download crop"
          />
        </aside>
      </div>
    </ToolPage>
  )
}
