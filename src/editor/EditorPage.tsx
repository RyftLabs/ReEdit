import { useEffect, useRef, useState } from 'react'
import { ASPECTS } from '../lib/looks'
import { toggleLite, useLite } from '../lib/lite'
import { formatShort } from '../lib/utils'
import { Button, Icon, IconButton, Logo, toast } from '../ui/kit'
import { TOOLS } from '../tools/catalog'
import Library from './Library'
import Preview from './Preview'
import Inspector from './Inspector'
import Timeline from './Timeline'
import ExportPanel from './ExportPanel'
import DirectorPanel from './DirectorPanel'
import MotionLab from './MotionLab'
import ProjectFileDialog from './ProjectFileDialog'
import SettingsDialog from './settings/SettingsDialog'
import { EditorToolProvider, useToolOverlay } from './EditorTools'
import { startAgentBridge } from './companion/agentBridge'
import { startReccAgentBridge } from './companion/reccAgentBridge'
import { PanelCloseContext } from './panelClose'
import { MEDIA_ACCEPT, projectDuration } from './model'
import {
  addTextClip,
  canRedo,
  canUndo,
  commit,
  deleteClip,
  duplicateClip,
  getState,
  importFiles,
  moveClipLane,
  newProject,
  nudgeClip,
  redo,
  seek,
  setUI,
  splitAt,
  undo,
  useEditorState,
} from './store'

function TopBar({
  onExport,
  onDirector,
  onLab,
  onMenu,
  onSettings,
  onOpenProject,
  onSaveProject,
  menuOpen,
  showLeft,
  showRight,
  onToggleLeft,
  onToggleRight,
}: {
  onExport: () => void
  onDirector: () => void
  onLab: () => void
  onMenu: () => void
  onSettings: () => void
  onOpenProject: () => void
  onSaveProject: () => void
  menuOpen: boolean
  showLeft: boolean
  showRight: boolean
  onToggleLeft: () => void
  onToggleRight: () => void
}) {
  const state = useEditorState()
  const tools = useToolOverlay()
  const lite = useLite()
  const total = projectDuration(state.project)

  return (
    <header className="ed-top">
      <div className="ed-top-left">
        <a className="ed-brand" href="#/" title="ReEdit home">
          <Logo size={25} />
          <span>ReEdit</span>
        </a>
        <span className="ed-top-sep" />
        <input
          className="ed-project-name"
          value={state.project.name}
          onChange={(e) =>
            commit((p) => {
              p.name = e.target.value
            }, 'name')
          }
          aria-label="Project name"
        />
        <span className="ed-local">
          <span className="pulse-dot" /> Local session
        </span>
      </div>

      <div className="ed-top-center">
        <label className="ed-aspect">
          <span>Aspect</span>
          <select
            value={state.project.aspect}
            onChange={(e) =>
              commit((p) => {
                p.aspect = e.target.value as typeof p.aspect
              }, 'aspect')
            }
            aria-label="Project aspect ratio"
          >
            {ASPECTS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.id} · {a.name}
              </option>
            ))}
          </select>
        </label>
        <span className="ed-top-meta mono">{formatShort(total)}</span>
      </div>

      <div className="ed-top-right">
        <div className="ed-top-group history">
          <IconButton icon="undo" label="Undo (⌘Z)" onClick={undo} disabled={!canUndo()} />
          <IconButton icon="redo" label="Redo (⇧⌘Z)" onClick={redo} disabled={!canRedo()} />
        </div>
        <span className="ed-top-sep history" />
        <div className="ed-top-group panels">
          <IconButton
            icon="bolt"
            label={lite ? 'Lite mode is on — switch to full quality' : 'Enable Lite mode for slower devices'}
            active={lite}
            onClick={toggleLite}
          />
          <IconButton icon="grid" label="Toggle media panel" active={showLeft} onClick={onToggleLeft} />
          <IconButton icon="sliders" label="Toggle inspector" active={showRight} onClick={onToggleRight} />
          <IconButton icon="wand" label="Motion Lab — generate graphics, SVG, stills and titles" onClick={onLab} />
          <IconButton
            icon="upload"
            label="Import project (.ryf)"
            className="ed-file-quick"
            onClick={onOpenProject}
          />
          <IconButton
            icon="lock"
            label="Export project (.ryf)"
            className="ed-file-quick"
            onClick={onSaveProject}
          />
          <IconButton
            icon="settings"
            label="Settings — API keys, editor and privacy"
            className="ed-settings-quick"
            onClick={onSettings}
          />
          <IconButton icon="more" label="Project menu" active={menuOpen} onClick={onMenu} />
        </div>
        <button className="ed-director-btn" onClick={onDirector} title="Director — let an AI edit the cut">
          <Icon name="sparkle" size={14} />
          <span>Director</span>
        </button>
        <button className="ed-tools-btn" onClick={() => tools.openTools()}>
          <Icon name="tools" size={15} />
          <span>Tools</span>
          <b>{TOOLS.length}</b>
        </button>
        <Button variant="primary" size="sm" icon="download" onClick={onExport}>
          Export video
        </Button>
      </div>
    </header>
  )
}

