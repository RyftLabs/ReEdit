import { useEffect, useMemo, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { canvasFromSource, mimeExt, toBlob, type ExportMime } from '../lib/render'
import { downloadBlob, fitRect, formatBytes, safeName } from '../lib/utils'
import { Icon, Segmented, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import {
  Dropzone,
  ExportCard,
  Field,
  Note,
  NumberField,
  Panel,
  SelectField,
  Stage,
  fitSize,
  useImageFile,
} from './ui'

const tool = getTool('image-resize')!

const PRESETS = [
  { label: 'Instagram post', w: 1080, h: 1080 },
  { label: 'Instagram story', w: 1080, h: 1920 },
  { label: 'YouTube thumbnail', w: 1280, h: 720 },
  { label: 'Full HD', w: 1920, h: 1080 },
  { label: 'X / Twitter', w: 1600, h: 900 },
  { label: 'Avatar', w: 400, h: 400 },
]

export default function ImageResizeTool() {
  const { data, load, reset, error } = useImageFile()
  const [mode, setMode] = useState<'pixels' | 'percent'>('pixels')
  const [width, setWidth] = useState(0)
  const [height, setHeight] = useState(0)
  const [percent, setPercent] = useState(100)
  const [lock, setLock] = useState(true)
  const [format, setFormat] = useState<ExportMime>('image/png')
  const [quality, setQuality] = useState(90)
  const [bg, setBg] = useState('#ffffff')
  const [busy, setBusy] = useState(false)
  const [filename, setFilename] = useState('resized-image')
  const [lastSize, setLastSize] = useState<number | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!data) return
    setWidth(data.width)
    setHeight(data.height)
    setPercent(100)
    const mime: ExportMime =
      data.file.type === 'image/jpeg'
        ? 'image/jpeg'
        : data.file.type === 'image/webp'
          ? 'image/webp'
          : 'image/png'
    setFormat(mime)
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-resized')
    setLastSize(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.url])

  const ratio = data ? data.width / data.height : 1
  const previewDims = useMemo(() => {
    if (!data) return { w: 1, h: 1 }
    return fitSize(Math.max(1, width), Math.max(1, height), 900, 540, true)
  }, [data, width, height])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !data) return
    canvas.width = previewDims.w
    canvas.height = previewDims.h
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#0b0b0f'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const rect = fitRect(data.width, data.height, canvas.width, canvas.height, 'contain')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(data.img, rect.x, rect.y, rect.w, rect.h)
  }, [data, previewDims])

  const setW = (v: number) => {
    const next = Math.max(1, Math.round(v))
    setWidth(next)
    if (lock && data) setHeight(Math.max(1, Math.round(next / ratio)))
    if (mode === 'pixels' && data) setPercent(Math.round((next / data.width) * 100))
  }
  const setH = (v: number) => {
    const next = Math.max(1, Math.round(v))
    setHeight(next)
    if (lock && data) setWidth(Math.max(1, Math.round(next * ratio)))
    if (mode === 'pixels' && data) setPercent(Math.round((next / data.height) * 100))
  }
  const applyPercent = (p: number) => {
    if (!data) return
    setPercent(p)
    setWidth(Math.max(1, Math.round((data.width * p) / 100)))
    setHeight(Math.max(1, Math.round((data.height * p) / 100)))
  }
  const applyPreset = (w: number, h: number) => {
    setMode('pixels')
    setWidth(w)
    setHeight(h)
    if (data) setPercent(Math.round((w / data.width) * 100))
  }

  const exportImage = async () => {
    if (!data) return
    const w = Math.max(1, Math.min(12000, Math.round(width)))
    const h = Math.max(1, Math.min(12000, Math.round(height)))
    setBusy(true)
    try {
      const canvas = canvasFromSource(
        data.img,
        data.width,
        data.height,
        w,
        h,
        format === 'image/jpeg' ? bg : undefined,
      )
      const blob = await toBlob(canvas, format, quality / 100)
      setLastSize(blob.size)
      downloadBlob(blob, safeName(filename, mimeExt[format]))
      toast(`Exported ${w}×${h} · ${formatBytes(blob.size)}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export failed.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  const qualityFields =
    format !== 'image/png' ? (
      <Slider
        label="Quality"
        value={quality}
        min={30}
        max={100}
        onChange={setQuality}
        format={(v) => `${v}%`}
      />
    ) : null

  return (
    <ToolPage tool={tool} badges={[{ label: 'Exact pixels', icon: 'resize' }, { label: 'Runs on-device', icon: 'shield' }]}>
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="image/*"
                title="Drop an image to resize"
                hint="Pick any PNG, JPEG, WebP, AVIF or GIF. You’ll see the output size and file weight before you download."
                formats={['PNG', 'JPG', 'WEBP', 'AVIF', 'GIF']}
                icon="resize"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="image" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge">
                      {data.width}×{data.height}
                    </span>
                    <button className="btn btn-ghost btn-sm" onClick={reset}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">
                      <Icon name="resize" size={11} /> Output {Math.round(width)}×{Math.round(height)}
                    </span>
                    <span className="tl-dot" />
                    <span>
                      {((Math.round(width) * Math.round(height)) / 1_000_000).toFixed(2)} MP
                    </span>
                    <span className="tl-dot" />
                    <span>{(width / Math.max(1, height)).toFixed(2)}:1</span>
                    <span className="spacer" />
                    <span>{formatBytes(data.file.size)} original</span>
                  </>
                }
              >
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
                  <canvas
                    ref={canvasRef}
                    style={{ maxHeight: '52vh', width: 'auto', maxWidth: '100%' }}
                  />
                  <span className="tag">
                    preview · {previewDims.w}×{previewDims.h} shown
                  </span>
                </div>
              </Stage>
              <Note icon="info">
                Downscales use progressive high-quality resampling, not a single stretch. Larger
                targets are sharpened slightly, so upscales don’t turn to mush.
              </Note>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Dimensions" icon="resize" right={lock ? 'locked' : 'free'}>
            {!data ? (
              <p className="muted" style={{ fontSize: 12 }}>
                Open an image to set its dimensions.
              </p>
            ) : (
              <>
                <Segmented
                  full
                  value={mode}
                  onChange={(m) => {
                    setMode(m)
                    if (m === 'percent') applyPercent(percent)
                  }}
                  options={[
                    { value: 'pixels', label: 'Pixels' },
                    { value: 'percent', label: 'Percent' },
                  ]}
                />
                {mode === 'pixels' ? (
                  <div className="tl-2col">
                    <NumberField label="Width" value={Math.round(width)} onChange={setW} min={1} max={12000} suffix="px" />
                    <NumberField label="Height" value={Math.round(height)} onChange={setH} min={1} max={12000} suffix="px" />
                  </div>
                ) : (
                  <>
                    <Slider
                      label="Scale"
                      value={percent}
                      min={5}
                      max={400}
                      onChange={applyPercent}
                      format={(v) => `${v}%`}
                    />
                    <div className="tl-2col">
                      <NumberField label="Width" value={Math.round(width)} onChange={setW} min={1} max={12000} suffix="px" />
                      <NumberField label="Height" value={Math.round(height)} onChange={setH} min={1} max={12000} suffix="px" />
                    </div>
                  </>
                )}
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 9,
                    fontSize: 12,
                    color: 'var(--paper-dim)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={lock}
                    onChange={(e) => setLock(e.target.checked)}
                  />
                  <Icon name={lock ? 'lock' : 'unlock'} size={12} />
                  Lock aspect ratio
                </label>
                <div className="tl-group">
                  <span className="tl-group-title">Social presets</span>
                  <div className="tl-chips">
                    {PRESETS.map((p) => (
                      <button
                        key={p.label}
                        className={`tl-chip ${width === p.w && height === p.h ? 'on' : ''}`}
                        onClick={() => applyPreset(p.w, p.h)}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </Panel>

          <Panel title="Output" icon="settings">
            <SelectField
              label="Format"
              value={format}
              onChange={setFormat}
              options={[
                { value: 'image/png', label: 'PNG · lossless, alpha' },
                { value: 'image/jpeg', label: 'JPEG · small photos' },
                { value: 'image/webp', label: 'WebP · modern + alpha' },
              ]}
            />
            {qualityFields}
            {format === 'image/jpeg' && (
              <Field label="Matte colour" hint="JPEG has no transparency">
                <div className="tl-color">
                  <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} />
                  <span>{bg}</span>
                </div>
              </Field>
            )}
          </Panel>

          <ExportCard
            filename={filename}
            onFilename={setFilename}
            ext={mimeExt[format]}
            onExport={exportImage}
            busy={busy}
            disabled={!data}
            sizeHint={lastSize ? formatBytes(lastSize) : data ? 'lossless quality' : undefined}
            label="Download resized image"
          />
        </aside>
      </div>
    </ToolPage>
  )
}
