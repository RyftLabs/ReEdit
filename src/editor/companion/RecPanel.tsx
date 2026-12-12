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
  RecError,
  checkStatus,
  loadPairing,
  pairWithCode,
  renderOnDevice,
  savePairing,
  type RecStatus,
} from './client'
import { renderClipSprite } from './sprite'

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
  const abortRef = useRef<AbortController | null>(null)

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

  useEffect(() => () => abortRef.current?.abort(), [])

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
        <button className="ed-rec-refresh" onClick={() => void refresh()} disabled={checking || busy}>
          {checking ? <Spinner size={11} /> : 'Check again'}
        </button>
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

      {error && <p className="ed-export-error">{error}</p>}
      {result && (
        <p className="ed-export-done">
          <Icon name="check" size={13} /> Saved {formatBytes(result.bytes)} to <span className="mono">{result.path}</span>
        </p>
      )}
    </section>
  )
}
