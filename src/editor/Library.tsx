import { useMemo, useRef, useState } from 'react'
import { Button, Icon, IconButton, Slider, type IconName } from '../ui/kit'
import { NEUTRAL_ADJUST, TRANSITIONS, buildFilter, LOOKS } from '../lib/looks'
import { previousClip, type ShapeProps } from './model'
import { formatBytes, formatShort } from '../lib/utils'
import { TOOLS, TOOL_CATEGORIES } from '../tools/catalog'
import { TEXT_PRESETS } from './textPresets'
import {
  addArrowClip,
  addShapeClip,
  addTextClip,
  appendAsset,
  commit,
  importFiles,
  removeAsset,
  updateClip,
  useEditorState,
} from './store'
import { useToolOverlay } from './EditorTools'
import { usePanelClose } from './panelClose'

type Tab = 'media' | 'effects' | 'transitions' | 'text' | 'shapes' | 'audio' | 'tools'

const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'media', label: 'Media', icon: 'image' },
  { id: 'effects', label: 'Looks', icon: 'sparkle' },
  { id: 'transitions', label: 'Cuts', icon: 'transition' },
  { id: 'text', label: 'Text', icon: 'type' },
  { id: 'shapes', label: 'Shapes', icon: 'star' },
  { id: 'audio', label: 'Audio', icon: 'music' },
  { id: 'tools', label: 'Tools', icon: 'tools' },
]

const TAB_COPY: Record<Tab, { eyebrow: string; title: string }> = {
  media: { eyebrow: 'Project media', title: 'Your footage' },
  effects: { eyebrow: 'Cinematic looks', title: 'Grade a clip' },
  transitions: { eyebrow: 'Between cuts', title: 'Transitions' },
  text: { eyebrow: 'Titles & captions', title: 'Type presets' },
  shapes: { eyebrow: 'Graphics', title: 'Shapes' },
  audio: { eyebrow: 'Sound', title: 'Audio beds' },
  tools: { eyebrow: 'The suite', title: `${TOOLS.length} small tools` },
}

const SWATCH = `${import.meta.env.BASE_URL}hero-still.jpg`
const SHAPE_COLORS = ['#c8ff4d', '#ff7a59', '#a78bfa', '#f4f1ea', '#6fe3ff', '#ffffff']

