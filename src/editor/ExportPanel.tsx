import { useEffect, useRef, useState } from 'react'
import { Icon, Segmented, Spinner, toast } from '../ui/kit'
import { autoBitrate, canRecord, pickFormat, supportedFormats } from '../lib/videoCapture'
import { canEncodeMp4 } from '../lib/mp4Export'
import { downloadBlob, formatBytes, formatShort, safeName } from '../lib/utils'
import { COMPANIONS_HREF } from '../lib/companions'
import { outputSize, projectDuration } from './model'
import { useEditorState } from './store'
import { exportProjectGif, exportProjectVideo, exportStillFrame } from './exportProject'
import RecPanel from './companion/RecPanel'

type Mode = 'video' | 'gif'

export default function ExportPanel({ onClose }: { onClose: () => void }) {
  const state = useEditorState()
  const { project, assets, playhead } = state
  const total = projectDuration(project)
  const formats = supportedFormats().filter((f) => f.ext !== 'mp4' || canEncodeMp4())
  const recordable = canRecord() && formats.length > 0
  const [mode, setMode] = useState<Mode>('video')
  const [mime, setMime] = useState(() => {
    const preferred = pickFormat(true)
    const match = formats.find((f) => f.mimeType === preferred.mimeType)
    return match?.mimeType || formats[0]?.mimeType || ''
  })
  const [height, setHeight] = useState<720 | 1080 | 1440 | 2160>(1080)
  const [fps, setFps] = useState(project.fps)
  const [quality, setQuality] = useState(0.65)
  const [gifWidth, setGifWidth] = useState(480)
  const [gifFps, setGifFps] = useState(10)
  const [filename, setFilename] = useState(project.name)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [done, setDone] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  useEffect(() => {
    const root = dialogRef.current
    if (!root) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const focusable = () =>
      Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null)
    focusable()[0]?.focus()
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const list = focusable()
      if (!list.length) return
      const first = list[0]
      const last = list[list.length - 1]
      if (e.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onTab)
    return () => {
      document.removeEventListener('keydown', onTab)
      previous?.focus()
    }
  }, [])

  const { w, h } = outputSize(project.aspect, height)
  const bitrate = autoBitrate(w, h, fps, quality)
  const estimate = (bitrate / 8) * total

  const run = async () => {
    if (total <= 0.05) {
      setError('Add at least one clip to the timeline first.')
      return
    }
    setBusy(true)
    setError('')
    setDone(null)
    setProgress(0)
    const controller = new AbortController()
    abortRef.current = controller
    const base = filename.trim() || 'reedit-cut'
    try {
      if (mode === 'video') {
        const { blob, ext, warning } = await exportProjectVideo({
          project,
          assets,
          height,
          fps,
          quality,
          mimeType: mime || undefined,
          signal: controller.signal,
          onProgress: setProgress,
        })
        downloadBlob(blob, safeName(`${base}-${height}p`, ext))
        setDone(
          `Saved ${formatBytes(blob.size)} · ${ext.toUpperCase()} ${w}×${h}${warning ? ` · ${warning}` : ''}`,
        )
        toast(
          warning ? `Export saved, but ${warning.toLowerCase()}` : `Export ready · ${formatBytes(blob.size)}`,
          { error: !!warning },
        )
      } else {
        const blob = await exportProjectGif({
          project,
          assets,
          width: gifWidth,
          fps: gifFps,
          maxSeconds: 8,
          signal: controller.signal,
          onProgress: setProgress,
        })
        downloadBlob(blob, safeName(base, 'gif'))
        setDone(`Saved ${formatBytes(blob.size)} · GIF · ${Math.min(total, 8).toFixed(1)}s`)
        toast(`GIF ready · ${formatBytes(blob.size)}`)
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') setError('Export cancelled.')
      else setError(e instanceof Error ? e.message : 'Export failed.')
    } finally {
      setBusy(false)
      abortRef.current = null
    }
  }

  const saveFrame = async () => {
    try {
      const blob = await exportStillFrame(project, assets, playhead, 1080)
      downloadBlob(blob, safeName(`${filename || 'reedit'}-frame`, 'png'))
      toast('Poster frame saved as PNG')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save the frame.', { error: true })
    }
  }

  return (
    <div
      className="ed-export-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Export project"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <div className="ed-export" ref={dialogRef}>
        <header className="ed-export-head">
          <div>
            <span className="eyebrow">Render · on this device</span>
            <h2>Export the cut</h2>
          </div>
          <button className="ed-export-close" onClick={onClose} disabled={busy} aria-label="Close export">
            <Icon name="x" size={17} />
          </button>
        </header>

        <div className="ed-export-body">
          <div className="ed-export-summary">
            <span className="ed-export-thumb" aria-hidden="true">
              <Icon name="film" size={22} />
            </span>
            <div>
              <b>{project.name || 'Untitled cut'}</b>
              <span>
                {project.aspect} · {project.fps} fps · {formatShort(total)} · {project.clips.length} clips
              </span>
            </div>
            <span className="ed-export-badge">
              <span className="pulse-dot" /> Local
            </span>
          </div>

          <div className="ed-export-tabs">
            <Segmented
              full
              acid
              value={mode}
              onChange={(v) => {
                setMode(v)
                setError('')
                setDone(null)
              }}
              options={[
                { value: 'video', label: 'Video' },
                { value: 'gif', label: 'GIF' },
              ]}
            />
          </div>

          {mode === 'video' ? (
            <>
              {!recordable && (
                <p className="ed-export-error">
                  This browser cannot record canvas video. Try a current version of Chrome, Edge or
                  Firefox.
                </p>
              )}
              <div className="ed-export-section">
                <div className="ed-export-label">
                  <span>Format</span>
                  <em>{formats.find((f) => f.mimeType === mime)?.label ?? 'Browser default'}</em>
                </div>
                <select
                  className="insp-select"
                  value={mime}
                  onChange={(e) => setMime(e.target.value)}
                  disabled={!formats.length}
                >
                  {formats.map((f) => (
                    <option key={f.mimeType} value={f.mimeType}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="ed-export-section">
                <div className="ed-export-label">
                  <span>Resolution</span>
                  <em className="mono">{w}×{h}</em>
                </div>
                <Segmented
                  full
                  value={String(height) as '720' | '1080' | '1440' | '2160'}
                  onChange={(v) => setHeight(parseInt(v, 10) as 720 | 1080 | 1440 | 2160)}
                  options={[
                    { value: '720', label: 'HD' },
                    { value: '1080', label: 'FHD' },
                    { value: '1440', label: 'QHD' },
                    { value: '2160', label: '4K' },
                  ]}
                />
              </div>

              <div className="ed-export-grid">
                <div className="ed-export-section">
                  <div className="ed-export-label">
                    <span>Frame rate</span>
                  </div>
                  <select className="insp-select" value={fps} onChange={(e) => setFps(parseInt(e.target.value, 10))}>
                    {[24, 25, 30, 50, 60].map((f) => (
                      <option key={f} value={f}>
                        {f} fps
                      </option>
                    ))}
                  </select>
                </div>
                <div className="ed-export-section">
                  <div className="ed-export-label">
                    <span>Quality</span>
                    <em>{(bitrate / 1_000_000).toFixed(1)} Mbps</em>
                  </div>
                  <input
                    type="range"
                    className="slider ed-export-quality"
                    min={0.2}
                    max={1}
                    step={0.05}
                    value={quality}
                    onChange={(e) => setQuality(parseFloat(e.target.value))}
                    style={{ ['--fill' as string]: `${((quality - 0.2) / 0.8) * 100}%` }}
                  />
                </div>
              </div>

              <div className="ed-export-note">
                <Icon name="cpu" size={13} />
                <span>
                  The browser encodes in real time, so a {formatShort(total)} cut takes about{' '}
                  {formatShort(total)} to render. Keep this tab in front. Chromium writes Opus audio
                  inside MP4; choose WebM if a player rejects it.
                </span>
              </div>

              <div className="ed-export-speed">
                <Icon name="bolt" size={13} />
                <span>
                  <b>Built for long cuts.</b> REC renders with ffmpeg on this computer; RECC keeps
                  rendering in a background page, and an agent can render through it with the MCP
                  bridge. Both work outside this tab, and REC streams media from disk.{' '}
                  <a href={COMPANIONS_HREF} target="_blank" rel="noreferrer">Set up REC or RECC →</a>
                </span>
              </div>

              <RecPanel
                project={project}
                assets={assets}
                width={w}
                height={h}
                fps={fps}
                quality={quality}
                filename={filename}
              />
            </>
          ) : (
            <>
              <div className="ed-export-grid">
                <div className="ed-export-section">
                  <div className="ed-export-label">
                    <span>Width</span>
                    <em className="mono">{gifWidth}px</em>
                  </div>
                  <Segmented
                    full
                    value={String(gifWidth) as '320' | '480' | '640'}
                    onChange={(v) => setGifWidth(parseInt(v, 10))}
                    options={[
                      { value: '320', label: 'S' },
                      { value: '480', label: 'M' },
                      { value: '640', label: 'L' },
                    ]}
                  />
                </div>
                <div className="ed-export-section">
                  <div className="ed-export-label">
                    <span>Frame rate</span>
                  </div>
                  <Segmented
                    full
                    value={String(gifFps) as '8' | '10' | '12'}
                    onChange={(v) => setGifFps(parseInt(v, 10))}
                    options={[
                      { value: '8', label: '8' },
                      { value: '10', label: '10' },
                      { value: '12', label: '12' },
                    ]}
                  />
                </div>
              </div>
              <div className="ed-export-note">
                <Icon name="gif" size={14} />
                <span>
                  GIF exports cover the first 8 seconds and up to 160 frames. Frames are sampled from
                  the timeline, so this is slower than video but needs no encoder.
                </span>
              </div>
            </>
          )}

          <div className="ed-export-section">
            <div className="ed-export-label">
              <span>File name</span>
              <em className="mono">.{mode === 'video' ? (mime.includes('mp4') ? 'mp4' : 'webm') : 'gif'}</em>
            </div>
            <input
              className="insp-input"
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              placeholder="reedit-cut"
            />
          </div>

          <div className="ed-export-facts">
            {mode === 'video' ? (
              <span>
                <b>{formatBytes(estimate)}</b> estimated
              </span>
            ) : (
              <span>
                <b>{Math.min(total, 8).toFixed(1)}s</b> sampled
              </span>
            )}
            <span>
              <b>{mode === 'video' ? `${fps} fps` : `${gifFps} fps`}</b> output
            </span>
            <span>
              <b>No watermark</b> ever
            </span>
          </div>

          <p className="ed-export-project-note">
            <Icon name="lock" size={12} />
            <span>Need to edit this again? Save an encrypted project archive from the Project panel.</span>
          </p>

          {error && <p className="ed-export-error">{error}</p>}
          {done && (
            <p className="ed-export-done">
              <Icon name="check" size={13} /> {done}
            </p>
          )}

          {busy && (
            <div className="ed-export-progress">
              <div className="ed-export-progress-head">
                <span>
                  <Spinner size={14} /> {mode === 'video' ? 'Encoding frames…' : 'Sampling frames…'}
                </span>
                <b className="mono">{Math.round(progress * 100)}%</b>
              </div>
              <div className="ed-export-bar">
                <i style={{ width: `${Math.max(2, progress * 100)}%` }} />
              </div>
              <button
                className="ed-export-cancel"
                onClick={() => abortRef.current?.abort()}
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        <footer className="ed-export-foot">
          <button className="ed-export-still" onClick={saveFrame} disabled={busy}>
            <Icon name="image" size={13} /> Save poster frame
          </button>
          <button
            className="btn btn-primary ed-export-go"
            onClick={run}
            disabled={busy || (mode === 'video' && !recordable)}
          >
            {busy ? <Spinner size={14} /> : <Icon name="download" size={15} />}
            {busy ? 'Rendering…' : mode === 'video' ? `Export ${height}p` : 'Export GIF'}
          </button>
        </footer>
      </div>
    </div>
  )
}