function ProjectMenu({
  onClose,
  onDirector,
  onLab,
  onExport,
  onTools,
  onSettings,
  onNewProject,
  onOpenProject,
  onSaveProject,
  onImportMedia,
  showLeft,
  showRight,
  onToggleLeft,
  onToggleRight,
}: {
  onClose: () => void
  onDirector: () => void
  onLab: () => void
  onExport: () => void
  onTools: () => void
  onSettings: () => void
  onNewProject: () => void
  onOpenProject: () => void
  onSaveProject: () => void
  onImportMedia: () => void
  showLeft: boolean
  showRight: boolean
  onToggleLeft: () => void
  onToggleRight: () => void
}) {
  const state = useEditorState()
  const lite = useLite()
  const menuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (!target) return
      if (menuRef.current?.contains(target)) return
      // The trigger itself owns the open/close toggle.
      if (target.closest('[aria-label="Project menu"]')) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [onClose])
  return (
    <div ref={menuRef} className="ed-project-menu" role="dialog" aria-label="Project menu">
      <div className="ed-project-menu-head">
        <div>
          <span className="eyebrow">Project</span>
          <b>Everything the header can do, on any screen.</b>
        </div>
        <IconButton icon="x" label="Close project menu" onClick={onClose} />
      </div>
      <label className="ed-project-menu-field">
        <span>Name</span>
        <input
          value={state.project.name}
          onChange={(e) =>
            commit((p) => {
              p.name = e.target.value
            }, 'name')
          }
          aria-label="Project name"
        />
      </label>
      <div className="ed-project-menu-grid">
        <label className="ed-project-menu-field">
          <span>Aspect</span>
          <select
            value={state.project.aspect}
            onChange={(e) =>
              commit((p) => {
                p.aspect = e.target.value as typeof p.aspect
              }, 'aspect')
            }
          >
            {ASPECTS.map((a) => (
              <option key={a.id} value={a.id}>{a.id} · {a.name}</option>
            ))}
          </select>
        </label>
        <label className="ed-project-menu-field">
          <span>Frame rate</span>
          <select
            value={state.project.fps}
            onChange={(e) =>
              commit((p) => {
                p.fps = parseInt(e.target.value, 10)
              }, 'fps')
            }
          >
            {[24, 25, 30, 50, 60].map((f) => (
              <option key={f} value={f}>{f} fps</option>
            ))}
          </select>
        </label>
      </div>
      <div className="ed-project-menu-files" role="group" aria-label="Project file">
        <button className="primary" onClick={onNewProject}>
          <Icon name="plus" size={15} />
          <span><b>New project</b><em>Start with a clean timeline</em></span>
        </button>
        <button onClick={onOpenProject}>
          <Icon name="upload" size={15} />
          <span><b>Import project</b><em>.ryf archive · encrypted</em></span>
        </button>
        <button onClick={onSaveProject}>
          <Icon name="lock" size={15} />
          <span><b>Export project</b><em>.ryf · timeline + media</em></span>
        </button>
        <button onClick={onImportMedia}>
          <Icon name="film" size={15} />
          <span><b>Import media</b><em>Video, photos, audio or 3D model</em></span>
        </button>
      </div>
      <div className="ed-project-menu-actions">
        <button onClick={onDirector}><Icon name="sparkle" size={14} /> Director</button>
        <button onClick={onLab}><Icon name="wand" size={14} /> Motion Lab</button>
        <button onClick={onTools}><Icon name="tools" size={14} /> Tools</button>
        <button onClick={onSettings}><Icon name="settings" size={14} /> Settings</button>
        <button onClick={() => { location.hash = '#/companions' }}><Icon name="cpu" size={14} /> REC / RECC</button>
        <button onClick={onExport}><Icon name="download" size={14} /> Export video</button>
        <button onClick={onToggleLeft}><Icon name="grid" size={14} /> {showLeft ? 'Hide media' : 'Show media'}</button>
        <button onClick={onToggleRight}><Icon name="sliders" size={14} /> {showRight ? 'Hide inspector' : 'Show inspector'}</button>
      </div>
      <div className="ed-project-menu-row">
        <IconButton icon="undo" label="Undo" onClick={undo} disabled={!canUndo()} />
        <IconButton icon="redo" label="Redo" onClick={redo} disabled={!canRedo()} />
        <span className="ed-top-sep" />
        <button className={`ed-project-menu-lite ${lite ? 'on' : ''}`} onClick={toggleLite}>
          <Icon name="bolt" size={14} /> Lite {lite ? 'on' : 'off'}
        </button>
      </div>
    </div>
  )
}

