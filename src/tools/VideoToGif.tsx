import { useEffect, useMemo, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { encodeGif, type GifFrameInput } from '../lib/gif'
import { downloadBlob, formatBytes, makeCanvas, safeName, seekVideo } from '../lib/utils'
import { Icon, Segmented, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import {
  Dropzone,
  ExportCard,
  Note,
  Panel,
  ProgressOverlay,
  Stage,
  VideoCanvas,
  VideoRange,
  useObjectUrl,
  useThumbnails,
  useVideoFile,
  useVideoTime,
} from './ui'

const tool = getTool('video-to-gif')!
const MAX_FRAMES = 320

export default function VideoToGifTool() {
  const { data, load, reset, error } = useVideoFile()
  const [start, setStart] = useState(0)
  const [end, setEnd] = useState(3)
  const [fps, setFps] = useState(12)
  const [width, setWidth] = useState(480)
  const [colors, setColors] = useState(128)
  const [dither, setDither] = useState(true)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<{ blob: Blob; w: number; h: number; frames: number } | null>(null)
  const [filename, setFilename] = useState('reedit-clip')
  const cancelled = useRef(false)
  const video = data?.video ?? null
  const thumbs = useThumbnails(video, data?.duration ?? 0, 9)
  const { playing } = useVideoTime(video)
  const resultUrl = useObjectUrl(result?.blob)

  useEffect(() => {
    if (!data) return
    setStart(0)
    setEnd(Math.min(data.duration, 3))
    setResult(null)
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-gif')
  }, [data])

  const targetH = useMemo(() => {
    if (!data) return 1
    const raw = Math.round((width * data.height) / data.width)
    return Math.max(2, raw + (raw % 2))
  }, [data, width])

  const previewW = data ? Math.min(960, data.width) : 1
  const previewH = data ? Math.round((previewW * data.height) / data.width) : 1

  const togglePlay = async () => {
    if (!video) return
    if (video.paused) {
      if (video.currentTime < start || video.currentTime > end) video.currentTime = start
      video.muted = true
      await video.play().catch(() => undefined)
      const stopAt = () => {
        if (video.currentTime >= end) {
          video.pause()
          video.removeEventListener('timeupdate', stopAt)
        }
      }
      video.addEventListener('timeupdate', stopAt)
    } else {
      video.pause()
    }
  }

  const makeGif = async () => {
    if (!data) return
    const span = Math.max(0.1, end - start)
    const count = Math.max(1, Math.min(MAX_FRAMES, Math.round(span * fps)))
    const delay = (span * 1000) / count
    const canvas = makeCanvas(width, targetH)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    const frames: GifFrameInput[] = []
    cancelled.current = false
    setBusy(true)
    setProgress(0)
    try {
      video?.pause()
      for (let i = 0; i < count; i++) {
        if (cancelled.current) throw new DOMException('Cancelled', 'AbortError')
        const t = start + (i / count) * span
        await seekVideo(video!, t)
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, width, targetH)
        const scale = Math.max(width / data.video.videoWidth, targetH / data.video.videoHeight)
        const w = data.video.videoWidth * scale
        const h = data.video.videoHeight * scale
        ctx.drawImage(video!, (width - w) / 2, (targetH - h) / 2, w, h)
        frames.push({ data: ctx.getImageData(0, 0, width, targetH).data, delay })
        setProgress(((i + 1) / count) * 0.85)
        if (i % 3 === 0) await new Promise((r) => setTimeout(r, 0))
      }
      const blob = encodeGif({
        width,
        height: targetH,
        frames,
        dither,
        maxColors: colors,
        loop: true,
      })
      setProgress(1)
      setResult({ blob, w: width, h: targetH, frames: count })
      downloadBlob(blob, safeName(filename + `-${fps}fps`, 'gif'))
      toast(`GIF ready · ${count} frames · ${formatBytes(blob.size)}`)
    } catch (e) {
      if ((e as Error).name === 'AbortError') toast('GIF export cancelled')
      else toast(e instanceof Error ? e.message : 'GIF encoding failed.', { error: true })
    } finally {
      setBusy(false)
      if (video) {
        await seekVideo(video, start)
        video.muted = true
      }
    }
  }

  return (
    <ToolPage
      tool={tool}
      badges={[{ label: 'Looping GIF', icon: 'gif' }, { label: 'Dithering', icon: 'sparkle' }]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="video/*"
                title="Turn a video into a GIF"
                hint="Scrub the filmstrip, choose the moment, then pick fps, width and colours. The GIF is encoded frame by frame, locally."
                formats={['MP4', 'WEBM', 'MOV']}
                icon="gif"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="gif" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge">{Math.round((end - start) * fps)} frames</span>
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
                    <span>
                      {width}×{targetH}
                    </span>
                    <span className="tl-dot" />
                    <span>{(end - start).toFixed(2)}s loop</span>
                    <span className="spacer" />
                    <span>{formatBytes(data.file.size)}</span>
                  </>
                }
              >
                <div style={{ width: '100%', maxWidth: 980 }}>
                  {resultUrl ? (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                      <img
                        src={resultUrl}
                        alt="GIF preview"
                        style={{ maxWidth: '100%', maxHeight: '44vh', borderRadius: 4, imageRendering: 'auto' }}
                      />
                      <span className="badge badge-acid">
                        <Icon name="check" size={11} /> GIF ready · {result?.frames} frames ·{' '}
                        {formatBytes(result?.blob.size ?? 0)}
                      </span>
                    </div>
                  ) : (
                    <VideoCanvas
                      video={video}
                      width={previewW}
                      height={previewH}
                      draw={(ctx, el, w, h) => {
                        ctx.fillStyle = '#000'
                        ctx.fillRect(0, 0, w, h)
                        if (!el) return
                        const s = Math.max(w / el.videoWidth, h / el.videoHeight)
                        ctx.drawImage(el, (w - el.videoWidth * s) / 2, (h - el.videoHeight * s) / 2, el.videoWidth * s, el.videoHeight * s)
                      }}
                    />
                  )}
                  <div className="tl-playbar" style={{ marginTop: 12 }}>
                    <button className="btn btn-outline btn-sm" onClick={togglePlay}>
                      <Icon name={playing ? 'pause' : 'play'} size={13} /> {playing ? 'Pause' : 'Play range'}
                    </button>
                    <span className="tl-time">
                      {start.toFixed(2)} → {end.toFixed(2)}s
                    </span>
                    {resultUrl && (
                      <button className="btn btn-ghost btn-sm" onClick={() => setResult(null)}>
                        <Icon name="rotate" size={13} /> Back to range
                      </button>
                    )}
                  </div>
                </div>
              </Stage>
              <Stage title={<><Icon name="frames" size={13} /> Choose the loop</>} noPad>
                <div style={{ width: '100%' }}>
                  <VideoRange
                    duration={data.duration}
                    start={start}
                    end={end}
                    onChange={(s, e) => {
                      setStart(s)
                      setEnd(e)
                      setResult(null)
                    }}
                    thumbs={thumbs}
                  />
                </div>
              </Stage>
              <Note icon="info">
                {Math.round((end - start) * fps)} frames at {fps} fps. Frames are captured by seeking, so
                the loop is exact rather than screen-recorded. A {width}px wide GIF is a good balance for
                chat and social.
              </Note>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="GIF settings" icon="gif" right={`${Math.round((end - start) * fps)} frames`}>
            <Slider label="Frame rate" value={fps} min={5} max={30} onChange={setFps} format={(v) => `${v} fps`} />
            <Slider label="Width" value={width} min={160} max={1280} step={20} onChange={setWidth} format={(v) => `${v}px`} />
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
              Dither (smoother gradients)
            </label>
            <span className="tag">more colours = larger file</span>
          </Panel>

          <ExportCard
            filename={filename}
            onFilename={setFilename}
            ext="gif"
            onExport={makeGif}
            busy={busy}
            disabled={!data}
            sizeHint={result ? formatBytes(result.blob.size) : undefined}
            label="Encode GIF"
          />
        </aside>
      </div>
      {busy && (
        <ProgressOverlay
          title="Encoding GIF"
          detail="Frames are decoded, quantised to a shared palette and LZW-compressed in this tab."
          progress={progress}
          onCancel={() => {
            cancelled.current = true
          }}
        />
      )}
    </ToolPage>
  )
}
