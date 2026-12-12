import { useState, type ReactNode } from 'react'
import { SiteFooter, SiteNav } from '../components/SiteNav'
import { Icon } from '../ui/kit'
import {
  MCP_CONFIG_SNIPPET,
  MCP_START_COMMAND,
  MCP_TOOLS,
  REC_GITHUB_URL,
  REC_PROTOCOL_URL,
  REC_START_COMMAND,
  REC_ZIP_URL,
  RECC_GITHUB_URL,
  RECC_ZIP_URL,
  REPO_CLONE_COMMAND,
  REPO_ZIP_URL,
} from '../lib/companions'

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      /* Clipboard can be blocked; the text stays selectable. */
    }
  }
  return (
    <button type="button" className="cmp-copy" onClick={copy} aria-label={label}>
      <Icon name={copied ? 'check' : 'copy'} size={12} />
      {copied ? 'Copied' : label}
    </button>
  )
}

function CodeBlock({ title, code }: { title: string; code: string }) {
  return (
    <div className="cmp-code">
      <div className="cmp-code-head">
        <span>{title}</span>
        <CopyButton text={code} />
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  )
}

function Check({ children }: { children: ReactNode }) {
  return (
    <li>
      <Icon name="check" size={13} />
      <span>{children}</span>
    </li>
  )
}

