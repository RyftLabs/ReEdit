import { useEffect, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { drawHighQuality, mimeExt, toBlob, type ExportMime } from '../lib/render'
import { downloadBlob, formatBytes, safeName } from '../lib/utils'
import { Icon, Segmented, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import { Dropzone, ExportCard, Note, Panel, Stage, useImageFile } from './ui'

const tool = getTool('meme')!

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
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
  return lines.slice(0, 4)
}

export default function MemeTool() {
  const { data, load, reset, error } = useImageFile()
  const [top, setTop] = useState('WHEN THE EXPORT')
  const [bottom, setBottom] = useState('FINISHES ON THE FIRST TRY')
  const [size, setSize] = useState(9)
  const [color, setColor] = useState('#ffffff')
  const [stroke, setStroke] = useState('#000000')
  const [strokeWidth, setStrokeWidth] = useState(6)
  const [uppercase, setUppercase] = useState(true)
  const [format, setFormat] = useState<ExportMime>('image/png')
  const [quality, setQuality] = useState(92)
  const [busy, setBusy] = useState(false)
  const [filename, setFilename] = useState('meme')
  const [lastSize, setLastSize] = useState<number | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!data) return
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-meme')
    setLastSize(null)
  }, [data])

  const drawText = (
    ctx: CanvasRenderingContext2D,
    text: string,
    w: number,
    h: number,
    position: 'top' | 'bottom',
    scale: number,
  ) => {
    if (!text.trim()) return
    const value = uppercase ? text.toUpperCase() : text
    let fontSize = (size / 100) * h
    ctx.font = `800 ${fontSize}px Impact, 'Arial Black', 'Helvetica Neue', sans-serif`
    const maxWidth = w * 0.9
    let lines = wrapLines(ctx, value, maxWidth)
    let widest = Math.max(...lines.map((l) => ctx.measureText(l).width), 1)
    if (widest > maxWidth) {
      fontSize *= maxWidth / widest
      ctx.font = `800 ${fontSize}px Impact, 'Arial Black', 'Helvetica Neue', sans-serif`
      lines = wrapLines(ctx, value, maxWidth)
      widest = Math.max(...lines.map((l) => ctx.measureText(l).width), 1)
    }
    const lineHeight = fontSize * 1.08
    const blockHeight = lines.length * lineHeight
    const baseY = position === 'top' ? h * 0.035 + fontSize * 0.86 : h - h * 0.035 - blockHeight + fontSize * 0.86
    ctx.save()
    ctx.textAlign = 'center'
    ctx.lineJoin = 'round'
    ctx.miterLimit = 2
    ctx.lineWidth = Math.max(2, (strokeWidth / 6) * fontSize * 0.09 * scale)
    ctx.strokeStyle = stroke
    ctx.fillStyle = color
    ctx.shadowColor = 'rgba(0,0,0,0.35)'
    ctx.shadowBlur = fontSize * 0.06
    ctx.shadowOffsetY = fontSize * 0.025
    lines.forEach((line, i) => {
      const y = baseY + i * lineHeight
      ctx.strokeText(line, w / 2, y, maxWidth)
      ctx.fillText(line, w / 2, y, maxWidth)
    })
    ctx.restore()
  }

  const previewW = data ? Math.min(1000, data.width) : 1
  const previewH = data ? Math.round((previewW * data.height) / Math.max(1, data.width)) : 1

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !data) return
    canvas.width = previewW
    canvas.height = previewH
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, previewW, previewH)
    drawHighQuality(ctx, data.img, data.width, data.height, previewW, previewH)
    drawText(ctx, top, previewW, previewH, 'top', previewW / data.width)
    drawText(ctx, bottom, previewW, previewH, 'bottom', previewW / data.width)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, top, bottom, size, color, stroke, strokeWidth, uppercase, previewW, previewH])

  const exportImage = async () => {
    if (!data) return
    setBusy(true)
    try {
      const canvas = document.createElement('canvas')
      canvas.width = data.width
      canvas.height = data.height
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      drawHighQuality(ctx, data.img, data.width, data.height, canvas.width, canvas.height)
      drawText(ctx, top, canvas.width, canvas.height, 'top', 1)
      drawText(ctx, bottom, canvas.width, canvas.height, 'bottom', 1)
      const blob = await toBlob(canvas, format, quality / 100)
      setLastSize(blob.size)
      downloadBlob(blob, safeName(filename, mimeExt[format]))
      toast('Meme exported')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export failed.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <ToolPage tool={tool} badges={[{ label: 'Auto-fitting type', icon: 'type' }, { label: 'No upload', icon: 'shield' }]}>
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="image/*"
                title="Drop an image for a meme"
                hint="Classic top-and-bottom captions with an automatic fit, thick outline and the right amount of drama."
                formats={['JPG', 'PNG', 'WEBP', 'GIF']}
                icon="sticker"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="sticker" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <button className="btn btn-ghost btn-sm" onClick={reset}>
                    <Icon name="x" size={13} /> Replace
                  </button>
                }
                footer={
                  <>
                    <span className="tl-info">{data.width}×{data.height}</span>
                    <span className="tl-dot" />
                    <span>{size}% type size</span>
                    <span className="spacer" />
                    <span>{formatBytes(data.file.size)}</span>
                  </>
                }
              >
                <canvas ref={canvasRef} style={{ maxHeight: '56vh' }} />
              </Stage>
              <Note icon="info">
                Captions wrap to four lines and shrink automatically to stay inside the frame. Use the
                preview to check the fit before exporting.
              </Note>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Captions" icon="type">
            <label className="field">
              <span className="field-label">Top text</span>
              <input className="input" value={top} onChange={(e) => setTop(e.target.value)} maxLength={120} />
            </label>
            <label className="field">
              <span className="field-label">Bottom text</span>
              <input className="input" value={bottom} onChange={(e) => setBottom(e.target.value)} maxLength={120} />
            </label>
            <Slider label="Type size" value={size} min={3} max={20} onChange={setSize} format={(v) => `${v}%`} />
            <Slider
              label="Outline"
              value={strokeWidth}
              min={0}
              max={14}
              onChange={setStrokeWidth}
              format={(v) => `${v}`}
            />
            <Segmented
              full
              value={uppercase ? 'upper' : 'normal'}
              onChange={(v) => setUppercase(v === 'upper')}
              options={[
                { value: 'upper', label: 'UPPERCASE' },
                { value: 'normal', label: 'Normal' },
              ]}
            />
            <div className="tl-2col">
              <div className="tl-color">
                <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
                <span>Fill</span>
              </div>
              <div className="tl-color">
                <input type="color" value={stroke} onChange={(e) => setStroke(e.target.value)} />
                <span>Outline</span>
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
            label="Download meme"
          />
        </aside>
      </div>
    </ToolPage>
  )
}
