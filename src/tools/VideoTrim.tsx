import { useEffect, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { autoBitrate, pickFormat, recordVideoRange, supportedFormats, type VideoFormat } from '../lib/videoCapture'
import { downloadBlob, formatBytes, makeCanvas, safeName } from '../lib/utils'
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
  useVideoFile,
  useVideoTime,
  useThumbnails,
} from './ui'

const tool = getTool('video-trim')!

export default function VideoTrimTool() {
  const { data, load, reset, error } = useVideoFile()
  const [start, setStart] = useState(0)
  const [end, setEnd] = useState(0)
  const [size, setSize] = useState<'source' | '1080' | '720' | '480'>('source')
  const [quality, setQuality] = useState(70)
  const [includeAudio, setIncludeAudio] = useState(true)
  const [format, setFormat] = useState<VideoFormat>(() => pickFormat(true))
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [filename, setFilename] = useState('trimmed-video')
  const [lastResult, setLastResult] = useState<{ size: number; ext: string } | null>(null)
  const video = data?.video ?? null
  const thumbs = useThumbnails(video, data?.duration ?? 0, 9)
  const { time, playing } = useVideoTime(video)
  const outW = data
    ? size === 'source'
      ? data.width
      : size === '1080'
        ? (data.width >= data.height ? 1920 : 1080)
        : size === '720'
          ? (data.width >= data.height ? 1280 : 720)
          : (data.width >= data.height ? 854 : 480)
    : 0
  const outH = data ? (size === 'source' ? data.height : Math.round((outW * data.height) / data.width / 2) * 2) : 0
  const previewW = data ? Math.min(960, data.width) : 1
  const previewH = data ? Math.round((previewW * data.height) / data.width) : 1
  useEffect(() => {
    if (!data) return
    setStart(0)
    setEnd(data.duration)
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-trim')
    setLastResult(null)
  }, [data])

  useEffect(() => {
    if (!video) return
    return () => {
      video.pause()
    }
  }, [video])

  const togglePlay = async () => {
    if (!video) return
    if (video.paused) {
      if (video.currentTime < start || video.currentTime > end) video.currentTime = start
      video.muted = true
      await video.play().catch(() => undefined)
    } else {
      video.pause()
    }
  }

  const trim = async () => {
    if (!data) return
    const canvas = makeCanvas(outW, outH)
    setBusy(true)
    setProgress(0)
    try {
      video?.pause()
      const result = await recordVideoRange({
        video: data.video,
        canvas,
        start,
        end,
        fps: 30,
        bitrate: autoBitrate(outW, outH, 30, quality / 100),
        includeAudio,
        mimeType: format.mimeType,
        draw: (c, el) => {
          c.fillStyle = '#000'
          c.fillRect(0, 0, outW, outH)
          const scale = Math.max(outW / el.videoWidth, outH / el.videoHeight)
          const w = el.videoWidth * scale
          const h = el.videoHeight * scale
          c.drawImage(el, (outW - w) / 2, (outH - h) / 2, w, h)
        },
        onProgress: setProgress,
      })
      setLastResult({ size: result.blob.size, ext: result.extension })
      downloadBlob(result.blob, safeName(filename, result.extension))
      toast(`Trimmed clip exported · ${formatBytes(result.blob.size)}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export failed.', { error: true })
    } finally {
      setBusy(false)
      if (video) {
        video.pause()
        video.muted = true
      }
    }
  }

  const selected = Math.max(0, end - start)

  return (
    <ToolPage
      tool={tool}
      badges={[{ label: 'In / out points', icon: 'scissors' }, { label: 'Audio kept', icon: 'volume' }]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="video/*"
                title="Drop a video to trim"
                hint="Set in and out points on the filmstrip, preview the cut, and export just that section. Recording runs at realtime speed."
                formats={['MP4', 'WEBM', 'MOV']}
                icon="scissors"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="scissors" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge">{selected.toFixed(1)}s selected</span>
                    <button className="btn btn-ghost btn-sm" onClick={reset}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">
                      <Icon name="film" size={11} /> {data.duration.toFixed(2)}s total
                    </span>
                    <span className="tl-dot" />
                    <span>{data.width}×{data.height}</span>
                    <span className="tl-dot" />
                    <span>{formatBytes(data.file.size)}</span>
                    <span className="spacer" />
                    <span>out {outW}×{outH}</span>
                  </>
                }
              >
                <div style={{ width: '100%', maxWidth: 980 }}>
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
                  <div className="tl-playbar" style={{ marginTop: 12 }}>
                    <button className="btn btn-outline btn-sm" onClick={togglePlay}>
                      <Icon name={playing ? 'pause' : 'play'} size={13} /> {playing ? 'Pause' : 'Play'}
                    </button>
                    <span className="tl-time">
                      {time.toFixed(2)}s · selection {start.toFixed(2)}–{end.toFixed(2)}
                    </span>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        if (video) {
                          video.pause()
                          video.currentTime = start
                        }
                      }}
                    >
                      <Icon name="chevronLeft" size={13} /> To in
                    </button>
                  </div>
                </div>
              </Stage>
              <Stage title={<><Icon name="frames" size={13} /> Trim range</>} noPad>
                <div style={{ width: '100%' }}>
                  <VideoRange duration={data.duration} start={start} end={end} onChange={(s, e) => { setStart(s); setEnd(e) }} thumbs={thumbs} />
                </div>
              </Stage>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Range" icon="scissors">
            <div className="tl-2col">
              <label className="field">
                <span className="field-label">In</span>
                <input
                  className="input"
                  type="number"
                  step="0.05"
                  min={0}
                  max={Math.max(0, end - 0.1)}
                  value={Number(start.toFixed(2))}
                  onChange={(e) => setStart(Math.max(0, Math.min(parseFloat(e.target.value) || 0, end - 0.1)))}
                />
              </label>
              <label className="field">
                <span className="field-label">Out</span>
                <input
                  className="input"
                  type="number"
                  step="0.05"
                  min={start + 0.1}
                  max={data?.duration ?? 0}
                  value={Number(end.toFixed(2))}
                  onChange={(e) =>
                    setEnd(Math.min(data?.duration ?? 0, Math.max(parseFloat(e.target.value) || 0, start + 0.1)))
                  }
                />
              </label>
            </div>
            <div className="tl-chips">
              {[5, 10, 15, 30].map((sec) => (
                <button
                  key={sec}
                  className="tl-chip"
                  onClick={() => {
                    if (!data) return
                    setStart(0)
                    setEnd(Math.min(data.duration, sec))
                  }}
                >
                  First {sec}s
                </button>
              ))}
              <button
                className="tl-chip"
                onClick={() => data && setEnd(data.duration)}
              >
                Full clip
              </button>
            </div>
            <span className="tag">Export length ≈ {selected.toFixed(1)}s realtime</span>
          </Panel>

          <Panel title="Output" icon="settings">
            <Segmented
              full
              value={size}
              onChange={setSize}
              options={[
                { value: 'source', label: 'Source' },
                { value: '1080', label: '1080p' },
                { value: '720', label: '720p' },
                { value: '480', label: '480p' },
              ]}
            />
            <Slider label="Quality" value={quality} min={20} max={100} onChange={setQuality} format={(v) => `${v}%`} />
            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 12, color: 'var(--paper-dim)' }}>
              <input
                type="checkbox"
                className="checkbox"
                checked={includeAudio}
                onChange={(e) => setIncludeAudio(e.target.checked)}
              />
              Include audio track
            </label>
            <div className="field">
              <span className="field-label">Container</span>
              <select
                className="select"
                value={format.mimeType}
                onChange={(e) => {
                  const f = [format, ...supportedFormatsSafe()].find((x) => x.mimeType === e.target.value)
                  if (f) setFormat(f)
                }}
              >
                {[format, ...supportedFormatsSafe().filter((f) => f.mimeType !== format.mimeType)].map((f) => (
                  <option key={f.mimeType || 'default'} value={f.mimeType}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
            <span className="tag">≈ {formatBytes(((autoBitrate(outW, outH, 30, quality / 100) * selected) / 8))} output</span>
          </Panel>

          <ExportCard
            filename={filename}
            onFilename={setFilename}
            ext={lastResult?.ext ?? format.ext}
            onExport={trim}
            busy={busy}
            disabled={!data}
            sizeHint={lastResult ? formatBytes(lastResult.size) : undefined}
            label="Export trimmed clip"
          />
        </aside>
      </div>
      {busy && (
        <ProgressOverlay
          title="Rendering your cut"
          detail="The browser is re-encoding in real time. Keep this tab in the foreground for the best result."
          progress={progress}
        />
      )}
    </ToolPage>
  )
}

function supportedFormatsSafe(): VideoFormat[] {
  try {
    return supportedFormats()
  } catch {
    return []
  }
}
