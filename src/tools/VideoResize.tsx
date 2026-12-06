import { useEffect, useMemo, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { autoBitrate, pickFormat, recordVideoRange } from '../lib/videoCapture'
import { downloadBlob, formatBytes, makeCanvas, safeName } from '../lib/utils'
import { Icon, Segmented, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import {
  Dropzone,
  ExportCard,
  Note,
  NumberField,
  Panel,
  ProgressOverlay,
  Stage,
  VideoCanvas,
  useVideoFile,
} from './ui'

const tool = getTool('video-resize')!

const PRESETS = [
  { label: '1080p', w: 1920, h: 1080 },
  { label: '720p', w: 1280, h: 720 },
  { label: 'Vertical', w: 1080, h: 1920 },
  { label: 'Square', w: 1080, h: 1080 },
  { label: '4:5', w: 1080, h: 1350 },
  { label: '480p', w: 854, h: 480 },
]

export default function VideoResizeTool() {
  const { data, load, reset, error } = useVideoFile()
  const [w, setW] = useState(0)
  const [h, setH] = useState(0)
  const [lock, setLock] = useState(true)
  const [fit, setFit] = useState<'cover' | 'contain'>('cover')
  const [bg, setBg] = useState('#000000')
  const [quality, setQuality] = useState(75)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [filename, setFilename] = useState('resized-video')
  const [result, setResult] = useState<{ size: number; ext: string; w: number; h: number } | null>(null)
  const format = useMemo(() => pickFormat(true), [])
  const video = data?.video ?? null

  useEffect(() => {
    if (!data) return
    setW(data.width)
    setH(data.height)
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-resized')
    setResult(null)
  }, [data])

  const ratio = data ? data.width / data.height : 1
  const outW = Math.max(2, Math.round(w / 2) * 2)
  const outH = Math.max(2, Math.round(h / 2) * 2)
  const previewW = data ? Math.min(960, data.width) : 1
  const previewH = data ? Math.round((previewW * data.height) / data.width) : 1

  const setWidth = (v: number) => {
    setW(v)
    if (lock) setH(Math.round(v / ratio))
  }
  const setHeight = (v: number) => {
    setH(v)
    if (lock) setW(Math.round(v * ratio))
  }

  const resize = async () => {
    if (!data) return
    const canvas = makeCanvas(outW, outH)
    setBusy(true)
    setProgress(0)
    try {
      video?.pause()
      const res = await recordVideoRange({
        video: data.video,
        canvas,
        start: 0,
        end: data.duration,
        fps: 30,
        bitrate: autoBitrate(outW, outH, 30, quality / 100),
        includeAudio: true,
        mimeType: format.mimeType,
        draw: (c, el) => {
          c.fillStyle = bg
          c.fillRect(0, 0, outW, outH)
          c.imageSmoothingQuality = 'high'
          if (fit === 'cover') {
            const s = Math.max(outW / el.videoWidth, outH / el.videoHeight)
            const dw = el.videoWidth * s
            const dh = el.videoHeight * s
            c.drawImage(el, (outW - dw) / 2, (outH - dh) / 2, dw, dh)
          } else {
            const s = Math.min(outW / el.videoWidth, outH / el.videoHeight)
            const dw = el.videoWidth * s
            const dh = el.videoHeight * s
            c.drawImage(el, (outW - dw) / 2, (outH - dh) / 2, dw, dh)
          }
        },
        onProgress: setProgress,
      })
      setResult({ size: res.blob.size, ext: res.extension, w: outW, h: outH })
      downloadBlob(res.blob, safeName(filename, res.extension))
      toast(`Video resized to ${outW}×${outH}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export failed.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <ToolPage
      tool={tool}
      badges={[{ label: 'Scale & crop', icon: 'resize' }, { label: 'Social ratios', icon: 'aspect' }]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="video/*"
                title="Drop a video to resize"
                hint="Fit it to a social aspect, scale to 1080p or set an exact size. Cover crops, contain letterboxes."
                formats={['MP4', 'WEBM', 'MOV']}
                icon="resize"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="resize" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge">
                      {outW}×{outH}
                    </span>
                    <button className="btn btn-ghost btn-sm" onClick={reset}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">
                      {data.width}×{data.height} source
                    </span>
                    <span className="tl-dot" />
                    <span>{fit === 'cover' ? 'crop to fill' : 'letterbox'}</span>
                    <span className="tl-dot" />
                    <span>{data.duration.toFixed(2)}s</span>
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
                    draw={(ctx, el, cw, ch) => {
                      ctx.fillStyle = '#000'
                      ctx.fillRect(0, 0, cw, ch)
                      if (!el) return
                      const s = Math.max(cw / el.videoWidth, ch / el.videoHeight)
                      ctx.drawImage(el, (cw - el.videoWidth * s) / 2, (ch - el.videoHeight * s) / 2, el.videoWidth * s, el.videoHeight * s)
                    }}
                  />
                  <div className="tl-playbar" style={{ marginTop: 12 }}>
                    <button
                      className="btn btn-outline btn-sm"
                      onClick={() => {
                        if (!video) return
                        if (video.paused) {
                          video.muted = true
                          void video.play()
                        } else video.pause()
                      }}
                    >
                      <Icon name="play" size={13} /> Preview
                    </button>
                    <span className="tag">output frame {outW}×{outH}</span>
                  </div>
                </div>
              </Stage>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Dimensions" icon="resize">
            <div className="tl-2col">
              <NumberField label="Width" value={w} onChange={setWidth} min={2} max={4096} suffix="px" />
              <NumberField label="Height" value={h} onChange={setHeight} min={2} max={4096} suffix="px" />
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 12, color: 'var(--paper-dim)' }}>
              <input type="checkbox" className="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} />
              Lock aspect ratio
            </label>
            <div className="tl-chips">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  className={`tl-chip ${w === p.w && h === p.h ? 'on' : ''}`}
                  onClick={() => {
                    setW(p.w)
                    setH(p.h)
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <Segmented
              full
              value={fit}
              onChange={setFit}
              options={[
                { value: 'cover', label: 'Crop to fill' },
                { value: 'contain', label: 'Letterbox' },
              ]}
            />
            {fit === 'contain' && (
              <div className="tl-color">
                <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} />
                <span>{bg}</span>
              </div>
            )}
            <Slider label="Quality" value={quality} min={20} max={100} onChange={setQuality} format={(v) => `${v}%`} />
            <span className="tag">
              ≈ {((autoBitrate(outW, outH, 30, quality / 100) * data?.duration!) / 8 / 1_000_000).toFixed(1)} MB output
            </span>
          </Panel>

          <ExportCard
            filename={filename}
            onFilename={setFilename}
            ext={result?.ext ?? format.ext}
            onExport={resize}
            busy={busy}
            disabled={!data}
            sizeHint={result ? formatBytes(result.size) : undefined}
            label="Export resized video"
          />
        </aside>
      </div>
      {busy && (
        <ProgressOverlay
          title="Resizing video"
          detail="Re-encoding locally through a canvas — realtime speed."
          progress={progress}
        />
      )}
    </ToolPage>
  )
}
