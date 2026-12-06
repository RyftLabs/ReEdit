import { useEffect, useMemo, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { mimeExt, toBlob, type ExportMime } from '../lib/render'
import { downloadBlob, formatBytes, makeCanvas, safeName } from '../lib/utils'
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
  useObjectUrl,
} from './ui'

const tool = getTool('image-compress')!

type Result = { blob: Blob; width: number; height: number }

async function encodeAt(
  img: HTMLImageElement,
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
  mime: ExportMime,
  quality: number,
): Promise<Blob> {
  const canvas = makeCanvas(targetW, targetH)
  const ctx = canvas.getContext('2d')!
  if (mime === 'image/jpeg') {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, targetW, targetH)
  }
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, srcW, srcH, 0, 0, targetW, targetH)
  return toBlob(canvas, mime, quality)
}

async function compressToTarget(
  img: HTMLImageElement,
  sw: number,
  sh: number,
  mime: ExportMime,
  targetBytes: number,
  startW: number,
  startH: number,
): Promise<{ blob: Blob; width: number; height: number }> {
  let w = startW
  let h = startH
  const candidates: { blob: Blob; width: number; height: number }[] = []
  for (let attempt = 0; attempt < 4; attempt++) {
    let lo = 0.15
    let hi = 0.96
    let localBest: Blob | null = null
    for (let i = 0; i < 9; i++) {
      const q = (lo + hi) / 2
      const blob = await encodeAt(img, sw, sh, w, h, mime, q)
      if (blob.size <= targetBytes) {
        localBest = blob
        lo = q
      } else {
        hi = q
      }
    }
    if (localBest) {
      candidates.push({ blob: localBest, width: w, height: h })
      break
    }
    // still too large at the lowest quality — step the dimensions down
    w = Math.max(64, Math.round(w * 0.82))
    h = Math.max(64, Math.round(h * 0.82))
  }
  if (!candidates.length) {
    const blob = await encodeAt(img, sw, sh, w, h, mime, 0.3)
    candidates.push({ blob, width: w, height: h })
  }
  return candidates.sort((a, b) => b.blob.size - a.blob.size)[0]
}

