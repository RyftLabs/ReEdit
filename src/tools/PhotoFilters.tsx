import { useEffect, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { addGrain, addVignette, addWash, drawHighQuality, mimeExt, toBlob, type ExportMime } from '../lib/render'
import { buildFilter, lookById, LOOKS } from '../lib/looks'
import { downloadBlob, formatBytes, makeCanvas, safeName } from '../lib/utils'
import { Icon, Segmented, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import { Dropzone, ExportCard, Note, Panel, SelectField, Stage, useImageFile } from './ui'

const tool = getTool('photo-filters')!

export default function PhotoFiltersTool() {
  const { data, load, reset, error } = useImageFile()
  const [lookId, setLookId] = useState('cine-teal')
  const [intensity, setIntensity] = useState(85)
  const [grain, setGrain] = useState(0)
  const [vignette, setVignette] = useState(0)
  const [format, setFormat] = useState<ExportMime>('image/jpeg')
  const [quality, setQuality] = useState(92)
  const [busy, setBusy] = useState(false)
  const [filename, setFilename] = useState('filtered-image')
  const [lastSize, setLastSize] = useState<number | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!data) return
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-' + lookById(lookId).id)
    setLastSize(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])

  const previewW = data ? Math.min(1000, data.width) : 1
  const previewH = data ? Math.round((previewW * data.height) / Math.max(1, data.width)) : 1

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !data) return
    canvas.width = previewW
    canvas.height = previewH
    const ctx = canvas.getContext('2d')!
    const look = lookById(lookId)
    const t = intensity / 100
    ctx.save()
    ctx.filter = buildFilter(lookId, t)
    drawHighQuality(ctx, data.img, data.width, data.height, previewW, previewH)
    ctx.restore()
    if (look.wash) addWash(ctx, previewW, previewH, look.wash.color, look.wash.opacity * t, look.wash.mode)
    if (look.grain) addGrain(ctx, previewW, previewH, look.grain * t + grain / 400)
    addVignette(ctx, previewW, previewH, (look.vignette ?? 0) * t + vignette / 160)
  }, [data, lookId, intensity, grain, vignette, previewW, previewH])

  const exportImage = async () => {
    if (!data) return
    setBusy(true)
    try {
      const out = makeCanvas(data.width, data.height)
      const ctx = out.getContext('2d')!
      const look = lookById(lookId)
      const t = intensity / 100
      if (format === 'image/jpeg') {
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, out.width, out.height)
      }
      ctx.save()
      ctx.filter = buildFilter(lookId, t)
      drawHighQuality(ctx, data.img, data.width, data.height, out.width, out.height)
      ctx.restore()
      if (look.wash) addWash(ctx, out.width, out.height, look.wash.color, look.wash.opacity * t, look.wash.mode)
      if (look.grain) addGrain(ctx, out.width, out.height, look.grain * t + grain / 400)
      addVignette(ctx, out.width, out.height, (look.vignette ?? 0) * t + vignette / 160)
      const blob = await toBlob(out, format, quality / 100)
      setLastSize(blob.size)
      downloadBlob(blob, safeName(filename, mimeExt[format]))
      toast(`Look applied · ${formatBytes(blob.size)}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export failed.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  const current = lookById(lookId)

  return (
    <ToolPage
      tool={tool}
      badges={[{ label: `${LOOKS.length} looks`, icon: 'palette' }, { label: 'Non-destructive', icon: 'sparkle' }]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="image/*"
                title="Drop a photo to grade"
                hint="Cinematic teal, film stocks, VHS and mono — with intensity, grain and vignette that match the editor’s looks exactly."
                formats={['JPG', 'PNG', 'WEBP']}
                icon="palette"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="palette" size={13} /> {current.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge">{current.group}</span>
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
                    <span>look “{current.name}”</span>
                    <span className="tl-dot" />
                    <span>{intensity}% intensity</span>
                    <span className="spacer" />
                    <span>{formatBytes(data.file.size)}</span>
                  </>
                }
              >
                <canvas ref={canvasRef} style={{ maxHeight: '56vh' }} />
              </Stage>

              <div className="filter-grid">
                {LOOKS.map((look) => (
                  <button
                    key={look.id}
                    className={`filter-swatch ${lookId === look.id ? 'on' : ''}`}
                    onClick={() => setLookId(look.id)}
                    title={look.name}
                  >
                    <span
                      className="thumb"
                      style={{
                        backgroundImage: `url(${data.url})`,
                        filter: buildFilter(look.id, 1),
                      }}
                    />
                    <span className="name">{look.name}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Look" icon="palette" right={current.group}>
            <SelectField
              label="Selected look"
              value={lookId}
              onChange={setLookId}
              options={LOOKS.map((l) => ({ value: l.id, label: l.name }))}
            />
            <Slider
              label="Intensity"
              value={intensity}
              min={0}
              max={100}
              onChange={setIntensity}
              format={(v) => `${v}%`}
            />
            <Slider
              label="Extra grain"
              value={grain}
              min={0}
              max={100}
              onChange={setGrain}
              format={(v) => `${v}`}
            />
            <Slider
              label="Vignette"
              value={vignette}
              min={0}
              max={100}
              onChange={setVignette}
              format={(v) => `${v}`}
            />
            <div className="tl-swatch-row">
              {LOOKS.slice(0, 8).map((l) => (
                <button
                  key={l.id}
                  className="tl-swatch"
                  style={{
                    background: `url(${data?.url ?? ''}) center/cover`,
                    filter: buildFilter(l.id, 1),
                    outline: lookId === l.id ? '1px solid var(--acid)' : undefined,
                  }}
                  onClick={() => setLookId(l.id)}
                  aria-label={l.name}
                />
              ))}
            </div>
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
            label="Download graded image"
          />
        </aside>
      </div>
    </ToolPage>
  )
}
