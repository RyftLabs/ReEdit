import { useEffect, useMemo, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { drawHighQuality, mimeExt, sharpen, toBlob, type ExportMime } from '../lib/render'
import { downloadBlob, formatBytes, makeCanvas, safeName } from '../lib/utils'
import { Icon, Segmented, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import { Dropzone, ExportCard, Note, Panel, Stage, useImageFile } from './ui'

const tool = getTool('image-upscale')!
const MAX_OUT = 6000

export default function ImageUpscaleTool() {
  const { data, load, reset, error } = useImageFile()
  const [factor, setFactor] = useState(2)
  const [sharpenAmount, setSharpenAmount] = useState(35)
  const [view, setView] = useState<'fit' | 'detail'>('fit')
  const [format, setFormat] = useState<ExportMime>('image/png')
  const [quality, setQuality] = useState(92)
  const [busy, setBusy] = useState(false)
  const [filename, setFilename] = useState('upscaled-image')
  const [lastSize, setLastSize] = useState<number | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!data) return
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + `-${factor}x`)
    setLastSize(null)
  }, [data, factor])

  const target = useMemo(() => {
    if (!data) return { w: 0, h: 0, capped: false }
    const rawW = data.width * factor
    const rawH = data.height * factor
    const scale = Math.min(1, MAX_OUT / Math.max(rawW, rawH))
    return {
      w: Math.max(1, Math.round(rawW * scale)),
      h: Math.max(1, Math.round(rawH * scale)),
      capped: scale < 1,
    }
  }, [data, factor])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !data) return
    const out = makeCanvas(target.w, target.h)
    const octx = out.getContext('2d')!
    drawHighQuality(octx, data.img, data.width, data.height, out.width, out.height)
    if (sharpenAmount > 0) sharpen(octx, out, out.width, out.height, sharpenAmount / 160)

    if (view === 'detail') {
      const size = Math.min(700, out.width, out.height)
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext('2d')!
      const sx = Math.max(0, out.width / 2 - size / 2)
      const sy = Math.max(0, out.height / 2 - size / 2)
      ctx.drawImage(out, sx, sy, size, size, 0, 0, size, size)
    } else {
      const scale = Math.min(1, 1000 / out.width, 560 / out.height)
      canvas.width = Math.max(1, Math.round(out.width * scale))
      canvas.height = Math.max(1, Math.round(out.height * scale))
      const ctx = canvas.getContext('2d')!
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(out, 0, 0, canvas.width, canvas.height)
    }
  }, [data, target, sharpenAmount, view])

  const exportImage = async () => {
    if (!data) return
    setBusy(true)
    try {
      const out = makeCanvas(target.w, target.h)
      const ctx = out.getContext('2d')!
      if (format === 'image/jpeg') {
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, out.width, out.height)
      }
      drawHighQuality(ctx, data.img, data.width, data.height, out.width, out.height)
      if (sharpenAmount > 0) sharpen(ctx, out, out.width, out.height, sharpenAmount / 160)
      const blob = await toBlob(out, format, quality / 100)
      setLastSize(blob.size)
      downloadBlob(blob, safeName(filename, mimeExt[format]))
      toast(`Upscaled to ${out.width}×${out.height} · ${formatBytes(blob.size)}`)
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
        { label: 'Up to 4×', icon: 'expand' },
        { label: 'Edge-aware resampling', icon: 'sparkle' },
        { label: 'No upload', icon: 'shield' },
      ]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="image/*"
                title="Drop an image to upscale"
                hint="Progressive resampling plus a controllable sharpening pass — made for print, wallpapers and crisp product shots."
                formats={['JPG', 'PNG', 'WEBP']}
                icon="expand"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="expand" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <Segmented
                      value={view}
                      onChange={setView}
                      options={[
                        { value: 'fit', label: 'Fit' },
                        { value: 'detail', label: '1:1 detail' },
                      ]}
                    />
                    <button className="btn btn-ghost btn-sm" onClick={reset}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">
                      <Icon name="image" size={11} /> {data.width}×{data.height} → {target.w}×{target.h}
                    </span>
                    <span className="tl-dot" />
                    <span>{((target.w * target.h) / 1_000_000).toFixed(1)} MP</span>
                    <span className="spacer" />
                    <span>{target.capped ? `capped at ${MAX_OUT}px` : `${factor}× enlargement`}</span>
                  </>
                }
              >
                <div style={{ position: 'relative', display: 'inline-block' }}>
                  <canvas ref={canvasRef} style={{ maxHeight: '56vh' }} />
                  <span className="upscale-badge">
                    {view === 'detail' ? '100% crop · sharpening preview' : `${target.w}×${target.h} result`}
                  </span>
                </div>
              </Stage>
              <Note icon="info">
                Upscaling invents pixels — this is honest local resampling, not a cloud AI model.
                Sharpening restores edge definition; push it too far and halos appear, so check the
                1:1 detail view.
              </Note>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Enlargement" icon="expand">
            <div className="tl-3col">
              {[2, 3, 4].map((f) => (
                <button
                  key={f}
                  className={`tl-chip ${factor === f ? 'on' : ''}`}
                  onClick={() => setFactor(f)}
                >
                  {f}×
                </button>
              ))}
            </div>
            <Slider
              label="Sharpen"
              value={sharpenAmount}
              min={0}
              max={100}
              onChange={setSharpenAmount}
              format={(v) => `${v}`}
            />
            <div className="tl-2col">
              <div className="tl-panel" style={{ padding: 10 }}>
                <span className="tag">Source</span>
                <div style={{ fontSize: 15, marginTop: 3 }}>
                  {data?.width}×{data?.height}
                </div>
              </div>
              <div className="tl-panel" style={{ padding: 10 }}>
                <span className="tag">Output</span>
                <div style={{ fontSize: 15, marginTop: 3, color: 'var(--acid)' }}>
                  {target.w}×{target.h}
                </div>
              </div>
            </div>
            {target.capped && (
              <Note tone="warn" icon="info">
                The result is capped at {MAX_OUT} px on the longest side to keep the tab responsive.
              </Note>
            )}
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
            label="Download upscaled image"
          />
        </aside>
      </div>
    </ToolPage>
  )
}
