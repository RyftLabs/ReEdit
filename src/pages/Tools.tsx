import { useMemo, useState } from 'react'
import { SiteFooter, SiteNav } from '../components/SiteNav'
import { TOOLS, TOOL_CATEGORIES, searchTools, type ToolCategory } from '../tools/catalog'
import { Icon } from '../ui/kit'

export default function ToolsIndex() {
  const [category, setCategory] = useState<'All' | ToolCategory>('All')
  const [query, setQuery] = useState('')
  const results = useMemo(() => searchTools(query, category), [query, category])

  return (
    <>
      <SiteNav />
      <div className="tl">
        <div className="tl-wrap">
          <section className="tidx-hero">
            <span className="eyebrow">
              <span className="pulse-dot" /> The ReEdit suite
            </span>
            <h1>
              Every tool you need.
              <br />
              <span className="serif" style={{ color: 'var(--acid)', fontStyle: 'italic' }}>
                None of the upload.
              </span>
            </h1>
            <p>
              {TOOLS.length} photo, video and GIF utilities that run in this tab. Open one directly
              below, or reach the same tools from inside the editor without leaving your timeline.
            </p>
          </section>

          <div className="tidx-body">
            <div className="hp-filterbar">
              <div className="hp-tabs" role="tablist">
                {TOOL_CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    role="tab"
                    aria-selected={category === c.id}
                    className={category === c.id ? 'active' : ''}
                    onClick={() => setCategory(c.id)}
                  >
                    {c.label}
                    <span>
                      {c.id === 'All' ? TOOLS.length : TOOLS.filter((t) => t.category === c.id).length}
                    </span>
                  </button>
                ))}
              </div>
              <label className="hp-search">
                <Icon name="search" size={15} />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search tools, formats, tasks…"
                  aria-label="Search tools"
                />
                {query && (
                  <button type="button" onClick={() => setQuery('')} aria-label="Clear search">
                    <Icon name="x" size={14} />
                  </button>
                )}
              </label>
            </div>

            <div className="hp-tools">
              {results.map((tool) => (
                <a key={tool.id} className="hp-tool" href={`#/tools/${tool.id}`}>
                  <div className="hp-tool-top">
                    <span
                      className="hp-tool-icon"
                      style={{
                        color:
                          tool.category === 'Photo'
                            ? 'var(--acid)'
                            : tool.category === 'Video'
                              ? 'var(--coral)'
                              : 'var(--violet)',
                      }}
                    >
                      <Icon name={tool.icon} size={20} />
                    </span>
                    <span className="hp-tool-cat">{tool.category}</span>
                  </div>
                  <h3>{tool.name}</h3>
                  <p>{tool.blurb}</p>
                  <div className="hp-tool-foot">
                    <span>{tool.meta}</span>
                    <span className="hp-tool-go">
                      <Icon name="arrowUpRight" size={14} />
                    </span>
                  </div>
                </a>
              ))}
            </div>
            {results.length === 0 && (
              <div className="hp-empty">
                <Icon name="search" size={22} />
                <p>Nothing matches “{query}” in {category}.</p>
                <button
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    setQuery('')
                    setCategory('All')
                  }}
                >
                  Reset filters
                </button>
              </div>
            )}

            <div className="tidx-embed">
              <div>
                <h3>All of these live inside the editor, too.</h3>
                <p>
                  Open the tools dock while you cut, use a quick fix on a clip, then drop the result
                  straight back onto your timeline. The editor and the suite share one local engine.
                </p>
              </div>
              <a className="btn btn-primary" href="#/editor">
                <Icon name="film" size={16} /> Open the editor
              </a>
            </div>
          </div>
        </div>
      </div>
      <SiteFooter />
    </>
  )
}
