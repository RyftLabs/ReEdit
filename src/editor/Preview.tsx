import { useEffect, useRef, useState } from 'react'
import { Icon, IconButton } from '../ui/kit'
import { aspectRatio } from '../lib/looks'
import { ensureProjectFonts } from '../lib/fonts'
import { useLite } from '../lib/lite'
import { clamp, formatShort, timecode } from '../lib/utils'
import { focusKey, primeModel, registerModelSource, setModelLayerVisible } from '../lib/model3d'
import type { Asset, Clip } from './model'
import { activeClipsAt, audioClipsAt, projectDuration } from './model'
import { renderFrame } from './render'
import {
  beginGesture,
  endGesture,
  getState,
  importFiles,
  isExporting,
  isPreviewingPlan,
  mediaPool,
  seek,
  setUI,
  updateClipSilent,
  useEditorState,
} from './store'

let liveTime = 0
let wheelTimer = 0

function syncMedia(project: ReturnType<typeof getState>['project'], assets: Record<string, Asset>, time: number, playing: boolean) {
  const entries = activeClipsAt(project, time)
  const active = new Map<string, { clip: Clip; target: number }>()
  for (const entry of entries) {
    const clip = entry.clip
    if (!clip.assetId) continue
    const asset = assets[clip.assetId]
    if (!asset || asset.kind === 'image') continue
    if (active.has(asset.id)) continue
    const target = clamp(clip.in + (time - clip.start) * clip.speed, 0, Math.max(0, asset.duration - 0.04))
    active.set(asset.id, { clip, target })
  }
  for (const clip of audioClipsAt(project, time)) {
    if (!clip.assetId) continue
    const asset = assets[clip.assetId]
    if (!asset || asset.kind !== 'audio' || active.has(asset.id)) continue
    const target = clamp(clip.in + (time - clip.start) * clip.speed, 0, Math.max(0, asset.duration - 0.04))
    active.set(asset.id, { clip, target })
  }
  const isMuted = (trackId: string) => project.tracks.find((t) => t.id === trackId)?.muted ?? false

  mediaPool.forEachVideo((el, id) => {
    const info = active.get(id)
    if (!info) {
      if (!el.paused) el.pause()
      return
    }
    const { clip, target } = info
    el.playbackRate = clamp(clip.speed, 0.0625, 16)
    el.volume = clamp((clip.volume / 100) * (isMuted(clip.trackId) ? 0 : 1), 0, 1)
    el.muted = el.volume <= 0.001
    if (playing) {
      if (Math.abs(el.currentTime - target) > 0.35) {
        try {
          el.currentTime = target
        } catch {
          /* not seekable yet */
        }
      }
      if (el.paused) void el.play().catch(() => undefined)
    } else {
      if (!el.paused) el.pause()
      if (Math.abs(el.currentTime - target) > 0.04) {
        try {
          el.currentTime = target
        } catch {
          /* not seekable yet */
        }
      }
    }
  })

  mediaPool.forEachAudio((el, id) => {
    const info = active.get(id)
    if (!info) {
      if (!el.paused) el.pause()
      return
    }
    const { clip, target } = info
    el.playbackRate = clamp(clip.speed, 0.0625, 16)
    el.volume = clamp((clip.volume / 100) * (isMuted(clip.trackId) ? 0 : 1), 0, 1)
    if (playing) {
      if (Math.abs(el.currentTime - target) > 0.35) el.currentTime = target
      if (el.paused) void el.play().catch(() => undefined)
    } else {
      if (!el.paused) el.pause()
      if (Math.abs(el.currentTime - target) > 0.04) el.currentTime = target
    }
  })
}

