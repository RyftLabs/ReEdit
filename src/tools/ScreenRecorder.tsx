import { useEffect, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { AudioRouter } from '../lib/audio'
import { canRecord, pickFormat, supportedFormats } from '../lib/videoCapture'
import { repairMp4Duration } from '../lib/mp4Duration'
import { downloadBlob, formatBytes, formatDuration, safeName } from '../lib/utils'
import { Icon, Segmented, Slider, Spinner, toast } from '../ui/kit'
import { getTool } from './catalog'
import { ExportCard, Note, Panel, Stage } from './ui'

const tool = getTool('screen-recorder')!

type State = 'idle' | 'requesting' | 'ready' | 'recording' | 'paused' | 'done'

export default function ScreenRecorderTool() {
  const [source, setSource] = useState<'screen' | 'camera'>('screen')
  const [withMic, setWithMic] = useState(true)
  const [withSystemAudio, setWithSystemAudio] = useState(true)
  const [quality, setQuality] = useState(70)
  const [state, setState] = useState<State>('idle')
  const [seconds, setSeconds] = useState(0)
  const [result, setResult] = useState<{ blob: Blob; url: string; ext: string } | null>(null)
  const [filename, setFilename] = useState('screen-recording')
  const [error, setError] = useState<string | null>(null)
  const previewRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const micRef = useRef<MediaStream | null>(null)
  const routerRef = useRef<AudioRouter | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<BlobPart[]>([])
  const timerRef = useRef<number | null>(null)
  const startedAt = useRef(0)
  const secondsRef = useRef(0)
  const runRef = useRef(0)

  useEffect(() => {
    return () => {
      stopAll()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const stopAll = () => {
    if (timerRef.current) window.clearInterval(timerRef.current)
    timerRef.current = null
    recorderRef.current?.state !== 'inactive' && recorderRef.current?.stop()
    streamRef.current?.getTracks().forEach((t) => t.stop())
    micRef.current?.getTracks().forEach((t) => t.stop())
    void routerRef.current?.close()
    routerRef.current = null
    streamRef.current = null
    micRef.current = null
  }

  const attachPreview = (stream: MediaStream) => {
    if (previewRef.current) {
      previewRef.current.srcObject = stream
      previewRef.current.muted = true
      void previewRef.current.play().catch(() => undefined)
    }
  }

  const setup = async () => {
    setError(null)
    setState('requesting')
    try {
      let display: MediaStream
      if (source === 'screen') {
        if (!navigator.mediaDevices?.getDisplayMedia) {
          throw new Error('Screen capture is not available in this browser. Try Chrome or Edge on desktop.')
        }
        display = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 60, max: 60 } },
          audio: withSystemAudio,
        })
      } else {
        display = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
          audio: false,
        })
      }
      streamRef.current = display
      if (withMic) {
        try {
          micRef.current = await navigator.mediaDevices.getUserMedia({ audio: true })
        } catch {
          toast('Microphone permission was declined — recording without it.', { error: true })
        }
      }
      attachPreview(display)
      setState('ready')
      display.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') stop()
        else {
          setState('idle')
          streamRef.current?.getTracks().forEach((t) => t.stop())
        }
      })
    } catch (e) {
      setState('idle')
      const msg = e instanceof Error ? e.message : 'Could not start capture.'
      setError(msg.includes('Permission') ? 'Permission was denied. Allow screen/microphone access and try again.' : msg)
    }
  }

  const start = async () => {
    if (!streamRef.current) return
    try {
      setState('recording')
      chunksRef.current = []
      const tracks: MediaStreamTrack[] = []
      streamRef.current.getVideoTracks().forEach((t) => tracks.push(t))
      const audioSources: MediaStream[] = []
      if (streamRef.current.getAudioTracks().length) {
        const sys = new MediaStream(streamRef.current.getAudioTracks())
        audioSources.push(sys)
      }
      if (micRef.current) audioSources.push(micRef.current)

      let mixedStream: MediaStream | null = null
      if (audioSources.length) {
        const router = new AudioRouter()
        await router.resume()
        routerRef.current = router
        for (const stream of audioSources) {
          if (stream.getAudioTracks().length) router.attachStream(stream, 0.95)
        }
        mixedStream = new MediaStream([router.track()])
      }
      const out = new MediaStream([...tracks, ...(mixedStream ? mixedStream.getAudioTracks() : [])])
      const format = pickFormat(true)
      const recorder = new MediaRecorder(out, {
        ...(format.mimeType ? { mimeType: format.mimeType } : {}),
        videoBitsPerSecond: Math.round(2_000_000 + quality * 160_000),
        audioBitsPerSecond: 160000,
      })
      recorderRef.current = recorder
      const run = ++runRef.current
      recorder.ondataavailable = (e) => e.data.size && chunksRef.current.push(e.data)
      recorder.onstop = async () => {
        if (run !== runRef.current) return
        let blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'video/webm' })
        if (blob.size) {
          const recordedFor = Math.max(0.1, secondsRef.current)
          if ((recorder.mimeType || '').includes('mp4')) {
            // Same MediaRecorder MP4 header bug as the editor exports: repair
            // the movie duration before the file reaches the download.
            blob = await repairMp4Duration(blob, recordedFor)
          }
          if (run !== runRef.current) return
          const url = URL.createObjectURL(blob)
          const extension = (recorder.mimeType || '').includes('mp4') ? 'mp4' : 'webm'
          setResult({ blob, url, ext: extension })
          setState('done')
          downloadBlob(blob, safeName(filename, extension))
          toast(`Recording saved · ${formatBytes(blob.size)}`)
        }
        stopAll()
      }
      recorder.start(1000)
      startedAt.current = Date.now()
      secondsRef.current = 0
      setSeconds(0)
      timerRef.current = window.setInterval(() => {
        secondsRef.current = (Date.now() - startedAt.current) / 1000
        setSeconds(secondsRef.current)
      }, 250)
    } catch (e) {
      setState('ready')
      toast(e instanceof Error ? e.message : 'Could not start recording.', { error: true })
    }
  }

  const stop = () => {
    if (timerRef.current) window.clearInterval(timerRef.current)
    timerRef.current = null
    if (state === 'recording') secondsRef.current = (Date.now() - startedAt.current) / 1000
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop()
    streamRef.current?.getTracks().forEach((t) => t.stop())
    micRef.current?.getTracks().forEach((t) => t.stop())
  }

  const pause = () => {
    const rec = recorderRef.current
    if (!rec) return
    if (rec.state === 'recording') {
      rec.pause()
      secondsRef.current = (Date.now() - startedAt.current) / 1000
      setState('paused')
      if (timerRef.current) window.clearInterval(timerRef.current)
    } else if (rec.state === 'paused') {
      rec.resume()
      setState('recording')
      startedAt.current = Date.now() - secondsRef.current * 1000
      timerRef.current = window.setInterval(() => {
        secondsRef.current = (Date.now() - startedAt.current) / 1000
        setSeconds(secondsRef.current)
      }, 250)
    }
  }

  const resetAll = () => {
    runRef.current += 1
    stopAll()
    streamRef.current = null
    if (previewRef.current) previewRef.current.srcObject = null
    setResult(null)
    setState('idle')
    secondsRef.current = 0
    setSeconds(0)
  }

  const format = pickFormat(true)

  return (
    <ToolPage
      tool={tool}
      badges={[{ label: 'Screen or camera', icon: 'record' }, { label: 'Mic mixing', icon: 'mic' }]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          <Stage
            title={
              <>
                <Icon name="record" size={13} /> Recorder
                {state === 'recording' && (
                  <span style={{ color: 'var(--coral)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span className="pulse-dot" style={{ background: 'var(--coral)' }} /> REC
                  </span>
                )}
              </>
            }
            toolbar={
              <>
                <span className="badge">{formatDuration(seconds)}</span>
                {state === 'ready' || state === 'recording' || state === 'paused' ? (
                  <button className="btn btn-ghost btn-sm" onClick={resetAll}>
                    <Icon name="x" size={13} /> Cancel
                  </button>
                ) : (
                  <button className="btn btn-ghost btn-sm" onClick={resetAll}>
                    <Icon name="rotate" size={13} /> Reset
                  </button>
                )}
              </>
            }
            footer={
              <>
                <span className="tl-info">
                  <Icon name="monitor" size={11} /> {source === 'screen' ? 'Screen / window' : 'Camera'}
                </span>
                <span className="tl-dot" />
                <span>{withMic ? 'microphone on' : 'no microphone'}</span>
                <span className="tl-dot" />
                <span>{withSystemAudio && source === 'screen' ? 'system audio requested' : 'system audio off'}</span>
                <span className="spacer" />
                <span>{format.label}</span>
              </>
            }
          >
            <div style={{ width: '100%', maxWidth: 980 }}>
              <div
                style={{
                  position: 'relative',
                  background: '#050507',
                  borderRadius: 8,
                  overflow: 'hidden',
                  aspectRatio: '16 / 9',
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                <video
                  ref={previewRef}
                  playsInline
                  muted
                  style={{ width: '100%', height: '100%', objectFit: 'contain', display: state === 'idle' ? 'none' : 'block' }}
                />
                {state === 'idle' && (
                  <div style={{ textAlign: 'center', padding: 30 }}>
                    <span className="tl-drop-icon" style={{ margin: '0 auto 14px' }}>
                      <Icon name="record" size={24} />
                    </span>
                    <h3 style={{ fontSize: 16, marginBottom: 6 }}>Ready when you are</h3>
                    <p className="muted" style={{ fontSize: 12.5, maxWidth: 380, lineHeight: 1.6 }}>
                      Choose a source, then hit record. Screen capture, a window or your camera — with
                      optional microphone and tab audio.
                    </p>
                  </div>
                )}
                {state === 'requesting' && (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                    <Spinner size={20} />
                    <span className="muted" style={{ fontSize: 12 }}>
                      Waiting for permission…
                    </span>
                  </div>
                )}
              </div>
              <div className="tl-playbar" style={{ marginTop: 14 }}>
                {state === 'idle' && (
                  <button className="btn btn-primary" onClick={setup} disabled={!canRecord()}>
                    <Icon name="monitor" size={15} /> Choose source
                  </button>
                )}
                {state === 'ready' && (
                  <button className="btn btn-primary" onClick={start}>
                    <Icon name="record" size={15} /> Start recording
                  </button>
                )}
                {(state === 'recording' || state === 'paused') && (
                  <>
                    <button className="btn btn-outline" onClick={pause}>
                      <Icon name={state === 'paused' ? 'play' : 'pause'} size={15} />
                      {state === 'paused' ? 'Resume' : 'Pause'}
                    </button>
                    <button className="btn btn-primary" onClick={stop}>
                      <Icon name="stop" size={14} /> Stop & save
                    </button>
                  </>
                )}
                {state === 'done' && result && (
                  <>
                    <video
                      src={result.url}
                      controls
                      style={{ width: '100%', borderRadius: 8, maxHeight: 300, background: '#000' }}
                    />
                  </>
                )}
                {state === 'done' && (
                  <button className="btn btn-outline btn-sm" onClick={resetAll}>
                    <Icon name="rotate" size={13} /> Record again
                  </button>
                )}
              </div>
            </div>
          </Stage>
          {error && <Note tone="warn">{error}</Note>}
          <Note icon="info">
            Screen recording needs a secure context (https or localhost) and browser permission. Tab
            audio depends on the browser and the source you pick — choose a tab and enable “share audio”
            if available.
          </Note>
        </div>

        <aside className="tl-side">
          <Panel title="Source" icon="monitor">
            <Segmented
              full
              value={source}
              onChange={(v) => {
                setSource(v)
                if (state !== 'idle') resetAll()
              }}
              options={[
                { value: 'screen', label: 'Screen' },
                { value: 'camera', label: 'Camera' },
              ]}
            />
            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 12, color: 'var(--paper-dim)' }}>
              <input
                type="checkbox"
                className="checkbox"
                checked={withMic}
                onChange={(e) => setWithMic(e.target.checked)}
                disabled={state !== 'idle'}
              />
              Microphone
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 12, color: 'var(--paper-dim)' }}>
              <input
                type="checkbox"
                className="checkbox"
                checked={withSystemAudio}
                onChange={(e) => setWithSystemAudio(e.target.checked)}
                disabled={state !== 'idle' || source === 'camera'}
              />
              System / tab audio
            </label>
            <Slider label="Quality" value={quality} min={10} max={100} onChange={setQuality} format={(v) => `${v}%`} />
            <div className="tl-note">
              <Icon name="info" size={14} />
              <div>
                Available containers here: {supportedFormats().map((f) => f.label.split(' · ')[0]).join(', ') || 'browser default'}.
              </div>
            </div>
          </Panel>

          {result ? (
            <ExportCard
              filename={filename}
              onFilename={setFilename}
              ext={result.ext}
              onExport={() => downloadBlob(result.blob, safeName(filename, result.ext))}
              label="Download recording"
              sizeHint={formatBytes(result.blob.size)}
            />
          ) : (
            <Panel title="Session" icon="record">
              <div className="compress-stats" style={{ gridTemplateColumns: '1fr 1fr', padding: 12 }}>
                <div>
                  <span>Elapsed</span>
                  <b style={{ fontSize: 18 }}>{formatDuration(seconds)}</b>
                </div>
                <div>
                  <span>Status</span>
                  <b style={{ fontSize: 13, textTransform: 'capitalize' }}>{state}</b>
                </div>
              </div>
              <span className="tag">
                {state === 'recording' ? 'recording in real time' : 'nothing recorded yet'}
              </span>
            </Panel>
          )}
        </aside>
      </div>
    </ToolPage>
  )
}
