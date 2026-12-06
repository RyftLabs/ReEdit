import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon, IconButton } from '../ui/kit'
import { TOOLS, TOOL_CATEGORIES, getTool, searchTools, type ToolCategory } from '../tools/catalog'
import { TOOL_COMPONENTS } from '../tools/registry'
import { ToolEmbedContext } from '../components/ToolPage'

type ToolOverlayApi = { openTools: (toolId?: string) => void }
const ToolOverlayContext = createContext<ToolOverlayApi>({ openTools: () => undefined })
export const useToolOverlay = () => useContext(ToolOverlayContext)

const CATEGORY_TINT: Record<string, string> = {
  Photo: 'var(--acid)',
  Video: 'var(--coral)',
  GIF: 'var(--violet)',
}

function Directory({ onPick }: { onPick: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<'All' | ToolCategory>('All')
  const results = useMemo(() => searchTools(query, category), [query, category])

  return (
    <div className="ed-dock">
      <header className="ed-dock-head">
        <div>
          <span className="eyebrow">The suite · {TOOLS.length} tools</span>
          <h2>Every ReEdit tool, without leaving the cut.</h2>
          <p>
            Resize, crop, compress, remove backgrounds, convert formats. Each runs on this device in
            its own panel — export a result and drop it back on the timeline.
          </p>
        </div>
        <div className="ed-dock-search">
          <Icon name="search" size={15} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${TOOLS.length} tools…`}
            aria-label="Search tools"
          />
        </div>
      </header>
      <div className="ed-dock-filters">
        {TOOL_CATEGORIES.map((c) => (
          <button
            key={c.id}
            className={category === c.id ? 'on' : ''}
            onClick={() => setCategory(c.id)}
          >
            {c.label}
          </button>
        ))}
        <span className="ed-dock-count">{results.length} shown</span>
      </div>
      <div className="ed-dock-groups">
        {TOOL_CATEGORIES.filter((c) => c.id !== 'All').map((cat) => {
          const list = results.filter((t) => t.category === cat.id)
          if (!list.length) return null
          return (
            <section key={cat.id} className="ed-dock-group">
              <header>
                <span className="ed-dock-dot" style={{ background: CATEGORY_TINT[cat.id] }} />
                <h3>{cat.label}</h3>
                <span>{list.length}</span>
              </header>
              <div className="ed-dock-grid">
                {list.map((t) => (
                  <button className="ed-dock-card" key={t.id} onClick={() => onPick(t.id)}>
                    <span className="ed-dock-icon">
                      <Icon name={t.icon} size={18} />
                    </span>
                    <span className="ed-dock-copy">
                      <b>{t.name}</b>
                      <em>{t.meta}</em>
                    </span>
                    <Icon name="arrowRight" size={14} />
                  </button>
                ))}
              </div>
            </section>
          )
        })}
        {results.length === 0 && (
          <div className="ed-dock-empty">
            <Icon name="search" size={22} />
            <p>Nothing matches “{query}”. Try “crop”, “GIF” or “background”.</p>
          </div>
        )}
      </div>
    </div>
  )
}

export function EditorToolProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [toolId, setToolId] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const api = useMemo<ToolOverlayApi>(
    () => ({
      openTools: (id?: string) => {
        setToolId(id ?? null)
        setOpen(true)
      },
    }),
    [],
  )
  const tool = toolId ? getTool(toolId) : null
  const Tool = toolId ? TOOL_COMPONENTS[toolId] : null
  const overlayRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const root = overlayRef.current
    if (!root) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const focusable = () =>
      Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null)
    const timer = window.setTimeout(() => focusable()[0]?.focus(), 30)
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
      window.clearTimeout(timer)
      document.removeEventListener('keydown', onTab)
      previous?.focus()
    }
  }, [open, toolId])

  return (
    <ToolOverlayContext.Provider value={api}>
      {children}
      {open &&
        createPortal(
          <div className="ed-overlay" role="dialog" aria-modal="true" aria-label="ReEdit tools" ref={overlayRef}>
            <div className="ed-overlay-top">
              <div className="ed-overlay-title">
                {tool && (
                  <button className="ed-overlay-back" onClick={() => setToolId(null)} aria-label="All tools">
                    <Icon name="chevronLeft" size={17} />
                  </button>
                )}
                <span className="ed-overlay-mark">
                  <Icon name={tool?.icon ?? 'tools'} size={16} />
                </span>
                <div>
                  <span className="eyebrow">{tool ? `${tool.category} tool` : 'Tool dock'}</span>
                  <b>{tool?.name ?? 'The whole ReEdit suite'}</b>
                </div>
              </div>
              <div className="ed-overlay-actions">
                {tool && (
                  <a className="ed-overlay-link" href={`#/tools/${tool.id}`} target="_blank" rel="noreferrer">
                    Full page <Icon name="arrowUpRight" size={12} />
                  </a>
                )}
                <span className="ed-overlay-local">
                  <span className="pulse-dot" /> On-device
                </span>
                <IconButton icon="x" label="Close tools" onClick={() => setOpen(false)} />
              </div>
            </div>
            <div className="ed-overlay-body">
              {Tool && tool ? (
                <ToolEmbedContext.Provider value={true}>
                  <Tool />
                </ToolEmbedContext.Provider>
              ) : (
                <Directory onPick={(id) => setToolId(id)} />
              )}
            </div>
            <footer className="ed-overlay-foot">
              <span>
                <Icon name="shield" size={12} /> Files never leave this tab.
              </span>
              <span>
                {tool ? 'Export the result, then drag it onto the timeline.' : `${TOOLS.length} local tools · one editor`}
              </span>
            </footer>
          </div>,
          document.body,
        )}
    </ToolOverlayContext.Provider>
  )
}