export default function Preview() {
  const state = useEditorState()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)

  // Canvas can silently draw a fallback face until the webfont arrives.
  useEffect(() => {
    void ensureProjectFonts(state.project)
  }, [state.project])
  const fileRef = useRef<HTMLInputElement>(null)
  const [frameSize, setFrameSize] = useState({ w: 0, h: 0 })
  const [dragOver, setDragOver] = useState(false)
  const [safe, setSafe] = useState(false)
  const lite = useLite()
  const ratio = aspectRatio(state.project.aspect)
  const total = projectDuration(state.project)
  const [orbiting, setOrbiting] = useState(false)

  // The 3D layer under the playhead can be orbited right on the monitor.
  const liveModel = state.project.clips.find(
    (c) =>
      c.id === state.selectedId &&
      c.kind === 'model' &&
      state.playhead >= c.start - 0.001 &&
      state.playhead < c.start + c.duration,
  )
  const orbitClip = liveModel ?? null

  /* Load every 3D file this project uses, once per asset. */
  useEffect(() => {
    for (const asset of Object.values(state.assets)) {
      if (asset.kind !== 'model') continue
      registerModelSource({ id: asset.id, name: asset.name, file: asset.file })
      void primeModel({ id: asset.id, name: asset.name, file: asset.file })
    }
  }, [state.assets])

  /* Stop 3D drawing when the monitor is scrolled out of sight. */
  useEffect(() => {
    const el = stageRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => setModelLayerVisible(entries.some((entry) => entry.isIntersecting)),
      { threshold: 0.01 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  /* Wheel zoom needs a non-passive listener to stop the page from scrolling. */
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      const st = getState()
      const clip = st.project.clips.find(
        (c) =>
          c.id === st.selectedId &&
          c.kind === 'model' &&
          st.playhead >= c.start - 0.001 &&
          st.playhead < c.start + c.duration,
      )
      if (!clip || !clip.model) return
      event.preventDefault()
      beginGesture()
      updateClipSilent(clip.id, (c) => {
        if (!c.model) return
        const key = focusKey(c.model)
        const next = clamp(c.model[key].distance * (1 + event.deltaY * 0.0015), 0.2, 4)
        c.model[key] = { ...c.model[key], distance: next }
        if (!c.model.cameraMove) c.model.cameraEnd = { ...c.model.cameraStart }
      })
      window.clearTimeout(wheelTimer)
      wheelTimer = window.setTimeout(() => endGesture(), 260)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  /* fit the frame inside the stage */
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const measure = () => {
      const sw = el.clientWidth - 44
      const sh = el.clientHeight - 28
      if (sw <= 0 || sh <= 0) return
      const w = Math.min(sw, sh * ratio)
      setFrameSize({ w, h: w / ratio })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ratio])

  /* playback + render loop */
  useEffect(() => {
    let raf = 0
    let lastPush = 0
    let lastDraw = 0
    let wasPlaying = false
    let wallStart = 0
    let timeStart = 0

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      if (isExporting() || isPreviewingPlan()) return
      const st = getState()
      // Lite mode caps preview work instead of removing any editing feature.
      const cap = lite ? (st.playing ? 30 : 10) : 60
      if (now - lastDraw < 1000 / cap) return
      lastDraw = now
      if (st.playing && !wasPlaying) {
        wallStart = now
        timeStart = st.playhead
        wasPlaying = true
      }
      if (!st.playing) wasPlaying = false

      let time = st.playhead
      if (st.playing) {
        time = timeStart + (now - wallStart) / 1000
        const end = projectDuration(st.project)
        if (end <= 0) {
          setUI({ playing: false })
          time = 0
          wasPlaying = false
        } else if (time >= end) {
          time = end
          setUI({ playing: false, playhead: end })
          wasPlaying = false
        } else if (now - lastPush > 120) {
          lastPush = now
          setUI({ playhead: time })
        }
      }
      liveTime = time

      const canvas = canvasRef.current
      if (!canvas) return
      const ratioNow = aspectRatio(st.project.aspect)
      const base = lite ? 640 : 1280
      const W = ratioNow >= 1 ? base : Math.round(base * ratioNow)
      const H = ratioNow >= 1 ? Math.round(base / ratioNow) : base
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W
        canvas.height = H
      }
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      // make sure image elements exist for anything visible
      for (const entry of activeClipsAt(st.project, time)) {
        const asset = entry.clip.assetId ? st.assets[entry.clip.assetId] : null
        if (asset?.kind === 'image') mediaPool.image(asset)
        if (asset?.kind === 'video') mediaPool.video(asset)
      }
      for (const clip of audioClipsAt(st.project, time)) {
        const asset = clip.assetId ? st.assets[clip.assetId] : null
        if (asset?.kind === 'audio') mediaPool.audio(asset)
      }
      syncMedia(st.project, st.assets, time, st.playing)
      renderFrame(ctx, st.project, time, st.assets, (id) => {
        const asset = getState().assets[id]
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
      }, W, H)
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      syncMedia(getState().project, getState().assets, 0, false)
    }
  }, [lite])

  const togglePlay = () => {
    const st = getState()
    if (st.playing) {
      setUI({ playing: false, playhead: liveTime })
    } else {
      if (projectDuration(st.project) <= 0) return
      if (liveTime >= projectDuration(st.project) - 0.01) seek(0)
      setTimeout(() => setUI({ playing: true }), 0)
    }
  }

  const addFiles = async (files: File[]) => {
    await importFiles(files, { at: state.playhead })
  }

  return (
    <section className={`ed-center ${state.selectedId ? '' : 'is-empty'}`}>
      <div
        className={`ed-stage ${dragOver ? 'drag' : ''}`}
        ref={stageRef}
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragOver(false)
          void addFiles(Array.from(e.dataTransfer.files))
        }}
      >
        <div
          className={`ed-frame ${orbitClip ? 'is-orbit' : ''} ${orbiting ? 'is-orbiting' : ''}`}
          style={{ width: frameSize.w || undefined, height: frameSize.h || undefined }}
          onPointerDown={(e) => {
            if (!orbitClip || e.button !== 0) return
            const target = e.target as HTMLElement
            if (target.closest('button, input, .ed-frame-chrome')) return
            e.preventDefault()
            const el = e.currentTarget
            el.setPointerCapture(e.pointerId)
            setOrbiting(true)
            beginGesture()
            let lastX = e.clientX
            let lastY = e.clientY
            const move = (ev: PointerEvent) => {
              const dx = ev.clientX - lastX
              const dy = ev.clientY - lastY
              lastX = ev.clientX
              lastY = ev.clientY
              updateClipSilent(orbitClip.id, (c) => {
                if (!c.model) return
                const key = focusKey(c.model)
                const pose = c.model[key]
                const next = {
                  azimuth: pose.azimuth - dx * 0.4,
                  elevation: clamp(pose.elevation + dy * 0.3, -85, 85),
                  distance: pose.distance,
                }
                c.model[key] = next
                if (!c.model.cameraMove) c.model.cameraEnd = { ...next }
              })
            }
            const up = () => {
              setOrbiting(false)
              endGesture()
              el.removeEventListener('pointermove', move)
              el.removeEventListener('pointerup', up)
              el.removeEventListener('pointercancel', up)
            }
            el.addEventListener('pointermove', move)
            el.addEventListener('pointerup', up)
            el.addEventListener('pointercancel', up)
          }}
        >
          <canvas ref={canvasRef} className="ed-canvas" aria-label="Program monitor" />
          {orbitClip && (
            <div className="ed-3d-hint" aria-hidden="true">
              <Icon name="cube" size={12} /> Drag to orbit · scroll to zoom
            </div>
          )}
          {safe && (
            <div className="ed-safe" aria-hidden="true">
              <span className="ed-safe-title">Title safe</span>
            </div>
          )}
          {state.project.clips.length === 0 && (
            <div className="ed-empty">
              <span className="ed-empty-icon">
                <Icon name="film" size={26} />
              </span>
              <h2>Bring in your footage</h2>
              <p>Drop videos, photos, audio or 3D models here. Everything stays in this tab.</p>
              <button className="btn btn-primary" onClick={() => fileRef.current?.click()}>
                <Icon name="upload" size={16} /> Import media
              </button>
              <div className="ed-empty-hints">
                <span><kbd>Space</kbd> play</span>
                <span><kbd>S</kbd> split</span>
                <span><kbd>⌫</kbd> delete</span>
              </div>
            </div>
          )}
          <div className="ed-frame-chrome">
            <span className="ed-frame-chip">
              <span className="pulse-dot" /> {state.project.aspect} · {state.project.fps} fps
              {lite ? ' · Lite' : ''}
            </span>
            <button
              className={`ed-safe-toggle ${safe ? 'on' : ''}`}
              onClick={() => setSafe((v) => !v)}
              title="Toggle title-safe guides"
            >
              <Icon name="grid" size={13} /> Guides
            </button>
          </div>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="video/*,image/*,audio/*,.glb,.gltf,.obj,model/gltf-binary,model/gltf+json"
          multiple
          hidden
          onChange={(e) => {
            void addFiles(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
      </div>

      <div className="ed-transport">
        <div className="ed-transport-group">
          <IconButton icon="skipBack" label="Jump to start" onClick={() => seek(0)} />
          <IconButton
            icon="stepBack"
            label="Previous frame"
            onClick={() => seek((state.playhead || liveTime) - 1 / state.project.fps)}
          />
          <button className="ed-play" onClick={togglePlay} aria-label={state.playing ? 'Pause' : 'Play'}>
            <Icon name={state.playing ? 'pause' : 'play'} size={18} />
          </button>
          <IconButton
            icon="stepForward"
            label="Next frame"
            onClick={() => seek((state.playhead || liveTime) + 1 / state.project.fps)}
          />
          <IconButton icon="skipForward" label="Jump to end" onClick={() => seek(total)} />
        </div>
        <div className="ed-timecode">
          <span className="mono ed-tc-now">{timecode(state.playhead, state.project.fps)}</span>
          <span className="ed-tc-sep">/</span>
          <span className="mono ed-tc-total">{timecode(total, state.project.fps)}</span>
        </div>
        <div className="ed-transport-group right">
          <span className="ed-duration">{formatShort(total)} timeline</span>
          <IconButton icon="upload" label="Import media" onClick={() => fileRef.current?.click()} />
        </div>
      </div>
    </section>
  )
}
