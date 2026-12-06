import { useEffect, useMemo, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { toBlob } from '../lib/render'
import {
  applyAlpha,
  computeMatte,
  paintMask,
  type BrushStroke,
  type MatteParams,
} from '../lib/matte'
import { downloadBlob, formatBytes, makeCanvas, safeName } from '../lib/utils'
import { Icon, Segmented, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import { Dropzone, ExportCard, Note, Panel, Stage, useImageFile } from './ui'

const tool = getTool('background-remover')!
const WORK_MAX = 1800
const MAX_EXPORT_PIXELS = 12_000_000

type Work = { canvas: HTMLCanvasElement; image: ImageData; width: number; height: number }

type Backdrop = 'transparent' | 'color' | 'gradient' | 'blur'

export default function BackgroundRemoverTool() {
  const { data, load, reset, error } = useImageFile()
  const [work, setWork] = useState<Work | null>(null)
  const [params, setParams] = useState<MatteParams>({
    mode: 'auto',
    tolerance: 48,
    feather: 34,
    edge: 0,
    keyColor: '#00b140',
    decontaminate: true,
  })
  const [baseAlpha, setBaseAlpha] = useState<Uint8ClampedArray | null>(null)
  const [maskVersion, setMaskVersion] = useState(0)
  const [processing, setProcessing] = useState(false)
  const [ms, setMs] = useState(0)
  const [brushMode, setBrushMode] = useState<'keep' | 'remove'>('remove')
  const [brushSize, setBrushSize] = useState(40)
  const [showMask, setShowMask] = useState(false)
  const [compare, setCompare] = useState(false)
  const [backdrop, setBackdrop] = useState<Backdrop>('transparent')
  const [bgColor, setBgColor] = useState('#f4f1ea')
  const [bgColor2, setBgColor2] = useState('#c8ff4d')
  const [busy, setBusy] = useState(false)
  const [filename, setFilename] = useState('cutout')
  const alphaRef = useRef<Uint8ClampedArray | null>(null)
  const strokesRef = useRef<BrushStroke[]>([])
  const painting = useRef(false)
  const previewRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!data) return
    const scale = Math.min(1, WORK_MAX / Math.max(data.width, data.height))
    const w = Math.max(1, Math.round(data.width * scale))
    const h = Math.max(1, Math.round(data.height * scale))
    const canvas = makeCanvas(w, h)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(data.img, 0, 0, w, h)
    const image = ctx.getImageData(0, 0, w, h)
    setWork({ canvas, image, width: w, height: h })
    setBaseAlpha(null)
    alphaRef.current = null
    strokesRef.current = []
    setMaskVersion((v) => v + 1)
    setCompare(false)
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-cutout')
  }, [data])

  useEffect(() => {
    if (!work) return
    setProcessing(true)
    const id = window.setTimeout(() => {
      const t0 = performance.now()
      const result = computeMatte(work.image, params)
      setBaseAlpha(result.alpha)
      alphaRef.current = result.alpha
      strokesRef.current = []
      setMs(performance.now() - t0)
      setMaskVersion((v) => v + 1)
      setProcessing(false)
    }, 60)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [work, params])

  /* composite + paint preview */
  useEffect(() => {
    const canvas = previewRef.current
    if (!canvas || !work) return
    canvas.width = work.width
    canvas.height = work.height
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, canvas.width, canvas.height)

    if (compare) {
      ctx.drawImage(work.canvas, 0, 0)
      return
    }
    if (showMask) {
      const alpha = alphaRef.current
      if (alpha) {
        const img = ctx.createImageData(work.width, work.height)
        for (let i = 0, p = 0; i < alpha.length; i++, p += 4) {
          img.data[p] = 255
          img.data[p + 1] = 255
          img.data[p + 2] = 255
          img.data[p + 3] = alpha[i]
        }
        ctx.putImageData(img, 0, 0)
      }
      return
    }

    if (backdrop === 'color') {
      ctx.fillStyle = bgColor
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    } else if (backdrop === 'gradient') {
      const g = ctx.createLinearGradient(0, 0, canvas.width, canvas.height)
      g.addColorStop(0, bgColor)
      g.addColorStop(1, bgColor2)
      ctx.fillStyle = g
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    } else if (backdrop === 'blur') {
      ctx.save()
      ctx.filter = 'blur(26px)'
      ctx.drawImage(work.canvas, -30, -30, canvas.width + 60, canvas.height + 60)
      ctx.restore()
      ctx.fillStyle = 'rgba(0,0,0,0.18)'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }

    const alpha = alphaRef.current
    if (!alpha) {
      ctx.drawImage(work.canvas, 0, 0)
      return
    }
    const subject = applyAlpha(work.image, alpha)
    const tmp = makeCanvas(work.width, work.height)
    tmp.getContext('2d')!.putImageData(subject, 0, 0)
    ctx.drawImage(tmp, 0, 0)
  }, [work, baseAlpha, maskVersion, backdrop, bgColor, bgColor2, showMask, compare])

  const alphaNow = () => alphaRef.current

  const brushAt = (clientX: number, clientY: number) => {
    const canvas = previewRef.current
    const workRef = work
    if (!canvas || !workRef) return
    const rect = canvas.getBoundingClientRect()
    const x = ((clientX - rect.left) / rect.width) * workRef.width
    const y = ((clientY - rect.top) / rect.height) * workRef.height
    const radius = (brushSize / 100) * Math.min(workRef.width, workRef.height) * 0.32
    const stroke: BrushStroke = { x, y, radius: Math.max(2, radius), mode: brushMode }
    strokesRef.current.push(stroke)
    if (alphaRef.current) alphaRef.current = paintMask(alphaRef.current, workRef.width, workRef.height, [stroke])
    setMaskVersion((v) => v + 1)
  }

  const previewAlpha = () => {
    return alphaRef.current
  }

  const exportPng = async (withBackdrop: boolean) => {
    const workRef = work
    const alpha = previewAlpha()
    if (!data || !workRef || !alpha) return
    setBusy(true)
    try {
      // Detection runs on a downscaled working copy for speed. The export is
      // composited at the photo's own resolution with a high-quality mask scale.
      // Keep a hard memory ceiling on very large phone/DSLR images. The result
      // still dwarfs the old 1800 px preview cap and reports its real size.
      const scale = Math.min(
        1,
        Math.sqrt(MAX_EXPORT_PIXELS / Math.max(1, data.width * data.height)),
      )
      const srcW = Math.max(1, Math.round(data.width * scale))
      const srcH = Math.max(1, Math.round(data.height * scale))
      const mask = makeCanvas(workRef.width, workRef.height)
      const mctx = mask.getContext('2d')!
      const maskData = mctx.createImageData(workRef.width, workRef.height)
      for (let i = 0; i < alpha.length; i++) {
        const p = i * 4
        maskData.data[p] = 255
        maskData.data[p + 1] = 255
        maskData.data[p + 2] = 255
        maskData.data[p + 3] = alpha[i]
      }
      mctx.putImageData(maskData, 0, 0)

      const subject = makeCanvas(srcW, srcH)
      const sctx = subject.getContext('2d')!
      sctx.imageSmoothingQuality = 'high'
      sctx.drawImage(data.img, 0, 0, srcW, srcH)
      sctx.globalCompositeOperation = 'destination-in'
      sctx.drawImage(mask, 0, 0, srcW, srcH)
      sctx.globalCompositeOperation = 'source-over'

      const out = makeCanvas(srcW, srcH)
      const ctx = out.getContext('2d')!
      if (withBackdrop && backdrop !== 'transparent') {
        if (backdrop === 'color') {
          ctx.fillStyle = bgColor
          ctx.fillRect(0, 0, out.width, out.height)
        } else if (backdrop === 'gradient') {
          const g = ctx.createLinearGradient(0, 0, out.width, out.height)
          g.addColorStop(0, bgColor)
          g.addColorStop(1, bgColor2)
          ctx.fillStyle = g
          ctx.fillRect(0, 0, out.width, out.height)
        } else if (backdrop === 'blur') {
          ctx.save()
          ctx.filter = 'blur(40px)'
          ctx.drawImage(data.img, -50, -50, out.width + 100, out.height + 100)
          ctx.restore()
        }
      }
      ctx.drawImage(subject, 0, 0)
      const blob = await toBlob(out, withBackdrop ? 'image/jpeg' : 'image/png', 0.94)
      downloadBlob(blob, safeName(filename + (withBackdrop ? '-composed' : ''), withBackdrop ? 'jpg' : 'png'))
      toast(`Cutout exported at ${srcW}×${srcH} · ${formatBytes(blob.size)}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export failed.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  const wipe = () => {
    setBaseAlpha(null)
    alphaRef.current = null
    strokesRef.current = []
    setMaskVersion((v) => v + 1)
    setParams((p) => ({ ...p }))
  }

  const subjectCoverage = useMemo(() => {
    const alpha = alphaNow()
    if (!alpha) return 0
    let count = 0
    for (let i = 0; i < alpha.length; i += 17) if (alpha[i] > 128) count++
    return Math.round((count / Math.ceil(alpha.length / 17)) * 100)
  }, [maskVersion, baseAlpha])

  return (
    <ToolPage
      tool={tool}
      badges={[
        { label: 'Alpha PNG', icon: 'wand' },
        { label: 'Brush refine', icon: 'brush' },
        { label: 'No model download', icon: 'cloudOff' },
      ]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="image/*"
                title="Drop a photo to cut out"
                hint="The background model is learned from your photo’s edges — perfect for studio, plain and gradient backdrops. Then brush any leftovers away."
                formats={['JPG', 'PNG', 'WEBP']}
                icon="wand"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="wand" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <button
                      className={`btn btn-sm ${compare ? 'btn-outline' : 'btn-ghost'}`}
                      onClick={() => setCompare((v) => !v)}
                    >
                      <Icon name="eye" size={13} /> {compare ? 'Cutout' : 'Original'}
                    </button>
                    <button
                      className={`btn btn-sm ${showMask ? 'btn-outline' : 'btn-ghost'}`}
                      onClick={() => setShowMask((v) => !v)}
                    >
                      <Icon name="contrast" size={13} /> Mask
                    </button>
                    <button className="btn btn-ghost btn-sm" onClick={reset}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">
                      <Icon name="crop" size={11} /> {data.width}×{data.height}
                    </span>
                    <span className="tl-dot" />
                    <span>{subjectCoverage}% kept</span>
                    <span className="spacer" />
                    <span>{processing ? 'analysing…' : `${Math.round(ms)} ms`}</span>
                  </>
                }
              >
                <div className="matte-stage">
                  <canvas
                    ref={previewRef}
                    className="matte-canvas"
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId)
                      painting.current = true
                      brushAt(e.clientX, e.clientY)
                    }}
                    onPointerMove={(e) => {
                      if (painting.current) brushAt(e.clientX, e.clientY)
                    }}
                    onPointerUp={() => (painting.current = false)}
                    onPointerLeave={() => (painting.current = false)}
                  />
                  {processing && (
                    <span className="matte-busy">
                      <Icon name="cpu" size={12} /> finding the subject…
                    </span>
                  )}
                </div>
              </Stage>

              <div className="tl-2col" style={{ gap: 10 }}>
                <div className="brush-modes">
                  <button
                    className={`tl-chip-card ${brushMode === 'remove' ? 'on' : ''}`}
                    onClick={() => setBrushMode('remove')}
                  >
                    <Icon name="x" size={13} /> Erase
                  </button>
                  <button
                    className={`btn btn-outline btn-sm`}
                    style={{ height: 'auto', padding: '8px 9px', justifyContent: 'center' }}
                    onClick={() => {
                      strokesRef.current = []
                      alphaRef.current = baseAlpha
                      setMaskVersion((v) => v + 1)
                    }}
                  >
                    <Icon name="rotate" size={13} /> Reset brush
                  </button>
                </div>
                <Note icon="brush">
                  Drag on the preview to erase or restore. Detection runs at up to 1800 px for
                  speed; the download is composited at the photo's full resolution.
                </Note>
              </div>
            </>
          )}
        </div>

        <aside className="tl-side">
          {data && (
            <>
              <Panel title="Subject detection" icon="wand" right={processing ? 'working' : `${Math.round(ms)} ms`}>
                <Segmented
                  full
                  value={params.mode}
                  onChange={(mode) => setParams((p) => ({ ...p, mode }))}
                  options={[
                    { value: 'auto', label: 'Auto' },
                    { value: 'chroma', label: 'Chroma key' },
                  ]}
                />
                {params.mode === 'chroma' ? (
                  <>
                    <div className="field">
                      <span className="field-label">Key colour</span>
                      <div className="tl-color">
                        <input
                          type="color"
                          value={params.keyColor}
                          onChange={(e) => setParams((p) => ({ ...p, keyColor: e.target.value }))}
                        />
                        <span>{params.keyColor}</span>
                      </div>
                    </div>
                    <div className="tl-swatch-row">
                      {['#00b140', '#0047bb', '#ff00ff', '#ffffff'].map((c) => (
                        <button
                          key={c}
                          className="tl-swatch"
                          style={{ background: c }}
                          onClick={() => setParams((p) => ({ ...p, keyColor: c }))}
                          aria-label={`Key ${c}`}
                        />
                      ))}
                    </div>
                  </>
                ) : null}
                <Slider
                  label={params.mode === 'auto' ? 'Background tolerance' : 'Chroma tolerance'}
                  value={params.tolerance}
                  min={0}
                  max={100}
                  onChange={(tolerance) => setParams((p) => ({ ...p, tolerance }))}
                  format={(v) => `${v}`}
                />
                <Slider
                  label="Edge feather"
                  value={params.feather}
                  min={0}
                  max={100}
                  onChange={(feather) => setParams((p) => ({ ...p, feather }))}
                  format={(v) => `${v}`}
                />
                <Slider
                  label="Grow / shrink edge"
                  value={params.edge}
                  min={-50}
                  max={50}
                  onChange={(edge) => setParams((p) => ({ ...p, edge }))}
                  format={(v) => (v === 0 ? '0' : v > 0 ? `+${v}` : `${v}`)}
                />
                <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 12, color: 'var(--paper-dim)' }}>
                  <input
                    type="checkbox"
                    className="checkbox"
                    checked={params.decontaminate}
                    onChange={(e) => setParams((p) => ({ ...p, decontaminate: e.target.checked }))}
                  />
                  Clean colour fringes
                </label>
                <button className="btn btn-outline btn-sm" onClick={wipe}>
                  <Icon name="rotate" size={13} /> Re-detect subject
                </button>
              </Panel>

              <Panel title="Backdrop" icon="image">
                <div className="matte-swatches">
                  {(
                    [
                      ['transparent', 'Transparent', ''],
                      ['color', 'Solid colour', bgColor],
                      ['gradient', 'Gradient', `linear-gradient(135deg, ${bgColor}, ${bgColor2})`],
                      ['blur', 'Blurred photo', ''],
                    ] as [Backdrop, string, string][]
                  ).map(([id, label, swatch]) => (
                    <button
                      key={id}
                      className={`matte-swatch ${backdrop === id ? 'on' : ''}`}
                      onClick={() => setBackdrop(id)}
                    >
                      <i
                        style={{
                          background:
                            id === 'transparent'
                              ? 'repeating-conic-gradient(#2a2a33 0 25%, #14141a 0 50%) 0 0/8px 8px'
                              : swatch || 'rgba(255,255,255,0.2)',
                        }}
                      />
                      {label}
                    </button>
                  ))}
                </div>
                {(backdrop === 'color' || backdrop === 'gradient') && (
                  <div className="tl-2col">
                    <div className="tl-color">
                      <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} />
                      <span>{bgColor}</span>
                    </div>
                    {backdrop === 'gradient' && (
                      <div className="tl-color">
                        <input type="color" value={bgColor2} onChange={(e) => setBgColor2(e.target.value)} />
                        <span>{bgColor2}</span>
                      </div>
                    )}
                  </div>
                )}
                <button
                  className="btn btn-outline btn-sm"
                  onClick={() => setBackdrop('transparent')}
                  disabled={backdrop === 'transparent'}
                >
                  <Icon name="square" size={12} /> Clear backdrop
                </button>
              </Panel>

              <Panel title="Brush" icon="brush" right={`${brushSize}px`}>
                <Slider
                  label="Radius"
                  value={brushSize}
                  min={2}
                  max={100}
                  onChange={setBrushSize}
                  format={(v) => `${v}`}
                />
                <div className="brush-modes">
                  <button
                    className={`tl-chip-card ${brushMode === 'remove' ? 'on' : ''}`}
                    onClick={() => setBrushMode('remove')}
                  >
                    <Icon name="x" size={13} /> Erase
                  </button>
                  <button
                    className={`tl-chip-card ${brushMode === 'keep' ? 'on' : ''}`}
                    onClick={() => setBrushMode('keep')}
                  >
                    <Icon name="brush" size={13} /> Restore
                  </button>
                </div>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    strokesRef.current = []
                    alphaRef.current = baseAlpha
                    setMaskVersion((v) => v + 1)
                  }}
                >
                  <Icon name="rotate" size={12} /> Clear brush strokes
                </button>
              </Panel>
            </>
          )}

          <ExportCard
            filename={filename}
            onFilename={setFilename}
            ext="png"
            onExport={() => exportPng(false)}
            busy={busy}
            disabled={!baseAlpha}
            label="Download transparent PNG"
          >
            {backdrop !== 'transparent' && (
              <button className="btn btn-outline btn-sm btn-block" onClick={() => exportPng(true)} disabled={busy}>
                <Icon name="image" size={13} /> Download with backdrop
              </button>
            )}
          </ExportCard>
          <Note tone="warn" icon="info">
            This remover is fully local and model-free: it separates the subject by learning colour
            from the frame edge. Busy or very similar backgrounds may need a few brush strokes. Very
            large photos are capped at 12 MP in the download to keep memory in check.
          </Note>
        </aside>
      </div>
    </ToolPage>
  )
}
