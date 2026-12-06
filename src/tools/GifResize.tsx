import { useEffect, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { decodeAnimatedImage, encodeGif, type GifFrameInput } from '../lib/gif'
import { downloadBlob, formatBytes, makeCanvas, safeName } from '../lib/utils'
import { Icon, Segmented, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import { Dropzone, ExportCard, Note, Panel, ProgressOverlay, Stage, useObjectUrl } from './ui'

const tool = getTool('gif-resize')!

type Loaded = {
  file: File
  width: number
  height: number
  frames: { canvas: HTMLCanvasElement; delay: number }[]
  preview: string
}

export default function GifResizeTool() {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [width, setWidth] = useState(480)
  const [lock, setLock] = useState(true)
  const [colors, setColors] = useState(256)
  const [dither, setDither] = useState(true)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ blob: Blob; w: number; h: number } | null>(null)
  const [filename, setFilename] = useState('resized-gif')
  const resultUrl = useObjectUrl(result?.blob)
  const firstUrl = useRef<string | null>(null)

  useEffect(
    () => () => {
      if (firstUrl.current) URL.revokeObjectURL(firstUrl.current)
    },
    [],
  )

  const load = async (file: File) => {
    setBusy(true)
    setError(null)
    setLoaded(null)
    setResult(null)
    try {
      const decoded = await decodeAnimatedImage(file)
      if (firstUrl.current) URL.revokeObjectURL(firstUrl.current)
      const preview = decoded.frames[0].canvas.toDataURL('image/png')
      firstUrl.current = preview
      setLoaded({ file, ...decoded, preview })
      setWidth(Math.min(decoded.width, 640))
      setFilename(file.name.replace(/\.[^.]+$/, '') + '-resized')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not decode that GIF.')
    } finally {
      setBusy(false)
    }
  }

  const outH = loaded ? Math.max(2, Math.round((width * loaded.height) / loaded.width)) : 0

  const encode = async () => {
    if (!loaded) return
    setBusy(true)
    setProgress(0)
    try {
      const frames: GifFrameInput[] = []
      for (let i = 0; i < loaded.frames.length; i++) {
        const f = loaded.frames[i]
        const canvas = makeCanvas(width, outH)
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(f.canvas, 0, 0, width, outH)
        frames.push({ data: ctx.getImageData(0, 0, width, outH).data, delay: f.delay })
        setProgress((i + 1) / (loaded.frames.length + 1))
      }
      const blob = encodeGif({ width, height: outH, frames, dither, maxColors: colors, loop: true })
      setResult({ blob, w: width, h: outH })
      setProgress(1)
      downloadBlob(blob, safeName(filename, 'gif'))
      toast(`GIF resized · ${formatBytes(blob.size)}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Resize failed.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <ToolPage tool={tool} badges={[{ label: 'Keeps timing', icon: 'clock' }, { label: 'Keeps transparency', icon: 'check' }]}>
      <div className="tl-layout">
        <div className="tl-main">
          {!loaded ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="image/gif,image/webp,image/apng"
                title="Drop a GIF to resize"
                hint="Decode every frame with the browser’s image decoder, scale it, then re-encode with your chosen palette."
                formats={['GIF', 'ANIMATED WEBP', 'APNG']}
                icon="resize"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="resize" size={13} /> {loaded.file.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge">
                      {loaded.frames.length} frames · {loaded.width}×{loaded.height}
                    </span>
                    <button className="btn btn-ghost btn-sm" onClick={() => { setLoaded(null); setResult(null) }}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">
                      <Icon name="image" size={11} /> {loaded.width}×{loaded.height} → {width}×{outH}
                    </span>
                    <span className="tl-dot" />
                    <span>{formatBytes(loaded.file.size)} in</span>
                    <span className="tl-dot" />
                    <span>
                      ≈{' '}
                      {loaded.frames.reduce((n, f) => n + f.delay, 0) / 1000 < 60
                        ? `${(loaded.frames.reduce((n, f) => n + f.delay, 0) / 1000).toFixed(1)}s loop`
                        : `${(loaded.frames.reduce((n, f) => n + f.delay, 0) / 60000).toFixed(1)}min loop`}
                    </span>
                    <span className="spacer" />
                    <span>{result ? formatBytes(result.blob.size) : 'not encoded yet'}</span>
                  </>
                }
              >
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
                  <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>
                    <div style={{ textAlign: 'center' }}>
                      <img
                        src={loaded.preview}
                        alt="Original first frame"
                        style={{ maxHeight: '34vh', borderRadius: 4, border: '1px solid var(--line)' }}
                      />
                      <div className="tag" style={{ marginTop: 6 }}>original</div>
                    </div>
                    {resultUrl && (
                      <div style={{ textAlign: 'center' }}>
                        <img
                          src={resultUrl}
                          alt="Resized GIF preview"
                          style={{ maxHeight: '34vh', borderRadius: 4, border: '1px solid var(--acid)' }}
                        />
                        <div className="tag" style={{ marginTop: 6, color: 'var(--acid)' }}>resized · {result?.w}×{result?.h}</div>
                      </div>
                    )}
                  </div>
                </div>
              </Stage>
              <Note icon="info">
                Animated decoding uses the browser’s <span className="mono">ImageDecoder</span>. Chrome,
                Edge and Opera support it today; Firefox and older Safari will show a message instead.
              </Note>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Size" icon="resize">
            <Slider label="Width" value={width} min={64} max={1920} step={4} onChange={setWidth} format={(v) => `${v}px`} />
            <div className="tl-2col">
              <button className={`tl-chip ${lock ? 'on' : ''}`} onClick={() => setLock((v) => !v)}>
                <Icon name="lock" size={12} /> Keep ratio
              </button>
              <div className="tl-panel" style={{ padding: '6px 9px' }}>
                <span className="tag">Output</span>
                <div style={{ fontSize: 13 }}>{width}×{outH}</div>
              </div>
            </div>
            <div className="tl-chips">
              {[160, 320, 480, 640, 960].map((w) => (
                <button key={w} className={`tl-chip ${width === w ? 'on' : ''}`} onClick={() => setWidth(w)}>
                  {w}px
                </button>
              ))}
            </div>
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
              <input type="checkbox" className="checkbox" checked={dither} onChange={(e) => setDither(e.target.checked)} />
              Dither gradients
            </label>
            <span className="tag">smaller width + palette = much smaller GIF</span>
          </Panel>

          <ExportCard
            filename={filename}
            onFilename={setFilename}
            ext="gif"
            onExport={encode}
            busy={busy}
            disabled={!loaded}
            sizeHint={result ? formatBytes(result.blob.size) : undefined}
            label="Encode resized GIF"
          />
        </aside>
      </div>
      {busy && (
        <ProgressOverlay
          title={loaded ? 'Re-encoding GIF' : 'Decoding GIF'}
          detail="Frames stay in memory — nothing is uploaded."
          progress={loaded ? progress : 0.4}
        />
      )}
    </ToolPage>
  )
}
