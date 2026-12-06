import { useEffect, useMemo, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { mimeExt, mimeLabel, supportsMime, toBlob, type ExportMime } from '../lib/render'
import { downloadBlob, formatBytes, makeCanvas, safeName } from '../lib/utils'
import { Icon, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import {
  Dropzone,
  ExportCard,
  Note,
  NumberField,
  Panel,
  Stage,
  useImageFile,
  useObjectUrl,
} from './ui'

const tool = getTool('image-convert')!

const ALL: { value: ExportMime; label: string }[] = [
  { value: 'image/png', label: mimeLabel['image/png'] },
  { value: 'image/jpeg', label: mimeLabel['image/jpeg'] },
  { value: 'image/webp', label: mimeLabel['image/webp'] },
  { value: 'image/avif', label: mimeLabel['image/avif'] },
]

export default function ImageConvertTool() {
  const { data, load, reset, error } = useImageFile()
  const [format, setFormat] = useState<ExportMime>('image/webp')
  const [quality, setQuality] = useState(88)
  const [maxDim, setMaxDim] = useState(0)
  const [bg, setBg] = useState('#ffffff')
  const [result, setResult] = useState<{ blob: Blob; w: number; h: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [filename, setFilename] = useState('converted-image')
  const url = useObjectUrl(result?.blob)

  const formats = useMemo(() => ALL.filter((f) => supportsMime(f.value)), [])

  useEffect(() => {
    if (!data) return
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-converted')
    setResult(null)
  }, [data])

  const dims = useMemo(() => {
    if (!data) return { w: 0, h: 0 }
    if (!maxDim || Math.max(data.width, data.height) <= maxDim) return { w: data.width, h: data.height }
    const s = maxDim / Math.max(data.width, data.height)
    return { w: Math.round(data.width * s), h: Math.round(data.height * s) }
  }, [data, maxDim])

  const convert = async () => {
    if (!data) return
    setBusy(true)
    try {
      const canvas = makeCanvas(dims.w, dims.h)
      const ctx = canvas.getContext('2d')!
      if (format === 'image/jpeg') {
        ctx.fillStyle = bg
        ctx.fillRect(0, 0, dims.w, dims.h)
      }
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(data.img, 0, 0, data.width, data.height, 0, 0, dims.w, dims.h)
      const blob = await toBlob(canvas, format, quality / 100)
      setResult({ blob, w: dims.w, h: dims.h })
      downloadBlob(blob, safeName(filename, mimeExt[format]))
      toast(`Converted to ${mimeExt[format].toUpperCase()} · ${formatBytes(blob.size)}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Conversion failed.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <ToolPage tool={tool} badges={[{ label: 'PNG · JPG · WebP · AVIF', icon: 'convert' }, { label: 'Local only', icon: 'shield' }]}>
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="image/*"
                title="Drop an image to convert"
                hint="Keep the pixels and change the container. AVIF appears only when this browser can encode it."
                formats={formats.map((f) => mimeExt[f.value])}
                icon="convert"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="convert" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge">{data.file.type.split('/')[1]?.toUpperCase() ?? 'IMAGE'}</span>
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
                    <span>to {mimeExt[format].toUpperCase()}</span>
                    <span className="spacer" />
                    <span>{formatBytes(data.file.size)} in</span>
                    {result && <span>· {formatBytes(result.blob.size)} out</span>}
                  </>
                }
              >
                <div className="compress-stage">
                  {url ? <img src={url} alt="Converted preview" /> : <img src={data.url} alt="Original" />}
                </div>
              </Stage>
              <Note icon="info">
                Transparency is preserved in PNG, WebP and AVIF. JPEG has no alpha channel, so a matte
                colour is painted behind the image.
              </Note>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Output format" icon="convert">
            <div className="tl-chip-grid">
              {formats.map((f) => (
                <button
                  key={f.value}
                  className={`tl-chip-card ${format === f.value ? 'on' : ''}`}
                  onClick={() => setFormat(f.value)}
                >
                  <Icon name={f.value === 'image/png' ? 'image' : f.value === 'image/jpeg' ? 'image' : 'sparkle'} size={13} />
                  {mimeExt[f.value].toUpperCase()}
                </button>
              ))}
            </div>
            {format !== 'image/png' && (
              <Slider
                label="Quality"
                value={quality}
                min={30}
                max={100}
                onChange={setQuality}
                format={(v) => `${v}%`}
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
            {format === 'image/jpeg' && (
              <div className="field">
                <span className="field-label">Matte colour</span>
                <div className="tl-color">
                  <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} />
                  <span>{bg}</span>
                </div>
              </div>
            )}
          </Panel>

          <ExportCard
            filename={filename}
            onFilename={setFilename}
            ext={mimeExt[format]}
            onExport={convert}
            busy={busy}
            disabled={!data}
            label={`Convert to ${mimeExt[format].toUpperCase()}`}
            sizeHint={result ? formatBytes(result.blob.size) : undefined}
          />
        </aside>
      </div>
    </ToolPage>
  )
}
