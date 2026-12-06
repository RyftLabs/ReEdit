import { useEffect, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { encodeGif, type GifFrameInput } from '../lib/gif'
import { downloadBlob, formatBytes, loadImage, makeCanvas, pickFiles, safeName } from '../lib/utils'
import { Icon, Segmented, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import { Dropzone, ExportCard, Note, Panel, ProgressOverlay, Stage, useObjectUrl } from './ui'

const tool = getTool('gif-maker')!

type Item = { id: string; file: File; url: string }

let seq = 0

export default function GifMakerTool() {
  const [items, setItems] = useState<Item[]>([])
  const [fps, setFps] = useState(8)
  const [width, setWidth] = useState(520)
  const [fit, setFit] = useState<'cover' | 'contain'>('cover')
  const [bg, setBg] = useState('#0b0b0f')
  const [dither, setDither] = useState(true)
  const [colors, setColors] = useState(256)
  const [loop, setLoop] = useState(true)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<{ blob: Blob; w: number; h: number } | null>(null)
  const [filename, setFilename] = useState('reedit-animation')
  const resultUrl = useObjectUrl(result?.blob)
  const urls = useRef<string[]>([])

  useEffect(
    () => () => {
      urls.current.forEach((u) => URL.revokeObjectURL(u))
    },
    [],
  )

  const addFiles = (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith('image/'))
    if (!images.length) {
      toast('Add image files to build a GIF.', { error: true })
      return
    }
    const next = images.map((file) => {
      const url = URL.createObjectURL(file)
      urls.current.push(url)
      return { id: `f${++seq}`, file, url }
    })
    setItems((p) => [...p, ...next])
    setResult(null)
  }

  const move = (i: number, dir: -1 | 1) => {
    setItems((prev) => {
      const next = [...prev]
      const j = i + dir
      if (j < 0 || j >= next.length) return prev
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  }

  const build = async () => {
    if (!items.length) return
    setBusy(true)
    setProgress(0)
    try {
      const loaded = await Promise.all(
        items.map(async (item) => ({ img: await loadImage(item.url), url: item.url })),
      )
      const first = loaded[0].img
      const outW = width
      const outH = Math.max(2, Math.round((width * first.naturalHeight) / first.naturalWidth))
      const canvas = makeCanvas(outW, outH)
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      const frames: GifFrameInput[] = []
      for (let i = 0; i < loaded.length; i++) {
        const { img } = loaded[i]
        ctx.fillStyle = bg
        ctx.fillRect(0, 0, outW, outH)
        const s =
          fit === 'cover'
            ? Math.max(outW / img.naturalWidth, outH / img.naturalHeight)
            : Math.min(outW / img.naturalWidth, outH / img.naturalHeight)
        const w = img.naturalWidth * s
        const h = img.naturalHeight * s
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, (outW - w) / 2, (outH - h) / 2, w, h)
        frames.push({ data: ctx.getImageData(0, 0, outW, outH).data, delay: 1000 / fps })
        setProgress((i + 1) / (loaded.length + 1))
      }
      const blob = encodeGif({ width: outW, height: outH, frames, loop, dither, maxColors: colors })
      setResult({ blob, w: outW, h: outH })
      setProgress(1)
      downloadBlob(blob, safeName(filename, 'gif'))
      toast(`GIF made from ${frames.length} images · ${formatBytes(blob.size)}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not build the GIF.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <ToolPage
      tool={tool}
      badges={[{ label: 'Images → GIF', icon: 'gif' }, { label: 'Adjustable timing', icon: 'clock' }]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          <Stage
            title={
              <>
                <Icon name="gif" size={13} /> Animation builder
              </>
            }
            toolbar={
              <>
                <span className="badge">{items.length} frames</span>
                <button className="btn btn-ghost btn-sm" onClick={() => pickFiles('image/*', true).then(addFiles)}>
                  <Icon name="plus" size={13} /> Add images
                </button>
              </>
            }
            footer={
              <>
                <span className="tl-info">{fps} fps · {width}px wide</span>
                <span className="tl-dot" />
                <span>{loop ? 'loops forever' : 'plays once'}</span>
                <span className="spacer" />
                <span>{result ? formatBytes(result.blob.size) : 'not encoded yet'}</span>
              </>
            }
          >
            {items.length === 0 ? (
              <div style={{ width: '100%', maxWidth: 620 }}>
                <Dropzone
                  onFiles={addFiles}
                  accept="image/*"
                  multiple
                  title="Drop images for your GIF"
                  hint="They become frames in the order you arrange them. Perfect for slideshows, product spins and reaction loops."
                  formats={['JPG', 'PNG', 'WEBP']}
                  icon="gif"
                />
              </div>
            ) : (
              <div style={{ width: '100%' }}>
                {resultUrl ? (
                  <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 14 }}>
                    <img
                      src={resultUrl}
                      alt="GIF preview"
                      style={{ maxWidth: '100%', maxHeight: '40vh', borderRadius: 4 }}
                    />
                  </div>
                ) : null}
                <div className="tl-thumbs">
                  {items.map((item, i) => (
                    <div className={`tl-thumb ${resultUrl ? '' : ''}`} key={item.id}>
                      <img src={item.url} alt={`Frame ${i + 1}`} />
                      <span className="idx">{i + 1}</span>
                      <button
                        onClick={() => {
                          setItems((p) => p.filter((x) => x.id !== item.id))
                          URL.revokeObjectURL(item.url)
                        }}
                        aria-label="Remove frame"
                      >
                        <Icon name="x" size={9} />
                      </button>
                      <div style={{ position: 'absolute', left: 2, top: 2, display: 'flex', gap: 2 }}>
                        <button onClick={() => move(i, -1)} aria-label="Move left" style={{ position: 'static', width: 14, height: 14 }}>
                          <Icon name="chevronLeft" size={8} />
                        </button>
                        <button onClick={() => move(i, 1)} aria-label="Move right" style={{ position: 'static', width: 14, height: 14 }}>
                          <Icon name="chevronRight" size={8} />
                        </button>
                      </div>
                    </div>
                  ))}
                  <button
                    className="tl-thumb"
                    style={{ display: 'grid', placeItems: 'center', color: 'var(--muted)' }}
                    onClick={() => pickFiles('image/*', true).then(addFiles)}
                    aria-label="Add more frames"
                  >
                    <Icon name="plus" size={18} />
                  </button>
                </div>
              </div>
            )}
          </Stage>
          <Note icon="info">
            Keep the frame count modest for smooth playback in chat apps. GIF is 8-bit with a shared
            palette, so gradients benefit from dithering while flat graphics look cleaner without it.
          </Note>
        </div>

        <aside className="tl-side">
          <Panel title="Playback" icon="gif">
            <Slider label="Frame rate" value={fps} min={2} max={24} onChange={setFps} format={(v) => `${v} fps`} />
            <Slider label="Width" value={width} min={160} max={1280} step={20} onChange={setWidth} format={(v) => `${v}px`} />
            <Segmented
              full
              value={fit}
              onChange={setFit}
              options={[
                { value: 'cover', label: 'Fill frame' },
                { value: 'contain', label: 'Fit inside' },
              ]}
            />
            {fit === 'contain' && (
              <div className="tl-color">
                <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} />
                <span>{bg}</span>
              </div>
            )}
            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 12, color: 'var(--paper-dim)' }}>
              <input type="checkbox" className="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />
              Loop forever
            </label>
          </Panel>

          <Panel title="Quality" icon="sparkle">
            <Segmented
              full
              value={String(colors)}
              onChange={(v) => setColors(Number(v))}
              options={[
                { value: '64', label: '64' },
                { value: '128', label: '128' },
                { value: '256', label: '256' },
              ]}
            />
            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 12, color: 'var(--paper-dim)' }}>
              <input
                type="checkbox"
                className="checkbox"
                checked={dither}
                onChange={(e) => setDither(e.target.checked)}
              />
              Floyd–Steinberg dithering
            </label>
          </Panel>

          <ExportCard
            filename={filename}
            onFilename={setFilename}
            ext="gif"
            onExport={build}
            busy={busy}
            disabled={!items.length}
            sizeHint={result ? formatBytes(result.blob.size) : undefined}
            label={`Encode GIF · ${items.length} frames`}
          />
        </aside>
      </div>
      {busy && (
        <ProgressOverlay title="Building GIF" detail="Rendering each frame and quantising the palette." progress={progress} />
      )}
    </ToolPage>
  )
}
