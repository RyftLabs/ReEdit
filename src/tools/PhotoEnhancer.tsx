import { useEffect, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { mimeExt, toBlob, type ExportMime } from '../lib/render'
import { addVignette, drawHighQuality } from '../lib/render'
import { clamp, downloadBlob, formatBytes, makeCanvas, safeName } from '../lib/utils'
import { Icon, Segmented, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import { Dropzone, ExportCard, Note, Panel, Stage, useImageFile } from './ui'

const tool = getTool('photo-enhancer')!

type Adj = {
  exposure: number
  contrast: number
  saturation: number
  warmth: number
  clarity: number
  vignette: number
}

const NEUTRAL: Adj = {
  exposure: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  clarity: 0,
  vignette: 0,
}

const QUICK: { name: string; adj: Adj }[] = [
  { name: 'Natural', adj: { exposure: 6, contrast: 6, saturation: 8, warmth: 2, clarity: 18, vignette: 0 } },
  { name: 'Bright & airy', adj: { exposure: 20, contrast: 4, saturation: 6, warmth: 4, clarity: 10, vignette: 0 } },
  { name: 'Punchy', adj: { exposure: 4, contrast: 22, saturation: 18, warmth: 2, clarity: 32, vignette: 14 } },
  { name: 'Warm film', adj: { exposure: 8, contrast: 10, saturation: 12, warmth: 26, clarity: 20, vignette: 22 } },
  { name: 'Cool editorial', adj: { exposure: 2, contrast: 16, saturation: 4, warmth: -22, clarity: 26, vignette: 10 } },
  { name: 'Soft portrait', adj: { exposure: 12, contrast: -4, saturation: 4, warmth: 8, clarity: -10, vignette: 12 } },
]

function drawEnhance(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
  adj: Adj,
) {
  const brightness = 1 + adj.exposure / 130
  const contrast = 1 + adj.contrast / 140
  const saturation = 1 + adj.saturation / 110
  const hue = -adj.warmth * 0.14
  const sepia = adj.warmth > 0 ? Math.min(0.32, adj.warmth / 260) : 0
  ctx.save()
  ctx.filter = `brightness(${brightness.toFixed(3)}) contrast(${contrast.toFixed(3)}) saturate(${saturation.toFixed(3)}) hue-rotate(${hue.toFixed(1)}deg) sepia(${sepia.toFixed(3)})`
  drawHighQuality(ctx, source, sw, sh, dw, dh)
  ctx.restore()

  if (Math.abs(adj.clarity) > 2) {
    const blurred = makeCanvas(dw, dh)
    const bctx = blurred.getContext('2d')!
    bctx.filter = `blur(${Math.max(1, Math.min(dw, dh) / 260)}px)`
    bctx.drawImage(source, 0, 0, dw, dh)
    ctx.save()
    const amount = Math.min(0.5, Math.abs(adj.clarity) / 220)
    if (adj.clarity > 0) {
      ctx.globalCompositeOperation = 'overlay'
      ctx.globalAlpha = amount
    } else {
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = amount * 0.6
    }
    ctx.drawImage(blurred, 0, 0)
    ctx.restore()
  }

  if (adj.vignette > 0) addVignette(ctx, dw, dh, (adj.vignette / 100) * 0.7)
}

export default function PhotoEnhancerTool() {
  const { data, load, reset, error } = useImageFile()
  const [adj, setAdj] = useState<Adj>(NEUTRAL)
  const [format, setFormat] = useState<ExportMime>('image/jpeg')
  const [quality, setQuality] = useState(92)
  const [busy, setBusy] = useState(false)
  const [filename, setFilename] = useState('enhanced-photo')
  const [lastSize, setLastSize] = useState<number | null>(null)
  const [holdOriginal, setHoldOriginal] = useState(false)
  const [autoInfo, setAutoInfo] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!data) return
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-enhanced')
    setAdj(NEUTRAL)
    setLastSize(null)
    setAutoInfo(null)
  }, [data])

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
    if (holdOriginal) {
      drawHighQuality(ctx, data.img, data.width, data.height, previewW, previewH)
    } else {
      drawEnhance(ctx, data.img, data.width, data.height, previewW, previewH, adj)
    }
  }, [data, adj, previewW, previewH, holdOriginal])

  const autoGrade = () => {
    if (!data) return
    const c = makeCanvas(80, 80)
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(data.img, 0, 0, 80, 80)
    const px = ctx.getImageData(0, 0, 80, 80).data
    let luma = 0
    let lumaSq = 0
    let r = 0
    let g = 0
    let b = 0
    const n = 80 * 80
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const l = (0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2]) / 255
      luma += l
      lumaSq += l * l
      r += px[p]
      g += px[p + 1]
      b += px[p + 2]
    }
    const mean = luma / n
    const std = Math.sqrt(Math.max(0, lumaSq / n - mean * mean))
    const warmth = ((r - b) / n / 255) * 220
    const next: Adj = {
      exposure: clamp(Math.round((0.52 - mean) * 150), -24, 30),
      contrast: clamp(Math.round((0.19 - std) * 130), -8, 30),
      saturation: 10,
      warmth: clamp(Math.round(warmth), -20, 22),
      clarity: 22,
      vignette: 10,
    }
    setAdj(next)
    setAutoInfo(`mean ${Math.round(mean * 100)}% · contrast ${Math.round(std * 100)} · ${warmth > 8 ? 'warm' : warmth < -8 ? 'cool' : 'neutral'} cast`)
  }

  const exportImage = async () => {
    if (!data) return
    setBusy(true)
    try {
      const out = makeCanvas(data.width, data.height)
      const ctx = out.getContext('2d')!
      if (format === 'image/jpeg') {
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, data.width, data.height)
      }
      drawEnhance(ctx, data.img, data.width, data.height, data.width, data.height, adj)
      const blob = await toBlob(out, format, quality / 100)
      setLastSize(blob.size)
      downloadBlob(blob, safeName(filename, mimeExt[format]))
      toast(`Photo enhanced · ${formatBytes(blob.size)}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export failed.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  const slider = (key: keyof Adj, label: string, min: number, max: number) => (
    <Slider
      key={key}
      label={label}
      value={adj[key]}
      min={min}
      max={max}
      onChange={(v) => setAdj((a) => ({ ...a, [key]: v }))}
      format={(v) => (v > 0 ? `+${v}` : `${v}`)}
    />
  )

  return (
    <ToolPage
      tool={tool}
      badges={[{ label: 'Auto grade', icon: 'sparkle' }, { label: 'Local processing', icon: 'cpu' }]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="image/*"
                title="Drop a photo to enhance"
                hint="Auto-analyse exposure, contrast and colour cast, then fine-tune with the controls. Everything renders at full resolution."
                formats={['JPG', 'PNG', 'WEBP']}
                icon="sun"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="sun" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <button
                      className="btn btn-ghost btn-sm"
                      onPointerDown={() => setHoldOriginal(true)}
                      onPointerUp={() => setHoldOriginal(false)}
                      onPointerLeave={() => setHoldOriginal(false)}
                    >
                      <Icon name="eye" size={13} /> Hold for original
                    </button>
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
                    <span>{formatBytes(data.file.size)}</span>
                    <span className="spacer" />
                    {autoInfo && <span>{autoInfo}</span>}
                  </>
                }
              >
                <canvas ref={canvasRef} style={{ maxHeight: '56vh' }} />
              </Stage>
              <div
                className="tl-chips"
                style={{ justifyContent: 'flex-start' }}
              >
                {QUICK.map((q) => (
                  <button key={q.name} className="tl-chip" onClick={() => setAdj(q.adj)}>
                    {q.name}
                  </button>
                ))}
                <button
                  className="tl-chip on"
                  onClick={autoGrade}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <Icon name="sparkle" size={11} /> Auto grade
                </button>
              </div>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Light & colour" icon="sun" right={holdOriginal ? 'original' : 'live'}>
            {slider('exposure', 'Exposure', -50, 50)}
            {slider('contrast', 'Contrast', -50, 50)}
            {slider('saturation', 'Saturation', -50, 50)}
            {slider('warmth', 'Temperature', -50, 50)}
          </Panel>
          <Panel title="Finish" icon="sparkle">
            <Slider
              label="Clarity"
              value={adj.clarity}
              min={-20}
              max={100}
              onChange={(clarity) => setAdj((a) => ({ ...a, clarity }))}
              format={(v) => `${v}`}
            />
            <Slider
              label="Vignette"
              value={adj.vignette}
              min={0}
              max={100}
              onChange={(vignette) => setAdj((a) => ({ ...a, vignette }))}
              format={(v) => `${v}`}
            />
            <button
              className="btn btn-outline btn-sm"
              onClick={() => {
                setAdj(NEUTRAL)
                setAutoInfo(null)
              }}
            >
              <Icon name="rotate" size={13} /> Reset all
            </button>
          </Panel>
          <Panel title="Output" icon="settings">
            <Segmented
              full
              value={format}
              onChange={(f) => setFormat(f as ExportMime)}
              options={[
                { value: 'image/jpeg', label: 'JPEG' },
                { value: 'image/png', label: 'PNG' },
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
            label="Download enhanced photo"
          />
        </aside>
      </div>
    </ToolPage>
  )
}
