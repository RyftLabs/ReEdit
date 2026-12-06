import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, Icon, IconButton, Segmented } from '../../ui/kit'
import { aspectRatio } from '../../lib/looks'
import { ensureProjectFonts } from '../../lib/fonts'
import { preloadSvgs } from '../../lib/svg'
import { clamp, formatShort, timecode } from '../../lib/utils'
import type { Asset, Clip, Project } from '../model'
import { activeClipsAt, projectDuration } from '../model'
import { renderFrame } from '../render'
import { getState, mediaPool, setPreviewingPlan, setUI } from '../store'
import type { DirectorMode, DirectorResult } from './protocol'

type View = 'planned' | 'current'

function syncPreviewMedia(
  project: Project,
  assets: Record<string, Asset>,
  time: number,
  playing: boolean,
) {
  const entries = activeClipsAt(project, time)
  const active = new Map<string, { clip: Clip; target: number }>()
  for (const entry of entries) {
    const clip = entry.clip
    if (!clip.assetId) continue
    const asset = assets[clip.assetId]
    if (!asset || asset.kind !== 'video') continue
    if (active.has(asset.id)) continue
    const target = clamp(
      clip.in + (time - clip.start) * clip.speed,
      0,
      Math.max(0, asset.duration - 0.04),
    )
    active.set(asset.id, { clip, target })
  }

  mediaPool.forEachVideo((el, id) => {
    const info = active.get(id)
    if (!info) {
      if (!el.paused) el.pause()
      return
    }
    const { clip, target } = info
    el.playbackRate = clamp(clip.speed, 0.0625, 16)
    // The plan preview is a picture check: never startle the editor with audio.
    el.muted = true
    el.volume = 0
    if (playing) {
      if (Math.abs(el.currentTime - target) > 0.3) {
        try {
          el.currentTime = target
        } catch {
          /* not seekable yet */
        }
      }
      if (el.paused) void el.play().catch(() => undefined)
    } else {
      if (!el.paused) el.pause()
      if (Math.abs(el.currentTime - target) > 0.035) {
        try {
          el.currentTime = target
        } catch {
          /* not seekable yet */
        }
      }
    }
  })
}

function pauseAllMedia() {
  mediaPool.forEachVideo((el) => {
    if (!el.paused) el.pause()
  })
  mediaPool.forEachAudio((el) => {
    if (!el.paused) el.pause()
  })
}

