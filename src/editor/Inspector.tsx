import { useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Button, Icon, IconButton, Segmented, Slider, Toggle } from '../ui/kit'
import {
  ASPECTS,
  LOOKS,
  NEUTRAL_ADJUST,
  TRANSITIONS,
  type Adjustments,
  type TransitionKind,
} from '../lib/looks'
import { clamp, formatShort } from '../lib/utils'
import { FONTS, fontById } from '../lib/fonts'
import {
  DEFAULT_FX,
  IN_FX,
  LOOP_FX,
  OUT_FX,
  TEXT_ANIMATIONS,
  type FxId,
} from '../lib/animations'
import { GRAPHIC_PRESETS } from '../lib/graphics'
import { POSTER_STYLES, type PosterSpec } from '../lib/posters'
import { SVG_ANIMATIONS, SVG_TEMPLATES } from '../lib/svg'
import {
  DEFAULT_MODEL,
  LIGHT_PRESETS,
  MODEL_BACKGROUNDS,
  MODEL_EASINGS,
  modelEntry,
  modelInfo,
  modelVersion,
  primeModel,
  registerModelSource,
  setCameraFocus,
  subscribeModels,
  type CameraPose,
  type ModelLight,
  type ModelProps,
  type ModelQuality,
} from '../lib/model3d'
import type { ArrowProps, Clip, TextProps } from './model'
import { DEFAULT_TRANSFORM, projectDuration } from './model'
import {
  commit,
  deleteClip,
  duplicateClip,
  moveClipLane,
  moveClipSmart,
  newProject,
  nudgeClip,
  selectClip,
  swapWithNeighbour,
  updateClip,
  useEditorState,
} from './store'
import ProjectFileDialog from './ProjectFileDialog'
import { usePanelClose } from './panelClose'

function Num({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  min?: number
  max?: number
  step?: number
  suffix?: string
}) {
  return (
    <label className="insp-num">
      <span>{label}</span>
      <div className="insp-num-box">
        <input
          type="number"
          value={Math.round(value * 100) / 100}
          min={min}
          max={max}
          step={step}
          onChange={(e) => {
            const n = parseFloat(e.target.value)
            if (Number.isFinite(n)) onChange(clamp(n, min ?? -Infinity, max ?? Infinity))
          }}
        />
        {suffix && <em>{suffix}</em>}
      </div>
    </label>
  )
}

function Section({
  title,
  hint,
  action,
  children,
}: {
  title: string
  hint?: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="insp-section">
      <header className="insp-section-head">
        <div>
          <h3>{title}</h3>
          {hint && <p>{hint}</p>}
        </div>
        {action}
      </header>
      <div className="insp-section-body">{children}</div>
    </section>
  )
}

const ADJUSTMENTS: { key: keyof Adjustments; label: string }[] = [
  { key: 'brightness', label: 'Brightness' },
  { key: 'contrast', label: 'Contrast' },
  { key: 'saturation', label: 'Saturation' },
  { key: 'warmth', label: 'Warmth' },
  { key: 'fade', label: 'Fade' },
  { key: 'vignette', label: 'Vignette' },
]

type ProjectDialog = { mode: 'export' } | { mode: 'import'; file: File }

function ProjectPanel() {
  const state = useEditorState()
  const { project } = state
  const total = projectDuration(project)
  const mediaClips = project.clips.filter((c) => c.kind === 'media').length
  const archiveRef = useRef<HTMLInputElement>(null)
  const [dialog, setDialog] = useState<ProjectDialog | null>(null)
  const closePanel = usePanelClose()

  return (
    <>
    <aside className="insp">
      <div className="insp-head">
        <div>
          <span className="eyebrow">Nothing selected</span>
          <h2>Project</h2>
        </div>
        <div className="insp-head-actions">
          <span className="insp-head-icon">
            <Icon name="settings" size={16} />
          </span>
          <button className="panel-close" onClick={closePanel} aria-label="Close inspector">
            <Icon name="x" size={16} />
          </button>
        </div>
      </div>
      <div className="insp-scroll">
        <Section title="Format" hint="Everything re-renders to this frame.">
          <label className="insp-field">
            <span>Project name</span>
            <input
              className="insp-input"
              value={project.name}
              onChange={(e) =>
                commit((p) => {
                  p.name = e.target.value
                }, 'name')
              }
            />
          </label>
          <div className="insp-aspects">
            {ASPECTS.map((a) => (
              <button
                key={a.id}
                className={`insp-aspect ${project.aspect === a.id ? 'on' : ''}`}
                onClick={() =>
                  commit((p) => {
                    p.aspect = a.id
                  }, 'aspect')
                }
                title={a.hint}
              >
                <span className="insp-aspect-shape" style={{ aspectRatio: String(a.ratio) }} />
                <b>{a.id}</b>
                <em>{a.name}</em>
              </button>
            ))}
          </div>
          <div className="insp-grid2">
            <label className="insp-field">
              <span>Frame rate</span>
              <select
                className="insp-select"
                value={project.fps}
                onChange={(e) =>
                  commit((p) => {
                    p.fps = parseInt(e.target.value, 10)
                  }, 'fps')
                }
              >
                {[24, 25, 30, 50, 60].map((f) => (
                  <option key={f} value={f}>
                    {f} fps
                  </option>
                ))}
              </select>
            </label>
            <label className="insp-field">
              <span>Canvas fill</span>
              <Segmented
                full
                value={project.bg.kind}
                onChange={(v) =>
                  commit((p) => {
                    p.bg.kind = v
                  }, 'bg')
                }
                options={[
                  { value: 'color', label: 'Colour' },
                  { value: 'blur', label: 'Blur' },
                ]}
              />
            </label>
          </div>
          <label className="insp-color-row">
            <span>Background</span>
            <div>
              <input
                type="color"
                className="insp-color"
                value={project.bg.color}
                onChange={(e) =>
                  commit((p) => {
                    p.bg.color = e.target.value
                  }, 'bg-color')
                }
              />
              <code className="mono">{project.bg.color}</code>
            </div>
          </label>
          <p className="insp-note">
            {project.clips.length} clips · {mediaClips} media · {formatShort(total)} total. The cut
            autosaves in this browser and is restored on reload — nothing is uploaded.
          </p>
        </Section>

        <Section title="Editing keys">
          <div className="insp-keys">
            <span><kbd>Space</kbd> play / pause</span>
            <span><kbd>S</kbd> split at playhead</span>
            <span><kbd>⌫</kbd> delete selected</span>
            <span><kbd>⌘D</kbd> duplicate</span>
            <span><kbd>⌘Z</kbd> undo</span>
            <span><kbd>⇧⌘Z</kbd> redo</span>
            <span><kbd>←</kbd> <kbd>→</kbd> step frame</span>
            <span><kbd>T</kbd> add title</span>
          </div>
        </Section>

        <Section
          title="Project file"
          hint="A portable archive with the timeline and every source file."
        >
          <div className="insp-file-actions">
            <Button variant="outline" block icon="lock" onClick={() => setDialog({ mode: 'export' })}>
              Save .ryf
            </Button>
            <Button variant="outline" block icon="upload" onClick={() => archiveRef.current?.click()}>
              Open .ryf
            </Button>
          </div>
          <input
            ref={archiveRef}
            type="file"
            hidden
            data-project-archive
            aria-label="Open ReEdit project archive"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) setDialog({ mode: 'import', file })
            }}
          />
          <p className="insp-note">
            Re-open the cut later on any device. The archive is encrypted with a passphrase you
            choose, includes imported media, and never leaves this browser.
          </p>
        </Section>

        <Section title="Start over" hint="Clears the timeline and imported media.">
          <Button
            variant="outline"
            block
            icon="rotate"
            onClick={() => {
              if (window.confirm('Start a new project? The current timeline will be cleared.')) newProject()
            }}
          >
            New project
          </Button>
        </Section>
      </div>
    </aside>
    {dialog && (
      <ProjectFileDialog
        mode={dialog.mode}
        file={dialog.mode === 'import' ? dialog.file : undefined}
        onClose={() => setDialog(null)}
      />
    )}
    </>
  )
}

