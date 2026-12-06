import { useEffect, useMemo, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { mimeExt, toBlob, type ExportMime } from '../lib/render'
import { downloadBlob, formatBytes, makeCanvas, safeName } from '../lib/utils'
import { Icon, Segmented, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import { Dropzone, ExportCard, Note, Panel, Stage, useImageFile } from './ui'

const tool = getTool('image-rotate')!

export default function ImageRotateTool() {
  const { data, load, reset, error } = useImageFile()
  const [quarter, setQuarter] = useState(0)
  const [fine, setFine] = useState(0)
  const [flipH, setFlipH] = useState(false)
  const [flipV, setFlipV] = useState(false)
  const [bg, setBg] = useState('#0b0b0f')
  const [format, setFormat] = useState<ExportMime>('image/png')
  const [quality, setQuality] = useState(92)
  const [busy, setBusy] = useState(false)
  const [filename, setFilename] = useState('rotated-image')
  const [lastSize, setLastSize] = useState<number | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!data) return
    setQuarter(0)
    setFine(0)
    setFlipH(false)
    setFlipV(false)
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-rotated')
    setLastSize(null)
  }, [data])

  const angle = quarter * 90 + fine
  const out = useMemo(() => {
    if (!data) return { w: 0, h: 0 }
    const rad = (angle * Math.PI) / 180
    const cos = Math.abs(Math.cos(rad))
    const sin = Math.abs(Math.sin(rad))
    return {
      w: Math.max(1, Math.round(data.width * cos + data.height * sin)),
      h: Math.max(1, Math.round(data.width * sin + data.height * cos)),
    }
  }, [data, angle])

  const render = (canvas: HTMLCanvasElement, w: number, h: number, scale: number) => {
    if (!data) return
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, w, h)
    ctx.save()
    ctx.translate(w / 2, h / 2)
    ctx.rotate((angle * Math.PI) / 180)
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(data.img, (-data.width * scale) / 2, (-data.height * scale) / 2, data.width * scale, data.height * scale)
    ctx.restore()
  }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !data) return
    const scale = Math.min(1, 980 / out.w, 520 / out.h)
    render(canvas, Math.round(out.w * scale), Math.round(out.h * scale), scale)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, angle, flipH, flipV, bg, out.w, out.h])

  const exportImage = async () => {
    if (!data) return
    setBusy(true)
    try {
      const canvas = makeCanvas(out.w, out.h)
      render(canvas, out.w, out.h, 1)
      const blob = await toBlob(canvas, format, quality / 100)
      setLastSize(blob.size)
      downloadBlob(blob, safeName(filename, mimeExt[format]))
      toast(`Rotated to ${out.w}×${out.h}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export failed.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <ToolPage tool={tool} badges={[{ label: 'Rotate · flip', icon: 'rotate' }, { label: 'Local', icon: 'shield' }]}>
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="image/*"
                title="Drop an image to rotate"
                hint="Quarter turns, a few degrees of straightening, or a mirror flip. Rotated corners are filled with your chosen colour."
                formats={['JPG', 'PNG', 'WEBP']}
                icon="rotate"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="rotate" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge">
                      {out.w}×{out.h}
                    </span>
                    <button className="btn btn-ghost btn-sm" onClick={reset}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">angle {angle}°</span>
                    <span className="tl-dot" />
                    <span>{flipH ? 'mirrored' : 'not mirrored'}</span>
                    <span className="spacer" />
                    <span>{formatBytes(data.file.size)}</span>
                  </>
                }
              >
                <canvas ref={canvasRef} style={{ maxHeight: '56vh' }} />
              </Stage>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Rotation" icon="rotate">
            <div className="tl-3col">
              {[0, 90, 180, 270].map((deg) => (
                <button
                  key={deg}
                  className={`tl-chip ${quarter * 90 === deg && fine === 0 ? 'on' : ''}`}
                  onClick={() => {
                    setQuarter(deg / 90)
                    setFine(0)
                  }}
                >
                  {deg}°
                </button>
              ))}
            </div>
            <Slider label="Fine angle" value={fine} min={-45} max={45} onChange={setFine} format={(v) => `${v}°`} />
            <div className="tl-2col">
              <button className={`tl-chip ${flipH ? 'on' : ''}`} onClick={() => setFlipH((v) => !v)}>
                <Icon name="flip" size={12} /> Mirror
              </button>
              <button className={`tl-chip ${flipV ? 'on' : ''}`} onClick={() => setFlipV((v) => !v)}>
                <Icon name="flip" size={12} style={{ transform: 'rotate(90deg)' }} /> Flip
              </button>
            </div>
            <div className="tl-color">
              <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} />
              <span>{bg}</span>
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
            label="Download rotated image"
          />
        </aside>
      </div>
    </ToolPage>
  )
}
