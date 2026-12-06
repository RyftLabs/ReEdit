import { useEffect, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { decodeAnimatedImage } from '../lib/gif'
import { createZip } from '../lib/zip'
import { downloadBlob, formatBytes, safeName } from '../lib/utils'
import { Icon, toast } from '../ui/kit'
import { getTool } from './catalog'
import { Dropzone, ExportCard, Note, Panel, ProgressOverlay, Stage } from './ui'

const tool = getTool('gif-splitter')!

type Frame = { canvas: HTMLCanvasElement; delay: number; url: string; blob?: Blob }

export default function GifSplitterTool() {
  const [file, setFile] = useState<File | null>(null)
  const [frames, setFrames] = useState<Frame[]>([])
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [filename, setFilename] = useState('gif-frames')
  const urls = useRef<string[]>([])

  useEffect(
    () => () => {
      urls.current.forEach((u) => URL.revokeObjectURL(u))
    },
    [],
  )

  const clear = () => {
    urls.current.forEach((u) => URL.revokeObjectURL(u))
    urls.current = []
    setFrames([])
  }

  const load = async (f: File) => {
    setBusy(true)
    setError(null)
    clear()
    setFile(f)
    setFilename(f.name.replace(/\.[^.]+$/, '') + '-frames')
    try {
      const decoded = await decodeAnimatedImage(f, (_canvas, i, total) => setProgress((i + 1) / total))
      const next = decoded.frames.map((frame) => {
        const url = frame.canvas.toDataURL('image/png')
        return { canvas: frame.canvas, delay: frame.delay, url }
      })
      setFrames(next)
      toast(`${next.length} frames decoded`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not decode that animation.')
    } finally {
      setBusy(false)
      setProgress(0)
    }
  }

  const pngBlob = (canvas: HTMLCanvasElement) =>
    new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed.'))), 'image/png'),
    )

  const downloadOne = async (frame: Frame, index: number) => {
    const blob = await pngBlob(frame.canvas)
    downloadBlob(blob, `frame-${String(index + 1).padStart(3, '0')}.png`)
  }

  const downloadAll = async () => {
    if (!frames.length) return
    setBusy(true)
    try {
      const entries = []
      for (let i = 0; i < frames.length; i++) {
        const blob = await pngBlob(frames[i].canvas)
        entries.push({
          name: `frame-${String(i + 1).padStart(3, '0')}.png`,
          data: new Uint8Array(await blob.arrayBuffer()),
        })
        setProgress((i + 1) / frames.length)
      }
      const zip = createZip(entries)
      downloadBlob(zip, safeName(filename, 'zip'))
      toast(`ZIP with ${frames.length} PNGs · ${formatBytes(zip.size)}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'ZIP export failed.', { error: true })
    } finally {
      setBusy(false)
      setProgress(0)
    }
  }

  const totalDelay = frames.reduce((n, f) => n + f.delay, 0)

  return (
    <ToolPage tool={tool} badges={[{ label: 'PNG frames', icon: 'grid' }, { label: 'ZIP download', icon: 'download' }]}>
      <div className="tl-layout">
        <div className="tl-main">
          {!file ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="image/gif,image/webp,image/apng"
                title="Drop a GIF to split"
                hint="Every frame is decoded to a full-size PNG, ready for editing, compositing or inspection."
                formats={['GIF', 'ANIMATED WEBP', 'APNG']}
                icon="grid"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="grid" size={13} /> {file.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge">{frames.length} frames</span>
                    <button className="btn btn-ghost btn-sm" onClick={() => { setFile(null); clear() }}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">
                      <Icon name="clock" size={11} /> {totalDelay ? `${(totalDelay / 1000).toFixed(2)}s loop` : '—'}
                    </span>
                    <span className="tl-dot" />
                    <span>{frames[0] ? `${frames[0].canvas.width}×${frames[0].canvas.height}` : ''}</span>
                    <span className="tl-dot" />
                    <span>{formatBytes(file.size)} source</span>
                    <span className="spacer" />
                    <span>{frames.length} PNGs</span>
                  </>
                }
              >
                {frames.length ? (
                  <div className="frame-grid" style={{ width: '100%', alignSelf: 'stretch' }}>
                    {frames.map((frame, i) => (
                      <div className="frame-card" key={i}>
                        <img src={frame.url} alt={`Frame ${i + 1}`} />
                        <div className="meta">
                          <span>
                            #{String(i + 1).padStart(2, '0')} · {frame.delay}ms
                          </span>
                          <button className="btn btn-ghost btn-sm" style={{ height: 22, padding: '0 6px', fontSize: 10 }} onClick={() => downloadOne(frame, i)}>
                            <Icon name="download" size={11} /> PNG
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="empty">
                    <Icon name="grid" size={22} />
                    <p>{error ?? 'Decoding frames…'}</p>
                  </div>
                )}
              </Stage>
              {error && <Note tone="warn">{error}</Note>}
              <Note icon="info">
                Frames are composited exactly as the GIF displays them, so transparency and disposal
                methods are already baked in.
              </Note>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Motion" icon="frames" right={frames.length ? `${frames.length} frames` : undefined}>
            <div className="compress-stats" style={{ gridTemplateColumns: '1fr 1fr', padding: 12 }}>
              <div>
                <span>Duration</span>
                <b style={{ fontSize: 18 }}>{totalDelay ? `${(totalDelay / 1000).toFixed(1)}s` : '—'}</b>
              </div>
              <div>
                <span>Average delay</span>
                <b style={{ fontSize: 18 }}>{frames.length ? `${Math.round(totalDelay / frames.length)}ms` : '—'}</b>
              </div>
            </div>
            <div className="tl-note">
              <Icon name="info" size={14} />
              <div>Use the frame delays to rebuild the timing in any editor or animation tool.</div>
            </div>
          </Panel>

          <ExportCard
            filename={filename}
            onFilename={setFilename}
            ext="zip"
            onExport={downloadAll}
            busy={busy}
            disabled={!frames.length}
            label="Download all frames (.zip)"
          />
        </aside>
      </div>
      {busy && (
        <ProgressOverlay
          title={frames.length ? 'Packaging frames' : 'Decoding GIF'}
          detail="Everything runs in this tab."
          progress={frames.length ? progress : 0.4}
        />
      )}
    </ToolPage>
  )
}
