/* Settings → AI & keys → Local MCP via REC / RECC.
 *
 * This is the no-API-key option. REC is the local Python program (renderer plus
 * MCP server); RECC is the browser extension (background renderer). The card
 * detects both, pairs REC, and copies the MCP config for an agent. Nothing is
 * stored except the same REC token the Export panel already uses.
 */

import { useCallback, useEffect, useState } from 'react'
import { Button, Icon, Spinner, toast } from '../../ui/kit'
import {
  RecError,
  checkStatus,
  loadPairing,
  pairWithCode,
  savePairing,
  type RecStatus,
} from '../companion/client'
import { probeRecc, type ReccInfo } from '../companion/recc'
import {
  COMPANIONS_HREF,
  MCP_CONFIG_SNIPPET,
  REC_GITHUB_URL,
  RECC_GITHUB_URL,
} from '../../lib/companions'

const memory = (mb: number | null | undefined) => {
  if (mb == null) return 'memory unknown'
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB free`
  return `${Math.round(mb)} MB free`
}

const describe = (error: unknown): string => {
  if (error instanceof RecError) {
    if (error.code === 'token' || error.code === 'unauthorized') {
      savePairing(null)
      return 'REC does not know this browser. Pair it again with the code in the REC terminal.'
    }
    return error.detail ? `${error.message} (${error.detail})` : error.message
  }
  return error instanceof Error ? error.message : 'Could not pair REC.'
}

export default function LocalMcp() {
  const [status, setStatus] = useState<RecStatus | null>(null)
  const [checking, setChecking] = useState(true)
  const [recc, setRecc] = useState<ReccInfo | null>(null)
  const [reccChecked, setReccChecked] = useState(false)
  const [port, setPort] = useState('6971')
  const [code, setCode] = useState('')
  const [pairing, setPairing] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  const refresh = useCallback(async () => {
    setChecking(true)
    try {
      const next = await checkStatus(loadPairing())
      setStatus(next)
      if (next.state !== 'offline') {
        setPort((current) => (current && current !== '6971' ? current : String(next.port)))
      }
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // One quiet probe, then one retry in case the page loaded before RECC.
  useEffect(() => {
    let alive = true
    probeRecc().then((info) => {
      if (!alive) return
      setRecc(info)
      setReccChecked(true)
      if (!info) {
        window.setTimeout(() => {
          void probeRecc().then((late) => {
            if (alive) setRecc(late)
          })
        }, 1500)
      }
    })
    return () => {
      alive = false
    }
  }, [])

  const doPair = async () => {
    const target = Number(port) || 0
    if (!target) {
      setError('Enter the port REC printed.')
      return
    }
    if (!code.trim()) {
      setError('Enter the pairing code REC printed.')
      return
    }
    setPairing(true)
    setError('')
    try {
      const paired = await pairWithCode(target, code.trim())
      savePairing({ port: target, token: paired.token })
      setCode('')
      toast(`REC ${paired.version} paired · ${paired.outputDir || 'ready'}`)
      await refresh()
    } catch (e) {
      setError(describe(e))
    } finally {
      setPairing(false)
    }
  }

  const unpair = () => {
    savePairing(null)
    setError('')
    toast('REC unpaired in this browser')
    void refresh()
  }

  const copyConfig = async () => {
    try {
      await navigator.clipboard.writeText(MCP_CONFIG_SNIPPET)
      setCopied(true)
      toast('MCP config copied')
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      toast('Copy was blocked. Select the config text instead.', { error: true })
    }
  }

  const state = status?.state ?? 'offline'
  const info = status && status.state !== 'offline' ? status.info : null
  const foundPort = status && status.state !== 'offline' ? status.port : null
  const ready = state === 'ready'
  const recState = checking && !status ? 'checking' : state

  return (
    <div className="st-mcp">
      <div className="st-mcp-box">
        <div className="st-mcp-head">
          <span className="st-mcp-mark">
            <Icon name="cpu" size={17} />
          </span>
          <div className="st-mcp-copy">
            <b>REC</b>
            <em>Renderer and MCP server · Python + ffmpeg</em>
          </div>
          <span className={`st-ready ${ready ? 'ok' : ''}`}>
            <Icon name={ready ? 'check' : 'lock'} size={12} />
            {ready ? 'Connected' : recState === 'checking' ? 'Checking' : state === 'offline' ? 'Not running' : 'Not paired'}
          </span>
        </div>

        {recState === 'checking' ? (
          <p className="st-mcp-line">
            <Spinner size={12} /> Looking for REC on this computer…
          </p>
        ) : state === 'offline' ? (
          <p className="st-mcp-line">
            <i className="st-mcp-dot off" />
            REC is not running. Start it in the ReEdit folder with
            {' '}<code>python3 companion/rec.py</code> — it prints a port and a one-use pairing
            code.
          </p>
        ) : state === 'mismatch' ? (
          <p className="st-mcp-line warn">
            <i className="st-mcp-dot warn" />
            REC speaks protocol {info?.protocol}, this page speaks protocol 2. Update the page or
            REC so the two match.
          </p>
        ) : state === 'unusable' ? (
          <p className="st-mcp-line warn">
            <i className="st-mcp-dot warn" />
            REC {info?.version} is running, but its ffmpeg is missing. Install ffmpeg and start REC
            again.
          </p>
        ) : (
          <p className={`st-mcp-line ${ready ? 'ok' : ''}`}>
            <i className={`st-mcp-dot ${ready ? 'on' : 'idle'}`} />
            {ready
              ? `REC ${info?.version} · port ${foundPort ?? '?'} · ${memory(info?.host.freeRamMB)}`
              : `REC ${info?.version} is running on port ${foundPort ?? '?'}, but this browser is not paired yet.`}
          </p>
        )}

        <button
          type="button"
          className="st-mcp-refresh"
          onClick={() => void refresh()}
          disabled={checking || pairing}
        >
          {checking ? <Spinner size={11} /> : <Icon name="rotate" size={11} />}
          Check again
        </button>

        {state !== 'offline' && state !== 'mismatch' && state !== 'unusable' && !checking && (
          ready ? (
            <div className="st-mcp-facts">
              <span>
                <b>Output</b>
                <em>{info?.output.dir || 'REC output folder'}</em>
              </span>
              <span>
                <b>ffmpeg</b>
                <em>{info?.ffmpeg.version ?? 'unknown'}</em>
              </span>
              <Button size="sm" variant="outline" icon="unlock" onClick={unpair}>
                Unpair
              </Button>
            </div>
          ) : (
            <div className="st-mcp-pair">
              <label className="st-field">
                <span>Port</span>
                <input
                  inputMode="numeric"
                  value={port}
                  onChange={(event) => setPort(event.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="6971"
                  autoComplete="off"
                />
              </label>
              <label className="st-field">
                <span>Pairing code</span>
                <input
                  value={code}
                  onChange={(event) => setCode(event.target.value.toUpperCase())}
                  placeholder="ABCD-1234"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <Button size="sm" variant="primary" onClick={() => void doPair()} disabled={pairing}>
                {pairing ? <Spinner size={12} /> : 'Pair REC'}
              </Button>
            </div>
          )
        )}

        {error && <p className="st-mcp-error">{error}</p>}

        <ul className="st-mcp-list">
          <li><Icon name="check" size={12} /> Renders with ffmpeg on this computer, with real progress and cancel.</li>
          <li><Icon name="check" size={12} /> Runs <code>companion/mcp.py</code>: an agent can add text, arrows and 3D layers, set a camera and render.</li>
          <li><Icon name="check" size={12} /> The project stays in this tab. Each agent change is one undo step.</li>
        </ul>
      </div>

      <div className="st-mcp-box">
        <div className="st-mcp-head">
          <span className="st-mcp-mark violet">
            <Icon name="bolt" size={17} />
          </span>
          <div className="st-mcp-copy">
            <b>RECC</b>
            <em>Background renders · Chrome / Edge extension</em>
          </div>
          <span className={`st-ready ${recc ? 'ok' : ''}`}>
            <Icon name={recc ? 'check' : 'lock'} size={12} />
            {recc ? `Installed ${recc.version}` : reccChecked ? 'Not installed' : 'Checking'}
          </span>
        </div>
        <p className="st-mcp-line">
          <i className={`st-mcp-dot ${recc ? 'on' : 'off'}`} />
          {recc
            ? ready
              ? 'RECC will hand the job to REC, because REC has more memory.'
              : 'RECC is ready. It renders in the background, so a hidden tab does not slow it down.'
            : 'RECC is not in this browser. Add the extension to render in the background without Python. It has no MCP server; use REC for agents.'}
        </p>
        <div className="st-mcp-actions">
          <a
            className="btn btn-outline btn-sm"
            href={RECC_GITHUB_URL}
            target="_blank"
            rel="noreferrer"
          >
            <Icon name="download" size={13} /> RECC on GitHub
          </a>
          {!recc && (
            <a className="st-mcp-link" href={COMPANIONS_HREF} target="_blank" rel="noreferrer">
              Install steps <Icon name="arrowUpRight" size={12} />
            </a>
          )}
          <a className="st-mcp-link" href={REC_GITHUB_URL} target="_blank" rel="noreferrer">
            REC on GitHub <Icon name="arrowUpRight" size={12} />
          </a>
          <a className="st-mcp-link" href={COMPANIONS_HREF} target="_blank" rel="noreferrer">
            Companion guide <Icon name="arrowUpRight" size={12} />
          </a>
        </div>
      </div>

      <div className="st-mcp-config">
        <div className="st-mcp-config-head">
          <div>
            <span className="st-eyebrow">For an AI agent</span>
            <b>MCP config</b>
          </div>
          <button type="button" className="st-mcp-copybtn" onClick={() => void copyConfig()}>
            <Icon name={copied ? 'check' : 'copy'} size={12} />
            {copied ? 'Copied' : 'Copy config'}
          </button>
        </div>
        <pre>{MCP_CONFIG_SNIPPET}</pre>
        <p>
          Paste this into Freebuff Desktop’s MCP settings, or another MCP client, and change the
          paths to your checkout. Start REC first, keep this tab open and paired, then ask the
          agent to read the project. It uses the same local token; no key is stored here.
        </p>
      </div>
    </div>
  )
}
