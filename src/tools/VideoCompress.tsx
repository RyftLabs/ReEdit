import { useEffect, useMemo, useState } from 'react'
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

const tool = getTool('video-compress')!

const PRESETS = [
  { id: 'chat', label: 'Chat', height: 480, bitrate: 1_600_000, hint: 'Small, quick to send' },
  { id: 'web', label: 'Web', height: 720, bitrate: 3_500_000, hint: 'Good for the web' },
  { id: 'hd', label: 'HD', height: 1080, bitrate: 7_000_000, hint: 'Crisp 1080p' },
  { id: 'max', label: 'Max', height: 0, bitrate: 14_000_000, hint: 'Near source quality' },
] as const

export default function VideoCompressTool() {
  const { data, load, reset, error } = useVideoFile()
  const [preset, setPreset] = useState<(typeof PRESETS)[number]['id']>('web')
  const [bitrate, setBitrate] = useState(3_500_000)
  const [scale, setScale] = useState(100)
  const [includeAudio, setIncludeAudio] = useState(true)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [filename, setFilename] = useState('compressed-video')
  const [result, setResult] = useState<{ size: number; ext: string; w: number; h: number } | null>(null)
  const format = useMemo(() => pickFormat(true), [])
  const video = data?.video ?? null

  useEffect(() => {
    if (!data) return
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-compressed')
    setResult(null)
    if (data.width >= data.height && data.height <= 720) setScale(100)
  }, [data])

  const active = PRESETS.find((p) => p.id === preset)!
  const outH = data
    ? active.height
      ? Math.min(active.height, Math.round((data.height * scale) / 100))
      : Math.round((data.height * scale) / 100)
    : 0
  const outW = data ? Math.round((outH * data.width) / data.height / 2) * 2 : 0
  const estimate = data ? (bitrate / 8) * data.duration : 0
  const previewW = data ? Math.min(960, data.width) : 1
  const previewH = data ? Math.round((previewW * data.height) / data.width) : 1

  const applyPreset = (id: (typeof PRESETS)[number]['id']) => {
    setPreset(id)
    const p = PRESETS.find((x) => x.id === id)!
    setBitrate(p.bitrate)
    if (p.height === 0) setScale(100)
    else if (data) setScale(Math.min(100, Math.round((p.height / data.height) * 100)))
  }

  const compress = async () => {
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
        bitrate: bitrate * (includeAudio ? 1 : 1.02),
        includeAudio,
        mimeType: format.mimeType,
        draw: (c, el) => {
          c.fillStyle = '#000'
          c.fillRect(0, 0, outW, outH)
          c.imageSmoothingQuality = 'high'
          c.drawImage(el, 0, 0, el.videoWidth, el.videoHeight, 0, 0, outW, outH)
        },
        onProgress: setProgress,
      })
      setResult({ size: res.blob.size, ext: res.extension, w: outW, h: outH })
      downloadBlob(res.blob, safeName(filename, res.extension))
      const saved = Math.round((1 - res.blob.size / data.file.size) * 100)
      toast(`Compressed · ${formatBytes(res.blob.size)}${saved > 0 ? ` (−${saved}%)` : ''}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Compression failed.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <ToolPage
      tool={tool}
      badges={[{ label: 'Live size estimate', icon: 'compress' }, { label: 'MP4 or WebM', icon: 'film' }]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="video/*"
                title="Drop a video to compress"
                hint="Choose a size/quality trade-off and see the estimate before you commit. Export re-encodes locally at realtime speed."
                formats={['MP4', 'WEBM', 'MOV']}
                icon="compress"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="compress" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <button className="btn btn-ghost btn-sm" onClick={reset}>
                    <Icon name="x" size={13} /> Replace
                  </button>
                }
                footer={
                  <>
                    <span className="tl-info">
                      <Icon name="film" size={11} /> {data.duration.toFixed(2)}s
                    </span>
                    <span className="tl-dot" />
                    <span>
                      {data.width}×{data.height} → {outW}×{outH}
                    </span>
                    <span className="tl-dot" />
                    <span>{formatBytes(data.file.size)} source</span>
                    <span className="spacer" />
                    <span>{(bitrate / 1_000_000).toFixed(1)} Mbps</span>
                  </>
                }
              >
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
              </Stage>

              <div className="compress-stats">
                <div>
                  <span>Source</span>
                  <b>{formatBytes(data.file.size)}</b>
                  <em>
                    {data.width}×{data.height} · {(data.file.size * 8) / Math.max(0.1, data.duration) / 1_000_000}
                    Mbps
                  </em>
                </div>
                <div className="compress-arrow">
                  <Icon name="arrowRight" size={16} />
                  <span>{result ? `−${Math.round((1 - result.size / data.file.size) * 100)}%` : 'estimated'}</span>
                </div>
                <div>
                  <span>{result ? 'Exported' : 'Estimated'}</span>
                  <b style={{ color: 'var(--acid)' }}>{formatBytes(result?.size ?? estimate)}</b>
                  <em>
                    {outW}×{outH} · {(bitrate / 1_000_000).toFixed(1)} Mbps
                  </em>
                </div>
              </div>
              <Note icon="info">
                The estimate uses the target bitrate × duration. Realtime encoding means a 2-minute clip
                takes about 2 minutes to export — keep this tab visible until it completes.
              </Note>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Quality preset" icon="compress">
            <div className="tl-chip-grid">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  className={`tl-chip-card ${preset === p.id ? 'on' : ''}`}
                  onClick={() => applyPreset(p.id)}
                >
                  <Icon name={p.id === 'chat' ? 'compress' : p.id === 'max' ? 'star' : 'film'} size={13} />
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {p.label}
                    <span style={{ fontSize: 9, color: 'var(--muted-2)' }}>{p.hint}</span>
                  </span>
                </button>
              ))}
            </div>
            <Slider
              label="Bitrate"
              value={bitrate / 1_000_000}
              min={0.5}
              max={24}
              step={0.5}
              onChange={(v) => setBitrate(v * 1_000_000)}
              format={(v) => `${v.toFixed(1)} Mbps`}
            />
            <Slider label="Resolution" value={scale} min={20} max={100} onChange={setScale} format={(v) => `${v}%`} />
            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 12, color: 'var(--paper-dim)' }}>
              <input
                type="checkbox"
                className="checkbox"
                checked={includeAudio}
                onChange={(e) => setIncludeAudio(e.target.checked)}
              />
              Keep audio
            </label>
            <div className="tl-note">
              <Icon name="info" size={14} />
              <div>
                Output container: <b>{format.label}</b>. Supported formats depend on the browser.
              </div>
            </div>
            <span className="tag">auto bitrate for this size: {(autoBitrate(outW, outH, 30, 0.6) / 1_000_000).toFixed(1)} Mbps</span>
          </Panel>

          <ExportCard
            filename={filename}
            onFilename={setFilename}
            ext={result?.ext ?? format.ext}
            onExport={compress}
            busy={busy}
            disabled={!data}
            sizeHint={result ? formatBytes(result.size) : `≈ ${formatBytes(estimate)}`}
            label="Compress video"
          />
        </aside>
      </div>
      {busy && (
        <ProgressOverlay
          title="Compressing"
          detail="The browser is playing and re-encoding your video in real time."
          progress={progress}
        />
      )}
    </ToolPage>
  )
}
