import { useEffect, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { drawHighQuality, mimeExt, toBlob, type ExportMime } from '../lib/render'
import { downloadBlob, formatBytes, makeCanvas, safeName } from '../lib/utils'
import { Icon, Segmented, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import { Dropzone, ExportCard, Note, Panel, Stage, useImageFile } from './ui'

const tool = getTool('watermark')!

type Pos = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br'
const POSITIONS: { id: Pos; label: string }[] = [
  { id: 'tl', label: 'Top left' },
  { id: 'tc', label: 'Top centre' },
  { id: 'tr', label: 'Top right' },
  { id: 'ml', label: 'Middle left' },
  { id: 'mc', label: 'Middle centre' },
  { id: 'mr', label: 'Middle right' },
  { id: 'bl', label: 'Bottom left' },
  { id: 'bc', label: 'Bottom centre' },
  { id: 'br', label: 'Bottom right' },
]

function anchor(pos: Pos, w: number, h: number, bw: number, bh: number, margin: number) {
  const x = pos.includes('l') ? margin : pos.includes('r') ? w - bw - margin : (w - bw) / 2
  const y = pos.includes('t') ? margin : pos.includes('b') ? h - bh - margin : (h - bh) / 2
  return { x, y }
}

export default function WatermarkTool() {
  const { data, load, reset, error } = useImageFile()
  const [kind, setKind] = useState<'text' | 'logo'>('text')
  const [text, setText] = useState('ReEdit')
  const [font, setFont] = useState<'sans' | 'serif' | 'mono'>('sans')
  const [sizePct, setSizePct] = useState(7)
  const [color, setColor] = useState('#ffffff')
  const [opacity, setOpacity] = useState(70)
  const [rotation, setRotation] = useState(0)
  const [position, setPosition] = useState<Pos>('br')
  const [tiled, setTiled] = useState(false)
  const [marginPct, setMarginPct] = useState(4)
  const [shadow, setShadow] = useState(true)
  const [logo, setLogo] = useState<{ img: HTMLImageElement; url: string } | null>(null)
  const [logoScale, setLogoScale] = useState(18)
  const [format, setFormat] = useState<ExportMime>('image/png')
  const [quality, setQuality] = useState(92)
  const [busy, setBusy] = useState(false)
  const [filename, setFilename] = useState('watermarked-image')
  const [lastSize, setLastSize] = useState<number | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!data) return
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-watermarked')
    setLastSize(null)
  }, [data])

  const drawWatermark = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    scaleFactor: number,
  ) => {
    const fontFamily =
      font === 'serif' ? 'Instrument Serif, Georgia, serif' : font === 'mono' ? 'ui-monospace, monospace' : 'Inter, system-ui, sans-serif'
    ctx.save()
    ctx.globalAlpha = opacity / 100
    ctx.fillStyle = color
    ctx.textBaseline = 'middle'
    if (shadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.45)'
      ctx.shadowBlur = 4 * scaleFactor
      ctx.shadowOffsetY = 1 * scaleFactor
    }
    const margin = (marginPct / 100) * Math.min(w, h)

    if (kind === 'logo' && logo) {
      const lw = (logoScale / 100) * w
      const lh = (logo.img.naturalHeight / logo.img.naturalWidth) * lw
      if (tiled) {
        const stepX = lw * 1.6
        const stepY = lh * 2.6
        ctx.rotate(-Math.PI / 9)
        for (let x = -w; x < w * 2; x += stepX) {
          for (let y = -h; y < h * 2; y += stepY) {
            ctx.drawImage(logo.img, x, y, lw, lh)
          }
        }
      } else {
        const a = anchor(position, w, h, lw, lh, margin)
        ctx.drawImage(logo.img, a.x, a.y, lw, lh)
      }
      ctx.restore()
      return
    }

    const fontSize = (sizePct / 100) * Math.max(w, h) * 0.6
    ctx.font = `600 ${Math.max(8, fontSize)}px ${fontFamily}`
    ctx.textAlign = 'left'
    if (tiled) {
      const metrics = ctx.measureText(text)
      const stepX = metrics.width + fontSize * 0.9
      const stepY = fontSize * 2.4
      ctx.rotate(-Math.PI / 9)
      for (let x = -w; x < w * 2; x += stepX) {
        for (let y = -h; y < h * 2; y += stepY) {
          ctx.fillText(text, x, y)
        }
      }
      ctx.restore()
      return
    }

    const metrics = ctx.measureText(text)
    const blockW = metrics.width
    const blockH = fontSize * 1.2
    const angle = (rotation * Math.PI) / 180
    const a = anchor(position, w, h, blockW, blockH, margin)
    ctx.translate(a.x + blockW / 2, a.y + blockH / 2)
    ctx.rotate(angle)
    ctx.textAlign = 'center'
    ctx.fillText(text, 0, 0)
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
    drawHighQuality(ctx, data.img, data.width, data.height, previewW, previewH)
    drawWatermark(ctx, previewW, previewH, previewW / data.width)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, kind, text, font, sizePct, color, opacity, rotation, position, tiled, marginPct, shadow, logo, logoScale, previewW, previewH])

  const addLogo = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/png,image/webp,image/svg+xml,image/jpeg'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return
      const url = URL.createObjectURL(file)
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image()
        el.onload = () => resolve(el)
        el.onerror = () => reject(new Error('That logo could not be decoded.'))
        el.src = url
      }).catch((e) => {
        toast(e.message, { error: true })
        return null
      })
      if (!img) return
      if (logo) URL.revokeObjectURL(logo.url)
      setLogo({ img, url })
      setKind('logo')
    }
    input.click()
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
      drawWatermark(ctx, out.width, out.height, 1)
      const blob = await toBlob(out, format, quality / 100)
      setLastSize(blob.size)
      downloadBlob(blob, safeName(filename, mimeExt[format]))
      toast('Watermarked image downloaded')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export failed.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <ToolPage
      tool={tool}
      badges={[{ label: 'Text or logo', icon: 'watermark' }, { label: 'Tiled option', icon: 'grid' }]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="image/*"
                title="Drop an image to watermark"
                hint="Stamp text or your logo in any corner, rotate it, tile it across the frame, or scale it to taste."
                formats={['JPG', 'PNG', 'WEBP']}
                icon="watermark"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="watermark" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge">{kind === 'text' ? 'Text mark' : 'Logo mark'}</span>
                    <button className="btn btn-ghost btn-sm" onClick={reset}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">
                      <Icon name="image" size={11} /> {data.width}×{data.height}
                    </span>
                    <span className="tl-dot" />
                    <span>{tiled ? 'tiled' : POSITIONS.find((p) => p.id === position)?.label}</span>
                    <span className="tl-dot" />
                    <span>{opacity}% opacity</span>
                    <span className="spacer" />
                    <span>{formatBytes(data.file.size)}</span>
                  </>
                }
              >
                <canvas ref={canvasRef} style={{ maxHeight: '56vh' }} />
              </Stage>
              <Note icon="info">
                A PNG watermark with transparency gives the cleanest result. Text is rendered at export
                resolution, so it stays crisp at full size.
              </Note>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Watermark" icon="watermark">
            <Segmented
              full
              value={kind}
              onChange={setKind}
              options={[
                { value: 'text', label: 'Text' },
                { value: 'logo', label: 'Logo' },
              ]}
            />
            {kind === 'text' ? (
              <>
                <label className="field">
                  <span className="field-label">Text</span>
                  <input
                    className="input"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    maxLength={80}
                  />
                </label>
                <div className="tl-3col">
                  {(['sans', 'serif', 'mono'] as const).map((f) => (
                    <button
                      key={f}
                      className={`tl-chip ${font === f ? 'on' : ''}`}
                      onClick={() => setFont(f)}
                      style={{
                        fontFamily:
                          f === 'serif' ? 'var(--serif)' : f === 'mono' ? 'var(--mono)' : 'var(--font)',
                      }}
                    >
                      {f === 'sans' ? 'Sans' : f === 'serif' ? 'Serif' : 'Mono'}
                    </button>
                  ))}
                </div>
                <div className="tl-color">
                  <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
                  <span>{color}</span>
                </div>
                <Slider
                  label="Size"
                  value={sizePct}
                  min={1}
                  max={30}
                  step={0.5}
                  onChange={setSizePct}
                  format={(v) => `${v}%`}
                />
                <Slider
                  label="Rotation"
                  value={rotation}
                  min={-90}
                  max={90}
                  onChange={setRotation}
                  format={(v) => `${v}°`}
                />
              </>
            ) : (
              <>
                <button className="btn btn-outline btn-block btn-sm" onClick={addLogo}>
                  <Icon name="upload" size={13} /> {logo ? 'Replace logo' : 'Choose logo image'}
                </button>
                {logo && (
                  <div
                    style={{
                      background: 'rgba(255,255,255,0.04)',
                      border: '1px solid var(--line)',
                      borderRadius: 9,
                      padding: 10,
                      display: 'flex',
                      justifyContent: 'center',
                    }}
                  >
                    <img src={logo.url} alt="Logo" style={{ maxHeight: 48, maxWidth: '100%' }} />
                  </div>
                )}
                <Slider
                  label="Logo width"
                  value={logoScale}
                  min={4}
                  max={60}
                  onChange={setLogoScale}
                  format={(v) => `${v}%`}
                />
              </>
            )}
            <Slider
              label="Opacity"
              value={opacity}
              min={5}
              max={100}
              onChange={setOpacity}
              format={(v) => `${v}%`}
            />
            <Slider
              label="Margin"
              value={marginPct}
              min={0}
              max={20}
              onChange={setMarginPct}
              format={(v) => `${v}%`}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div className="pos-grid">
                {POSITIONS.map((p) => (
                  <button
                    key={p.id}
                    className={position === p.id && !tiled ? 'on' : ''}
                    onClick={() => {
                      setPosition(p.id)
                      setTiled(false)
                    }}
                    aria-label={p.label}
                  >
                    <i />
                  </button>
                ))}
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11.5, color: 'var(--paper-dim)' }}>
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={tiled}
                  onChange={(e) => setTiled(e.target.checked)}
                />
                Tile
              </label>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 12, color: 'var(--paper-dim)' }}>
              <input
                type="checkbox"
                className="checkbox"
                checked={shadow}
                onChange={(e) => setShadow(e.target.checked)}
              />
              Subtle drop shadow
            </label>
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
            disabled={!data}
            sizeHint={lastSize ? formatBytes(lastSize) : undefined}
            label="Download watermarked image"
          />
        </aside>
      </div>
    </ToolPage>
  )
}