export default function Library() {
  const state = useEditorState()
  const { project, assets } = state
  const openTools = useToolOverlay()
  const closePanel = usePanelClose()
  const [tab, setTab] = useState<Tab>('media')
  const [target, setTarget] = useState('video')
  const [shapeColor, setShapeColor] = useState(SHAPE_COLORS[0])
  const fileRef = useRef<HTMLInputElement>(null)
  const audioRef = useRef<HTMLInputElement>(null)

  const videoTracks = project.tracks.filter((t) => t.kind === 'video')
  const targetTrack =
    videoTracks.find((t) => t.id === target)?.id ??
    videoTracks.find((t) => t.id === state.selectedTrackId)?.id ??
    videoTracks[0]?.id ??
    'video'

  const clips = project.clips
  const selected = clips.find((c) => c.id === state.selectedId) ?? null
  const selectedMedia = selected?.kind === 'media' ? selected : null
  const usedAssets = useMemo(() => new Set(clips.map((c) => c.assetId).filter(Boolean) as string[]), [clips])
  const assetList = Object.values(assets)
  const audioAssets = assetList.filter((a) => a.kind === 'audio')
  const visualAssets = assetList.filter((a) => a.kind !== 'audio')

  const importMedia = async (files: File[]) => {
    if (files.length) await importFiles(files, { at: state.playhead, trackId: targetTrack })
  }

  const applyLook = (lookId: string) => {
    if (!selectedMedia) return
    updateClip(selectedMedia.id, { look: lookId }, 'look')
  }

  const applyTransition = (id: (typeof TRANSITIONS)[number]['id']) => {
    if (!selected) return
    updateClip(selected.id, (c) => {
      c.transition.type = id
    }, 'transition')
  }

  const applyLookToAll = () => {
    if (!selectedMedia) return
    commit((p) => {
      for (const clip of p.clips) {
        if (clip.kind === 'media') clip.look = selectedMedia.look
      }
    }, 'look-all')
  }

  const title = TAB_COPY[tab]

  return (
    <aside className="lib">
      <nav className="lib-rail" aria-label="Editor panels">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`lib-tab ${tab === t.id ? 'on' : ''}`}
            onClick={() => setTab(t.id)}
            title={t.label}
            aria-pressed={tab === t.id}
          >
            <Icon name={t.icon} size={17} />
            <span>{t.label}</span>
            {t.id === 'tools' && <i className="lib-tab-dot" />}
          </button>
        ))}
      </nav>

      <div className="lib-main">
        <header className="lib-head">
          <div>
            <span className="eyebrow">{title.eyebrow}</span>
            <h2>{title.title}</h2>
          </div>
          {tab === 'media' && <IconButton icon="plus" label="Import media" onClick={() => fileRef.current?.click()} />}
          {tab === 'audio' && <IconButton icon="plus" label="Import audio" onClick={() => audioRef.current?.click()} />}
          {tab === 'tools' && (
            <button className="lib-dock-btn" onClick={() => openTools.openTools()}>
              Dock <Icon name="arrowUpRight" size={12} />
            </button>
          )}
          <button className="panel-close" onClick={closePanel} aria-label="Close media panel">
            <Icon name="x" size={16} />
          </button>
        </header>

        <div className="lib-scroll">
          {tab === 'media' && (
            <>
              <div className="lib-actions">
                <Button variant="primary" size="sm" block icon="upload" onClick={() => fileRef.current?.click()}>
                  Import media
                </Button>
                {videoTracks.length > 0 && (
                  <label className="lib-target">
                    <span>Drop onto</span>
                    <select value={targetTrack} onChange={(e) => setTarget(e.target.value)}>
                      {videoTracks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {visualAssets.length === 0 && audioAssets.length === 0 ? (
                <div className="lib-empty">
                  <span className="lib-empty-mark">
                    <Icon name="upload" size={20} />
                  </span>
                  <b>No media yet</b>
                  <p>Videos, photos, audio or a 3D model. Drop them anywhere on the stage or timeline.</p>
                  <em>MP4 · WebM · PNG · JPG · MP3 · WAV · GLB · GLTF · OBJ</em>
                </div>
              ) : (
                <div className="lib-assets">
                  {assetList.map((asset) => {
                    const thumb =
                      asset.kind === 'video' ? asset.thumbs[0] : asset.kind === 'image' ? asset.url : undefined
                    return (
                      <div className={`asset ${usedAssets.has(asset.id) ? 'is-used' : ''}`} key={asset.id}>
                        <button
                          className="asset-thumb"
                          onClick={() => appendAsset(asset.id, asset.kind === 'audio' ? 'audio' : targetTrack, state.playhead)}
                          title="Add at the playhead"
                        >
                          {thumb ? (
                            <img src={thumb} alt="" />
                          ) : (
                            <Icon
                              name={
                                asset.kind === 'audio' ? 'wave' : asset.kind === 'model' ? 'cube' : 'film'
                              }
                              size={18}
                            />
                          )}
                          <span className="asset-dur mono">
                            {asset.kind === 'image'
                              ? 'STILL'
                              : asset.kind === 'model'
                                ? '3D'
                                : formatShort(asset.duration)}
                          </span>
                          <span className="asset-add">
                            <Icon name="plus" size={13} />
                          </span>
                        </button>
                        <div className="asset-meta">
                          <b title={asset.name}>{asset.name}</b>
                          <span>
                            {asset.kind} · {formatBytes(asset.file.size)}
                          </span>
                        </div>
                        <div className="asset-actions">
                          <IconButton
                            icon="plus"
                            label="Add to timeline"
                            onClick={() => appendAsset(asset.id, asset.kind === 'audio' ? 'audio' : targetTrack, state.playhead)}
                          />
                          <IconButton
                            icon="trash"
                            label={usedAssets.has(asset.id) ? 'Used in the timeline' : 'Remove from project'}
                            disabled={usedAssets.has(asset.id)}
                            onClick={() => removeAsset(asset.id)}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
              <p className="lib-tip">
                <Icon name="info" size={12} /> Clips land on <b>{videoTracks.find((t) => t.id === targetTrack)?.name ?? 'Video 1'}</b> at
                the playhead. Drag clip edges to trim.
              </p>
            </>
          )}

          {tab === 'effects' && (
            <>
              <p className="lib-lede">
                {selectedMedia
                  ? 'Pick a grade for the selected clip. Every look is a live canvas filter.'
                  : 'Select a video or photo clip on the timeline to grade it.'}
              </p>
              <div className="fx-grid">
                {LOOKS.map((look) => (
                  <button
                    key={look.id}
                    className={`fx-card ${selectedMedia?.look === look.id ? 'on' : ''}`}
                    onClick={() => applyLook(look.id)}
                    disabled={!selectedMedia}
                    title={look.name}
                  >
                    <span className="fx-swatch">
                      <span style={{ backgroundImage: `url(${SWATCH})`, filter: buildFilter(look.id, 1, NEUTRAL_ADJUST) }} />
                    </span>
                    <b>{look.name}</b>
                    <em>{look.group}</em>
                  </button>
                ))}
              </div>
              {selectedMedia && (
                <div className="lib-panel">
                  <Slider
                    label="Look strength"
                    value={selectedMedia.lookIntensity}
                    min={0}
                    max={100}
                    onChange={(v) => updateClip(selectedMedia.id, { lookIntensity: v }, 'look-strength')}
                    format={(v) => `${v}%`}
                  />
                  <button className="lib-wide-btn" onClick={applyLookToAll}>
                    <Icon name="layers" size={13} /> Apply this look to every clip
                  </button>
                </div>
              )}
            </>
          )}

          {tab === 'transitions' && (
            <>
              <p className="lib-lede">
                {selected
                  ? 'Applied at the start of the selected clip, blending from the clip before it.'
                  : 'Select a clip, then choose how it enters.'}
              </p>
              <div className="tr-grid">
                {TRANSITIONS.map((t) => (
                  <button
                    key={t.id}
                    className={`tr-card ${selected?.transition.type === t.id ? 'on' : ''}`}
                    onClick={() => applyTransition(t.id)}
                    disabled={!selected}
                  >
                    <span className={`tr-glyph tr-${t.id}`}>
                      <i />
                      <i />
                    </span>
                    <b>{t.name}</b>
                    <em>{t.hint}</em>
                  </button>
                ))}
              </div>
              {selected && (
                <div className="lib-panel">
                  <Slider
                    label="Duration"
                    value={selected.transition.duration}
                    min={0.15}
                    max={3}
                    step={0.05}
                    onChange={(v) => updateClip(selected.id, (c) => { c.transition.duration = v }, 'transition-dur')}
                    format={(v) => `${v.toFixed(2)}s`}
                  />
                  {previousClip(project, selected) ? (
                    <p className="lib-tip ok">
                      <Icon name="check" size={12} /> A clip ends right before this one — the transition will play.
                    </p>
                  ) : (
                    <p className="lib-tip">
                      <Icon name="info" size={12} /> Place another clip directly before this one for the blend to show.
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {tab === 'text' && (
            <>
              <p className="lib-lede">Animated, fully editable titles. Added on the text track at the playhead.</p>
              <div className="txt-list">
                {TEXT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    className="txt-preset"
                    onClick={() => addTextClip(preset.props, preset.duration ?? 4)}
                  >
                    <span
                      className="txt-sample"
                      style={{
                        fontFamily:
                          preset.props.fontFamily === 'serif'
                            ? 'var(--serif)'
                            : preset.props.fontFamily === 'mono'
                              ? 'var(--mono)'
                              : 'var(--font)',
                        fontWeight: preset.props.fontWeight ?? 600,
                        letterSpacing: preset.props.letterSpacing ? `${Math.min(6, preset.props.letterSpacing / 2)}px` : undefined,
                        textTransform: preset.props.uppercase ? 'uppercase' : undefined,
                      }}
                    >
                      {preset.props.text?.split('\n')[0].slice(0, 18)}
                    </span>
                    <span className="txt-meta">
                      <b>{preset.name}</b>
                      <em>{preset.hint}</em>
                    </span>
                    <span className="txt-add">
                      <Icon name="plus" size={13} />
                    </span>
                  </button>
                ))}
              </div>
              <button className="lib-wide-btn" onClick={() => addTextClip({ text: 'New title' })}>
                <Icon name="type" size={13} /> Blank title
              </button>
            </>
          )}

          {tab === 'shapes' && (
            <>
              <p className="lib-lede">Drop a graphic on the overlay track. Style it in the inspector.</p>
              <div className="shape-grid">
                {(['rect', 'ellipse', 'line', 'triangle', 'star'] as ShapeProps['kind'][]).map((kind) => (
                  <button
                    key={kind}
                    className="shape-card"
                    onClick={() => addShapeClip({ kind, color: shapeColor })}
                  >
                    <span className={`shape-preview shape-${kind}`} style={{ color: shapeColor }} />
                    <b>{kind}</b>
                  </button>
                ))}
                <button
                  className="shape-card"
                  onClick={() => addArrowClip({ color: shapeColor })}
                >
                  <span className="shape-preview shape-arrow" style={{ color: shapeColor }}>
                    <Icon name="arrowLine" size={18} />
                  </span>
                  <b>arrow</b>
                </button>
              </div>
              <button className="lib-wide-btn" onClick={() => addArrowClip({ color: shapeColor })}>
                <Icon name="arrowLine" size={13} /> Point at something
              </button>
              <div className="lib-panel">
                <span className="lib-label">Fill colour</span>
                <div className="shape-colors">
                  {SHAPE_COLORS.map((c) => (
                    <button
                      key={c}
                      className={shapeColor === c ? 'on' : ''}
                      style={{ background: c }}
                      onClick={() => setShapeColor(c)}
                      aria-label={`Use ${c}`}
                    />
                  ))}
                  <input
                    type="color"
                    value={shapeColor}
                    onChange={(e) => setShapeColor(e.target.value)}
                    aria-label="Custom shape colour"
                  />
                </div>
                <p className="lib-tip">
                  <Icon name="info" size={12} /> Shapes and arrows mix with clips on any overlay track.
                  A 3D layer goes on a video track: import a GLB or OBJ from the Media tab.
                </p>
              </div>
            </>
          )}

          {tab === 'audio' && (
            <>
              <div className="lib-actions">
                <Button variant="primary" size="sm" block icon="upload" onClick={() => audioRef.current?.click()}>
                  Import audio
                </Button>
              </div>
              {audioAssets.length === 0 ? (
                <div className="lib-empty">
                  <span className="lib-empty-mark">
                    <Icon name="music" size={20} />
                  </span>
                  <b>No soundtrack</b>
                  <p>Add music, a voiceover or a sound effect. Audio is mixed into video exports.</p>
                </div>
              ) : (
                <div className="lib-audio-list">
                  {audioAssets.map((a) => (
                    <div className="audio-row" key={a.id}>
                      <span className="audio-wave">
                        {Array.from({ length: 14 }).map((_, i) => (
                          <i key={i} style={{ height: `${24 + Math.abs(Math.sin(i * 1.9)) * 68}%` }} />
                        ))}
                      </span>
                      <div>
                        <b>{a.name}</b>
                        <span className="mono">{formatShort(a.duration)}</span>
                      </div>
                      <IconButton
                        icon="plus"
                        label="Add at the playhead"
                        onClick={() => appendAsset(a.id, 'audio', state.playhead)}
                      />
                    </div>
                  ))}
                </div>
              )}
              <p className="lib-tip">
                <Icon name="info" size={12} /> Audio plays live and is recorded into exports by the browser.
              </p>
            </>
          )}

          {tab === 'tools' && (
            <>
              <p className="lib-lede">
                The complete suite, docked. Results download to your device — drop them back on the timeline.
              </p>
              <div className="lib-tools">
                {TOOL_CATEGORIES.filter((c) => c.id !== 'All').map((cat) => (
                  <div className="lib-tool-group" key={cat.id}>
                    <span className={`lib-tool-cat cat-${cat.id.toLowerCase()}`}>{cat.label}</span>
                    {TOOLS.filter((t) => t.category === cat.id).map((t) => (
                      <button key={t.id} className="lib-tool" onClick={() => openTools.openTools(t.id)}>
                        <span className="lib-tool-icon">
                          <Icon name={t.icon} size={14} />
                        </span>
                        <span className="lib-tool-name">{t.name}</span>
                        <Icon name="chevronRight" size={12} />
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        hidden
        multiple
        accept="video/*,image/*,audio/*,.glb,.gltf,.obj,model/gltf-binary,model/gltf+json"
        onChange={(e) => {
          void importMedia(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />
      <input
        ref={audioRef}
        type="file"
        hidden
        multiple
        accept="audio/*"
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length) await importFiles(files, { at: state.playhead })
        }}
      />
    </aside>
  )
}
