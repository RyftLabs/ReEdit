import { useEffect, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { decodeAudioBlob, peaksFromBuffer, sliceAudioBuffer, wavFromChannels } from '../lib/audio'
import { autoBitrate, pickFormat, recordVideoRange } from '../lib/videoCapture'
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
  useVideoFile,
} from './ui'

const tool = getTool('video-audio')!

export default function VideoAudioTool() {
  const { data, load, reset, error } = useVideoFile()
  const [tab, setTab] = useState<'extract' | 'mute'>('extract')
  const [buffer, setBuffer] = useState<AudioBuffer | null>(null)
  const [peaks, setPeaks] = useState<number[]>([])
  const [decoding, setDecoding] = useState(false)
  const [start, setStart] = useState(0)
  const [end, setEnd] = useState(0)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [filename, setFilename] = useState('audio-track')
  const [result, setResult] = useState<{ size: number; ext: string } | null>(null)
  const waveRef = useRef<HTMLCanvasElement>(null)
  const format = pickFormat(true)
  const video = data?.video ?? null

  useEffect(() => {
    if (!data) return
    setBuffer(null)
    setPeaks([])
    setStart(0)
    setEnd(data.duration)
    setResult(null)
    setFilename(data.file.name.replace(/\.[^.]+$/, '') + '-audio')
  }, [data])

  useEffect(() => {
    const canvas = waveRef.current
    if (!canvas) return
    const w = 1000
    const h = 180
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = 'rgba(255,255,255,0.035)'
    ctx.fillRect(0, 0, w, h)
    if (!peaks.length) {
      ctx.strokeStyle = 'rgba(255,255,255,0.12)'
      ctx.beginPath()
      ctx.moveTo(0, h / 2)
      ctx.lineTo(w, h / 2)
      ctx.stroke()
      return
    }
    const barW = w / peaks.length
    const selStart = data ? (start / data.duration) * w : 0
    const selEnd = data ? (end / data.duration) * w : w
    peaks.forEach((p, i) => {
      const x = i * barW
      const bh = Math.max(2, p * (h * 0.82))
      const inSelection = x >= selStart && x <= selEnd
      ctx.fillStyle = inSelection ? '#c8ff4d' : 'rgba(255,255,255,0.2)'
      ctx.fillRect(x + barW * 0.15, (h - bh) / 2, Math.max(1, barW * 0.7), bh)
    })
    ctx.strokeStyle = 'rgba(200,255,77,0.5)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(selStart, 0)
    ctx.lineTo(selStart, h)
    ctx.moveTo(selEnd, 0)
    ctx.lineTo(selEnd, h)
    ctx.stroke()
  }, [peaks, start, end, data])

  const analyse = async () => {
    if (!data) return
    setDecoding(true)
    try {
      const decoded = await decodeAudioBlob(data.file)
      setBuffer(decoded)
      setPeaks(peaksFromBuffer(decoded, 240))
      toast('Audio decoded — trim and export as WAV')
    } catch {
      toast('This browser could not decode the audio track. Try an MP4 with AAC audio.', { error: true })
    } finally {
      setDecoding(false)
    }
  }

  const exportWav = async () => {
    if (!data) return
    setBusy(true)
    try {
      let decoded = buffer
      if (!decoded) {
        decoded = await decodeAudioBlob(data.file)
        setBuffer(decoded)
        setPeaks(peaksFromBuffer(decoded, 240))
      }
      const trimmed = sliceAudioBuffer(decoded, start, Math.min(end, decoded.duration))
      const channels = Array.from({ length: trimmed.numberOfChannels }, (_, i) => trimmed.getChannelData(i))
      const wav = wavFromChannels(channels, trimmed.sampleRate, 16)
      setResult({ size: wav.size, ext: 'wav' })
      downloadBlob(wav, safeName(filename, 'wav'))
      toast(`Audio extracted · ${formatBytes(wav.size)}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not decode the audio track.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  const mute = async () => {
    if (!data) return
    const canvas = makeCanvas(data.width, data.height)
    setBusy(true)
    setProgress(0)
    try {
      const res = await recordVideoRange({
        video: data.video,
        canvas,
        start: 0,
        end: data.duration,
        fps: 30,
        bitrate: autoBitrate(data.width, data.height, 30, 0.7),
        includeAudio: false,
        mimeType: format.mimeType,
        draw: (c, el) => {
          c.drawImage(el, 0, 0, data.width, data.height)
        },
        onProgress: setProgress,
      })
      setResult({ size: res.blob.size, ext: res.extension })
      downloadBlob(res.blob, safeName(filename + '-muted', res.extension))
      toast(`Muted video exported · ${formatBytes(res.blob.size)}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export failed.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <ToolPage
      tool={tool}
      badges={[{ label: 'WAV export', icon: 'wave' }, { label: 'Mute video', icon: 'volumeOff' }]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="video/*"
                title="Drop a video for its audio"
                hint="Extract a clean WAV, trim it first, or render the video silent. Audio is decoded with WebAudio — locally."
                formats={['MP4', 'WEBM', 'MOV']}
                icon="volume"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="volume" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <Segmented
                      value={tab}
                      onChange={setTab}
                      options={[
                        { value: 'extract', label: 'Extract audio' },
                        { value: 'mute', label: 'Mute video' },
                      ]}
                    />
                    <button className="btn btn-ghost btn-sm" onClick={reset}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">
                      <Icon name="film" size={11} /> {data.width}×{data.height}
                    </span>
                    <span className="tl-dot" />
                    <span>{data.duration.toFixed(2)}s</span>
                    <span className="tl-dot" />
                    <span>{formatBytes(data.file.size)}</span>
                    <span className="spacer" />
                    <span>{buffer ? `${(buffer.sampleRate / 1000).toFixed(1)} kHz · ${buffer.numberOfChannels}ch` : 'audio not analysed'}</span>
                  </>
                }
              >
                {tab === 'extract' ? (
                  <div style={{ width: '100%', maxWidth: 1000, display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <canvas
                      ref={waveRef}
                      style={{ width: '100%', height: 150, borderRadius: 8, border: '1px solid var(--line)' }}
                    />
                    <div className="tl-playbar">
                      <button className="btn btn-outline btn-sm" onClick={analyse} disabled={decoding}>
                        <Icon name="wave" size={13} /> {buffer ? 'Re-analyse' : 'Analyse audio'}
                      </button>
                      <span className="tl-time">
                        {start.toFixed(2)} → {end.toFixed(2)}s
                      </span>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          if (!data) return
                          setStart(0)
                          setEnd(data.duration)
                        }}
                      >
                        Full track
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{ width: '100%', maxWidth: 900 }}>
                    <VideoCanvas
                      video={video}
                      width={Math.min(900, data.width)}
                      height={Math.round((Math.min(900, data.width) * data.height) / data.width)}
                      draw={(ctx, el, w, h) => {
                        ctx.fillStyle = '#000'
                        ctx.fillRect(0, 0, w, h)
                        if (!el) return
                        ctx.drawImage(el, 0, 0, w, h)
                      }}
                    />
                  </div>
                )}
              </Stage>

              <Note icon="info">
                {tab === 'extract'
                  ? 'WAV is uncompressed: expect roughly 10 MB per minute of stereo audio at 48 kHz. Decoding depends on the browser’s codec support.'
                  : 'Muting re-encodes the picture without an audio track. The original file is untouched.'}
              </Note>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Audio" icon="volume">
            <div className="tl-2col">
              <label className="field">
                <span className="field-label">Start</span>
                <input
                  className="input"
                  type="number"
                  min={0}
                  step={0.1}
                  value={Number(start.toFixed(2))}
                  onChange={(e) => setStart(Math.max(0, Math.min(parseFloat(e.target.value) || 0, end - 0.05)))}
                />
              </label>
              <label className="field">
                <span className="field-label">End</span>
                <input
                  className="input"
                  type="number"
                  min={0}
                  step={0.1}
                  value={Number(end.toFixed(2))}
                  onChange={(e) => setEnd(Math.max(start + 0.05, parseFloat(e.target.value) || 0))}
                />
              </label>
            </div>
            <Slider
              label="Trim from start"
              value={start}
              min={0}
              max={Math.max(0.1, (buffer?.duration ?? data?.duration ?? 1) - 0.1)}
              step={0.05}
              onChange={setStart}
              format={(v) => `${v.toFixed(2)}s`}
            />
            <Slider
              label="Trim at end"
              value={end}
              min={0.1}
              max={buffer?.duration ?? data?.duration ?? 1}
              step={0.05}
              onChange={(v) => setEnd(Math.max(start + 0.05, v))}
              format={(v) => `${v.toFixed(2)}s`}
            />
            <span className="tag">
              {buffer ? `WAV ≈ ${formatBytes((end - start) * buffer.sampleRate * buffer.numberOfChannels * 2)}` : 'analyse to size it'}
            </span>
          </Panel>

          <ExportCard
            filename={filename}
            onFilename={setFilename}
            ext={tab === 'extract' ? 'wav' : result?.ext ?? format.ext}
            onExport={tab === 'extract' ? exportWav : mute}
            busy={busy || decoding}
            disabled={!data || (tab === 'extract' && !buffer)}
            sizeHint={result ? formatBytes(result.size) : undefined}
            label={tab === 'extract' ? 'Download WAV' : 'Download muted video'}
          >
            {tab === 'extract' && !buffer && (
              <button className="btn btn-outline btn-sm btn-block" onClick={analyse} disabled={decoding}>
                <Icon name="wave" size={13} /> {decoding ? 'Decoding…' : 'Analyse audio first'}
              </button>
            )}
          </ExportCard>
        </aside>
      </div>
      {busy && tab === 'mute' && (
        <ProgressOverlay title="Rendering silent video" progress={progress} detail="Re-encoding at realtime speed." />
      )}
    </ToolPage>
  )
}
