import { useEffect, useMemo, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { createZip } from '../lib/zip'
import { downloadBlob, formatBytes, makeCanvas, safeName, seekVideo } from '../lib/utils'
import { Icon, Segmented, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import { Dropzone, ExportCard, Note, Panel, ProgressOverlay, Stage, useVideoFile } from './ui'

const tool = getTool('video-frames')!
const MAX = 80

type Frame = { time: number; blob: Blob; url: string; w: number; h: number }

export default function VideoFramesTool() {
  const { data, load, reset, error } = useVideoFile()
  const [mode, setMode] = useState<'interval' | 'count'>('interval')
  const [interval, setInterval] = useState(1)
  const [count, setCount] = useState(8)
  const [width, setWidth] = useState(1280)
  const [format, setFormat] = useState<'image/png' | 'image/jpeg'>('image/jpeg')
  const [quality, setQuality] = useState(88)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [frames, setFrames] = useState<Frame[]>([])
  const [filename, setFilename] = useState('video-frames')
  const urls = useRef<string[]>([])
  const video = data?.video ?? null

  useEffect(() => {
    if (!data) return
    setFrames([])
    urls.current.forEach((u) => URL.revokeObjectURL(u))
    urls.current = []
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-frames')
    setInterval(Math.max(0.1, data.duration / 8))
  }, [data])

  useEffect(
    () => () => {
      urls.current.forEach((u) => URL.revokeObjectURL(u))
    },
    [],
  )

  const times = useMemo(() => {
    if (!data) return []
    if (mode === 'count') {
      const n = Math.max(1, Math.min(MAX, count))
      return Array.from({ length: n }, (_, i) => ((i + 0.5) / n) * data.duration)
    }
    const list: number[] = []
    for (let t = Math.max(0, interval / 2); t < data.duration && list.length < MAX; t += Math.max(0.05, interval)) {
      list.push(t)
    }
    return list
  }, [data, mode, count, interval])

  const grab = async () => {
    if (!data || !video) return
    setBusy(true)
    setProgress(0)
    const next: Frame[] = []
    const canvas = makeCanvas(width, Math.round((width * data.height) / data.width))
    const ctx = canvas.getContext('2d')!
    try {
      video.pause()
      for (let i = 0; i < times.length; i++) {
        await seekVideo(video, times[i])
        const scale = Math.max(canvas.width / data.video.videoWidth, canvas.height / data.video.videoHeight)
        const w = data.video.videoWidth * scale
        const h = data.video.videoHeight * scale
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(video, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), format, format === 'image/jpeg' ? quality / 100 : undefined),
        )
        if (blob) {
          const url = URL.createObjectURL(blob)
          urls.current.push(url)
          next.push({ time: times[i], blob, url, w: canvas.width, h: canvas.height })
        }
        setProgress((i + 1) / times.length)
      }
      setFrames(next)
      toast(`${next.length} frame${next.length === 1 ? '' : 's'} grabbed`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not grab frames.', { error: true })
    } finally {
      setBusy(false)
      await seekVideo(video, 0)
    }
  }

  const downloadZip = async () => {
    if (!frames.length) return
    try {
      const ext = format === 'image/png' ? 'png' : 'jpg'
      const entries = await Promise.all(
        frames.map(async (f, i) => ({
          name: `frame-${String(i + 1).padStart(3, '0')}.${ext}`,
          data: new Uint8Array(await f.blob.arrayBuffer()),
        })),
      )
      const zip = createZip(entries)
      downloadBlob(zip, safeName(filename, 'zip'))
      toast(`ZIP with ${frames.length} frames · ${formatBytes(zip.size)}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'ZIP export failed.', { error: true })
    }
  }

  return (
    <ToolPage
      tool={tool}
      badges={[{ label: 'Stills & ZIP', icon: 'frames' }, { label: 'Up to 80 frames', icon: 'grid' }]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="video/*"
                title="Drop a video to grab frames"
                hint="Pull thumbnails, a contact sheet or every-nth-frame stills. Download one by one or as a numbered ZIP."
                formats={['MP4', 'WEBM', 'MOV']}
                icon="frames"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="frames" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge">{times.length} frames</span>
                    <button className="btn btn-ghost btn-sm" onClick={reset}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">
                      <Icon name="film" size={11} /> {data.duration.toFixed(2)}s
                    </span>
                    <span className="tl-dot" />
                    <span>{width}px wide</span>
                    <span className="tl-dot" />
                    <span>{format === 'image/png' ? 'PNG' : `JPEG ${quality}%`}</span>
                    <span className="spacer" />
                    <span>{frames.length ? `${frames.length} captured` : 'nothing captured yet'}</span>
                  </>
                }
              >
                {frames.length ? (
                  <div style={{ width: '100%', alignSelf: 'stretch' }}>
                    <div className="frame-grid">
                      {frames.map((f, i) => (
                        <div className="frame-card" key={`${f.time}-${i}`}>
                          <img src={f.url} alt={`Frame at ${f.time.toFixed(2)}s`} />
                          <div className="meta">
                            <span>{f.time.toFixed(2)}s</span>
                            <a
                              href={f.url}
                              download={`frame-${String(i + 1).padStart(3, '0')}.${format === 'image/png' ? 'png' : 'jpg'}`}
                              className="btn btn-ghost btn-sm"
                              style={{ height: 22, padding: '0 6px', fontSize: 10 }}
                            >
                              <Icon name="download" size={11} /> Save
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="empty" style={{ width: '100%', maxWidth: 620 }}>
                    <Icon name="frames" size={22} />
                    <p>Configure the capture below, then grab stills.</p>
                    <button className="btn btn-primary btn-sm" onClick={grab} disabled={busy}>
                      <Icon name="frames" size={13} /> Grab {times.length} frames
                    </button>
                  </div>
                )}
              </Stage>
              <div className="tl-chips">
                <button className="btn btn-outline btn-sm" onClick={grab} disabled={busy}>
                  <Icon name="rotate" size={13} /> Re-grab frames
                </button>
                <button className="btn btn-outline btn-sm" onClick={downloadZip} disabled={!frames.length}>
                  <Icon name="download" size={13} /> Download ZIP
                </button>
              </div>
              <Note icon="info">
                Frames are grabbed by seeking to exact timestamps, so the timecodes are reliable. Use the
                count mode for an even contact sheet across the whole clip.
              </Note>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Capture" icon="frames">
            <Segmented
              full
              value={mode}
              onChange={setMode}
              options={[
                { value: 'interval', label: 'Every N sec' },
                { value: 'count', label: 'N frames' },
              ]}
            />
            {mode === 'interval' ? (
              <Slider
                label="Interval"
                value={interval}
                min={0.1}
                max={Math.max(0.5, data?.duration ?? 10)}
                step={0.1}
                onChange={setInterval}
                format={(v) => `${v.toFixed(1)}s`}
              />
            ) : (
              <Slider label="Frames" value={count} min={1} max={MAX} onChange={setCount} format={(v) => `${v}`} />
            )}
            <Slider label="Width" value={width} min={320} max={3840} step={80} onChange={setWidth} format={(v) => `${v}px`} />
            <Segmented
              full
              value={format}
              onChange={(f) => setFormat(f as 'image/png' | 'image/jpeg')}
              options={[
                { value: 'image/jpeg', label: 'JPEG' },
                { value: 'image/png', label: 'PNG' },
              ]}
            />
            {format === 'image/jpeg' && (
              <Slider label="Quality" value={quality} min={40} max={100} onChange={setQuality} format={(v) => `${v}%`} />
            )}
            <span className="tag">
              {times.length} frames · ≈ {formatBytes(times.length * width * 60)} estimate
            </span>
          </Panel>

          <ExportCard
            filename={filename}
            onFilename={setFilename}
            ext="zip"
            onExport={downloadZip}
            busy={busy}
            disabled={!frames.length}
            label="Download all frames (.zip)"
          />
        </aside>
      </div>
      {busy && <ProgressOverlay title="Grabbing frames" detail="Seeking the video and encoding stills locally." progress={progress} />}
    </ToolPage>
  )
}