export default function ImageCompressTool() {
  const { data, load, reset, error } = useImageFile()
  const [format, setFormat] = useState<ExportMime>('image/jpeg')
  const [quality, setQuality] = useState(76)
  const [targetMode, setTargetMode] = useState(false)
  const [targetKb, setTargetKb] = useState(200)
  const [maxDim, setMaxDim] = useState(0)
  const [result, setResult] = useState<Result | null>(null)
  const [busy, setBusy] = useState(false)
  const [filename, setFilename] = useState('compressed-image')
  const resultUrl = useObjectUrl(result?.blob)
  const timer = useRef<number | null>(null)
  const jobRef = useRef(0)

  useEffect(() => {
    if (!data) return
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-compressed')
    setResult(null)
    setMaxDim(0)
  }, [data])

  const dims = useMemo(() => {
    if (!data) return { w: 0, h: 0 }
    if (!maxDim || Math.max(data.width, data.height) <= maxDim) return { w: data.width, h: data.height }
    const scale = maxDim / Math.max(data.width, data.height)
    return { w: Math.round(data.width * scale), h: Math.round(data.height * scale) }
  }, [data, maxDim])

  const run = async () => {
    if (!data) return
    const job = ++jobRef.current
    setBusy(true)
    try {
      let r: Result
      if (targetMode && format !== 'image/png') {
        const target = Math.max(8, targetKb) * 1024
        const found = await compressToTarget(
          data.img,
          data.width,
          data.height,
          format,
          target,
          dims.w,
          dims.h,
        )
        r = found
      } else {
        const blob = await encodeAt(
          data.img,
          data.width,
          data.height,
          dims.w,
          dims.h,
          format,
          quality / 100,
        )
        r = { blob, width: dims.w, height: dims.h }
      }
      if (job === jobRef.current) setResult(r)
    } catch (e) {
      if (job === jobRef.current) toast(e instanceof Error ? e.message : 'Compression failed.', { error: true })
    } finally {
      if (job === jobRef.current) setBusy(false)
    }
  }

  useEffect(() => {
    if (!data) return
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      void run()
    }, 260)
    return () => {
      if (timer.current) window.clearTimeout(timer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, format, quality, targetMode, targetKb, dims.w, dims.h])

  const download = () => {
    if (!result) return
    downloadBlob(result.blob, safeName(filename, mimeExt[format]))
    toast('Compressed image downloaded')
  }

  const savings = data && result ? Math.round((1 - result.blob.size / data.file.size) * 100) : 0

  return (
    <ToolPage
      tool={tool}
      badges={[{ label: 'Target KB', icon: 'compress' }, { label: 'Before / after', icon: 'image' }]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="image/*"
                title="Drop an image to compress"
                hint="Set a quality level or an exact KB target. The compressor searches locally for the best setting that fits."
                formats={['JPG', 'PNG', 'WEBP']}
                icon="compress"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="compress" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge badge-acid">{formatBytes(data.file.size)} original</span>
                    <button className="btn btn-ghost btn-sm" onClick={reset}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">
                      <Icon name="image" size={11} /> {dims.w}×{dims.h}
                    </span>
                    <span className="tl-dot" />
                    <span>{format.replace('image/', '').toUpperCase()}</span>
                    <span className="spacer" />
                    {result && (
                      <span style={{ color: 'var(--acid)' }}>
                        {formatBytes(result.blob.size)} · {savings > 0 ? `−${savings}%` : 'larger'}
                      </span>
                    )}
                  </>
                }
              >
                <div className="compress-stage">
                  {resultUrl ? (
                    <img src={resultUrl} alt="Compressed preview" />
                  ) : (
                    <img src={data.url} alt="Original preview" />
                  )}
                </div>
              </Stage>

              <div className="compress-stats">
                <div>
                  <span>Before</span>
                  <b>{formatBytes(data.file.size)}</b>
                  <em>
                    {data.width}×{data.height}
                  </em>
                </div>
                <div className="compress-arrow">
                  <Icon name="arrowRight" size={16} />
                  <span>{savings > 0 ? `−${savings}%` : '—'}</span>
                </div>
                <div>
                  <span>After</span>
                  <b style={{ color: 'var(--acid)' }}>
                    {result ? formatBytes(result.blob.size) : 'calculating…'}
                  </b>
                  <em>{result ? `${result.width}×${result.height}` : '—'}</em>
                </div>
              </div>

              <Note icon="info">
                {targetMode
                  ? 'The encoder tests quality levels locally until the file fits your target. If even the lowest quality is too big, it steps the resolution down too.'
                  : 'Lower quality settings shrink the file dramatically with little visible difference for photos. PNG is lossless, so the quality slider does not apply.'}
              </Note>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Compression" icon="compress">
            <SelectField
              label="Format"
              value={format}
              onChange={setFormat}
              options={[
                { value: 'image/jpeg', label: 'JPEG · best for photos' },
                { value: 'image/webp', label: 'WebP · smaller' },
                { value: 'image/png', label: 'PNG · lossless' },
              ]}
            />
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
                checked={targetMode}
                onChange={(e) => setTargetMode(e.target.checked)}
                disabled={format === 'image/png'}
              />
              Target an exact file size
            </label>
            {targetMode ? (
              <NumberField
                label="Target size"
                value={targetKb}
                onChange={setTargetKb}
                min={8}
                max={50000}
                suffix="KB"
              />
            ) : (
              <Slider
                label="Quality"
                value={quality}
                min={20}
                max={100}
                onChange={setQuality}
                format={(v) => `${v}%`}
                disabled={format === 'image/png'}
              />
            )}
            <NumberField
              label="Max side"
              value={maxDim}
              onChange={setMaxDim}
              min={0}
              max={8000}
              step={100}
              suffix="px · 0 = keep"
            />
            <div className="tl-chips">
              {[0, 1280, 1920, 2560].map((d) => (
                <button
                  key={d}
                  className={`tl-chip ${maxDim === d ? 'on' : ''}`}
                  onClick={() => setMaxDim(d)}
                >
                  {d === 0 ? 'Keep size' : `${d}px`}
                </button>
              ))}
            </div>
          </Panel>

          <ExportCard
            filename={filename}
            onFilename={setFilename}
            ext={mimeExt[format]}
            onExport={download}
            busy={busy}
            disabled={!result}
            sizeHint={result ? formatBytes(result.blob.size) : undefined}
            label="Download compressed"
          />
        </aside>
      </div>
    </ToolPage>
  )
}
