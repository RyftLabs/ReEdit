import { useEffect, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { drawHighQuality, mimeExt, toBlob, type ExportMime } from '../lib/render'
import { downloadBlob, formatBytes, makeCanvas, safeName } from '../lib/utils'
import { Icon, Segmented, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import { Dropzone, ExportCard, Panel, Stage, useImageFile } from './ui'

const tool = getTool('image-frame')!

function roundedPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.max(0, Math.min(r, Math.min(w, h) / 2))
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

export default function ImageFrameTool() {
  const { data, load, reset, error } = useImageFile()
  const [pad, setPad] = useState(60)
  const [radius, setRadius] = useState(24)
  const [borderWidth, setBorderWidth] = useState(0)
  const [borderColor, setBorderColor] = useState('#c8ff4d')
  const [bgMode, setBgMode] = useState<'color' | 'gradient' | 'transparent'>('color')
  const [bgA, setBgA] = useState('#121218')
  const [bgB, setBgB] = useState('#c8ff4d')
  const [shadow, setShadow] = useState(30)
  const [format, setFormat] = useState<ExportMime>('image/png')
  const [quality, setQuality] = useState(92)
  const [busy, setBusy] = useState(false)
  const [filename, setFilename] = useState('framed-image')
  const [lastSize, setLastSize] = useState<number | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!data) return
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-framed')
    setLastSize(null)
  }, [data])

  const render = (canvas: HTMLCanvasElement, outW: number, outH: number, scale: number) => {
    if (!data) return
    canvas.width = outW
    canvas.height = outH
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, outW, outH)
    const p = pad * scale
    if (bgMode === 'color') {
      ctx.fillStyle = bgA
      ctx.fillRect(0, 0, outW, outH)
    } else if (bgMode === 'gradient') {
      const g = ctx.createLinearGradient(0, 0, outW, outH)
      g.addColorStop(0, bgA)
      g.addColorStop(1, bgB)
      ctx.fillStyle = g
      ctx.fillRect(0, 0, outW, outH)
    }
    const imgW = outW - p * 2
    const imgH = outH - p * 2
    // fit the image inside the padded area preserving aspect
    const s = Math.min(imgW / data.width, imgH / data.height)
    const w = data.width * s
    const h = data.height * s
    const x = (outW - w) / 2
    const y = (outH - h) / 2
    const r = (radius / 100) * Math.min(w, h) * 0.5

    ctx.save()
    if (shadow > 0) {
      ctx.shadowColor = 'rgba(0,0,0,0.55)'
      ctx.shadowBlur = (shadow / 100) * Math.min(w, h) * 0.16
      ctx.shadowOffsetY = (shadow / 100) * Math.min(w, h) * 0.035
    }
    roundedPath(ctx, x, y, w, h, r)
    ctx.fillStyle = '#000'
    ctx.fill()
    ctx.restore()

    ctx.save()
    roundedPath(ctx, x, y, w, h, r)
    ctx.clip()
    drawHighQuality(ctx, data.img, data.width, data.height, w, h)
    ctx.restore()

    if (borderWidth > 0) {
      const bw = borderWidth * scale
      ctx.save()
      roundedPath(ctx, x + bw / 2, y + bw / 2, w - bw, h - bw, Math.max(0, r - bw / 2))
      ctx.strokeStyle = borderColor
      ctx.lineWidth = bw
      ctx.stroke()
      ctx.restore()
    }
  }

  const outW = data ? Math.round(data.width + pad * 2) : 0
  const outH = data ? Math.round(data.height + pad * 2) : 0

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !data) return
    const scale = Math.min(1, 1000 / outW, 560 / outH)
    render(canvas, Math.round(outW * scale), Math.round(outH * scale), scale)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, pad, radius, borderWidth, borderColor, bgMode, bgA, bgB, shadow, outW, outH])

  const exportImage = async () => {
    if (!data) return
    setBusy(true)
    try {
      const out = makeCanvas(outW, outH)
      if (bgMode === 'transparent' && format !== 'image/png') {
        const ctx = out.getContext('2d')!
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, out.width, out.height)
      }
      render(out, outW, outH, 1)
      const blob = await toBlob(out, format, quality / 100)
      setLastSize(blob.size)
      downloadBlob(blob, safeName(filename, mimeExt[format]))
      toast(`Framed image exported · ${outW}×${outH}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export failed.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <ToolPage
      tool={tool}
      badges={[{ label: 'Rounded corners', icon: 'square' }, { label: 'App-store ready', icon: 'grid' }]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="image/*"
                title="Drop an image to frame"
                hint="Add padding, rounded corners, a border and a soft shadow — ideal for icons, store screenshots and social cards."
                formats={['JPG', 'PNG', 'WEBP']}
                icon="square"
              />
              {error && <p className="tl-note warn">{error}</p>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="square" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge">
                      {outW}×{outH}
                    </span>
                    <button className="btn btn-ghost btn-sm" onClick={reset}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">padding {pad}px · radius {radius}%</span>
                    <span className="tl-dot" />
                    <span>{bgMode}</span>
                    <span className="spacer" />
                    <span>{formatBytes(data.file.size)} source</span>
                  </>
                }
              >
                <canvas ref={canvasRef} style={{ maxHeight: '54vh' }} />
              </Stage>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Frame" icon="square">
            <Slider label="Padding" value={pad} min={0} max={300} onChange={setPad} format={(v) => `${v}px`} />
            <Slider label="Corner radius" value={radius} min={0} max={50} onChange={setRadius} format={(v) => `${v}%`} />
            <Slider
              label="Border"
              value={borderWidth}
              min={0}
              max={40}
              onChange={setBorderWidth}
              format={(v) => `${v}px`}
            />
            {borderWidth > 0 && (
              <div className="tl-color">
                <input type="color" value={borderColor} onChange={(e) => setBorderColor(e.target.value)} />
                <span>{borderColor}</span>
              </div>
            )}
            <Slider label="Shadow" value={shadow} min={0} max={100} onChange={setShadow} format={(v) => `${v}`} />
            <Segmented
              full
              value={bgMode}
              onChange={setBgMode}
              options={[
                { value: 'color', label: 'Colour' },
                { value: 'gradient', label: 'Gradient' },
                { value: 'transparent', label: 'Alpha' },
              ]}
            />
            {bgMode !== 'transparent' && (
              <div className="tl-2col">
                <div className="tl-color">
                  <input type="color" value={bgA} onChange={(e) => setBgA(e.target.value)} />
                  <span>{bgA}</span>
                </div>
                {bgMode === 'gradient' && (
                  <div className="tl-color">
                    <input type="color" value={bgB} onChange={(e) => setBgB(e.target.value)} />
                    <span>{bgB}</span>
                  </div>
                )}
              </div>
            )}
            <div className="tl-chips">
              {[
                ['#121218', '#c8ff4d', 'Studio'],
                ['#f4f1ea', '#e8dcc4', 'Paper'],
                ['#0c1b22', '#2a6b71', 'Ocean'],
                ['#1b1024', '#a78bfa', 'Violet'],
              ].map(([a, b, name]) => (
                <button
                  key={name}
                  className="tl-chip"
                  onClick={() => {
                    setBgA(a)
                    setBgB(b)
                    setBgMode('gradient')
                  }}
                >
                  {name}
                </button>
              ))}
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
              <Slider label="Quality" value={quality} min={50} max={100} onChange={setQuality} format={(v) => `${v}%`} />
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
            label="Download framed image"
          />
        </aside>
      </div>
    </ToolPage>
  )
}