export default function Companions() {
  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  return (
    <>
      <SiteNav />
      <main className="cmp">
        <section className="cmp-hero">
          <div className="hp-shell cmp-hero-grid">
            <div className="cmp-hero-copy">
              <span className="eyebrow">
                <span className="pulse-dot" /> Local companions · REC &amp; RECC
              </span>
              <h1 className="cmp-title">
                Long cuts need more
                <br />
                than a tab. <em className="serif">Hand them over.</em>
              </h1>
              <p className="cmp-lede">
                ReEdit exports in this tab. <b>REC</b> and <b>RECC</b> are two optional
                companions that take the same export and finish it outside the tab — with
                ffmpeg on your computer, or in a background page. No account, no cloud, no
                upload.
              </p>
              <div className="cmp-actions">
                <a
                  className="btn btn-primary btn-lg"
                  href={RECC_GITHUB_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Icon name="download" size={16} /> Get RECC on GitHub
                </a>
                <a
                  className="btn btn-outline btn-lg"
                  href={REC_GITHUB_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Icon name="cpu" size={16} /> Get REC on GitHub
                </a>
              </div>
              <p className="cmp-hero-zip">
                <Icon name="lock" size={12} />
                GitHub access blocked?{' '}
                <a href={REC_ZIP_URL} download="rec.zip">REC ZIP</a>
                <span>·</span>
                <a href={RECC_ZIP_URL} download="recc.zip">RECC ZIP</a>
              </p>
              <div className="cmp-stats">
                <div>
                  <b>2</b>
                  <span>companions</span>
                </div>
                <div>
                  <b>0</b>
                  <span>uploads</span>
                </div>
                <div>
                  <b>1</b>
                  <span>same export plan</span>
                </div>
                <div>
                  <b>10</b>
                  <span>MCP tools</span>
                </div>
              </div>
            </div>

            <aside className="cmp-hero-card" aria-label="Example REC and RECC session">
              <div className="cmp-term">
                <div className="cmp-term-bar">
                  <span className="cmp-term-dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span>terminal · ReEdit</span>
                </div>
                <div className="cmp-term-body">
                  <p className="cmp-term-line ok">REC — ReEdit Companion 2.0.0 · protocol 2</p>
                  <p className="cmp-term-line">Local only. Listening on http://127.0.0.1:6971</p>
                  <p className="cmp-term-line">Output folder /home/you/Videos/ReEdit</p>
                  <p className="cmp-term-line">Pairing code&nbsp; K7QF-3MZ2</p>
                  <p className="cmp-term-line dim">forge: waiting for a ReEdit tab…</p>
                </div>
              </div>
              <div className="cmp-export-mock">
                <div className="cmp-export-mock-head">
                  <span>
                    <Icon name="film" size={13} /> Export the cut
                  </span>
                  <span className="cmp-pill">Local</span>
                </div>
                <div className="cmp-export-mock-row on">
                  <span className="cmp-dot" />
                  <b>Render on device</b>
                  <em>REC 2.0.0 · ffmpeg</em>
                </div>
                <div className="cmp-export-mock-row on">
                  <span className="cmp-dot violet" />
                  <b>Render with RECC</b>
                  <em>background page</em>
                </div>
              </div>
              <p className="cmp-hero-note">
                <Icon name="lock" size={12} />
                REC binds to 127.0.0.1. RECC has no network code.
              </p>
            </aside>
          </div>
        </section>

        <div className="hp-shell cmp-body">
          <section className="cmp-section" id="what">
            <header className="cmp-section-head">
              <span className="eyebrow">What they are</span>
              <h2 className="cmp-h2">
                One idea, <em className="serif">two builds.</em>
              </h2>
              <p className="cmp-lede">
                Both use the same plan and the same project. Pick the one that fits your
                computer: a Python program with ffmpeg, or a browser extension with nothing
                to install but the folder.
              </p>
            </header>

            <div className="cmp-cards">
              <article className="cmp-card cmp-card-rec">
                <div className="cmp-card-top">
                  <span className="cmp-mark">
                    <Icon name="cpu" size={19} />
                  </span>
                  <span className="cmp-kind">Python + ffmpeg</span>
                </div>
                <h3>REC — ReEdit Companion</h3>
                <p>
                  A small local program. It streams the media from the tab, composites the
                  layers and audio, and writes an MP4 with ffmpeg. It also carries a Model
                  Context Protocol server, so an AI agent can read the open project and edit
                  it.
                </p>
                <ul className="cmp-list">
                  <Check>Renders on this computer, with real ffmpeg progress and Cancel.</Check>
                  <Check>Streams media from disk: no 64 MB job limit.</Check>
                  <Check>MCP server for Freebuff Desktop and other agents.</Check>
                  <Check>Writes the MP4 to a folder you choose.</Check>
                </ul>
                <div className="cmp-card-foot">
                  <a
                    className="btn btn-outline btn-sm"
                    href={REC_GITHUB_URL}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Icon name="download" size={13} /> Get REC on GitHub
                  </a>
                  <button type="button" className="cmp-text-link" onClick={() => scrollTo('install-rec')}>
                    Install steps <Icon name="arrowDown" size={12} />
                  </button>
                </div>
              </article>

              <article className="cmp-card cmp-card-recc">
                <div className="cmp-card-top">
                  <span className="cmp-mark violet">
                    <Icon name="bolt" size={19} />
                  </span>
                  <span className="cmp-kind">Chrome / Edge extension</span>
                </div>
                <h3>RECC — Companion for the browser</h3>
                <p>
                  The same render, moved to an offscreen document. The export keeps going when
                  the tab is in the background or you switch away, and the MP4 lands in your
                  Downloads folder. If REC is paired, RECC hands the job to REC.
                </p>
                <ul className="cmp-list">
                  <Check>No Python, no ffmpeg, no build step.</Check>
                  <Check>A hidden tab does not throttle the render.</Check>
                  <Check>Uses REC automatically when it is running.</Check>
                  <Check>Same plan, including titles, shapes and audio.</Check>
                </ul>
                <div className="cmp-card-foot">
                  <a
                    className="btn btn-primary btn-sm"
                    href={RECC_GITHUB_URL}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Icon name="download" size={13} /> Get RECC on GitHub
                  </a>
                  <button type="button" className="cmp-text-link" onClick={() => scrollTo('install-recc')}>
                    Install steps <Icon name="arrowDown" size={12} />
                  </button>
                </div>
              </article>
            </div>
          </section>

          <section className="cmp-section" id="download">
            <header className="cmp-section-head">
              <span className="eyebrow">Download</span>
              <h2 className="cmp-h2">
                Both live in the <em className="serif">GitHub repository.</em>
              </h2>
              <p className="cmp-lede">
                The companions are plain folders, not store apps. Download the repository once
                and use either folder. Or clone it, if you already have git.
              </p>
            </header>

            <div className="cmp-downloads">
              <a className="cmp-download" href={REC_GITHUB_URL} target="_blank" rel="noreferrer">
                <span className="cmp-download-icon">
                  <Icon name="cpu" size={18} />
                </span>
                <span>
                  <b>REC source</b>
                  <em>companion/ · rec.py, mcp.py, PROTOCOL.md</em>
                </span>
                <Icon name="arrowUpRight" size={15} />
              </a>
              <a className="cmp-download" href={RECC_GITHUB_URL} target="_blank" rel="noreferrer">
                <span className="cmp-download-icon violet">
                  <Icon name="bolt" size={18} />
                </span>
                <span>
                  <b>RECC source</b>
                  <em>recc/ · load-unpacked extension, no build</em>
                </span>
                <Icon name="arrowUpRight" size={15} />
              </a>
              <a className="cmp-download" href={REPO_ZIP_URL} target="_blank" rel="noreferrer">
                <span className="cmp-download-icon paper">
                  <Icon name="download" size={18} />
                </span>
                <span>
                  <b>Download ZIP</b>
                  <em>whole repository · main branch</em>
                </span>
                <Icon name="arrowUpRight" size={15} />
              </a>
            </div>

            <div className="cmp-local-dl">
              <span>
                <Icon name="download" size={13} />
                No GitHub access? This copy of the app carries both folders.
              </span>
              <a className="cmp-local-dl-link" href={REC_ZIP_URL} download="rec.zip">
                REC ZIP
              </a>
              <a className="cmp-local-dl-link" href={RECC_ZIP_URL} download="recc.zip">
                RECC ZIP
              </a>
            </div>

            <p className="cmp-private-note">
              <Icon name="lock" size={13} />
              <span>
                If GitHub asks for access, the repository is still private. Make it public
                (Settings → General → Change visibility), or use the two ZIPs above.
              </span>
            </p>

            <CodeBlock title="or clone it" code={REPO_CLONE_COMMAND} />

            <div className="cmp-install" id="install-rec">
              <div className="cmp-install-head">
                <span className="cmp-install-index">01</span>
                <div>
                  <h3>Install REC</h3>
                  <p>Python 3.9 or newer and ffmpeg on PATH. Nothing else.</p>
                </div>
                <a
                  className="btn btn-ghost btn-sm"
                  href={REC_GITHUB_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  companion/ <Icon name="arrowUpRight" size={12} />
                </a>
              </div>
              <ol className="cmp-steps">
                <li>
                  <b>Get ffmpeg.</b> Debian or Raspberry Pi OS:{' '}
                  <code>sudo apt install ffmpeg</code>. macOS: <code>brew install ffmpeg</code>.
                </li>
                <li>
                  <b>Start REC</b> from the ReEdit checkout. It prints a port and a one-use
                  pairing code.
                  <CodeBlock title="terminal" code={`cd ReEdit\n${REC_START_COMMAND}`} />
                </li>
                <li>
                  <b>Pair it in ReEdit.</b> Open <b>Export → Video → Render on device</b>, type
                  the port and the code, and press <b>Pair</b>. The status line turns green.
                </li>
                <li>
                  <b>Render.</b> Press <b>Render on device</b>. Progress, frame and ETA come
                  from ffmpeg; <b>Cancel</b> stops it and deletes the half-written file.
                </li>
              </ol>
            </div>

            <div className="cmp-install" id="install-recc">
              <div className="cmp-install-head">
                <span className="cmp-install-index">02</span>
                <div>
                  <h3>Install RECC</h3>
                  <p>Chrome or Edge 116 or newer. Load unpacked, no store, no signing.</p>
                </div>
                <a
                  className="btn btn-ghost btn-sm"
                  href={RECC_GITHUB_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  recc/ <Icon name="arrowUpRight" size={12} />
                </a>
              </div>
              <ol className="cmp-steps">
                <li>
                  <b>Download or clone the repository</b> above, and keep the <code>recc/</code>{' '}
                  folder on this computer.
                </li>
                <li>
                  <b>Open the extensions page.</b> Go to <code>chrome://extensions</code> (or{' '}
                  <code>edge://extensions</code>) and turn on <b>Developer mode</b>.
                </li>
                <li>
                  <b>Load unpacked</b> and choose the <code>recc/</code> folder.
                </li>
                <li>
                  <b>Reload ReEdit.</b> In <b>Export → Video</b> a second button appears:{' '}
                  <b>Render with RECC</b>. It says <b>(via REC)</b> when REC is paired.
                </li>
              </ol>
              <p className="cmp-install-note">
                RECC works on <code>https://edit.freebuff.site</code> and on local builds at
                ports 3000, 4173 and 5173. Add another origin in the extension’s Options page.
              </p>
            </div>
          </section>

          <section className="cmp-section" id="mcp">
            <header className="cmp-section-head">
              <span className="eyebrow">AI agents · MCP</span>
              <h2 className="cmp-h2">
                Let an agent <em className="serif">work the timeline.</em>
              </h2>
              <p className="cmp-lede">
                REC also runs <code>companion/mcp.py</code>, a Model Context Protocol server.
                An agent such as Freebuff Desktop can read the open project, add layers, move a
                3D camera and start a render. The project and its media stay in the browser.
              </p>
            </header>

            <div className="cmp-mcp-grid">
              <div className="cmp-card">
                <h3>Ten tools, one undo step each</h3>
                <div className="cmp-tools">
                  {MCP_TOOLS.map((tool) => (
                    <code key={tool}>{tool}</code>
                  ))}
                </div>
                <ul className="cmp-list">
                  <Check>The agent asks REC; REC asks your open tab. No copy of the project.</Check>
                  <Check>Every change is one undo step: press Ctrl+Z to take it back.</Check>
                  <Check>The tab must be open and paired, and REC must be running.</Check>
                  <Check>RECC has no MCP server; use it for background renders.</Check>
                </ul>
                <CodeBlock title="start the MCP server" code={MCP_START_COMMAND} />
              </div>
              <div>
                <CodeBlock title="Freebuff Desktop · MCP config" code={MCP_CONFIG_SNIPPET} />
                <p className="cmp-install-note">
                  Change both paths to your checkout. <code>command</code> is{' '}
                  <code>python3</code> on macOS/Linux, <code>python</code> or{' '}
                  <code>py -3</code> on Windows. <code>PATH</code> must already hold ffmpeg for
                  rendering.
                </p>
                <a
                  className="cmp-text-link"
                  href={REC_PROTOCOL_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  Protocol reference <Icon name="arrowUpRight" size={12} />
                </a>
              </div>
            </div>
          </section>

          <section className="cmp-section" id="limits">
            <header className="cmp-section-head">
              <span className="eyebrow">Honest limits</span>
              <h2 className="cmp-h2">
                What changes <em className="serif">on a companion.</em>
              </h2>
              <p className="cmp-lede">
                A companion is not a second copy of the canvas renderer. The Export dialog
                lists the same warnings before you render, and nothing is dropped in silence.
              </p>
            </header>

            <div className="cmp-table-wrap">
              <table className="cmp-table">
                <thead>
                  <tr>
                    <th>Feature</th>
                    <th>REC</th>
                    <th>RECC</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Where it renders</td>
                    <td>ffmpeg on this computer</td>
                    <td>offscreen page in Chrome/Edge</td>
                  </tr>
                  <tr>
                    <td>Media limit</td>
                    <td>Disk and memory checks; streams the media</td>
                    <td>64 MB without REC</td>
                  </tr>
                  <tr>
                    <td>3D layers</td>
                    <td className="no">Stay in the tab</td>
                    <td className="no">Stay in the tab</td>
                  </tr>
                  <tr>
                    <td>Transitions, looks, motion</td>
                    <td>Hard cut; grades and motion not applied</td>
                    <td>Hard cut; grades and motion not applied</td>
                  </tr>
                  <tr>
                    <td>Animated titles and graphics</td>
                    <td>One still PNG per clip</td>
                    <td>One still PNG per clip</td>
                  </tr>
                  <tr>
                    <td>Progress and cancel</td>
                    <td>Real ffmpeg progress</td>
                    <td>Frame progress; no job list after a reload</td>
                  </tr>
                  <tr>
                    <td>MCP for AI agents</td>
                    <td className="yes">Yes</td>
                    <td className="no">No</td>
                  </tr>
                  <tr>
                    <td>Privacy</td>
                    <td>127.0.0.1 only, no telemetry</td>
                    <td>No network code, project in memory only</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="cmp-install-note">
              A project with a 3D layer stays in the tab for now. The in-tab export still
              renders it, with the transparent 3D frame over the video below.
            </p>
          </section>

          <section className="cmp-section cmp-final" id="editor">
            <div className="cmp-final-card">
              <div>
                <span className="eyebrow">In the editor</span>
                <h2 className="cmp-h2">
                  Two places, <em className="serif">always visible.</em>
                </h2>
                <p className="cmp-lede">
                  ReEdit checks for REC and RECC on its own. If neither is installed, the
                  Export dialog says so and links back here. Nothing fails, no error appears.
                </p>
                <div className="cmp-final-actions">
                  <a className="btn btn-primary" href="#/editor">
                    <Icon name="play" size={15} /> Open the editor
                  </a>
                  <a className="btn btn-outline" href={RECC_GITHUB_URL} target="_blank" rel="noreferrer">
                    <Icon name="download" size={15} /> Download RECC
                  </a>
                </div>
              </div>
              <div className="cmp-where">
                <div>
                  <span className="cmp-where-icon">
                    <Icon name="film" size={16} />
                  </span>
                  <b>Export → Video</b>
                  <p>
                    <b>Render on device</b> for REC, <b>Render with RECC</b> for the
                    extension. The panel shows the status, pairing form and speed notes.
                  </p>
                </div>
                <div>
                  <span className="cmp-where-icon">
                    <Icon name="cpu" size={16} />
                  </span>
                  <b>Settings → AI &amp; keys</b>
                  <p>
                    <b>Local MCP via REC / RECC</b>: detect, pair and copy the MCP config
                    without a cloud API key.
                  </p>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>
      <SiteFooter />
    </>
  )
}
