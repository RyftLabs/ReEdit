import { useEffect, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { drawHighQuality, mimeExt, toBlob, type ExportMime } from '../lib/render'
import { downloadBlob, formatBytes, makeCanvas, safeName } from '../lib/utils'
import { Icon, Segmented, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import { Dropzone, ExportCard, Note, Panel, Stage, useImageFile } from './ui'

const tool = getTool('blur-redact')!

type Point = { x: number; y: number }
type Region = {
  id: number
  effect: 'blur' | 'pixel'
  kind: 'brush' | 'box'
  points?: Point[]
  rect?: { x: number; y: number; w: number; h: number }
  /** brush radius as a percentage of the frame's short side */
  brush: number
  /** blur / pixelate strength 1–100 */
  strength: number
}

let regionId = 1

function drawRegion(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement,
  w: number,
  h: number,
  region: Region,
) {
  ctx.save()
  const radius = (region.brush / 100) * Math.min(w, h)
  if (region.kind === 'brush' && region.points?.length) {
    ctx.beginPath()
    for (const p of region.points) {
      ctx.moveTo(p.x * w + radius, p.y * h)
      ctx.arc(p.x * w, p.y * h, radius, 0, Math.PI * 2)
    }
    ctx.fillStyle = '#fff'
    ctx.fill()
    ctx.clip()
  } else if (region.kind === 'box' && region.rect) {
    ctx.beginPath()
    ctx.rect(region.rect.x * w, region.rect.y * h, region.rect.w * w, region.rect.h * h)
    ctx.clip()
  } else {
    ctx.restore()
    return
  }

  if (region.effect === 'blur') {
    ctx.filter = `blur(${Math.max(2, (region.strength / 100) * Math.min(w, h) * 0.07)}px)`
    ctx.drawImage(source, 0, 0, w, h)
  } else {
    const block = Math.max(2, Math.round((region.strength / 100) * Math.min(w, h) * 0.045))
    const tmp = makeCanvas(Math.max(1, Math.round(w / block)), Math.max(1, Math.round(h / block)))
    const tctx = tmp.getContext('2d')!
    tctx.imageSmoothingEnabled = true
    tctx.drawImage(source, 0, 0, tmp.width, tmp.height)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(tmp, 0, 0, w, h)
  }
  ctx.restore()
}

export default function BlurRedactTool() {
  const { data, load, reset, error } = useImageFile()
  const [regions, setRegions] = useState<Region[]>([])
  const [effect, setEffect] = useState<'blur' | 'pixel'>('blur')
  const [mode, setMode] = useState<'brush' | 'box'>('brush')
  const [strength, setStrength] = useState(55)
  const [brush, setBrush] = useState(4)
  const [format, setFormat] = useState<ExportMime>('image/png')
  const [quality, setQuality] = useState(92)
  const [busy, setBusy] = useState(false)
  const [filename, setFilename] = useState('redacted-image')
  const [lastSize, setLastSize] = useState<number | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const previewW = data ? Math.min(1000, data.width) : 1
  const previewH = data ? Math.round((previewW * data.height) / Math.max(1, data.width)) : 1

  useEffect(() => {
    if (!data) return
    setRegions([])
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-redacted')
    setLastSize(null)
  }, [data])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !data) return
    canvas.width = previewW
    canvas.height = previewH
    const ctx = canvas.getContext('2d')!
    drawHighQuality(ctx, data.img, data.width, data.height, previewW, previewH)
    for (const region of regions) drawRegion(ctx, data.img, previewW, previewH, region)
  }, [data, regions, previewW, previewH])

  const pointFromEvent = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    }
  }

  const start = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!data) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drawing.current = true
    const p = pointFromEvent(e)
    if (mode === 'brush') {
      setRegions((r) => [...r, { id: regionId++, effect, kind: 'brush', points: [p], brush, strength }])
    } else {
      setRegions((r) => [
        ...r,
        { id: regionId++, effect, kind: 'box', rect: { x: p.x, y: p.y, w: 0, h: 0 }, brush, strength },
      ])
    }
  }

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return
    const p = pointFromEvent(e)
    setRegions((r) => {
      const last = r[r.length - 1]
      if (!last) return r
      if (last.kind === 'brush') {
        const points = [...(last.points ?? []), p]
        return [...r.slice(0, -1), { ...last, points }]
      }
      const origin = last.rect
      if (!origin) return r
      const x = Math.min(origin.x, p.x)
      const y = Math.min(origin.y, p.y)
      const w = Math.abs(p.x - origin.x)
      const h = Math.abs(p.y - origin.y)
      return [...r.slice(0, -1), { ...last, rect: { x, y, w, h } }]
    })
  }

  const end = () => {
    drawing.current = false
  }

  const exportImage = async () => {
    if (!data) return
    setBusy(true)
    try {
      const out = makeCanvas(data.width, data.height)
      const ctx = out.getContext('2d')!
      if (format === 'image/jpeg') {
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, out.width, out.height)
      }
      drawHighQuality(ctx, data.img, data.width, data.height, out.width, out.height)
      for (const region of regions) drawRegion(ctx, data.img, data.width, data.height, region)
      const blob = await toBlob(out, format, quality / 100)
      setLastSize(blob.size)
      downloadBlob(blob, safeName(filename, mimeExt[format]))
      toast('Redacted image downloaded')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export failed.', { error: true })
    } finally {
      setBusy(false)
    }
  }


  return (
    <ToolPage
      tool={tool}
      badges={[{ label: 'Blur or pixelate', icon: 'blur' }, { label: 'Brush or box', icon: 'brush' }]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="image/*"
                title="Drop an image to redact"
                hint="Cover faces, licence plates, addresses or anything private. Drag a box or paint with the brush — the blur is baked into the export."
                formats={['JPG', 'PNG', 'WEBP']}
                icon="blur"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="blur" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge">{regions.length} redaction{regions.length === 1 ? '' : 's'}</span>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => setRegions((r) => r.slice(0, -1))}
                      disabled={!regions.length}
                    >
                      <Icon name="undo" size={13} /> Undo
                    </button>
                    <button className="btn btn-ghost btn-sm" onClick={reset}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">
                      <Icon name={mode === 'brush' ? 'brush' : 'square'} size={11} />
                      {mode === 'brush' ? `brush ${brush}%` : 'box select'}
                    </span>
                    <span className="tl-dot" />
                    <span>{effect === 'blur' ? 'Gaussian blur' : 'Pixelate'}</span>
                    <span className="spacer" />
                    <span>{data.width}×{data.height}</span>
                  </>
                }
              >
                <canvas
                  ref={canvasRef}
                  className="matte-canvas"
                  style={{ cursor: 'crosshair' }}
                  onPointerDown={start}
                  onPointerMove={move}
                  onPointerUp={end}
                  onPointerCancel={end}
                />
              </Stage>
              <div className="tl-chips">
                <button className="tl-chip" onClick={() => setRegions([])} disabled={!regions.length}>
                  <Icon name="trash" size={11} /> Clear all
                </button>
                <span className="tag" style={{ alignSelf: 'center' }}>
                  {regions.length} region(s) · strength {strength}%
                </span>
              </div>
              <Note icon="shield">
                Blur is applied at export resolution, not upscaled from the preview, so private details
                stay covered.
              </Note>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Redaction tool" icon="blur">
            <Segmented
              full
              value={mode}
              onChange={setMode}
              options={[
                { value: 'brush', label: 'Brush' },
                { value: 'box', label: 'Box' },
              ]}
            />
            <Segmented
              full
              value={effect}
              onChange={setEffect}
              options={[
                { value: 'blur', label: 'Blur' },
                { value: 'pixel', label: 'Pixelate' },
              ]}
            />
            {mode === 'brush' && (
              <Slider
                label="Brush radius"
                value={brush}
                min={0.5}
                max={20}
                step={0.5}
                onChange={setBrush}
                format={(v) => `${v}% of frame`}
              />
            )}
            <Slider
              label="Effect strength"
              value={strength}
              min={5}
              max={100}
              onChange={setStrength}
              format={(v) => `${v}%`}
            />
            <div className="tl-note">
              <Icon name="info" size={14} />
              <div>
                Each region keeps the effect and size it was drawn with. Switch tools and keep adding
                — undo removes the last one.
              </div>
            </div>
          </Panel>

          <Panel title="Output" icon="settings">
            <Segmented
              full
              value={format}
              onChange={(f) => setFormat(f as ExportMime)}
              options={[
                { value: 'image/png', label: 'PNG' },
                { value: 'image/jpeg', label: 'JPEG' },
                { value: 'image/webp', label: 'WebP' },
              ]}
            />
            {format !== 'image/png' && (
              <Slider
                label="Quality"
                value={quality}
                min={50}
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
            disabled={!data || !regions.length}
            sizeHint={lastSize ? formatBytes(lastSize) : undefined}
            label="Download redacted image"
          />
        </aside>
      </div>
    </ToolPage>
  )
}
