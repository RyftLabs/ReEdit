import {
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { Icon, IconButton, type IconName } from '../ui/kit'
import { clamp, formatShort, pickFiles } from '../lib/utils'
import { lookById, transitionById } from '../lib/looks'
import type { Asset, Clip, Track } from './model'
import { MEDIA_ACCEPT, canPlaceClip, clipEnd, clipsOnTrack, projectDuration } from './model'
import {
  addOverlayTrack,
  addTextClip,
  beginGesture,
  canRedo,
  canSwapClips,
  canUndo,
  commit,
  compatibleTracksFor,
  deleteClip,
  duplicateClip,
  endGesture,
  importFiles,
  moveClipLane,
  moveClipSmart,
  nudgeClip,
  redo,
  selectClip,
  seek,
  setUI,
  splitAt,
  swapClips,
  swapWithNeighbour,
  undo,
  updateClipSilent,
  useEditorState,
} from './store'

const HEADER = 112
const ROW_H = 56

const TRACK_ICON: Record<Track['kind'], IconName> = {
  video: 'film',
  audio: 'music',
  text: 'type',
}

const DRAG_THRESHOLD = 7

type DragMode = 'move' | 'trim-l' | 'trim-r'

type DragGhost = {
  clipId: string
  trackId: string
  start: number
  duration: number
  blocked: boolean
  swapId: string | null
  swapName: string | null
}

function ClipBlock({
  clip,
  pps,
  assets,
  selected,
  onDrag,
}: {
  clip: Clip
  pps: number
  assets: Record<string, Asset>
  selected: boolean
  onDrag: (e: ReactPointerEvent, clip: Clip, mode: DragMode) => void
}) {
  const asset = clip.assetId ? assets[clip.assetId] : null
  const width = Math.max(18, clip.duration * pps)
  const look = clip.look !== 'none' ? lookById(clip.look) : null
  const transition = clip.transition.type !== 'none' ? transitionById(clip.transition.type) : null
  const thumb = asset?.kind === 'image' ? asset.url : undefined
  const strips = asset?.kind === 'video' ? asset.thumbs : []
  const isAudio = asset?.kind === 'audio'
  const title = clip.kind === 'text' ? clip.text?.text.split('\n')[0] : clip.name

  return (
    <div
      className={`cl ${selected ? 'is-selected' : ''} kind-${clip.kind} ${isAudio ? 'is-audio' : ''}`}
      style={{
        left: clip.start * pps,
        width,
        ...(thumb && !isAudio ? { backgroundImage: `url(${thumb})` } : {}),
      }}
      title={`${clip.name} · ${formatShort(clip.duration)}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        const target = e.target as HTMLElement
        const mode: DragMode = target.dataset.handle === 'l' ? 'trim-l' : target.dataset.handle === 'r' ? 'trim-r' : 'move'
        onDrag(e, clip, mode)
      }}
      onDoubleClick={() => {
        if (
          clip.kind === 'text' ||
          clip.kind === 'shape' ||
          clip.kind === 'poster' ||
          clip.kind === 'model' ||
          clip.kind === 'arrow'
        ) {
          selectClip(clip.id)
          document.querySelector('.insp-scroll')?.scrollTo({ top: 0, behavior: 'smooth' })
        }
      }}
    >
      {strips.length > 0 && (
        <div className="cl-strip" aria-hidden="true">
          {strips.slice(0, 8).map((src, i) => (
            <img
              key={i}
              src={src}
              alt=""
              style={{ left: `${(i * 100) / Math.min(strips.length, 8)}%`, width: `${100 / Math.min(strips.length, 8)}%` }}
            />
          ))}
        </div>
      )}
      <div className="cl-shade" />
      {isAudio && (
        <div className="cl-wave" aria-hidden="true">
          {Array.from({ length: Math.max(6, Math.round(width / 5)) }).map((_, i) => (
            <i key={i} style={{ height: `${18 + Math.abs(Math.sin(i * 1.7)) * 60}%` }} />
          ))}
        </div>
      )}
      <div className="cl-top">
        <span className="cl-icon">
          <Icon
            name={
              clip.kind === 'text'
                ? 'type'
                : clip.kind === 'shape'
                  ? 'star'
                  : clip.kind === 'model'
                    ? 'cube'
                    : clip.kind === 'arrow'
                      ? 'arrowLine'
                      : clip.kind === 'poster'
                        ? 'image'
                        : isAudio
                          ? 'music'
                          : 'film'
            }
            size={11}
          />
        </span>
        <span className="cl-name">{title || clip.name}</span>
        {look && <span className="cl-badge" title={look.name}><Icon name="sparkle" size={10} /></span>}
        {transition && (
          <span className="cl-badge transition" title={transition.name}>
            <Icon name="transition" size={10} />
          </span>
        )}
      </div>
      {width > 96 && (
        <div className="cl-bottom">
          <span className="cl-dur mono">{formatShort(clip.duration)}</span>
          {clip.speed !== 1 && <span className="cl-speed mono">{clip.speed}×</span>}
          {asset?.kind === 'video' && <span className="cl-kind">VIDEO</span>}
          {asset?.kind === 'image' && <span className="cl-kind">STILL</span>}
          {clip.kind === 'model' && <span className="cl-kind">3D</span>}
          {clip.kind === 'arrow' && <span className="cl-kind">ARROW</span>}
          {isAudio && <span className="cl-kind">AUDIO</span>}
        </div>
      )}
      <span className="cl-handle l" data-handle="l" />
      <span className="cl-handle r" data-handle="r" />
    </div>
  )
}

export default function Timeline() {
  const state = useEditorState()
  const { project, assets, selectedId, playhead } = state
  const [snap, setSnap] = useState(true)
  const [dropTrackId, setDropTrackId] = useState<string | null>(null)
  const [dragGhost, setDragGhost] = useState<DragGhost | null>(null)
  const dragGhostRef = useRef<DragGhost | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const rulerRef = useRef<HTMLDivElement>(null)
  const pps = state.zoom
  const total = Math.max(projectDuration(project), 12)
  const laneW = Math.max(total + 5, 16) * pps + 60
  const tracksBottomUp = useMemo(() => [...project.tracks], [project.tracks])

  const tickStep = pps >= 170 ? 0.5 : pps >= 90 ? 1 : pps >= 45 ? 2 : 5
  const ticks = useMemo(() => {
    const out: number[] = []
    for (let t = 0; t <= total + tickStep; t += tickStep) out.push(Math.round(t * 100) / 100)
    return out
  }, [total, tickStep])

  const selectedClip = project.clips.find((c) => c.id === selectedId) ?? null
  const canSplitAtPlayhead = project.clips.some(
    (c) => playhead > c.start + 0.05 && playhead < clipEnd(c) - 0.05,
  )

  /* ------------------------------------------------------------- seeking */
  const seekFromPointer = (clientX: number, lane: HTMLElement) => {
    const rect = lane.getBoundingClientRect()
    seek(clamp((clientX - rect.left) / pps, 0, total))
  }

  const startScrub = (e: ReactPointerEvent) => {
    const lane = rulerRef.current
    if (!lane) return
    seekFromPointer(e.clientX, lane)
    const move = (ev: PointerEvent) => seekFromPointer(ev.clientX, lane)
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  /* --------------------------------------------------------------- drags */
  const startClipDrag = (e: ReactPointerEvent, clip: Clip, mode: DragMode) => {
    e.stopPropagation()
    e.preventDefault()
    selectClip(clip.id)
    const startX = e.clientX
    const startY = e.clientY
    const original: Clip = structuredClone(clip)
    const asset = original.assetId ? assets[original.assetId] : null
    const maxSource = asset && asset.kind !== 'image' ? asset.duration : Infinity
    const allClips = project.clips.filter((c) => c.id !== clip.id)
    const laneIds = new Set(compatibleTracksFor(original))

    const rows = Array.from(document.querySelectorAll<HTMLElement>('.tl2-row')).map((el) => ({
      id: el.dataset.track ?? '',
      kind: (el.dataset.kind ?? 'video') as Track['kind'],
      rect: el.getBoundingClientRect(),
    }))
    const scrollEl = scrollRef.current
    const startScroll = scrollEl?.scrollLeft ?? 0
    const scrollRect = scrollEl?.getBoundingClientRect() ?? null

    let moved = false
    beginGesture()

    const snapPoint = (value: number, duration: number) => {
      if (!snap) return value
      const threshold = DRAG_THRESHOLD / pps
      const targets = [0, 1, 2, 3, 5, 10, 15, 30, 60, playhead]
      for (const c of allClips) targets.push(c.start, clipEnd(c))
      let best = value
      let bestDist = threshold
      for (const t of targets) {
        if (Math.abs(t - value) < bestDist) {
          best = t
          bestDist = Math.abs(t - value)
        }
        if (Math.abs(t - (value + duration)) < bestDist) {
          best = t - duration
          bestDist = Math.abs(t - (value + duration))
        }
      }
      return Math.max(0, best)
    }
    const snapEnd = (value: number) => {
      if (!snap) return value
      const threshold = DRAG_THRESHOLD / pps
      const targets = [playhead, 5, 10, 15, 30, 60]
      for (const c of allClips) targets.push(c.start, clipEnd(c))
      let best = value
      let bestDist = threshold
      for (const t of targets) {
        if (Math.abs(t - value) < bestDist) {
          best = t
          bestDist = Math.abs(t - value)
        }
      }
      return best
    }

    const setGhost = (next: DragGhost | null) => {
      const prev = dragGhostRef.current
      if (next && prev) {
        if (
          prev.trackId === next.trackId &&
          Math.abs(prev.start - next.start) < 0.004 &&
          prev.blocked === next.blocked &&
          prev.swapId === next.swapId
        ) {
          return
        }
      }
      dragGhostRef.current = next
      setDragGhost(next)
    }

    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - startX) < 2 && Math.abs(ev.clientY - startY) < 2) return
      moved = true

      // Auto-scroll near the edges so one drag can travel the whole cut.
      if (scrollEl && scrollRect) {
        if (ev.clientX > scrollRect.right - 44) scrollEl.scrollLeft += 18
        else if (ev.clientX < scrollRect.left + 44) scrollEl.scrollLeft -= 18
      }
      const scrolled = (scrollEl?.scrollLeft ?? 0) - startScroll
      const delta = (ev.clientX - startX + scrolled) / pps
      let trackId = original.trackId
      const row = rows.find((r) => ev.clientY >= r.rect.top && ev.clientY <= r.rect.bottom)
      if (row && laneIds.has(row.id)) trackId = row.id

      if (mode === 'move') {
        const nextStart = snapPoint(Math.max(0, original.start + delta), original.duration)
        const free = canPlaceClip(project, trackId, nextStart, original.duration, original.id)
        const hovered = project.clips.find(
          (c) =>
            c.id !== original.id &&
            c.trackId === trackId &&
            nextStart < clipEnd(c) - 0.01 &&
            nextStart + original.duration > c.start + 0.01,
        )
        const canSwap = Boolean(
          hovered && laneIds.has(trackId) && canSwapClips(original.id, hovered.id),
        )
        setGhost({
          clipId: original.id,
          trackId,
          start: nextStart,
          duration: original.duration,
          blocked: !free,
          swapId: !free && canSwap && hovered ? hovered.id : null,
          swapName: !free && canSwap && hovered ? hovered.name : null,
        })
        if (free) updateClipSilent(original.id, { start: nextStart, trackId })
      } else if (mode === 'trim-l') {
        let nextStart = clamp(original.start + delta, 0, clipEnd(original) - 0.1)
        nextStart = snapPoint(nextStart, 0)
        const shift = nextStart - original.start
        const nextDuration = original.duration - shift
        let nextIn = Math.max(0, original.in + shift * original.speed)
        if (shift < 0 && (nextIn + (original.duration - shift) * original.speed > maxSource || nextIn < 0)) {
          nextIn = 0
        }
        if (canPlaceClip(project, original.trackId, nextStart, nextDuration, original.id)) {
          updateClipSilent(original.id, {
            start: nextStart,
            duration: nextDuration,
            in: Math.min(nextIn, Math.max(0, maxSource - 0.05)),
          })
          setGhost(null)
        }
      } else {
        const nextEnd = snapEnd(clipEnd(original) + delta)
        let nextDuration = Math.max(0.1, nextEnd - original.start)
        if (maxSource !== Infinity) {
          nextDuration = Math.min(nextDuration, Math.max(0.1, (maxSource - original.in) / original.speed))
        }
        if (canPlaceClip(project, original.trackId, original.start, nextDuration, original.id)) {
          updateClipSilent(original.id, { duration: nextDuration })
          setGhost(null)
        }
      }
    }
    const finish = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
    }
    const up = () => {
      finish()
      const ghost = dragGhostRef.current
      if (mode === 'move' && ghost?.swapId) {
        // Return to the original slot, then trade places in a single undo step.
        updateClipSilent(original.id, { start: original.start, trackId: original.trackId })
        endGesture()
        dragGhostRef.current = null
        setDragGhost(null)
        swapClips(original.id, ghost.swapId)
        return
      }
      if (mode === 'move' && ghost?.blocked) {
        // Occupied drop with no swap partner: unwind the live drag, then land
        // in the nearest real gap as one undoable move.
        updateClipSilent(original.id, { start: original.start, trackId: original.trackId })
        endGesture()
        dragGhostRef.current = null
        setDragGhost(null)
        moveClipSmart(original.id, ghost.start, ghost.trackId)
        return
      }
      endGesture()
      dragGhostRef.current = null
      setDragGhost(null)
    }
    const cancel = () => {
      finish()
      updateClipSilent(original.id, { start: original.start, trackId: original.trackId })
      endGesture()
      dragGhostRef.current = null
      setDragGhost(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
  }

  const fit = () => {
    const el = scrollRef.current
    if (!el) return
    const usable = el.clientWidth - HEADER - 40
    const duration = projectDuration(project) || 12
    setUI({ zoom: clamp(usable / duration, 24, 260) })
    el.scrollTo({ left: 0 })
  }

  const addMedia = async () => {
    const files = await pickFiles(MEDIA_ACCEPT, true)
    if (files.length) await importFiles(files, { at: playhead })
  }

  const dropOnLane = (e: ReactDragEvent<HTMLDivElement>, track: Track) => {
    e.preventDefault()
    e.stopPropagation()
    setDropTrackId(null)
    const files = Array.from(e.dataTransfer.files)
    if (!files.length) return
    const rect = e.currentTarget.getBoundingClientRect()
    const at = clamp((e.clientX - rect.left) / pps, 0, total)
    void importFiles(files, { at, trackId: track.id })
  }

  return (
    <section className="tl2">
      <div className="tl2-toolbar">
        <div className="tl2-tools">
          <div className="tl2-mobile-history">
            <IconButton icon="undo" label="Undo" onClick={undo} disabled={!canUndo()} />
            <IconButton icon="redo" label="Redo" onClick={redo} disabled={!canRedo()} />
            <span className="tl2-div" />
          </div>
          <button
            className="tl2-tool primary"
            onClick={addMedia}
            title="Add video, image, audio or 3D file (GLB, GLTF, OBJ)"
          >
            <Icon name="plus" size={14} /> <span>Media</span>
          </button>
          <button className="tl2-tool" onClick={() => addTextClip({ text: 'Your title here' })}>
            <Icon name="type" size={14} /> <span>Text</span>
          </button>
          <span className="tl2-div" />
          <IconButton
            icon="split"
            label="Split at playhead (S)"
            onClick={() => splitAt(playhead, selectedClip?.id)}
            disabled={!canSplitAtPlayhead}
          />
          <IconButton icon="copy" label="Duplicate clip (⌘D)" onClick={() => selectedClip && duplicateClip(selectedClip.id)} disabled={!selectedClip} />
          <IconButton icon="trash" label="Delete clip (⌫)" onClick={() => selectedClip && deleteClip(selectedClip.id)} disabled={!selectedClip} />
          <span className="tl2-div" />
          <div className="tl2-move" role="group" aria-label="Move the selected clip">
            <button
              className="tl2-move-btn"
              title="Nudge 0.5s earlier (Alt+←)"
              aria-label="Nudge clip earlier"
              disabled={!selectedClip}
              onClick={() => selectedClip && nudgeClip(selectedClip.id, -0.5)}
            >
              ←
            </button>
            <button
              className="tl2-move-btn swap"
              title="Swap with the previous clip on this lane"
              aria-label="Swap with previous clip"
              disabled={!selectedClip}
              onClick={() => selectedClip && swapWithNeighbour(selectedClip.id, -1)}
            >
              ⇄
            </button>
            <button
              className="tl2-move-btn"
              title="Nudge 0.5s later (Alt+→)"
              aria-label="Nudge clip later"
              disabled={!selectedClip}
              onClick={() => selectedClip && nudgeClip(selectedClip.id, 0.5)}
            >
              →
            </button>
            <button
              className="tl2-move-btn"
              title="Swap with the next clip on this lane"
              aria-label="Swap with next clip"
              disabled={!selectedClip}
              onClick={() => selectedClip && swapWithNeighbour(selectedClip.id, 1)}
            >
              ⇆
            </button>
            <button
              className="tl2-move-btn"
              title="Move to the lane above (Alt+↑)"
              aria-label="Move clip to lane above"
              disabled={!selectedClip}
              onClick={() => selectedClip && moveClipLane(selectedClip.id, -1)}
            >
              ↑
            </button>
            <button
              className="tl2-move-btn"
              title="Move to the lane below (Alt+↓)"
              aria-label="Move clip to lane below"
              disabled={!selectedClip}
              onClick={() => selectedClip && moveClipLane(selectedClip.id, 1)}
            >
              ↓
            </button>
          </div>
          <span className="tl2-div" />
          <IconButton icon="layers" label="Add overlay track" onClick={addOverlayTrack} />
          <span className="tl2-status mono">
            {project.clips.length} clip{project.clips.length === 1 ? '' : 's'} · {formatShort(projectDuration(project))}
          </span>
        </div>
        <div className="tl2-view">
          <button
            className={`tl2-snap ${snap ? 'on' : ''}`}
            onClick={() => setSnap((v) => !v)}
            title="Snap to clip edges and the playhead"
          >
            <Icon name="bolt" size={13} /> Snap
          </button>
          <IconButton icon="zoom" label="Zoom out" onClick={() => setUI({ zoom: clamp(pps - 16, 24, 260) })} />
          <input
            className="tl2-zoom"
            type="range"
            min={24}
            max={260}
            value={pps}
            aria-label="Timeline zoom"
            onChange={(e) => setUI({ zoom: parseFloat(e.target.value) })}
          />
          <IconButton icon="zoom" label="Zoom in" onClick={() => setUI({ zoom: clamp(pps + 16, 24, 260) })} />
          <button className="tl2-fit" onClick={fit} title="Fit the timeline">
            <Icon name="expand" size={13} /> Fit
          </button>
        </div>
      </div>

      <div className="tl2-scroll" ref={scrollRef}>
        <div className="tl2-inner" style={{ width: HEADER + laneW }}>
          <div className="tl2-ruler-row">
            <div className="tl2-corner">
              <span className="mono">{Math.round(pps)} px/s</span>
            </div>
            <div className="tl2-ruler" ref={rulerRef} style={{ width: laneW }} onPointerDown={startScrub}>
              {ticks.map((t, i) => {
                const major = tickStep >= 1 || i % 2 === 0
                return (
                  <div key={t} className={`tl2-tick ${major ? 'major' : ''}`} style={{ left: t * pps }}>
                    <span>{major ? formatShort(t) : ''}</span>
                  </div>
                )
              })}
              <div className="tl2-ruler-end" style={{ left: total * pps }} />
            </div>
          </div>

          <div className="tl2-rows">
            {tracksBottomUp.map((track) => {
              const trackClips = clipsOnTrack(project, track.id)
              return (
                <div key={track.id} className={`tl2-row kind-${track.kind}`} data-track={track.id} data-kind={track.kind}>
                  <div className="tl2-head">
                    <span className="tl2-track-icon">
                      <Icon name={TRACK_ICON[track.kind]} size={13} />
                    </span>
                    <div className="tl2-track-meta">
                      <span className="tl2-track-name">{track.name}</span>
                      <span className="tl2-track-kind">{track.kind}</span>
                    </div>
                    <div className="tl2-track-buttons">
                      <button
                        className={`tl2-track-btn ${track.muted ? 'off' : ''}`}
                        title={track.muted ? 'Unmute track' : 'Mute track'}
                        onClick={() => {
                          commit((p) => {
                            const t = p.tracks.find((x) => x.id === track.id)
                            if (t) t.muted = !t.muted
                          }, 'track-mute')
                        }}
                      >
                        <Icon name={track.muted ? 'volumeOff' : 'volume'} size={12} />
                      </button>
                      <button
                        className={`tl2-track-btn ${track.hidden ? 'off' : ''}`}
                        title={track.hidden ? 'Show track' : 'Hide track'}
                        onClick={() => {
                          commit((p) => {
                            const t = p.tracks.find((x) => x.id === track.id)
                            if (t) t.hidden = !t.hidden
                          }, 'track-hide')
                        }}
                      >
                        <Icon name="eye" size={12} />
                      </button>
                    </div>
                  </div>
                  <div
                    className={`tl2-lane ${dropTrackId === track.id ? 'drop' : ''} ${dragGhost?.trackId === track.id ? 'is-target' : ''} ${dragGhost?.trackId === track.id && dragGhost.blocked ? 'is-blocked' : ''}`}
                    style={{ width: laneW, height: ROW_H, backgroundSize: `${pps}px 100%` }}
                    onPointerDown={(e) => {
                      if (e.target === e.currentTarget) seekFromPointer(e.clientX, e.currentTarget)
                      setUI({ selectedTrackId: track.id })
                    }}
                    onDragOver={(e) => {
                      e.preventDefault()
                      e.dataTransfer.dropEffect = 'copy'
                      setDropTrackId(track.id)
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTrackId(null)
                    }}
                    onDrop={(e) => dropOnLane(e, track)}
                  >
                    {trackClips.map((clip) => (
                      <ClipBlock
                        key={clip.id}
                        clip={clip}
                        pps={pps}
                        assets={assets}
                        selected={clip.id === selectedId}
                        onDrag={startClipDrag}
                      />
                    ))}
                    {dragGhost?.trackId === track.id && (
                      <div
                        className={`tl2-ghost ${dragGhost.blocked ? (dragGhost.swapId ? 'swap' : 'blocked') : 'free'}`}
                        style={{
                          left: dragGhost.start * pps,
                          width: Math.max(18, dragGhost.duration * pps),
                        }}
                        aria-hidden="true"
                      >
                        <span>
                          {dragGhost.swapId
                            ? `Swap with ${dragGhost.swapName ?? 'clip'}`
                            : dragGhost.blocked
                              ? 'Blocked — drop to find a gap'
                              : `${formatShort(dragGhost.start)} · drop here`}
                        </span>
                      </div>
                    )}
                    {trackClips.length === 0 && (
                      <span className="tl2-lane-hint">
                        {track.kind === 'text'
                          ? 'Add a title from the Text panel'
                          : track.kind === 'audio'
                            ? 'Soundtrack and voiceover'
                            : 'Drop clips or a 3D file here'}
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          <div className="tl2-playhead" style={{ left: HEADER + playhead * pps }}>
            <span className="tl2-playhead-head" onPointerDown={startScrub} />
          </div>
        </div>
      </div>
    </section>
  )
}
