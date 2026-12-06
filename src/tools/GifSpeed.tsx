import { useEffect, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { decodeAnimatedImage, encodeGif, type GifFrameInput } from '../lib/gif'
import { downloadBlob, formatBytes, makeCanvas, safeName } from '../lib/utils'
import { Icon, Segmented, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import { Dropzone, ExportCard, Note, Panel, ProgressOverlay, Stage, useObjectUrl } from './ui'

const tool = getTool('gif-speed')!

type Loaded = {
  file: File
  width: number
  height: number
  frames: { canvas: HTMLCanvasElement; delay: number }[]
}

type Mode = 'normal' | 'reverse' | 'pingpong'

export default function GifSpeedTool() {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [speed, setSpeed] = useState(1)
  const [mode, setMode] = useState<Mode>('normal')
  const [dither, setDither] = useState(true)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ blob: Blob; frames: number; duration: number } | null>(null)
  const [filename, setFilename] = useState('retimed-gif')
  const resultUrl = useObjectUrl(result?.blob)
  const previewUrl = useRef<string>('')

  useEffect(
    () => () => {
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
    },
    [],
  )

  const load = async (file: File) => {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const decoded = await decodeAnimatedImage(file)
      setLoaded({ file, ...decoded })
      setFilename(file.name.replace(/\.[^.]+$/, '') + '-' + (mode === 'reverse' ? 'reversed' : `${speed}x`))
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
      previewUrl.current = file.name
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not decode that animation.')
    } finally {
      setBusy(false)
    }
  }

  const ordered = () => {
    if (!loaded) return []
    const frames = [...loaded.frames]
    if (mode === 'reverse') frames.reverse()
    if (mode === 'pingpong') {
      const tail = frames.slice(1, -1).reverse()
      return [...frames, ...tail]
    }
    return frames
  }

  const render = async () => {
    if (!loaded) return
    const sequence = ordered()
    setBusy(true)
    setProgress(0)
    try {
      const frames: GifFrameInput[] = []
      for (let i = 0; i < sequence.length; i++) {
        const f = sequence[i]
        const canvas = makeCanvas(f.canvas.width, f.canvas.height)
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!
        ctx.drawImage(f.canvas, 0, 0)
        frames.push({
          data: ctx.getImageData(0, 0, canvas.width, canvas.height).data,
          delay: Math.max(20, f.delay / speed),
        })
        setProgress((i + 1) / (sequence.length + 1))
      }
      const blob = encodeGif({
        width: loaded.width,
        height: loaded.height,
        frames,
        dither,
        maxColors: 256,
        loop: true,
      })
      setResult({
        blob,
        frames: frames.length,
        duration: frames.reduce((n, f) => n + f.delay, 0),
      })
      setProgress(1)
      downloadBlob(blob, safeName(filename, 'gif'))
      toast(`GIF retimed · ${frames.length} frames · ${formatBytes(blob.size)}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not re-encode the GIF.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  const inputDuration = loaded ? loaded.frames.reduce((n, f) => n + f.delay, 0) / 1000 : 0
  const outFrames = loaded ? ordered().length : 0
  const outDuration = loaded ? (inputDuration * outFrames) / Math.max(1, loaded.frames.length) / speed : 0

  return (
    <ToolPage tool={tool} badges={[{ label: 'Speed · reverse', icon: 'speed' }, { label: 'Ping-pong', icon: 'rotate' }]}>
      <div className="tl-layout">
        <div className="tl-main">
          {!loaded ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="image/gif,image/webp,image/apng"
                title="Drop a GIF to retime"
                hint="Speed it up, slow it down, reverse it or make a boomerang — all frames are re-encoded locally."
                formats={['GIF', 'ANIMATED WEBP']}
                icon="speed"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="speed" size={13} /> {loaded.file.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge">{loaded.frames.length} frames</span>
                    <button className="btn btn-ghost btn-sm" onClick={() => { setLoaded(null); setResult(null) }}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">
                      <Icon name="clock" size={11} /> {inputDuration.toFixed(2)}s in → {outDuration.toFixed(2)}s out
                    </span>
                    <span className="tl-dot" />
                    <span>{outFrames} output frames · {speed}×</span>
                    <span className="spacer" />
                    <span>{formatBytes(loaded.file.size)} source</span>
                  </>
                }
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'center' }}>
                  <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', justifyContent: 'center' }}>
                    <div style={{ textAlign: 'center' }}>
                      <img
                        src={loaded.frames[0].canvas.toDataURL('image/png')}
                        alt="Original first frame"
                        style={{ maxHeight: '34vh', borderRadius: 4, border: '1px solid var(--line)' }}
                      />
                      <div className="tag" style={{ marginTop: 6 }}>first frame</div>
                    </div>
                    {resultUrl && (
                      <div style={{ textAlign: 'center' }}>
                        <img
                          src={resultUrl}
                          alt="Retimed GIF"
                          style={{ maxHeight: '34vh', borderRadius: 4, border: '1px solid var(--acid)' }}
                        />
                        <div className="tag" style={{ marginTop: 6, color: 'var(--acid)' }}>
                          {result?.frames} frames · {(result ? result.duration / 1000 : 0).toFixed(2)}s
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </Stage>
              <Note icon="info">
                Reverse and ping-pong reorder existing frames — no interpolation. A 0.5× speed doubles the
                delay of each frame, keeping the motion smooth.
              </Note>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Timing" icon="speed">
            <Slider
              label="Speed"
              value={speed}
              min={0.25}
              max={4}
              step={0.05}
              onChange={setSpeed}
              format={(v) => `${v.toFixed(2)}× ${v < 1 ? '(slower)' : v > 1 ? '(faster)' : ''}`}
            />
            <div className="tl-chips">
              {[0.5, 1, 1.5, 2, 3, 4].map((s) => (
                <button key={s} className={`tl-chip ${speed === s ? 'on' : ''}`} onClick={() => setSpeed(s)}>
                  {s}×
                </button>
              ))}
            </div>
            <Segmented
              full
              value={mode}
              onChange={setMode}
              options={[
                { value: 'normal', label: 'Forward' },
                { value: 'reverse', label: 'Reverse' },
                { value: 'pingpong', label: 'Ping-pong' },
              ]}
            />
            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 12, color: 'var(--paper-dim)' }}>
              <input type="checkbox" className="checkbox" checked={dither} onChange={(e) => setDither(e.target.checked)} />
              Dither gradients
            </label>
            <span className="tag">
              {outFrames} frames · {outDuration.toFixed(2)}s loop
            </span>
          </Panel>

          <ExportCard
            filename={filename}
            onFilename={setFilename}
            ext="gif"
            onExport={render}
            busy={busy}
            disabled={!loaded}
            sizeHint={result ? formatBytes(result.blob.size) : undefined}
            label="Encode retimed GIF"
          />
        </aside>
      </div>
      {busy && (
        <ProgressOverlay
          title={loaded ? 'Re-encoding GIF' : 'Decoding GIF'}
          detail="Frames are rebuilt in this tab."
          progress={loaded ? progress : 0.4}
        />
      )}
    </ToolPage>
  )
}