export default function Inspector() {
  const state = useEditorState()
  const closePanel = usePanelClose()
  const { project, assets, selectedId, playhead } = state
  const clip = project.clips.find((c) => c.id === selectedId)
  const asset = clip?.assetId ? assets[clip.assetId] : null
  // Re-render when a model finishes parsing or fails.
  useSyncExternalStore(subscribeModels, modelVersion, () => 0)
  const [poseFocus, setPoseFocus] = useState<'start' | 'end'>('start')
  const lookGroups = useMemo(() => {
    const groups = new Map<string, typeof LOOKS>()
    LOOKS.forEach((l) => {
      const list = groups.get(l.group) ?? []
      list.push(l)
      groups.set(l.group, list)
    })
    return Array.from(groups.entries())
  }, [])

  if (!clip) return <ProjectPanel />

  const patchText = (patch: Partial<TextProps>, label = 'text') =>
    updateClip(clip.id, (c) => {
      if (c.text) Object.assign(c.text, patch)
    }, label)

  const patchShape = (patch: Partial<NonNullable<Clip['shape']>>, label = 'shape') =>
    updateClip(clip.id, (c) => {
      if (c.shape) Object.assign(c.shape, patch)
    }, label)

  const patchGraphic = (patch: Partial<NonNullable<Clip['graphic']>>, label = 'graphic') =>
    updateClip(clip.id, (c) => {
      if (c.graphic) Object.assign(c.graphic, patch)
    }, label)

  const patchSvg = (patch: Partial<NonNullable<Clip['svg']>>, label = 'svg') =>
    updateClip(clip.id, (c) => {
      if (c.svg) Object.assign(c.svg, patch)
    }, label)

  const patchPoster = (patch: Partial<PosterSpec>, label = 'poster') =>
    updateClip(clip.id, (c) => {
      if (c.poster) Object.assign(c.poster, patch)
    }, label)

  const patchModel = (patch: Partial<ModelProps>, label = 'model') =>
    updateClip(clip.id, (c) => {
      c.model = { ...DEFAULT_MODEL, ...(c.model ?? DEFAULT_MODEL), ...patch }
    }, label)

  const patchPose = (pose: Partial<CameraPose>, label = 'camera') =>
    updateClip(clip.id, (c) => {
      if (!c.model) return
      const key = poseFocus === 'end' && c.model.cameraMove ? 'cameraEnd' : 'cameraStart'
      c.model[key] = { ...c.model[key], ...pose }
    }, label)

  const patchArrow = (patch: Partial<ArrowProps>, label = 'arrow') =>
    updateClip(clip.id, (c) => {
      if (c.arrow) Object.assign(c.arrow, patch)
    }, label)

  const patchFx = (patch: Partial<NonNullable<Clip['fx']>>, label = 'fx') =>
    updateClip(clip.id, (c) => {
      c.fx = { ...DEFAULT_FX, ...(c.fx ?? DEFAULT_FX), ...patch }
    }, label)

  const audioTrack = asset?.kind === 'audio'
  const modelState = modelEntry(clip.assetId)
  const info = modelInfo(clip.assetId)
  const pose = clip.model
    ? poseFocus === 'end'
      ? clip.model.cameraEnd
      : clip.model.cameraStart
    : null
  const compatibleTracks = project.tracks.filter((t) =>
    clip.kind === 'media'
      ? audioTrack
        ? t.kind === 'audio'
        : t.kind === 'video'
      : clip.kind === 'text'
        ? t.kind !== 'audio'
        : t.kind === 'video',
  )

  const typeLabel =
    clip.kind === 'text'
      ? 'Title'
      : clip.kind === 'shape'
        ? 'Shape'
        : clip.kind === 'graphic'
          ? 'Motion graphic'
          : clip.kind === 'svg'
            ? 'SVG mark'
            : clip.kind === 'model'
              ? '3D layer'
              : clip.kind === 'arrow'
                ? 'Arrow'
                : clip.kind === 'poster'
                  ? 'Poster still'
                  : asset?.kind === 'audio'
                ? 'Audio'
                : 'Visual'
  const typeIcon =
    clip.kind === 'text'
      ? 'type'
      : clip.kind === 'shape'
        ? 'star'
        : clip.kind === 'graphic'
          ? 'wand'
          : clip.kind === 'svg'
            ? 'image'
            : clip.kind === 'model'
              ? 'cube'
              : clip.kind === 'arrow'
                ? 'arrowLine'
                : clip.kind === 'poster'
                  ? 'image'
                  : audioTrack
                    ? 'music'
                    : 'film'

  return (
    <aside className="insp">
      <div className="insp-head">
        <div>
          <span className="eyebrow">
            {typeLabel} · {formatShort(clip.duration)}
          </span>
          <input
            className="insp-title-input"
            value={clip.name}
            onChange={(e) => updateClip(clip.id, { name: e.target.value }, 'clip-name')}
            aria-label="Clip name"
          />
        </div>
        <div className="insp-head-actions">
          <IconButton icon="copy" label="Duplicate clip" onClick={() => duplicateClip(clip.id)} />
          <IconButton icon="trash" label="Delete clip" onClick={() => deleteClip(clip.id)} />
          <button className="panel-close" onClick={closePanel} aria-label="Close inspector">
            <Icon name="x" size={16} />
          </button>
        </div>
      </div>

      <div className="insp-scroll">
        <div className="insp-kindline">
          <span className={`insp-kind kind-${clip.kind}`}>
            <Icon name={typeIcon} size={12} /> {typeLabel}
          </span>
          {asset && (
            <span className="insp-asset-meta mono">
              {asset.kind === 'image'
                ? `${asset.width}×${asset.height}`
                : asset.kind === 'model'
                  ? (info?.triangles ?? 0) >= 1000
                    ? `${Math.round((info?.triangles ?? 0) / 1000)}k tris`
                    : `${info?.triangles ?? 0} tris`
                  : formatShort(asset.duration)}
              {asset.kind === 'video' && asset.height ? ` · ${asset.height}p` : ''}
            </span>
          )}
          <button className="insp-deselect" onClick={() => selectClip(null)}>
            Close
          </button>
        </div>

        <Section title="Timing">
          <div className="insp-grid3">
            <Num label="Start" value={clip.start} step={0.1} min={0} onChange={(v) => updateClip(clip.id, { start: v }, 'start')} suffix="s" />
            <Num
              label="Length"
              value={clip.duration}
              step={0.1}
              min={0.1}
              max={asset && asset.kind !== 'image' && asset.kind !== 'model' ? Math.max(0.1, (asset.duration - clip.in) / clip.speed) : 3600}
              onChange={(v) => updateClip(clip.id, { duration: v }, 'duration')}
              suffix="s"
            />
            <Num
              label="Source in"
              value={clip.in}
              step={0.1}
              min={0}
              max={asset ? Math.max(0, asset.duration) : undefined}
              onChange={(v) => updateClip(clip.id, { in: v }, 'in')}
              suffix="s"
            />
          </div>
          <div className="insp-quickmove">
            <button onClick={() => nudgeClip(clip.id, -0.5)} title="Move half a second earlier">← 0.5s</button>
            <button onClick={() => nudgeClip(clip.id, 0.5)} title="Move half a second later">0.5s →</button>
            <button onClick={() => moveClipSmart(clip.id, playhead)} title="Move this clip to the playhead">
              <Icon name="clock" size={11} /> Playhead
            </button>
            <button onClick={() => swapWithNeighbour(clip.id, -1)} title="Swap with the previous clip">⇄ Prev</button>
            <button onClick={() => swapWithNeighbour(clip.id, 1)} title="Swap with the next clip">Next ⇄</button>
            <button onClick={() => moveClipLane(clip.id, -1)} title="Move to the lane above">↑ Lane</button>
            <button onClick={() => moveClipLane(clip.id, 1)} title="Move to the lane below">↓ Lane</button>
          </div>
          {clip.kind === 'media' && (
            <>
              <Slider
                label="Speed"
                value={clip.speed}
                min={0.25}
                max={4}
                step={0.05}
                onChange={(v) => updateClip(clip.id, { speed: v }, 'speed')}
                format={(v) => `${v.toFixed(2)}×`}
              />
              <p className="insp-note">
                {audioTrack ? 'Speed retimes this audio clip without changing its timeline length.' : 'Speed changes which frames play inside the same clip length.'}
              </p>
            </>
          )}
          {(asset?.kind === 'video' || audioTrack) && (
            <Slider
              label="Volume"
              value={clip.volume}
              min={0}
              max={100}
              onChange={(v) => updateClip(clip.id, { volume: v }, 'volume')}
              format={(v) => `${v}%`}
            />
          )}
          {audioTrack && (
            <p className="insp-note">Plays in the preview and is mixed into video exports. The speaker on the Audio track mutes the whole lane.</p>
          )}
          {compatibleTracks.length > 1 && (
            <label className="insp-field">
              <span>Track</span>
              <select
                className="insp-select"
                value={clip.trackId}
                onChange={(e) => updateClip(clip.id, { trackId: e.target.value }, 'track')}
              >
                {compatibleTracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </Section>

        <Section
          title="Motion"
          hint="Entrance, exit and a living loop — on any clip."
          action={
            <IconButton
              icon="rotate"
              label="Reset clip motion"
              onClick={() =>
                updateClip(clip.id, (c) => {
                  c.fx = { ...DEFAULT_FX }
                }, 'fx-reset')
              }
            />
          }
        >
          <div className="insp-grid3">
            <label className="insp-field">
              <span>In</span>
              <select
                className="insp-select"
                value={(clip.fx ?? DEFAULT_FX).in}
                onChange={(e) => patchFx({ in: e.target.value as FxId })}
              >
                {IN_FX.map((fx) => (
                  <option key={fx.id} value={fx.id}>{fx.name}</option>
                ))}
              </select>
            </label>
            <label className="insp-field">
              <span>Out</span>
              <select
                className="insp-select"
                value={(clip.fx ?? DEFAULT_FX).out}
                onChange={(e) => patchFx({ out: e.target.value as FxId })}
              >
                {OUT_FX.map((fx) => (
                  <option key={fx.id} value={fx.id}>{fx.name}</option>
                ))}
              </select>
            </label>
            <label className="insp-field">
              <span>Loop</span>
              <select
                className="insp-select"
                value={(clip.fx ?? DEFAULT_FX).loop}
                onChange={(e) => patchFx({ loop: e.target.value as FxId })}
              >
                {LOOP_FX.map((fx) => (
                  <option key={fx.id} value={fx.id}>{fx.name}</option>
                ))}
              </select>
            </label>
          </div>
          <Slider
            label="Amount"
            value={(clip.fx ?? DEFAULT_FX).amount}
            min={0}
            max={200}
            onChange={(v) => patchFx({ amount: v }, 'fx-amount')}
            format={(v) => `${v}%`}
          />
          <Slider
            label="Loop speed"
            value={(clip.fx ?? DEFAULT_FX).speed}
            min={0.1}
            max={4}
            step={0.05}
            onChange={(v) => patchFx({ speed: v }, 'fx-speed')}
            format={(v) => `${v.toFixed(2)}×`}
          />
          <p className="insp-note">
            Motion is rendered into the preview and the export. Combine it with a transition for a layered move.
          </p>
        </Section>

        {clip.kind === 'media' && !audioTrack && (
          <>
            <Section
              title="Transform"
              hint="Scale, reposition and crop the frame."
              action={
                <IconButton
                  icon="rotate"
                  label="Reset transform"
                  onClick={() =>
                    updateClip(clip.id, (c) => {
                      c.transform = { ...DEFAULT_TRANSFORM }
                    }, 'transform-reset')
                  }
                />
              }
            >
              <Slider
                label="Scale"
                value={clip.transform.scale}
                min={10}
                max={400}
                onChange={(v) => updateClip(clip.id, (c) => { c.transform.scale = v }, 'scale')}
                format={(v) => `${v}%`}
              />
              <Slider
                label="Horizontal"
                value={clip.transform.x}
                min={-100}
                max={100}
                onChange={(v) => updateClip(clip.id, (c) => { c.transform.x = v }, 'pos-x')}
                format={(v) => `${v}%`}
              />
              <Slider
                label="Vertical"
                value={clip.transform.y}
                min={-100}
                max={100}
                onChange={(v) => updateClip(clip.id, (c) => { c.transform.y = v }, 'pos-y')}
                format={(v) => `${v}%`}
              />
              <Slider
                label="Rotation"
                value={clip.transform.rotation}
                min={-180}
                max={180}
                onChange={(v) => updateClip(clip.id, (c) => { c.transform.rotation = v }, 'rotation')}
                format={(v) => `${v}°`}
              />
              <Slider
                label="Opacity"
                value={clip.opacity}
                min={0}
                max={100}
                onChange={(v) => updateClip(clip.id, { opacity: v }, 'opacity')}
                format={(v) => `${v}%`}
              />
              <div className="insp-subhead">
                <span>Crop</span>
                <button
                  onClick={() =>
                    updateClip(clip.id, (c) => {
                      c.transform.cropTop = 0
                      c.transform.cropRight = 0
                      c.transform.cropBottom = 0
                      c.transform.cropLeft = 0
                    }, 'crop-reset')
                  }
                >
                  Reset
                </button>
              </div>
              <div className="insp-grid2">
                <Num label="Top" value={clip.transform.cropTop} min={0} max={45} onChange={(v) => updateClip(clip.id, (c) => { c.transform.cropTop = v }, 'crop-t')} suffix="%" />
                <Num label="Bottom" value={clip.transform.cropBottom} min={0} max={45} onChange={(v) => updateClip(clip.id, (c) => { c.transform.cropBottom = v }, 'crop-b')} suffix="%" />
                <Num label="Left" value={clip.transform.cropLeft} min={0} max={45} onChange={(v) => updateClip(clip.id, (c) => { c.transform.cropLeft = v }, 'crop-l')} suffix="%" />
                <Num label="Right" value={clip.transform.cropRight} min={0} max={45} onChange={(v) => updateClip(clip.id, (c) => { c.transform.cropRight = v }, 'crop-r')} suffix="%" />
              </div>
            </Section>

            <Section title="Look" hint="A grade applied to this clip only.">
              <label className="insp-field">
                <span>Cinematic preset</span>
                <select
                  className="insp-select"
                  value={clip.look}
                  onChange={(e) => updateClip(clip.id, { look: e.target.value }, 'look')}
                >
                  {lookGroups.map(([group, looks]) => (
                    <optgroup key={group} label={group}>
                      {looks.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <Slider
                label="Look strength"
                value={clip.lookIntensity}
                min={0}
                max={100}
                onChange={(v) => updateClip(clip.id, { lookIntensity: v }, 'look-strength')}
                format={(v) => `${v}%`}
              />
              <div className="insp-subhead">
                <span>Adjustments</span>
                <button
                  onClick={() =>
                    updateClip(clip.id, (c) => {
                      c.adjustments = { ...NEUTRAL_ADJUST }
                    }, 'adj-reset')
                  }
                >
                  Neutral
                </button>
              </div>
              {ADJUSTMENTS.map((a) => (
                <Slider
                  key={a.key}
                  label={a.label}
                  value={clip.adjustments[a.key]}
                  min={-100}
                  max={100}
                  onChange={(v) =>
                    updateClip(clip.id, (c) => {
                      c.adjustments[a.key] = v
                    }, `adj-${a.key}`)
                  }
                  format={(v) => `${v > 0 ? '+' : ''}${v}`}
                />
              ))}
            </Section>
          </>
        )}

        {clip.kind === 'text' && clip.text && (
          <Section
            title="Type"
            hint="Animated titles are drawn on the canvas."
            action={
              <IconButton
                icon="rotate"
                label="Reset text style"
                onClick={() =>
                  updateClip(clip.id, (c) => {
                    if (c.text) c.text = { ...c.text, fontSize: 8, letterSpacing: 0, lineHeight: 1.12, animation: 'fade', color: '#fdfaf2' }
                  }, 'text-reset')
                }
              />
            }
          >
            <label className="insp-field">
              <span>Text</span>
              <textarea
                className="insp-input insp-textarea"
                rows={3}
                value={clip.text.text}
                onChange={(e) => patchText({ text: e.target.value }, 'text-copy')}
              />
            </label>
            <div className="insp-grid2">
              <label className="insp-field">
                <span>Typeface</span>
                <select
                  className="insp-select"
                  value={clip.text.fontFamily}
                  onChange={(e) => {
                    const next = e.target.value
                    const weights = fontById(next).weights
                    patchText(
                      {
                        fontFamily: next,
                        fontWeight: weights.includes(clip.text?.fontWeight ?? 400)
                          ? clip.text?.fontWeight
                          : weights[Math.min(weights.length - 1, 1)] ?? 400,
                      },
                      'font',
                    )
                  }}
                >
                  {FONTS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name} · {option.category}
                    </option>
                  ))}
                </select>
              </label>
              <label className="insp-field">
                <span>Weight</span>
                <select
                  className="insp-select"
                  value={clip.text.fontWeight}
                  onChange={(e) => patchText({ fontWeight: parseInt(e.target.value, 10) }, 'weight')}
                >
                  {fontById(clip.text.fontFamily).weights.map((w) => (
                    <option key={w} value={w}>
                      {w}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <Slider
              label="Size"
              value={clip.text.fontSize}
              min={1}
              max={30}
              step={0.1}
              onChange={(v) => patchText({ fontSize: v }, 'font-size')}
              format={(v) => `${v.toFixed(1)}%`}
            />
            <Slider
              label="Tracking"
              value={clip.text.letterSpacing}
              min={0}
              max={30}
              onChange={(v) => patchText({ letterSpacing: v }, 'tracking')}
              format={(v) => `${v}px`}
            />
            <Slider
              label="Line height"
              value={clip.text.lineHeight}
              min={0.8}
              max={2}
              step={0.01}
              onChange={(v) => patchText({ lineHeight: v }, 'line-height')}
              format={(v) => v.toFixed(2)}
            />
            <div className="insp-seg-label">Alignment</div>
            <Segmented
              full
              value={clip.text.align}
              onChange={(v) => patchText({ align: v }, 'align')}
              options={[
                { value: 'left', label: 'Left' },
                { value: 'center', label: 'Centre' },
                { value: 'right', label: 'Right' },
              ]}
            />
            <div className="insp-grid2">
              <Num label="X" value={clip.text.x * 100} min={0} max={100} onChange={(v) => patchText({ x: v / 100 }, 'text-x')} suffix="%" />
              <Num label="Y" value={clip.text.y * 100} min={0} max={100} onChange={(v) => patchText({ y: v / 100 }, 'text-y')} suffix="%" />
            </div>
            <label className="insp-field">
              <span>Animation</span>
              <select
                className="insp-select"
                value={clip.text.animation}
                onChange={(e) => patchText({ animation: e.target.value as TextProps['animation'] }, 'animation')}
              >
                {TEXT_ANIMATIONS.map((a) => (
                  <option key={a.id} value={a.id} title={a.hint}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="insp-color-row">
              <span>Colour</span>
              <div>
                <input
                  type="color"
                  className="insp-color"
                  value={clip.text.color}
                  onChange={(e) => patchText({ color: e.target.value }, 'text-color')}
                />
                <code className="mono">{clip.text.color}</code>
              </div>
            </div>
            <div className="insp-color-row">
              <span>Backing</span>
              <div>
                <input
                  type="color"
                  className="insp-color"
                  value={clip.text.background === 'transparent' ? '#0b0b10' : clip.text.background}
                  onChange={(e) => patchText({ background: e.target.value }, 'text-bg')}
                />
                <button
                  className={`insp-mini ${clip.text.background === 'transparent' ? 'on' : ''}`}
                  onClick={() => patchText({ background: 'transparent' }, 'text-bg-none')}
                >
                  None
                </button>
              </div>
            </div>
            <div className="insp-toggles">
              <Toggle label="Shadow" checked={clip.text.shadow} onChange={(v) => patchText({ shadow: v }, 'shadow')} />
              <Toggle label="Uppercase" checked={clip.text.uppercase} onChange={(v) => patchText({ uppercase: v }, 'uppercase')} />
              <Toggle label="Italic" checked={clip.text.italic} onChange={(v) => patchText({ italic: v }, 'italic')} />
            </div>
          </Section>
        )}

        {clip.kind === 'shape' && clip.shape && (
          <Section title="Shape">
            <label className="insp-field">
              <span>Kind</span>
              <select
                className="insp-select"
                value={clip.shape.kind}
                onChange={(e) => patchShape({ kind: e.target.value as NonNullable<Clip['shape']>['kind'] }, 'shape-kind')}
              >
                <option value="rect">Rectangle</option>
                <option value="pill">Pill</option>
                <option value="ellipse">Ellipse</option>
                <option value="ring">Ring</option>
                <option value="line">Line</option>
                <option value="triangle">Triangle</option>
                <option value="diamond">Diamond</option>
                <option value="hexagon">Hexagon</option>
                <option value="cross">Cross</option>
                <option value="star">Star</option>
                <option value="burst">Burst</option>
              </select>
            </label>
            <div className="insp-color-row">
              <span>Fill</span>
              <div>
                <input
                  type="color"
                  className="insp-color"
                  value={clip.shape.color}
                  onChange={(e) => patchShape({ color: e.target.value }, 'shape-color')}
                />
                <code className="mono">{clip.shape.color}</code>
              </div>
            </div>
            <div className="insp-grid2">
              <Num label="Width" value={clip.shape.width} min={1} max={150} onChange={(v) => patchShape({ width: v }, 'shape-w')} suffix="%" />
              <Num label="Height" value={clip.shape.height} min={1} max={150} onChange={(v) => patchShape({ height: v }, 'shape-h')} suffix="%" />
              <Num label="X" value={clip.shape.x * 100} min={0} max={100} onChange={(v) => patchShape({ x: v / 100 }, 'shape-x')} suffix="%" />
              <Num label="Y" value={clip.shape.y * 100} min={0} max={100} onChange={(v) => patchShape({ y: v / 100 }, 'shape-y')} suffix="%" />
            </div>
            <Slider label="Rotation" value={clip.shape.rotation} min={-180} max={180} onChange={(v) => patchShape({ rotation: v }, 'shape-rot')} format={(v) => `${v}°`} />
            <Slider label="Corner radius" value={clip.shape.radius} min={0} max={100} onChange={(v) => patchShape({ radius: v }, 'shape-radius')} format={(v) => `${v}%`} />
            <Slider label="Opacity" value={clip.shape.opacity} min={0} max={100} onChange={(v) => patchShape({ opacity: v }, 'shape-opacity')} format={(v) => `${v}%`} />
            <label className="insp-field">
              <span>Blend</span>
              <select
                className="insp-select"
                value={clip.shape.blend}
                onChange={(e) => patchShape({ blend: e.target.value as NonNullable<Clip['shape']>['blend'] }, 'shape-blend')}
              >
                <option value="normal">Normal</option>
                <option value="screen">Screen</option>
                <option value="multiply">Multiply</option>
                <option value="overlay">Overlay</option>
              </select>
            </label>
          </Section>
        )}

        {clip.kind === 'graphic' && clip.graphic && (
          <Section
            title="Generated graphic"
            hint="Procedural, rendered by this tab — no external assets."
            action={
              <IconButton
                icon="rotate"
                label="New seed"
                onClick={() => patchGraphic({ seed: Math.floor(Math.random() * 999) }, 'graphic-seed')}
              />
            }
          >
            <label className="insp-field">
              <span>Preset</span>
              <select
                className="insp-select"
                value={clip.graphic.preset}
                onChange={(e) => patchGraphic({ preset: e.target.value as NonNullable<Clip['graphic']>['preset'] }, 'graphic-preset')}
              >
                {GRAPHIC_PRESETS.map((g) => (
                  <option key={g.id} value={g.id}>{g.name} · {g.group}</option>
                ))}
              </select>
            </label>
            <div className="insp-color-pair">
              <label className="insp-color-row">
                <span>Colour A</span>
                <div>
                  <input type="color" className="insp-color" value={clip.graphic.colors[0]} onChange={(e) => patchGraphic({ colors: [e.target.value, clip.graphic!.colors[1]] }, 'graphic-colour')} />
                  <code className="mono">{clip.graphic.colors[0]}</code>
                </div>
              </label>
              <label className="insp-color-row">
                <span>Colour B</span>
                <div>
                  <input type="color" className="insp-color" value={clip.graphic.colors[1]} onChange={(e) => patchGraphic({ colors: [clip.graphic!.colors[0], e.target.value] }, 'graphic-colour')} />
                  <code className="mono">{clip.graphic.colors[1]}</code>
                </div>
              </label>
            </div>
            <div className="insp-grid2">
              <Num label="Width" value={clip.graphic.width} min={1} max={400} onChange={(v) => patchGraphic({ width: v }, 'graphic-width')} suffix="%" />
              <Num label="Height" value={clip.graphic.height} min={1} max={400} onChange={(v) => patchGraphic({ height: v }, 'graphic-height')} suffix="%" />
              <Num label="X" value={clip.graphic.x * 100} min={0} max={100} onChange={(v) => patchGraphic({ x: v / 100 }, 'graphic-x')} suffix="%" />
              <Num label="Y" value={clip.graphic.y * 100} min={0} max={100} onChange={(v) => patchGraphic({ y: v / 100 }, 'graphic-y')} suffix="%" />
            </div>
            <Slider label="Density" value={clip.graphic.density} min={1} max={10} step={1} onChange={(v) => patchGraphic({ density: v }, 'graphic-density')} />
            <Slider label="Speed" value={clip.graphic.speed} min={0.1} max={4} step={0.05} onChange={(v) => patchGraphic({ speed: v }, 'graphic-speed')} format={(v) => `${v.toFixed(2)}×`} />
            <Slider label="Opacity" value={clip.graphic.opacity} min={0} max={100} onChange={(v) => patchGraphic({ opacity: v }, 'graphic-opacity')} format={(v) => `${v}%`} />
            <Slider label="Rotation" value={clip.graphic.rotation} min={-180} max={180} onChange={(v) => patchGraphic({ rotation: v }, 'graphic-rot')} format={(v) => `${v}°`} />
            <label className="insp-field">
              <span>Blend</span>
              <select
                className="insp-select"
                value={clip.graphic.blend}
                onChange={(e) => patchGraphic({ blend: e.target.value as NonNullable<Clip['graphic']>['blend'] }, 'graphic-blend')}
              >
                {['normal', 'screen', 'multiply', 'overlay', 'soft-light', 'lighten'].map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </label>
            <div className="insp-grid2">
              <Num label="Seed" value={clip.graphic.seed} min={0} max={99999} onChange={(v) => patchGraphic({ seed: Math.round(v) }, 'graphic-seed')} />
              <label className="insp-color-row">
                <span>Backdrop</span>
                <div>
                  <input type="color" className="insp-color" value={clip.graphic.background === 'transparent' ? '#080812' : clip.graphic.background} onChange={(e) => patchGraphic({ background: e.target.value }, 'graphic-bg')} />
                  <button className={`insp-mini ${clip.graphic.background === 'transparent' ? 'on' : ''}`} onClick={() => patchGraphic({ background: 'transparent' }, 'graphic-bg-none')}>None</button>
                </div>
              </label>
            </div>
          </Section>
        )}

        {clip.kind === 'poster' && clip.poster && (
          <Section
            title="Poster still"
            hint="A full-frame still rendered here, at any output size."
            action={
              <IconButton
                icon="rotate"
                label="New poster seed"
                onClick={() => patchPoster({ seed: Math.floor(Math.random() * 999) }, 'poster-seed')}
              />
            }
          >
            <label className="insp-field">
              <span>Title</span>
              <input
                className="insp-input"
                value={clip.poster.title}
                onChange={(e) => patchPoster({ title: e.target.value }, 'poster-title')}
              />
            </label>
            <label className="insp-field">
              <span>Subtitle</span>
              <input
                className="insp-input"
                value={clip.poster.subtitle}
                onChange={(e) => patchPoster({ subtitle: e.target.value }, 'poster-subtitle')}
              />
            </label>
            <label className="insp-field">
              <span>Style</span>
              <select
                className="insp-select"
                value={clip.poster.style}
                onChange={(e) => patchPoster({ style: e.target.value as NonNullable<Clip['poster']>['style'] }, 'poster-style')}
              >
                {POSTER_STYLES.map((style) => (
                  <option key={style.id} value={style.id}>{style.name}</option>
                ))}
              </select>
            </label>
            <div className="insp-color-pair">
              <label className="insp-color-row">
                <span>Colour A</span>
                <div>
                  <input type="color" className="insp-color" value={clip.poster.colors[0]} onChange={(e) => patchPoster({ colors: [e.target.value, clip.poster!.colors[1]] }, 'poster-colour')} />
                  <code className="mono">{clip.poster.colors[0]}</code>
                </div>
              </label>
              <label className="insp-color-row">
                <span>Colour B</span>
                <div>
                  <input type="color" className="insp-color" value={clip.poster.colors[1]} onChange={(e) => patchPoster({ colors: [clip.poster!.colors[0], e.target.value] }, 'poster-colour')} />
                  <code className="mono">{clip.poster.colors[1]}</code>
                </div>
              </label>
            </div>
            <Num label="Seed" value={clip.poster.seed} min={0} max={99999} onChange={(v) => patchPoster({ seed: Math.round(v) }, 'poster-seed')} />
          </Section>
        )}

        {clip.kind === 'svg' && clip.svg && (
          <Section title="SVG mark" hint="Vector artwork, animated as one clean layer.">
            <label className="insp-field">
              <span>Template</span>
              <select
                className="insp-select"
                value={clip.svg.template}
                onChange={(e) => patchSvg({ template: e.target.value }, 'svg-template')}
              >
                {SVG_TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
                <option value="custom">Custom SVG</option>
              </select>
            </label>
            {clip.svg.template === 'custom' && (
              <label className="insp-field">
                <span>Markup</span>
                <textarea
                  className="insp-input insp-textarea mono"
                  rows={6}
                  value={clip.svg.markup}
                  onChange={(e) => patchSvg({ markup: e.target.value }, 'svg-markup')}
                  spellCheck={false}
                />
              </label>
            )}
            <div className="insp-color-pair">
              <label className="insp-color-row">
                <span>Tint</span>
                <div>
                  <input type="color" className="insp-color" value={clip.svg.tint} onChange={(e) => patchSvg({ tint: e.target.value }, 'svg-tint')} />
                  <code className="mono">{clip.svg.tint}</code>
                </div>
              </label>
              <label className="insp-color-row">
                <span>Accent</span>
                <div>
                  <input type="color" className="insp-color" value={clip.svg.accent} onChange={(e) => patchSvg({ accent: e.target.value }, 'svg-accent')} />
                  <code className="mono">{clip.svg.accent}</code>
                </div>
              </label>
            </div>
            <label className="insp-field">
              <span>Animation</span>
              <select
                className="insp-select"
                value={clip.svg.animation}
                onChange={(e) => patchSvg({ animation: e.target.value as NonNullable<Clip['svg']>['animation'] }, 'svg-anim')}
              >
                {SVG_ANIMATIONS.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </label>
            <div className="insp-grid2">
              <Num label="Width" value={clip.svg.width} min={1} max={400} onChange={(v) => patchSvg({ width: v }, 'svg-width')} suffix="%" />
              <Num label="Height" value={clip.svg.height} min={1} max={400} onChange={(v) => patchSvg({ height: v }, 'svg-height')} suffix="%" />
              <Num label="X" value={clip.svg.x * 100} min={0} max={100} onChange={(v) => patchSvg({ x: v / 100 }, 'svg-x')} suffix="%" />
              <Num label="Y" value={clip.svg.y * 100} min={0} max={100} onChange={(v) => patchSvg({ y: v / 100 }, 'svg-y')} suffix="%" />
            </div>
            <Slider label="Speed" value={clip.svg.speed} min={0.1} max={4} step={0.05} onChange={(v) => patchSvg({ speed: v }, 'svg-speed')} format={(v) => `${v.toFixed(2)}×`} />
            <Slider label="Opacity" value={clip.svg.opacity} min={0} max={100} onChange={(v) => patchSvg({ opacity: v }, 'svg-opacity')} format={(v) => `${v}%`} />
            <Slider label="Rotation" value={clip.svg.rotation} min={-180} max={180} onChange={(v) => patchSvg({ rotation: v }, 'svg-rot')} format={(v) => `${v}°`} />
          </Section>
        )}

        {clip.kind === 'model' && clip.model && (
          <>
            <Section
              title="3D model"
              hint="Rendered on this device and baked into the export."
              action={
                <IconButton
                  icon="rotate"
                  label="Reset the model and camera"
                  onClick={() =>
                    patchModel(
                      {
                        positionX: 0,
                        positionY: 0,
                        rotationX: 0,
                        rotationY: 0,
                        rotationZ: 0,
                        scale: 100,
                        cameraStart: { ...DEFAULT_MODEL.cameraStart },
                        cameraEnd: { ...DEFAULT_MODEL.cameraEnd },
                      },
                      'model-reset',
                    )
                  }
                />
              }
            >
              <div className="insp3d-status">
                <span className={`insp3d-dot ${modelState?.status ?? 'idle'}`} />
                <b title={asset?.name}>{asset?.name ?? 'Model file'}</b>
                <em className="mono">
                  {modelState?.status === 'ready'
                    ? `${(info?.triangles ?? 0).toLocaleString()} tris`
                    : modelState?.status === 'error'
                      ? 'Unreadable'
                      : modelState?.status === 'loading'
                        ? 'Reading…'
                        : 'Not loaded'}
                </em>
              </div>
              {modelState?.status === 'error' && (
                <>
                  <p className="insp-note">{modelState.error}</p>
                  <Button
                    variant="outline"
                    block
                    icon="rotate"
                    onClick={() => {
                      if (!asset) return
                      registerModelSource({ id: asset.id, name: asset.name, file: asset.file })
                      void primeModel({ id: asset.id, name: asset.name, file: asset.file })
                    }}
                  >
                    Try again
                  </Button>
                </>
              )}
              <p className="insp-note">
                Drag on the monitor to orbit, scroll to zoom. Files stay in this browser:
                GLB, glTF or OBJ.
              </p>
            </Section>

            <Section title="Model motion" hint="How the mesh sits and moves in the frame.">
              <Slider label="Scale" value={clip.model.scale} min={10} max={400} onChange={(v) => patchModel({ scale: v }, 'model-scale')} format={(v) => `${v}%`} />
              <div className="insp-grid2">
                <Num label="Pos X" value={clip.model.positionX} min={-100} max={100} onChange={(v) => patchModel({ positionX: v }, 'model-x')} suffix="%" />
                <Num label="Pos Y" value={clip.model.positionY} min={-100} max={100} onChange={(v) => patchModel({ positionY: v }, 'model-y')} suffix="%" />
              </div>
              <div className="insp-grid3">
                <Num label="Rot X" value={clip.model.rotationX} min={-180} max={180} onChange={(v) => patchModel({ rotationX: v }, 'model-rx')} suffix="°" />
                <Num label="Rot Y" value={clip.model.rotationY} min={-180} max={180} onChange={(v) => patchModel({ rotationY: v }, 'model-ry')} suffix="°" />
                <Num label="Rot Z" value={clip.model.rotationZ} min={-180} max={180} onChange={(v) => patchModel({ rotationZ: v }, 'model-rz')} suffix="°" />
              </div>
              <div className="insp-toggles">
                <Toggle label="Turntable" checked={clip.model.turntable} onChange={(v) => patchModel({ turntable: v }, 'turntable')} />
              </div>
              {clip.model.turntable && (
                <Slider label="Turn speed" value={clip.model.turntableSpeed} min={1} max={90} onChange={(v) => patchModel({ turntableSpeed: v }, 'turntable-speed')} format={(v) => `${v}°/s`} />
              )}
            </Section>

            {(info?.animations.length ?? 0) > 0 && (
              <Section title="Animation in file" hint="Pick a clip that is built into the model.">
                <label className="insp-field">
                  <span>Clip</span>
                  <select
                    className="insp-select"
                    value={clip.model.animation}
                    onChange={(e) => patchModel({ animation: parseInt(e.target.value, 10) }, 'model-anim')}
                  >
                    <option value={-1}>None — keep it still</option>
                    {(info?.animations ?? []).map((animation, index) => (
                      <option key={index} value={index}>
                        {animation.name} · {animation.duration.toFixed(1)}s
                      </option>
                    ))}
                  </select>
                </label>
                {clip.model.animation >= 0 && (
                  <>
                    <Slider label="Playback speed" value={clip.model.animationSpeed} min={0.1} max={4} step={0.05} onChange={(v) => patchModel({ animationSpeed: v }, 'model-anim-speed')} format={(v) => `${v.toFixed(2)}×`} />
                    <Slider label="Start offset" value={clip.model.animationOffset} min={0} max={Math.max(1, Math.round(info?.animations[clip.model.animation]?.duration ?? 1))} step={0.05} onChange={(v) => patchModel({ animationOffset: v }, 'model-anim-offset')} format={(v) => `${v.toFixed(2)}s`} />
                  </>
                )}
              </Section>
            )}

            <Section title="Camera" hint="Start pose, end pose and the curve between them.">
              <div className="insp-toggles">
                <Toggle label="Camera move" checked={clip.model.cameraMove} onChange={(v) => patchModel({ cameraMove: v }, 'camera-move')} />
              </div>
              <div className="insp-seg-label">Editing pose</div>
              <Segmented
                full
                value={poseFocus}
                onChange={(v) => {
                  setPoseFocus(v)
                  setCameraFocus(v)
                }}
                options={[
                  { value: 'start', label: 'Start' },
                  { value: 'end', label: 'End' },
                ]}
              />
              {pose && (
                <>
                  <Slider label="Orbit" value={pose.azimuth} min={-180} max={180} onChange={(v) => patchPose({ azimuth: v }, 'camera-az')} format={(v) => `${Math.round(v)}°`} />
                  <Slider label="Height" value={pose.elevation} min={-85} max={85} onChange={(v) => patchPose({ elevation: v }, 'camera-el')} format={(v) => `${Math.round(v)}°`} />
                  <Slider label="Zoom" value={pose.distance} min={0.3} max={3} step={0.01} onChange={(v) => patchPose({ distance: v }, 'camera-dist')} format={(v) => `${Math.round(100 / v)}%`} />
                  {poseFocus === 'end' && clip.model.cameraMove && (
                    <label className="insp-field">
                      <span>Easing</span>
                      <select
                        className="insp-select"
                        value={clip.model.easing}
                        onChange={(e) => patchModel({ easing: e.target.value as ModelProps['easing'] }, 'camera-ease')}
                      >
                        {MODEL_EASINGS.map((curve) => (
                          <option key={curve.id} value={curve.id}>{curve.name}</option>
                        ))}
                      </select>
                    </label>
                  )}
                </>
              )}
              <p className="insp-note">
                {clip.model.cameraMove
                  ? 'The camera slides from the start pose to the end pose across this layer.'
                  : 'Turn on Camera move to animate from the start pose to a second pose.'}
              </p>
            </Section>

            <Section title="Light" hint="Three looks, one strength slider.">
              <label className="insp-field">
                <span>Preset</span>
                <select
                  className="insp-select"
                  value={clip.model.light}
                  onChange={(e) => patchModel({ light: e.target.value as ModelLight }, 'light')}
                >
                  {LIGHT_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>{preset.name} · {preset.hint}</option>
                  ))}
                </select>
              </label>
              <Slider label="Strength" value={clip.model.lightStrength} min={0} max={200} onChange={(v) => patchModel({ lightStrength: v }, 'light-strength')} format={(v) => `${v}%`} />
            </Section>

            <Section title="Background" hint="Transparent composites over the video below.">
              <div className="insp3d-bgs">
                {MODEL_BACKGROUNDS.map((bg) => (
                  <button
                    key={bg.id}
                    className={`insp3d-bg ${clip.model?.background === bg.id ? 'on' : ''}`}
                    onClick={() => patchModel({ background: bg.id }, 'model-bg')}
                    title={bg.name}
                  >
                    <span
                      className={bg.to ? 'gradient' : ''}
                      style={{ background: bg.to ? `linear-gradient(${bg.from}, ${bg.to})` : bg.from || undefined }}
                    />
                    <b>{bg.name}</b>
                  </button>
                ))}
              </div>
              {clip.model.background === 'custom' && (
                <div className="insp-color-row">
                  <span>Colour</span>
                  <div>
                    <input type="color" className="insp-color" value={clip.model.bgColor} onChange={(e) => patchModel({ bgColor: e.target.value }, 'model-bg-color')} />
                    <code className="mono">{clip.model.bgColor}</code>
                  </div>
                </div>
              )}
            </Section>

            <Section title="Quality" hint="Lower settings use less GPU. Resolution drops first.">
              <Segmented
                full
                value={clip.model.quality}
                onChange={(v) => patchModel({ quality: v as ModelQuality }, 'model-quality')}
                options={[
                  { value: 'low', label: 'Low' },
                  { value: 'medium', label: 'Medium' },
                  { value: 'high', label: 'High' },
                ]}
              />
              <p className="insp-note">
                Low draws the layer at half resolution. The renderer also stops when this layer is
                outside the playhead or the monitor is off screen.
              </p>
            </Section>
          </>
        )}

        {clip.kind === 'arrow' && clip.arrow && (
          <Section title="Arrow" hint="A line and a head, drawn over the layers below.">
            <div className="insp-grid2">
              <Num label="Start X" value={clip.arrow.x1 * 100} min={0} max={100} onChange={(v) => patchArrow({ x1: v / 100 }, 'arrow-x1')} suffix="%" />
              <Num label="Start Y" value={clip.arrow.y1 * 100} min={0} max={100} onChange={(v) => patchArrow({ y1: v / 100 }, 'arrow-y1')} suffix="%" />
              <Num label="End X" value={clip.arrow.x2 * 100} min={0} max={100} onChange={(v) => patchArrow({ x2: v / 100 }, 'arrow-x2')} suffix="%" />
              <Num label="End Y" value={clip.arrow.y2 * 100} min={0} max={100} onChange={(v) => patchArrow({ y2: v / 100 }, 'arrow-y2')} suffix="%" />
            </div>
            <div className="insp-color-row">
              <span>Colour</span>
              <div>
                <input type="color" className="insp-color" value={clip.arrow.color} onChange={(e) => patchArrow({ color: e.target.value }, 'arrow-color')} />
                <code className="mono">{clip.arrow.color}</code>
              </div>
            </div>
            <Slider label="Thickness" value={clip.arrow.thickness} min={0.05} max={3} step={0.05} onChange={(v) => patchArrow({ thickness: v }, 'arrow-thickness')} format={(v) => `${v.toFixed(2)}%`} />
            <Slider label="Head size" value={clip.arrow.headSize} min={0.5} max={8} step={0.1} onChange={(v) => patchArrow({ headSize: v }, 'arrow-head')} format={(v) => `${v.toFixed(1)}%`} />
            <Slider label="Rotation" value={clip.arrow.rotation} min={-180} max={180} onChange={(v) => patchArrow({ rotation: v }, 'arrow-rotation')} format={(v) => `${v}°`} />
            <Slider label="Opacity" value={clip.arrow.opacity} min={0} max={100} onChange={(v) => patchArrow({ opacity: v }, 'arrow-opacity')} format={(v) => `${v}%`} />
            <p className="insp-note">
              Start and end are frame positions in percent. Rotation swings the arrow around its
              start point.
            </p>
          </Section>
        )}

        {!audioTrack && (
        <Section title="Transition in" hint="Blends from the previous clip on this track.">
          <label className="insp-field">
            <span>Style</span>
            <select
              className="insp-select"
              value={clip.transition.type}
              onChange={(e) =>
                updateClip(clip.id, (c) => {
                  c.transition.type = e.target.value as TransitionKind
                }, 'transition')
              }
            >
              {TRANSITIONS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          {clip.transition.type !== 'none' && (
            <Slider
              label="Duration"
              value={clip.transition.duration}
              min={0.15}
              max={3}
              step={0.05}
              onChange={(v) => updateClip(clip.id, (c) => { c.transition.duration = v }, 'transition-dur')}
              format={(v) => `${v.toFixed(2)}s`}
            />
          )}
          <p className="insp-note">
            Drop two clips side by side and the transition bridges the cut. Longer clips give it room.
          </p>
        </Section>
        )}
      </div>
    </aside>
  )
}