export default function PlanPreview({
  result,
  base,
  assets,
  mode,
  summary,
  applied,
  onApply,
  onClose,
}: {
  result: DirectorResult
  base: Project
  assets: Record<string, Asset>
  mode: DirectorMode
  summary: string
  applied: boolean
  onApply: () => void
  onClose: () => void
}) {
  const newIds = useMemo(() => new Set(result.addedClipIds), [result.addedClipIds])
  const firstNewStart = useMemo(() => {
    const starts = result.project.clips
      .filter((clip) => newIds.has(clip.id))
      .map((clip) => clip.start)
    return starts.length ? Math.min(...starts) : 0
  }, [result.project.clips, newIds])
  // Open a beat inside the first new clip: an entrance animation starts at
  // zero opacity, and a blank first frame looks like a broken preview.
  const firstNewDuration = useMemo(() => {
    const first = result.project.clips
      .filter((clip) => newIds.has(clip.id))
      .sort((a, b) => a.start - b.start)[0]
    return first?.duration ?? 0.35
  }, [result.project.clips, newIds])
  const insideFirst = Math.min(0.35, Math.max(0.02, firstNewDuration * 0.4))
  const initialTime = Math.max(
    0,
    Math.min(Math.max(0, result.duration - 0.02), firstNewStart + insideFirst),
  )
  const [view, setView] = useState<View>('planned')
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(initialTime)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const timeRef = useRef(initialTime)
  const viewRef = useRef<View>('planned')
  const rootRef = useRef<HTMLDivElement>(null)
  const planned = result.project
  const project = view === 'planned' ? planned : base
  const total = projectDuration(planned)
  const baseTotal = projectDuration(base)
  const ratio = aspectRatio(planned.aspect)
  const canvasSize = useMemo(() => {
    return ratio >= 1
      ? { w: 960, h: Math.round(960 / ratio) }
      : { w: Math.round(720 * ratio), h: 720 }
  }, [ratio])

  viewRef.current = view

  useEffect(() => {
    setPreviewingPlan(true)
    // Pause the editor clock while the plan player owns the media elements,
    // otherwise closing the player would jump the cut forward by the wall time.
    if (getState().playing) setUI({ playing: false })
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const previous =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    window.setTimeout(() => rootRef.current?.focus(), 40)
    return () => {
      setPreviewingPlan(false)
      pauseAllMedia()
      document.body.style.overflow = prevOverflow
      previous?.focus()
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        return
      }
      if (e.code === 'Space') {
        const target = e.target as HTMLElement
        if (target.closest('button, input, select, textarea')) return
        e.preventDefault()
        setPlaying((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    if (view === 'current') setTime((t) => clamp(t, 0, Math.max(0, baseTotal)))
    else setTime((t) => clamp(t, 0, Math.max(0, total)))
    void Promise.all([ensureProjectFonts(project), preloadSvgs(project)]).catch(() => undefined)
  }, [view, project, baseTotal, total])

  useEffect(() => {
    if (!playing) return
    if (timeRef.current >= total - 0.01) setTime(0)
    let raf = 0
    let lastDraw = 0
    let lastPush = 0
    let wallStart = 0
    let timeStart = 0
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      if (now - lastDraw < 1000 / 30) return
      const active = viewRef.current === 'planned' ? result.project : base
      const playTotal = projectDuration(active)
      if (!lastDraw) {
        wallStart = now
        timeStart = timeRef.current >= playTotal - 0.01 ? 0 : timeRef.current
      }
      lastDraw = now
      const t = timeStart + (now - wallStart) / 1000
      if (t >= playTotal) {
        timeRef.current = playTotal
        setTime(playTotal)
        setPlaying(false)
        return
      }
      timeRef.current = t
      if (now - lastPush > 90) {
        lastPush = now
        setTime(t)
      }
      const canvas = canvasRef.current
      if (!canvas) return
      if (canvas.width !== canvasSize.w || canvas.height !== canvasSize.h) {
        canvas.width = canvasSize.w
        canvas.height = canvasSize.h
      }
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      for (const entry of activeClipsAt(active, t)) {
        const asset = entry.clip.assetId ? assets[entry.clip.assetId] : null
        if (asset?.kind === 'image') mediaPool.image(asset)
        if (asset?.kind === 'video') mediaPool.video(asset)
      }
      syncPreviewMedia(active, assets, t, true)
      renderFrame(ctx, active, t, assets, (id) => {
        const asset = assets[id]
        if (!asset) return null
        if (asset.kind === 'video') {
          const el = mediaPool.peekVideo(id)
          return el && el.readyState >= 2 ? el : null
        }
        if (asset.kind === 'image') {
          const img = mediaPool.peekImage(id)
          return img && img.complete && img.naturalWidth > 0 ? img : null
        }
        return null
      }, canvasSize.w, canvasSize.h)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
    // assets are owned by the editor and stable while the dialog is open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, view, result.project, base, canvasSize])

  // One still frame whenever the time or view changes while paused. Fresh
  // media may not be decoded on the first draw, so redraw briefly after mount.
  useEffect(() => {
    if (playing) return
    let cancelled = false
    const timers: number[] = []
    const draw = () => {
      if (cancelled) return
      const canvas = canvasRef.current
      if (!canvas) return
      if (canvas.width !== canvasSize.w || canvas.height !== canvasSize.h) {
        canvas.width = canvasSize.w
        canvas.height = canvasSize.h
      }
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const active = view === 'planned' ? planned : base
      for (const entry of activeClipsAt(active, time)) {
        const asset = entry.clip.assetId ? assets[entry.clip.assetId] : null
        if (asset?.kind === 'image') mediaPool.image(asset)
        if (asset?.kind === 'video') mediaPool.video(asset)
      }
      syncPreviewMedia(active, assets, time, false)
      renderFrame(ctx, active, time, assets, (id) => {
        const asset = assets[id]
        if (!asset) return null
        if (asset.kind === 'video') {
          const el = mediaPool.peekVideo(id)
          return el && el.readyState >= 2 ? el : null
        }
        if (asset.kind === 'image') {
          const img = mediaPool.peekImage(id)
          return img && img.complete && img.naturalWidth > 0 ? img : null
        }
        return null
      }, canvasSize.w, canvasSize.h)
    }
    const loadProject = view === 'planned' ? planned : base
    void Promise.all([ensureProjectFonts(loadProject), preloadSvgs(loadProject)]).then(() => {
      draw()
      timers.push(window.setTimeout(draw, 140), window.setTimeout(draw, 520))
    })
    return () => {
      cancelled = true
      for (const timer of timers) window.clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, time, view, planned, base, canvasSize])

  const seekTo = (next: number) => {
    const clamped = clamp(next, 0, Math.max(0, view === 'planned' ? total : baseTotal))
    timeRef.current = clamped
    setTime(clamped)
  }
  const activeProject = view === 'planned' ? planned : base
  const max = Math.max(0, view === 'planned' ? total : baseTotal)
  // Audio lanes are shown too, so the new-clip count and the strip agree.
  const tracks = activeProject.tracks

  return createPortal(
    <div
      className="dprev-backdrop"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="dprev"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dprev-title"
        ref={rootRef}
        tabIndex={-1}
      >
        <header className="dprev-top">
          <div className="dprev-brand">
            <span className="dprev-mark"><Icon name="play" size={16} /></span>
            <div>
              <span className="eyebrow">Director · full cut preview</span>
              <b id="dprev-title">Watch it before it lands</b>
            </div>
          </div>
          <div className="dprev-top-actions">
            <span className={`dprev-mode ${mode}`}>
              <Icon name={mode === 'append' ? 'plus' : 'rotate'} size={11} />
              {mode === 'append'
                ? result.appendedAfter > 0
                  ? 'Append · after cut'
                  : 'Append · at playhead'
                : 'Rebuild'}
            </span>
            <IconButton icon="x" label="Close preview" onClick={onClose} />
          </div>
        </header>

        <div className="dprev-body">
          <div className="dprev-stage">
            <div className="dprev-frame">
              <canvas
                ref={canvasRef}
                width={canvasSize.w}
                height={canvasSize.h}
                aria-label="Preview of the planned cut"
              />
              <span className="dprev-frame-chip">
                <span className="pulse-dot" />
                {view === 'planned' ? "Director's cut" : 'Current cut'} · {activeProject.aspect}
              </span>
            </div>

            <div className="dprev-transport">
              <div className="dprev-transport-group">
                <IconButton icon="skipBack" label="Jump to start" onClick={() => seekTo(0)} />
                <button
                  className="dprev-play"
                  onClick={() => {
                    if (timeRef.current >= max - 0.01) seekTo(0)
                    setPlaying((v) => !v)
                  }}
                  aria-label={playing ? 'Pause preview' : 'Play preview'}
                >
                  <Icon name={playing ? 'pause' : 'play'} size={17} />
                </button>
                <IconButton icon="skipForward" label="Jump to end" onClick={() => seekTo(max)} />
              </div>
              <span className="dprev-time mono">
                {timecode(time, planned.fps)}
                <em>/ {timecode(max, planned.fps)}</em>
              </span>
              <Segmented<View>
                value={view}
                onChange={(next) => {
                  setView(next)
                  seekTo(0)
                }}
                options={[
                  { value: 'planned', label: "Director's cut" },
                  { value: 'current', label: 'Current cut' },
                ]}
              />
            </div>
            <input
              className="dprev-scrub"
              type="range"
              min={0}
              max={Math.max(0.01, max)}
              step={0.01}
              value={Math.min(time, max)}
              onChange={(e) => {
                setPlaying(false)
                seekTo(Number.parseFloat(e.target.value))
              }}
              aria-label="Scrub the preview"
            />
            <div className="dprev-strip" aria-label="Planned timeline">
              {tracks.map((track) => (
                <div className="dprev-track" key={track.id}>
                  <span className="dprev-track-name">{track.name}</span>
                  <div className="dprev-lane">
                    {activeProject.clips
                      .filter((clip) => clip.trackId === track.id)
                      .sort((a, b) => a.start - b.start)
                      .map((clip) => {
                        const isNew = newIds.has(clip.id)
                        const left = max > 0 ? (clip.start / max) * 100 : 0
                        const width = max > 0 ? Math.max(0.8, (clip.duration / max) * 100) : 0
                        return (
                          <button
                            key={clip.id}
                            className={`dprev-clip ${isNew ? 'new' : ''} ${track.kind === 'audio' ? 'audio' : `kind-${clip.kind}`}`}
                            style={{ left: `${left}%`, width: `${width}%` }}
                            onClick={() => {
                              setPlaying(false)
                              seekTo(clip.start + Math.min(0.12, clip.duration / 3))
                            }}
                            title={`${isNew ? 'New · ' : ''}${clip.name} · ${formatShort(clip.duration)}`}
                          />
                        )
                      })}
                    <i
                      className="dprev-playhead"
                      style={{ left: `${max > 0 ? (Math.min(time, max) / max) * 100 : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <aside className="dprev-side">
            <span className="eyebrow">What Apply will do</span>
            <p className="dprev-summary">
              {summary || (mode === 'append'
                ? 'Keeps the current cut and adds the planned section.'
                : 'Replaces the timeline with the planned cut.')}
            </p>
            <div className="dprev-stats">
              <div>
                <span>New clips</span>
                <b>{result.addedClipIds.length}</b>
              </div>
              <div>
                <span>Runtime</span>
                <b>{formatShort(result.duration)}</b>
              </div>
              <div>
                <span>Current cut</span>
                <b>{formatShort(baseTotal)}</b>
              </div>
              <div>
                <span>Starts at</span>
                <b>{formatShort(firstNewStart)}</b>
              </div>
            </div>
            <div className="dprev-legend">
              <span><i className="new" /> New clips</span>
              <span><i /> Existing cut</span>
            </div>
            {result.warnings.length > 0 && (
              <details className="dprev-warnings">
                <summary>{result.warnings.length} editor adjustment{result.warnings.length === 1 ? '' : 's'}</summary>
                <ul>
                  {result.warnings.slice(0, 8).map((warning, i) => (
                    <li key={i}>{warning}</li>
                  ))}
                </ul>
              </details>
            )}
            <p className="dprev-note">
              <Icon name="info" size={12} /> Picture-only preview. Sound is muted here; titles, motion
              and every visual effect are exactly what Apply creates.
            </p>
            <div className="dprev-actions">
              <Button
                variant="primary"
                icon={mode === 'append' ? 'plus' : 'check'}
                disabled={applied}
                onClick={onApply}
              >
                {applied
                  ? 'Already in the cut'
                  : mode === 'append'
                    ? 'Append this cut'
                    : 'Apply this cut'}
              </Button>
              <Button variant="ghost" onClick={onClose}>Keep talking</Button>
            </div>
            <p className="dprev-undo">One undo step · autosaves locally</p>
          </aside>
        </div>
      </div>
    </div>,
    document.body,
  )
}
