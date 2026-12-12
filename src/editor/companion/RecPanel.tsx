/* Export → Render on device.
 *
 * An extra path next to the in-tab exporter: when REC (ReEdit Companion) is
 * running on this computer and paired, the job goes to it and ffmpeg renders
 * here. The browser export is untouched.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon, Spinner, toast } from '../../ui/kit'
import { formatBytes, formatShort } from '../../lib/utils'
import type { Asset, Project } from '../model'
import {
  REC_PROTOCOL,
  buildRecPlan,
  type RecProgress,
  type RecResult,
} from './plan'
import {
  ReccError as ReccFailure,
  blobToBase64,
  probeRecc,
  renderWithRecc,
  type ReccInfo,
  type ReccMedia,
  type ReccResult,
} from './recc'
import {
  RecError,
  checkStatus,
  loadPairing,
  pairWithCode,
  renderOnDevice,
  savePairing,
  type RecStatus,
} from './client'
import { renderClipSprite } from './sprite'
import { COMPANIONS_HREF, RECC_DOWNLOAD_URL } from '../../lib/companions'

type Props = {
  project: Project
  assets: Record<string, Asset>
  width: number
  height: number
  fps: number
  quality: number
  filename: string
}

const memory = (mb: number | null | undefined) => {
  if (mb == null) return 'memory unknown'
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB free`
  return `${Math.round(mb)} MB free`
}

const phaseLabel = (phase: string, detail?: string) => {
  switch (phase) {
    case 'connect':
      return 'Connecting to REC…'
    case 'prepare':
      return 'Checking the job…'
    case 'upload':
      return detail ? `Sending ${detail}…` : 'Sending media…'
    case 'wait':
      return detail || 'Stopping ffmpeg…'
    default:
      return 'Rendering on device…'
  }
}

function describeError(error: unknown): string {
  if (error instanceof RecError) {
    if (error.code === 'cancelled') return 'Render cancelled. REC stopped ffmpeg.'
    if (error.code === 'token' || error.code === 'unauthorized') {
      savePairing(null)
      return 'REC does not know this page any more. Pair it again with the code in the REC terminal.'
    }
    return error.detail ? `${error.message} (${error.detail})` : error.message
  }
  return error instanceof Error ? error.message : 'Render failed.'
}

export default function RecPanel({ project, assets, width, height, fps, quality, filename }: Props) {
  const [status, setStatus] = useState<RecStatus | null>(null)
  const [checking, setChecking] = useState(true)
  const [code, setCode] = useState('')
  const [port, setPort] = useState('')
  const [pairing, setPairing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [phase, setPhase] = useState('')
  const [phaseDetail, setPhaseDetail] = useState('')
  const [upload, setUpload] = useState<{ done: number; total: number } | null>(null)
  const [progress, setProgress] = useState<RecProgress | null>(null)
  const [error, setError] = useState('')
  const [result, setResult] = useState<RecResult | null>(null)
  const [recc, setRecc] = useState<ReccInfo | null>(null)
  const [reccBusy, setReccBusy] = useState(false)
  const [reccPercent, setReccPercent] = useState(0)
  const [reccPhase, setReccPhase] = useState('')
  const [reccResult, setReccResult] = useState<ReccResult | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const reccAbort = useRef<AbortController | null>(null)

  const built = useMemo(
    () => buildRecPlan(project, assets, { width, height, fps, quality }),
    [project, assets, width, height, fps, quality],
  )

  const refresh = useCallback(async () => {
    setChecking(true)
    try {
      const next = await checkStatus(loadPairing())
      setStatus(next)
      setPort((current) => current || String(next.state === 'offline' ? '' : next.port))
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // RECC is optional. If it is not installed, nothing appears and nothing fails:
  // one quiet probe, then one more in case the page loaded before the script.
  useEffect(() => {
    let alive = true
    const look = (retry: boolean) => {
      void probeRecc().then((info) => {
        if (!alive) return
        if (info) setRecc(info)
        else if (retry) window.setTimeout(() => alive && look(false), 1500)
      })
    }
    look(true)
    return () => {
      alive = false
    }
  }, [])

  useEffect(
    () => () => {
      abortRef.current?.abort()
      reccAbort.current?.abort()
    },
    [],
  )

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
      toast(`REC ${paired.version} paired · saves to ${paired.outputDir || 'its output folder'}`)
      await refresh()
    } catch (e) {
      setError(describeError(e))
    } finally {
      setPairing(false)
    }
  }

  const run = async () => {
    const stored = loadPairing()
    if (!stored) {
      setError('Pair REC first: type the code from the REC terminal.')
      return
    }
    if (built.blocked) {
      setError(built.blocked)
      return
    }
    setBusy(true)
    setError('')
    setResult(null)
    setProgress(null)
    setUpload(null)
    setPhase('connect')
    setPhaseDetail('')
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const done = await renderOnDevice({
        pairing: stored,
        plan: built.plan,
        media: built.media,
        output: `${filename.trim() || 'reedit-cut'}-${height}p`,
        signal: controller.signal,
        getBlob: async (request) => {
          if (request.role === 'sprite') {
            const clip = project.clips.find((c) => c.id === request.clipId)
            if (!clip) return null
            return renderClipSprite(clip, project, assets, width, height)
          }
          const asset = assets[request.sourceId]
          return asset?.file ?? null
        },
        onPhase: (next, detail) => {
          setPhase(next)
          setPhaseDetail(detail ?? '')
          if (next === 'prepare' || next === 'render') setUpload(null)
        },
        onUpload: (sent, total) => setUpload({ done: sent, total }),
        onProgress: setProgress,
      })
      setResult(done)
      toast(`Rendered on device · ${formatBytes(done.bytes)} in ${done.seconds.toFixed(1)}s`)
      void refresh()
    } catch (e) {
      setError(describeError(e))
      if (e instanceof RecError && (e.code === 'token' || e.code === 'unauthorized')) void refresh()
    } finally {
      setBusy(false)
      abortRef.current = null
      setUpload(null)
    }
  }

  const runWithRecc = async () => {
    // REC has more memory, so when it is paired RECC hands the job to it and
    // says so. Without REC the offscreen document does the work.
    if (ready && loadPairing()) {
      toast('RECC is using REC on this computer.')
      await run()
      return
    }
    if (built.blocked) {
      setError(built.blocked)
      return
    }
    setReccBusy(true)
    setError('')
    setReccResult(null)
    setReccPercent(0)
    setReccPhase('Reading the files')
    const controller = new AbortController()
    reccAbort.current = controller
    try {
      const media: ReccMedia[] = []
      for (const request of built.media) {
        let blob: Blob | null = null
        if (request.role === 'sprite') {
          const clip = project.clips.find((c) => c.id === request.clipId)
          blob = clip ? await renderClipSprite(clip, project, assets, width, height) : null
        } else {
          blob = assets[request.sourceId]?.file ?? null
        }
        if (!blob) throw new ReccFailure('missing_media', `Could not read ${request.name}.`)
        media.push({
          assetId: request.assetId,
          kind: request.kind,
          role: request.role,
          mime: blob.type || 'application/octet-stream',
          name: request.name,
          base64: await blobToBase64(blob),
        })
      }
      setReccPhase('Rendering in the background')
      const done = await renderWithRecc(
        { plan: built.plan, output: `${filename.trim() || 'reedit-cut'}-${height}p`, media },
        {
          signal: controller.signal,
          onProgress: (progress) => {
            setReccPercent(progress.percent)
            if (progress.phase === 'download') setReccPhase('Saving the MP4')
            else if (progress.phase === 'media') setReccPhase('Reading the files')
            else setReccPhase('Rendering in the background')
          },
        },
      )
      setReccResult(done)
      toast(`RECC saved ${formatBytes(done.bytes)} in ${done.seconds.toFixed(1)}s`)
    } catch (e) {
      if (e instanceof ReccFailure) {
        setError(e.code === 'cancelled' ? 'Render cancelled.' : e.message)
      } else {
        setError(e instanceof Error ? e.message : 'RECC could not finish the render.')
      }
    } finally {
      setReccBusy(false)
      reccAbort.current = null
    }
  }

  const state = status?.state ?? 'offline'
  const info = status && status.state !== 'offline' ? status.info : null
  const foundPort = status && status.state !== 'offline' ? status.port : null
  const ready = state === 'ready'
  const total = progress ? progress.totalFrames / Math.max(1, fps) : built.plan.duration
  const bar = progress ? progress.percent / 100 : upload && upload.total > 0 ? upload.done / upload.total : 0

  return (
    <section className="ed-rec" aria-label="Render on device">
      <div className="ed-rec-head">
        <span className="ed-rec-title">
          <Icon name="cpu" size={13} />
          <b>Render on device</b>
        </span>
        <div className="ed-rec-head-actions">
          <a className="ed-rec-doc" href={COMPANIONS_HREF} target="_blank" rel="noreferrer">
            Setup guide ↗
          </a>
          <button className="ed-rec-refresh" onClick={() => void refresh()} disabled={checking || busy}>
            {checking ? <Spinner size={11} /> : 'Check again'}
          </button>
        </div>
      </div>

      {checking && !status ? (
        <p className="ed-rec-status">
          <Spinner size={11} /> Looking for REC on this computer…
        </p>
      ) : state === 'offline' ? (
        <>
          <p className="ed-rec-status">
            <i className="ed-rec-dot off" />
            REC is not running. Start it on the computer that should render.
          </p>
          <p className="ed-rec-help">
            In a terminal, in the ReEdit folder: <code>python3 companion/rec.py</code>
            <br />
            It prints a port and a one-use pairing code. Then press “Check again”.
            <br />
            No Python? <a href={RECC_DOWNLOAD_URL} target="_blank" rel="noreferrer">Download RECC</a> or read the <a href={COMPANIONS_HREF} target="_blank" rel="noreferrer">setup guide</a>.
          </p>
        </>
      ) : state === 'mismatch' ? (
        <p className="ed-rec-status warn">
          <i className="ed-rec-dot warn" />
          REC speaks protocol {info?.protocol}, this page speaks protocol {REC_PROTOCOL}. Update the page or the
          companion so the two match.
        </p>
      ) : state === 'unusable' ? (
        <p className="ed-rec-status warn">
          <i className="ed-rec-dot warn" />
          REC {info?.version} is running, but ffmpeg is not on its PATH. Install ffmpeg (Debian:{' '}
          <code>sudo apt install ffmpeg</code>) and start REC again.
        </p>
      ) : (
        <>
          <p className={`ed-rec-status ${ready ? 'ok' : ''}`}>
            <i className={`ed-rec-dot ${ready ? 'on' : 'idle'}`} />
            {ready ? 'Connected' : 'REC is running, not paired yet'}
            {info ? ` · REC ${info.version} · port ${foundPort ?? '?'} · ${memory(info.host.freeRamMB)}` : ''}
          </p>

          {!ready && (
            <div className="ed-rec-pair">
              <label className="ed-rec-field">
                <span>Port</span>
                <input
                  className="insp-input"
                  inputMode="numeric"
                  value={port}
                  onChange={(e) => setPort(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="6971"
                />
              </label>
              <label className="ed-rec-field">
                <span>Pairing code</span>
                <input
                  className="insp-input"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="ABCD-1234"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <button className="btn btn-primary ed-rec-pairgo" onClick={() => void doPair()} disabled={pairing}>
                {pairing ? <Spinner size={12} /> : 'Pair'}
              </button>
            </div>
          )}

          {ready && info && (
            <p className="ed-rec-help">
              ffmpeg {info.ffmpeg.version ?? 'unknown'} · {width}×{height} · {fps} fps · {formatShort(total)} ·
              saves to <code>{info.output.dir}</code>
            </p>
          )}
        </>
      )}

      {built.blocked && <p className="ed-rec-warn">{built.blocked}</p>}

      {built.warnings.length > 0 && (
        <ul className="ed-rec-warn">
          {built.warnings.slice(0, 4).map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
          {built.warnings.length > 4 && <li>and {built.warnings.length - 4} more differences</li>}
        </ul>
      )}

      {busy ? (
        <div className="ed-export-progress">
          <div className="ed-export-progress-head">
            <span>
              <Spinner size={13} /> {phaseLabel(phase, phaseDetail)}
            </span>
            <b className="mono">
              {upload && phase === 'upload'
                ? `${Math.round((upload.done / Math.max(1, upload.total)) * 100)}%`
                : progress
                  ? `${Math.round(progress.percent)}%`
                  : ''}
            </b>
          </div>
          <div className="ed-export-bar">
            <i style={{ width: `${Math.max(2, bar * 100)}%` }} />
          </div>
          <div className="ed-rec-facts mono">
            {progress ? (
              <>
                <span>
                  frame {progress.frame}/{progress.totalFrames}
                </span>
                <span>{progress.etaSeconds == null ? 'estimating…' : `${formatShort(progress.etaSeconds)} left`}</span>
                <span>{progress.speed > 0 ? `${progress.speed.toFixed(2)}× real time` : ''}</span>
              </>
            ) : upload ? (
              <span>
                {formatBytes(upload.done)} of {formatBytes(upload.total)}
              </span>
            ) : (
              <span>waiting for ffmpeg</span>
            )}
          </div>
          <button className="ed-export-cancel" onClick={() => abortRef.current?.abort()}>
            Cancel
          </button>
        </div>
      ) : (
        <button
          className="btn btn-primary ed-rec-go"
          onClick={() => void run()}
          disabled={!ready || built.blocked !== null || checking}
        >
          <Icon name="cpu" size={14} />
          Render on device
        </button>
      )}

      <div className="ed-rec-recc">
        {recc ? (
          <>
            <p className="ed-rec-help">
              <b>RECC</b> {recc.version} is in this browser ·{' '}
              {ready
                ? 'it will use REC, because REC has more memory'
                : 'it renders in the background, so a hidden tab keeps going'}.
              {' '}An agent can render through it too: start the MCP bridge, no Python.
            </p>
            {reccBusy ? (
              <div className="ed-export-progress">
                <div className="ed-export-progress-head">
                  <span>
                    <Icon name="cpu" size={13} /> {reccPhase}…
                  </span>
                  <b className="mono">{Math.round(reccPercent)}%</b>
                </div>
                <div className="ed-export-bar">
                  <i style={{ width: `${Math.max(2, reccPercent)}%` }} />
                </div>
                <button className="ed-export-cancel" onClick={() => reccAbort.current?.abort()}>
                  Cancel
                </button>
              </div>
            ) : (
              <button
                className="btn btn-ghost ed-rec-recc-go"
                onClick={() => void runWithRecc()}
                disabled={busy || built.blocked !== null || checking}
              >
                <Icon name="cpu" size={14} />
                Render with RECC{ready ? ' (via REC)' : ''}
              </button>
            )}
            {reccResult && (
              <p className="ed-export-done">
                <Icon name="check" size={13} /> RECC saved {formatBytes(reccResult.bytes)} to your Downloads folder as{' '}
                <span className="mono">{reccResult.filename}</span>
                {reccResult.audio ? '' : ' (no sound)'}
              </p>
            )}
          </>
        ) : (
          <>
            <p className="ed-rec-help">
              <b>RECC</b> is not in this browser. Add the extension to render in the background,
              even when you switch tabs, and to let an agent render with no Python.
            </p>
            <div className="ed-rec-recc-actions">
              <a
                className="btn btn-ghost ed-rec-recc-go"
                href={RECC_DOWNLOAD_URL}
                target="_blank"
                rel="noreferrer"
              >
                <Icon name="download" size={14} /> Download RECC
              </a>
              <a className="ed-rec-doc" href={COMPANIONS_HREF} target="_blank" rel="noreferrer">
                Setup guide ↗
              </a>
            </div>
          </>
        )}
      </div>

      {error && <p className="ed-export-error">{error}</p>}
      {result && (
        <p className="ed-export-done">
          <Icon name="check" size={13} /> Saved {formatBytes(result.bytes)} to <span className="mono">{result.path}</span>
        </p>
      )}
    </section>
  )
}
