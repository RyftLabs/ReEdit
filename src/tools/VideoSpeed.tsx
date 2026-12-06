import { useEffect, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { autoBitrate, pickFormat, recordVideoRange } from '../lib/videoCapture'
import { downloadBlob, formatBytes, makeCanvas, safeName } from '../lib/utils'
import { Icon, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import {
  Dropzone,
  ExportCard,
  Note,
  Panel,
  ProgressOverlay,
  Stage,
  VideoCanvas,
  useVideoFile,
} from './ui'

const tool = getTool('video-speed')!

export default function VideoSpeedTool() {
  const { data, load, reset, error } = useVideoFile()
  const [speed, setSpeed] = useState(2)
  const [includeAudio, setIncludeAudio] = useState(true)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [filename, setFilename] = useState('speed-change')
  const [result, setResult] = useState<{ size: number; ext: string } | null>(null)
  const format = pickFormat(true)
  const video = data?.video ?? null

  useEffect(() => {
    if (!data) return
    setFilename(`${data.file.name.replace(/\.[^.]+$/, '')}-${speed}x`)
    setResult(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])

  useEffect(() => {
    if (!video) return
    video.playbackRate = speed
    const preserve = 'preservesPitch' in video ? (video as HTMLVideoElement & { preservesPitch: boolean }) : null
    if (preserve) preserve.preservesPitch = true
  }, [video, speed])

  useEffect(() => {
    if (!video) return
    return () => {
      video.playbackRate = 1
      video.pause()
    }
  }, [video])

  const outDuration = data ? data.duration / speed : 0
  const previewW = data ? Math.min(920, data.width) : 1
  const previewH = data ? Math.round((previewW * data.height) / data.width) : 1

  const render = async () => {
    if (!data) return
    const canvas = makeCanvas(data.width, data.height)
    setBusy(true)
    setProgress(0)
    try {
      video?.pause()
      const res = await recordVideoRange({
        video: data.video,
        canvas,
        start: 0,
        end: data.duration,
        speed,
        fps: 30,
        bitrate: autoBitrate(data.width, data.height, 30, 0.75),
        includeAudio,
        mimeType: format.mimeType,
        draw: (c, el) => {
          c.fillStyle = '#000'
          c.fillRect(0, 0, data.width, data.height)
          c.drawImage(el, 0, 0, data.width, data.height)
        },
        onProgress: setProgress,
      })
      setResult({ size: res.blob.size, ext: res.extension })
      downloadBlob(res.blob, safeName(filename, res.extension))
      toast(`Speed change exported · ${formatBytes(res.blob.size)}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export failed.', { error: true })
    } finally {
      setBusy(false)
      if (video) {
        video.playbackRate = speed
      }
    }
  }

  return (
    <ToolPage
      tool={tool}
      badges={[{ label: '0.25× – 4×', icon: 'speed' }, { label: 'Pitch preserved', icon: 'music' }]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="video/*"
                title="Drop a video to retime"
                hint="Slow motion down to a quarter speed, or timelapse up to 4×. The pitch of the audio is preserved."
                formats={['MP4', 'WEBM', 'MOV']}
                icon="speed"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="speed" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge">{speed}× speed</span>
                    <button className="btn btn-ghost btn-sm" onClick={reset}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">
                      <Icon name="clock" size={11} /> {data.duration.toFixed(2)}s → {outDuration.toFixed(2)}s
                    </span>
                    <span className="tl-dot" />
                    <span>{data.width}×{data.height}</span>
                    <span className="spacer" />
                    <span>{formatBytes(data.file.size)}</span>
                  </>
                }
              >
                <div style={{ width: '100%', maxWidth: 920 }}>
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
                    <button
                      className="btn btn-outline btn-sm"
                      onClick={() => {
                        if (!video) return
                        if (video.paused) {
                          video.muted = true
                          video.playbackRate = speed
                          void video.play()
                        } else video.pause()
                      }}
                    >
                      <Icon name="play" size={13} /> Preview at {speed}×
                    </button>
                    <span className="tag">
                      export plays back at {speed}× · {outDuration.toFixed(1)}s result
                    </span>
                  </div>
                </div>
              </Stage>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Playback speed" icon="speed">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {[0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4].map((s) => (
                <button
                  key={s}
                  className={`tl-chip ${speed === s ? 'on' : ''}`}
                  onClick={() => setSpeed(s)}
                >
                  {s}×
                </button>
              ))}
            </div>
            <Slider label="Fine speed" value={speed} min={0.25} max={4} step={0.05} onChange={setSpeed} format={(v) => `${v.toFixed(2)}×`} />
            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 12, color: 'var(--paper-dim)' }}>
              <input
                type="checkbox"
                className="checkbox"
                checked={includeAudio}
                onChange={(e) => setIncludeAudio(e.target.checked)}
              />
              Keep audio (pitch preserved)
            </label>
            <div className="tl-2col">
              <div className="tl-panel" style={{ padding: 10 }}>
                <span className="tag">Original</span>
                <div style={{ fontSize: 15, marginTop: 3 }}>{data ? `${data.duration.toFixed(1)}s` : '—'}</div>
              </div>
              <div className="tl-panel" style={{ padding: 10 }}>
                <span className="tag">Result</span>
                <div style={{ fontSize: 15, marginTop: 3, color: 'var(--acid)' }}>{outDuration.toFixed(1)}s</div>
              </div>
            </div>
            <span className="tag">
              recording takes ≈ {outDuration > 0 ? outDuration.toFixed(0) : 0}s realtime
            </span>
          </Panel>

          <ExportCard
            filename={filename}
            onFilename={setFilename}
            ext={result?.ext ?? format.ext}
            onExport={render}
            busy={busy}
            disabled={!data}
            sizeHint={result ? formatBytes(result.size) : undefined}
            label={`Export at ${speed}×`}
          />
        </aside>
      </div>
      {busy && (
        <ProgressOverlay
          title="Retiming video"
          detail={`Playing and re-encoding at ${speed}×.`}
          progress={progress}
        />
      )}
    </ToolPage>
  )
}
