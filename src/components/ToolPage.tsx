import { createContext, useContext, type ReactNode } from 'react'
import { SiteNav } from './SiteNav'
import { Icon, IconButton } from '../ui/kit'
import { TOOLS, getTool, type ToolMeta } from '../tools/catalog'

/** True when a tool is rendered inside the editor's tool dock. */
export const ToolEmbedContext = createContext(false)

export function ToolPage({
  tool,
  children,
  badges,
}: {
  tool: ToolMeta
  children: ReactNode
  badges?: { label: string; icon?: Parameters<typeof Icon>[0]['name'] }[]
}) {
  const embedded = useContext(ToolEmbedContext)
  const related = TOOLS.filter((t) => t.id !== tool.id && t.category === tool.category).slice(0, 4)

  if (embedded) {
    return (
      <div className="tl tl-embed">
        <div className="tl-wrap tl-wrap-embed">{children}</div>
      </div>
    )
  }

  return (
    <>
      <SiteNav />
      <div className="tl">
        <div className="tl-wrap">
          <div className="tl-crumbs">
            <a href="#/">
              <Icon name="home" size={12} /> Home
            </a>
            <span className="sep">/</span>
            <a href="#/tools">Tools</a>
            <span className="sep">/</span>
            <a href={`#/tools?category=${tool.category}`}>{tool.category}</a>
            <span className="sep">/</span>
            <span className="here">{tool.name}</span>
          </div>

          <header className="tl-head">
            <div className="tl-head-main">
              <span className="tl-head-icon">
                <Icon name={tool.icon} size={24} />
              </span>
              <div>
                <span className="eyebrow">Local {tool.category.toLowerCase()} tool</span>
                <h1>{tool.name}</h1>
                <p>{tool.blurb}</p>
              </div>
            </div>
            <div className="tl-head-badges">
              {(badges ?? [
                { label: 'Runs on-device', icon: 'shield' },
                { label: 'No upload', icon: 'cloudOff' },
                { label: 'No watermark', icon: 'check' },
              ]).map((b) => (
                <span className="badge" key={b.label}>
                  {b.icon && <Icon name={b.icon} size={12} />} {b.label}
                </span>
              ))}
            </div>
          </header>

          {children}

          <section className="tl-related">
            <h3>Keep going · other {tool.category.toLowerCase()} tools</h3>
            <div className="tl-related-grid">
              {related.map((t) => (
                <a key={t.id} className="tl-related-card" href={`#/tools/${t.id}`}>
                  <Icon name={t.icon} size={17} />
                  <span>
                    <b>{t.name}</b>
                    <em>{t.meta}</em>
                  </span>
                </a>
              ))}
              <a className="tl-related-card" href="#/editor">
                <Icon name="film" size={17} />
                <span>
                  <b>Open the editor</b>
                  <em>TIMELINE · EXPORT</em>
                </span>
              </a>
            </div>
          </section>
        </div>
      </div>
    </>
  )
}

export function ToolHeaderActions({ onReset }: { onReset?: () => void }) {
  return onReset ? <IconButton icon="rotate" label="Start over" onClick={onReset} /> : null
}

export function RelatedTools({ current }: { current: string }) {
  const tool = getTool(current)
  if (!tool) return null
  const related = TOOLS.filter((t) => t.id !== current && t.category === tool.category).slice(0, 5)
  return (
    <div className="tl-chips">
      {related.map((t) => (
        <a className="tl-chip" href={`#/tools/${t.id}`} key={t.id}>
          {t.name}
        </a>
      ))}
    </div>
  )
}
