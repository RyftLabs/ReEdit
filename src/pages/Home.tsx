import { useMemo, useState } from 'react'
import { EDITOR_FEATURES, FEATURED_TOOLS, PRIVACY_POINTS, TOOLS, TOOL_CATEGORIES, searchTools, type ToolCategory } from '../tools/catalog'
import { LOOKS, TRANSITIONS } from '../lib/looks'
import { Button, Icon, type IconName } from '../ui/kit'
import { navigate } from '../router'

const QUICK_LINKS = [
  { id: 'background-remover', label: 'Remove background' },
  { id: 'video-trim', label: 'Trim a video' },
  { id: 'image-resize', label: 'Resize an image' },
  { id: 'video-to-gif', label: 'Make a GIF' },
  { id: 'image-compress', label: 'Compress' },
]

const CATEGORY_TINT: Record<ToolCategory, string> = {
  Photo: 'var(--acid)',
  Video: 'var(--coral)',
  GIF: 'var(--violet)',
}

export default function Home() {
  const [category, setCategory] = useState<'All' | ToolCategory>('All')
  const [query, setQuery] = useState('')
  const results = useMemo(() => searchTools(query, category), [query, category])

  return (
    <div className="hp">
      <section className="hp-hero">
        <div className="hp-hero-glow" aria-hidden="true" />
        <div className="hp-hero-grid" aria-hidden="true" />
        <div className="hp-shell hp-hero-inner">
          <div className="hp-hero-copy">
            <div className="hp-badge">
              <span className="pulse-dot" />
              Studio-grade editing · zero uploads
            </div>
            <h1 className="hp-title">
              Cut like a <em className="serif">studio.</em>
              <br />
              <span className="hp-title-dim">In your browser.</span>
            </h1>
            <p className="hp-lede">
              ReEdit is a multi-track video editor with an AI Director, transitions, cinematic
              looks and animated titles — plus {TOOLS.length} photo, video and GIF tools. Every
              frame is processed on your device.
            </p>
            <div className="hp-actions">
              <Button variant="primary" size="lg" icon="play" onClick={() => navigate('/editor')}>
                Open the editor
              </Button>
              <a className="hp-text-link" href="#/#suite">
                Explore {TOOLS.length} tools
                <Icon name="arrowDown" size={15} />
              </a>
              <a className="hp-text-link" href="#/#director">
                Meet Director
                <Icon name="sparkle" size={15} />
              </a>
            </div>
            <div className="hp-quick">
              <span className="hp-quick-label">Jump straight in</span>
              <div className="hp-quick-links">
                {QUICK_LINKS.map((q) => (
                  <a key={q.id} href={`#/tools/${q.id}`} className="hp-quick-link">
                    {q.label}
                    <Icon name="arrowUpRight" size={12} />
                  </a>
                ))}
              </div>
            </div>
            <div className="hp-hero-stats">
              <div>
                <b>{TOOLS.length}</b>
                <span>local tools</span>
              </div>
              <div>
                <b>{TRANSITIONS.length}</b>
                <span>transitions</span>
              </div>
              <div>
                <b>{LOOKS.length}</b>
                <span>cinematic looks</span>
              </div>
              <div>
                <b>4K</b>
                <span>export</span>
              </div>
            </div>
          </div>

          <div className="hp-visual" aria-hidden="true">
            <div className="hp-float hp-float-a">
              <Icon name="shield" size={14} /> 0 bytes uploaded
            </div>
            <div className="hp-float hp-float-b">
              <Icon name="bolt" size={14} /> Rendered locally
            </div>
            <div className="hp-app">
              <div className="hp-app-bar">
                <div className="hp-app-dots">
                  <i />
                  <i />
                  <i />
                </div>
                <span className="hp-app-name">aurora-cut.reel</span>
                <span className="hp-app-saved">
                  <Icon name="check" size={11} /> saved
                </span>
                <div className="hp-app-export">Export</div>
              </div>
              <div className="hp-app-body">
                <div className="hp-app-rail">
                  {(['film', 'sparkle', 'type', 'transition', 'music'] as IconName[]).map((n, i) => (
                    <div key={n} className={`hp-rail-item ${i === 0 ? 'active' : ''}`}>
                      <Icon name={n} size={15} />
                    </div>
                  ))}
                </div>
                <div className="hp-app-main">
                  <div className="hp-app-canvas">
                    <div className="hp-scene" />
                    <div className="hp-scene-grade" />
                    <div className="hp-scene-title">
                      <span className="hp-scene-kicker">A short film</span>
                      <span className="hp-scene-headline serif">Aurora</span>
                      <span className="hp-scene-sub">cut in 94 seconds</span>
                    </div>
                    <div className="hp-app-timecode">00:00:12:04</div>
                    <div className="hp-app-play">
                      <Icon name="play" size={13} />
                    </div>
                  </div>
                  <div className="hp-timeline">
                    <div className="hp-ruler">
                      {['0:00', '0:04', '0:08', '0:12', '0:16'].map((t) => (
                        <span key={t}>{t}</span>
                      ))}
                    </div>
                    <div className="hp-track">
                      <span className="hp-track-label">V2</span>
                      <div className="hp-clips">
                        <div className="hp-clip hp-clip-text" style={{ left: '42%', width: '26%' }}>
                          title
                        </div>
                      </div>
                    </div>
                    <div className="hp-track">
                      <span className="hp-track-label">V1</span>
                      <div className="hp-clips">
                        <div className="hp-clip hp-clip-a" style={{ left: '0%', width: '30%' }} />
                        <div className="hp-clip hp-clip-b" style={{ left: '29%', width: '34%' }} />
                        <div className="hp-clip hp-clip-c" style={{ left: '62%', width: '38%' }} />
                        <div className="hp-playhead" style={{ left: '48%' }} />
                      </div>
                    </div>
                    <div className="hp-track">
                      <span className="hp-track-label">A1</span>
                      <div className="hp-clips">
                        <div className="hp-clip hp-clip-audio" style={{ left: '0%', width: '72%' }}>
                          <span className="hp-wave" />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="hp-app-inspect">
                  <span className="hp-inspect-label">Look</span>
                  <div className="hp-swatches">
                    <i style={{ background: '#0f5c63' }} />
                    <i style={{ background: '#e6a15c' }} />
                    <i style={{ background: '#6d6f8a' }} />
                    <i style={{ background: '#c8ff4d' }} />
                  </div>
                  <span className="hp-inspect-label">Transform</span>
                  <div className="hp-inspect-line">
                    <span>Scale</span>
                    <b>118%</b>
                  </div>
                  <div className="hp-inspect-line">
                    <span>Crop</span>
                    <b>16:9</b>
                  </div>
                  <div className="hp-inspect-bars">
                    <i style={{ height: '40%' }} />
                    <i style={{ height: '72%' }} />
                    <i style={{ height: '56%' }} />
                    <i style={{ height: '88%' }} />
                    <i style={{ height: '64%' }} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="hp-trust">
          <div className="hp-shell hp-trust-inner">
            <span>
              <Icon name="cloudOff" size={14} /> Nothing is uploaded
            </span>
            <span>
              <Icon name="shield" size={14} /> No account required
            </span>
            <span>
              <Icon name="bolt" size={14} /> Hardware-accelerated encoding
            </span>
            <span>
              <Icon name="film" size={14} /> 4K · 60 fps · MP4 & WebM
            </span>
            <span>
              <Icon name="gif" size={14} /> GIF at every step
            </span>
          </div>
        </div>
      </section>

      <section className="hp-section" id="suite">
        <div className="hp-shell">
          <div className="hp-section-head">
            <div>
              <span className="eyebrow">
                <span className="hp-index">01</span> The suite
              </span>
              <h2 className="hp-h2">
                {TOOLS.length} tools.
                <br />
                <span className="serif hp-em">One tab.</span>
              </h2>
            </div>
            <p className="hp-section-lede">
              The everyday fixes and the specialist ones — resizing, compressing, background
              removal, trimming, GIFs — all sharing the same local engine as the editor. Open any
              tool from the homepage, or from inside the editor without losing your cut.
            </p>
          </div>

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
                    style={{ color: CATEGORY_TINT[tool.category] }}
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
              <p>No tools match “{query}”. Try “video”, “resize” or “background”.</p>
              <button className="btn btn-outline btn-sm" onClick={() => { setQuery(''); setCategory('All') }}>
                Reset filters
              </button>
            </div>
          )}

          <div className="hp-quickrow">
            <span>Popular right now</span>
            {FEATURED_TOOLS.slice(0, 6).map((t) => (
              <a key={t.id} href={`#/tools/${t.id}`}>
                <Icon name={t.icon} size={13} /> {t.name}
              </a>
            ))}
          </div>
        </div>
      </section>

      <section className="hp-section hp-editor-section" id="editor">
        <div className="hp-shell hp-editor-grid">
          <div className="hp-editor-copy">
            <span className="eyebrow">
              <span className="hp-index">02</span> The editor
            </span>
            <h2 className="hp-h2">
              A real timeline.
              <br />
              <span className="serif hp-em">No compromises.</span>
            </h2>
            <p className="hp-section-lede">
              Stack clips, cut frame-accurately, add text and music, and grade the whole thing.
              Then export MP4, WebM or GIF at up to 4K — encoded by your machine, not ours.
            </p>
            <ul className="hp-feature-list">
              {EDITOR_FEATURES.map((f) => (
                <li key={f.title}>
                  <span className="hp-feature-icon">
                    <Icon name={f.icon} size={16} />
                  </span>
                  <div>
                    <b>{f.title}</b>
                    <p>{f.body}</p>
                  </div>
                </li>
              ))}
            </ul>
            <div className="hp-actions">
              <Button variant="primary" icon="play" onClick={() => navigate('/editor')}>
                Open the editor
              </Button>
              <a className="hp-text-link" href="#/#suite">
                Browse the tools <Icon name="arrowRight" size={15} />
              </a>
            </div>
          </div>

          <div className="hp-editor-panel">
            <div className="hp-editor-panel-head">
              <Icon name="layers" size={16} />
              <span>What’s inside the editor</span>
              <span className="badge badge-acid">{TOOLS.length} tools docked</span>
            </div>
            <div className="hp-editor-shot">
              <div className="hp-shot-preview">
                <div className="hp-shot-scene" />
                <div className="hp-shot-caption">“Every pixel stays with you.”</div>
                <div className="hp-shot-badge">Teal &amp; Amber · 62%</div>
              </div>
              <div className="hp-shot-timeline">
                <div className="hp-shot-ruler">
                  <i style={{ left: '12%' }} />
                  <i style={{ left: '31%' }} />
                  <i style={{ left: '58%' }} />
                  <i style={{ left: '82%' }} />
                  <span className="hp-shot-playhead" style={{ left: '44%' }} />
                </div>
                {[
                  { label: 'TEXT', clips: [{ l: 30, w: 24, c: 'text' }] },
                  {
                    label: 'OVERLAY',
                    clips: [
                      { l: 8, w: 20, c: 'overlay' },
                      { l: 62, w: 16, c: 'overlay2' },
                    ],
                  },
                  {
                    label: 'VIDEO',
                    clips: [
                      { l: 2, w: 30, c: 'v1' },
                      { l: 30, w: 26, c: 'v2' },
                      { l: 54, w: 42, c: 'v3' },
                    ],
                  },
                  { label: 'AUDIO', clips: [{ l: 2, w: 92, c: 'audio' }] },
                ].map((track) => (
                  <div className="hp-shot-track" key={track.label}>
                    <span>{track.label}</span>
                    <div className="hp-shot-lane">
                      {track.clips.map((c, i) => (
                        <div
                          key={i}
                          className={`hp-shot-clip ${c.c}`}
                          style={{ left: `${c.l}%`, width: `${c.w}%` }}
                        >
                          {c.c === 'audio' && <i className="hp-shot-wave" />}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="hp-editor-tools">
              <div>
                <Icon name="sparkle" size={14} />
                <span>Effects &amp; looks</span>
              </div>
              <div>
                <Icon name="transition" size={14} />
                <span>Transitions</span>
              </div>
              <div>
                <Icon name="type" size={14} />
                <span>Titles</span>
              </div>
              <div>
                <Icon name="crop" size={14} />
                <span>Crop &amp; scale</span>
              </div>
              <div>
                <Icon name="gif" size={14} />
                <span>GIF export</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="hp-section hp-director-section" id="director">
        <div className="hp-shell hp-director-grid">
          <div className="hp-director-copy">
            <span className="eyebrow">
              <span className="hp-index">03</span> Director · AI edit desk
            </span>
            <h2 className="hp-h2">
              Say the cut.
              <br />
              <span className="serif hp-em">Watch it assemble.</span>
            </h2>
            <p className="hp-section-lede">
              Director is an editor agent inside ReEdit. Bring a key from OpenAI, Claude, Gemini,
              Groq, Mistral, xAI, DeepSeek, OpenRouter — or any OpenAI-compatible endpoint, including
              a local Ollama server. It plans every shot, title, grade and transition, then hands the
              editor a protocol you approve before a single frame moves.
            </p>
            <ul className="hp-director-points">
              <li>
                <span><Icon name="sparkle" size={16} /></span>
                <div><b>Any model. Your key.</b><p>Ten providers plus any OpenAI-compatible endpoint. Keys stay in your browser and go only to the provider you pick.</p></div>
              </li>
              <li>
                <span><Icon name="layers" size={16} /></span>
                <div><b>A real edit protocol</b><p>Structured JSON for clips, timing, looks, titles, shapes and audio — validated against your media.</p></div>
              </li>
              <li>
                <span><Icon name="shield" size={16} /></span>
                <div><b>Nothing uploaded</b><p>The model sees file names, durations and your brief. Footage never leaves the tab.</p></div>
              </li>
            </ul>
            <div className="hp-actions">
              <Button variant="primary" icon="sparkle" onClick={() => navigate('/editor?director=1')}>
                Open Director
              </Button>
              <a className="hp-text-link" href="#/editor">
                Or edit by hand <Icon name="arrowRight" size={15} />
              </a>
            </div>
          </div>

          <div className="hp-director-console" aria-hidden="true">
            <div className="hp-console-head">
              <span className="hp-console-mark"><Icon name="sparkle" size={15} /></span>
              <b>Director</b>
              <span className="hp-console-model">OPENAI · gpt-4.1-mini</span>
            </div>
            <div className="hp-console-body">
              <div className="hp-console-brief">
                <span>Brief</span>
                <p>“20-second cinematic teaser. Open on the widest shot, cut faster as it builds, three short captions, finish on the title.”</p>
              </div>
              <div className="hp-console-providers">
                {['OpenAI', 'Gemini', 'Claude', 'Groq', 'Mistral', 'Ollama', 'Anything'].map((p) => (
                  <span key={p}>{p}</span>
                ))}
              </div>
              <pre className="hp-console-json">{
`{
  "version": 1,
  "project": { "aspect": "16:9", "fps": 30 },
  "clips": [
    { "asset": "hero.mp4", "start": 0, "duration": 4.2,
      "transition": "crossfade", "look": "cine-gold" },
    { "type": "text", "text": "AURORA", "start": 0.8,
      "duration": 3, "animation": "blur" }
  ]
}`}</pre>
              <div className="hp-console-plan">
                <span className="hp-console-check"><Icon name="check" size={11} /></span>
                <div><b>Plan ready</b><em>9 clips · 3 lanes · 0 overlaps</em></div>
                <span className="hp-console-apply">Apply cut</span>
              </div>
            </div>
            <div className="hp-console-foot">
              <Icon name="lock" size={11} /> No ReEdit server · key sent only to your provider
            </div>
          </div>
        </div>
      </section>

      <section className="hp-section hp-privacy" id="privacy">
        <div className="hp-shell">
          <div className="hp-privacy-head">
            <span className="eyebrow">
              <span className="hp-index">04</span> Private by architecture
            </span>
            <h2 className="hp-h2">
              Your footage never
              <br />
              <span className="serif hp-em">touches a server.</span>
            </h2>
          </div>
          <div className="hp-privacy-grid">
            {PRIVACY_POINTS.map((p) => (
              <div className="hp-privacy-card" key={p.title}>
                <span className="hp-privacy-icon">
                  <Icon name={p.icon} size={18} />
                </span>
                <h3>{p.title}</h3>
                <p>{p.body}</p>
              </div>
            ))}
          </div>
          <div className="hp-privacy-note">
            <span className="serif">No uploads. No accounts. No watermarks. No excuses.</span>
            <span className="mono">verified by the network tab</span>
          </div>
        </div>
      </section>

      <section className="hp-cta">
        <div className="hp-shell hp-cta-inner">
          <div>
            <span className="eyebrow">Ready when you are</span>
            <h2 className="hp-h2 hp-cta-title">
              Make the cut.
              <br />
              <span className="serif hp-em">Keep the file.</span>
            </h2>
          </div>
          <div className="hp-cta-actions">
            <Button variant="primary" size="lg" icon="play" onClick={() => navigate('/editor')}>
              Open the editor
            </Button>
            <a className="btn btn-outline btn-lg" href="#/tools">
              <Icon name="tools" size={17} /> Browse the suite
            </a>
            <span className="hp-cta-note">
              <Icon name="lock" size={12} /> Runs offline once the page has loaded
            </span>
          </div>
        </div>
      </section>
    </div>
  )
}