function EditorShell() {
  const state = useEditorState()
  const [exportOpen, setExportOpen] = useState(false)
  const [directorOpen, setDirectorOpen] = useState(
    () => new URLSearchParams(location.hash.split('?')[1] ?? '').get('director') === '1',
  )
  const [labOpen, setLabOpen] = useState(
    () => new URLSearchParams(location.hash.split('?')[1] ?? '').get('lab') === '1',
  )
  const [menuOpen, setMenuOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const settingsReturnFocus = useRef<string | undefined>(undefined)
  const [projectFile, setProjectFile] = useState<
    { mode: 'export' } | { mode: 'import'; file: File } | null
  >(null)
  const archiveRef = useRef<HTMLInputElement>(null)
  const mediaRef = useRef<HTMLInputElement>(null)
  const [showLeft, setShowLeft] = useState(() => window.innerWidth > 1180)
  const [showRight, setShowRight] = useState(() => window.innerWidth > 1180)

  const closePanels = () => {
    setShowLeft(false)
    setShowRight(false)
  }
  const openDirector = () => {
    setMenuOpen(false)
    setLabOpen(false)
    setDirectorOpen(true)
  }
  const openLab = () => {
    setMenuOpen(false)
    setDirectorOpen(false)
    setLabOpen(true)
  }
  const openTools = () => {
    setMenuOpen(false)
    // The tools overlay is owned by the provider; a synthetic click keeps the
    // header, menu and touch paths identical.
    document.querySelector<HTMLButtonElement>('.ed-tools-btn')?.click()
  }
  const openSettings = () => {
    // The project menu unmounts before the dialog effect runs, so remember a
    // selector for the trigger that must get focus back after closing.
    settingsReturnFocus.current = menuOpen ? '[aria-label="Project menu"]' : undefined
    setMenuOpen(false)
    setSettingsOpen(true)
  }
  const startNewProject = () => {
    setMenuOpen(false)
    const current = getState()
    const hasWork = current.project.clips.length > 0 || Object.keys(current.assets).length > 0
    if (
      hasWork &&
      !window.confirm(
        'Start a new project? The current timeline and imported media will be cleared. Save a .ryf first if you need it.',
      )
    ) {
      return
    }
    newProject()
    toast('New project ready — bring in some footage.')
  }
  const openProjectPicker = () => {
    setMenuOpen(false)
    archiveRef.current?.click()
  }
  const saveProjectFile = () => {
    setMenuOpen(false)
    setProjectFile({ mode: 'export' })
  }
  const importMedia = () => {
    setMenuOpen(false)
    mediaRef.current?.click()
  }
  const toggleLeft = () => {
    const next = !showLeft
    setShowLeft(next)
    if (next && window.innerWidth <= 1000) setShowRight(false)
  }
  const toggleRight = () => {
    const next = !showRight
    setShowRight(next)
    if (next && window.innerWidth <= 1000) setShowLeft(false)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return
      if (document.querySelector('.ed-overlay, .ed-export-backdrop, .dir-backdrop')) return
      const st = getState()
      const mod = e.metaKey || e.ctrlKey
      const total = projectDuration(st.project)
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
        return
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        redo()
        return
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        if (st.selectedId) duplicateClip(st.selectedId)
        return
      }
      if (e.altKey && st.selectedId && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault()
        if (e.key === 'ArrowLeft') nudgeClip(st.selectedId, -(e.shiftKey ? 1 : 0.1))
        else if (e.key === 'ArrowRight') nudgeClip(st.selectedId, e.shiftKey ? 1 : 0.1)
        else if (e.key === 'ArrowUp') moveClipLane(st.selectedId, -1)
        else moveClipLane(st.selectedId, 1)
        return
      }
      if (e.code === 'Space') {
        e.preventDefault()
        if (st.playing) setUI({ playing: false, playhead: st.playhead })
        else if (total > 0) setUI({ playing: true, playhead: st.playhead >= total - 0.01 ? 0 : st.playhead })
        return
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (st.selectedId) {
          e.preventDefault()
          deleteClip(st.selectedId)
        }
        return
      }
      if (e.key.toLowerCase() === 's') {
        e.preventDefault()
        const canSplit = st.project.clips.some(
          (c) => st.playhead > c.start + 0.05 && st.playhead < c.start + c.duration - 0.05,
        )
        if (canSplit) splitAt(st.playhead, st.selectedId ?? undefined)
        return
      }
      if (e.key.toLowerCase() === 't') {
        e.preventDefault()
        addTextClip({ text: 'Your title here' })
        return
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        seek(st.playhead - (e.shiftKey ? 1 : 1 / st.project.fps))
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault()
        seek(st.playhead + (e.shiftKey ? 1 : 1 / st.project.fps))
      }
      if (e.key === 'Home') {
        e.preventDefault()
        seek(0)
      }
      if (e.key === 'End') {
        e.preventDefault()
        seek(total)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Local agents (Freebuff Desktop through companion/mcp.py) reach this tab
  // through REC. The bridge is idle until REC is running and paired.
  useEffect(() => startAgentBridge(), [])
  // The same agent channel through RECC, for a browser with no Python install.
  useEffect(() => startReccAgentBridge(), [])

  useEffect(() => {
    if (exportOpen) {
      const prev = document.body.style.overflow
      document.body.style.overflow = 'hidden'
      return () => {
        document.body.style.overflow = prev
      }
    }
  }, [exportOpen])

  useEffect(() => {
    document.title = `${state.project.name || 'Untitled cut'} · ReEdit`
    return () => {
      document.title = 'ReEdit — the browser video editor'
    }
  }, [state.project.name])

  return (
    <div className="ed-app">
      <TopBar
        onExport={() => setExportOpen(true)}
        onDirector={openDirector}
        onLab={openLab}
        onMenu={() => setMenuOpen((v) => !v)}
        onSettings={openSettings}
        onOpenProject={openProjectPicker}
        onSaveProject={saveProjectFile}
        menuOpen={menuOpen}
        showLeft={showLeft}
        showRight={showRight}
        onToggleLeft={toggleLeft}
        onToggleRight={toggleRight}
      />
      {menuOpen && (
        <ProjectMenu
          onClose={() => setMenuOpen(false)}
          onDirector={openDirector}
          onLab={openLab}
          onExport={() => { setMenuOpen(false); setExportOpen(true) }}
          onTools={openTools}
          onSettings={openSettings}
          onNewProject={startNewProject}
          onOpenProject={openProjectPicker}
          onSaveProject={saveProjectFile}
          onImportMedia={importMedia}
          showLeft={showLeft}
          showRight={showRight}
          onToggleLeft={() => { toggleLeft(); setMenuOpen(false) }}
          onToggleRight={() => { toggleRight(); setMenuOpen(false) }}
        />
      )}
      <div className="ed-body-shell">
        <div className={`ed-body ${showLeft ? '' : 'no-left'} ${showRight ? '' : 'no-right'}`}>
          <PanelCloseContext.Provider value={closePanels}>
            {(showLeft || showRight) && (
              <button className="ed-panel-scrim" onClick={closePanels} aria-label="Close editor panel" />
            )}
            {showLeft && <Library />}
            <Preview />
            {showRight && <Inspector />}
          </PanelCloseContext.Provider>
        </div>
        <Timeline />
      </div>
      {exportOpen && <ExportPanel onClose={() => setExportOpen(false)} />}
      {settingsOpen && (
        <SettingsDialog
          onClose={() => setSettingsOpen(false)}
          returnFocusSelector={settingsReturnFocus.current}
        />
      )}
      {directorOpen && (
        <DirectorPanel
          onClose={() => setDirectorOpen(false)}
          onOpenLab={() => setLabOpen(true)}
          onOpenSettings={openSettings}
        />
      )}
      {labOpen && (
        <MotionLab
          onClose={() => setLabOpen(false)}
          onOpenDirector={() => setDirectorOpen(true)}
          onOpenSettings={openSettings}
        />
      )}
      <input
        ref={archiveRef}
        type="file"
        hidden
        aria-label="Open a ReEdit project archive"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) setProjectFile({ mode: 'import', file })
        }}
      />
      <input
        ref={mediaRef}
        type="file"
        hidden
        multiple
        accept={MEDIA_ACCEPT}
        aria-label="Import media into the project"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length) void importFiles(files, { at: getState().playhead })
        }}
      />
      {projectFile && (
        <ProjectFileDialog
          mode={projectFile.mode}
          file={projectFile.mode === 'import' ? projectFile.file : undefined}
          onClose={() => setProjectFile(null)}
        />
      )}
    </div>
  )
}

export default function EditorPage() {
  return (
    <EditorToolProvider>
      <EditorShell />
    </EditorToolProvider>
  )
}
