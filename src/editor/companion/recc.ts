/* The page side of RECC, the ReEdit Companion browser extension.
 *
 * The extension installs a content script that offers itself with a window
 * message. This module finds it, and hands it the same render plan ReEdit sends
 * to REC — media and sprite PNGs included, as base64 — so the offscreen document
 * can composite and encode while the tab is in the background.
 *
 * If RECC is not installed, nothing here is used and nothing breaks: every
 * function answers "not there" and no error is shown.
 */

import type { RecPlan } from './plan'

const CHANNEL = 'recc/v1'
const PROBE_MS = 900
const ACCEPT_MS = 90_000

export type ReccInfo = { version: string }

type ReccMessage = {
  channel?: string
  v?: number
  type?: string
  id?: string
  ok?: boolean
  code?: string
  message?: string
  result?: Record<string, unknown>
  kind?: string
  version?: string
  [key: string]: unknown
}

export function isReccMessage(value: unknown): value is ReccMessage {
  const message = value as ReccMessage
  return !!message && typeof message === 'object' && message.channel === CHANNEL && message.v === 1 && typeof message.type === 'string'
}

export class ReccError extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'ReccError'
    this.code = code
  }
}

export type ReccMedia = {
  assetId: string
  kind: 'video' | 'image' | 'audio'
  role: 'media' | 'sprite'
  mime: string
  name: string
  base64: string
}

export type ReccJob = {
  plan: RecPlan
  output: string
  media: ReccMedia[]
}

export type ReccProgress = {
  phase: string
  percent: number
  frame?: number
  totalFrames?: number
}

export type ReccResult = {
  downloadId: number
  filename: string
  bytes: number
  frames: number
  seconds: number
  audio: boolean
}

const newId = () => `recc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

/** Ask the extension whether it is here. Never throws, never logs. */
export function probeRecc(timeoutMs = PROBE_MS): Promise<ReccInfo | null> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve(null)
      return
    }
    let settled = false
    const finish = (info: ReccInfo | null) => {
      if (settled) return
      settled = true
      window.removeEventListener('message', onMessage)
      clearTimeout(timer)
      resolve(info)
    }
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window) return
      if (event.origin !== window.location.origin) return
      const data = event.data
      if (!isReccMessage(data)) return
      if (data.type !== 'ready') return
      finish({ version: typeof data.version === 'string' ? data.version : 'unknown' })
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    window.addEventListener('message', onMessage)
    try {
      window.postMessage({ channel: CHANNEL, v: 1, type: 'hello' }, window.location.origin)
    } catch {
      finish(null)
    }
  })
}

/** A Blob as base64, without the data URL head. */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new ReccError('read_failed', 'RECC could not read one of the files.'))
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : ''
      const comma = text.indexOf(',')
      resolve(comma >= 0 ? text.slice(comma + 1) : '')
    }
    reader.readAsDataURL(blob)
  })
}

type RenderOptions = {
  onProgress?: (progress: ReccProgress) => void
  signal?: AbortSignal
}

/**
 * Hand a job to RECC. Resolves when the MP4 is in the Downloads folder, with the
 * path Chrome reported. Rejects with a ReccError the panel can show.
 */
export function renderWithRecc(job: ReccJob, options: RenderOptions = {}): Promise<ReccResult> {
  return new Promise((resolve, reject) => {
    const id = newId()
    let settled = false
    let accepted = false

    const timer = setTimeout(() => {
      if (!accepted) finish(new ReccError('timeout', 'RECC did not answer. Is the extension still on?'))
    }, ACCEPT_MS)

    const finish = (error?: ReccError, result?: ReccResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      options.signal?.removeEventListener('abort', cancel)
      if (error) reject(error)
      else resolve(result as ReccResult)
    }

    const cancel = () => {
      if (settled) return
      try {
        window.postMessage({ channel: CHANNEL, v: 1, type: 'cancel', id }, window.location.origin)
      } catch {
        /* ignore */
      }
      finish(new ReccError('cancelled', 'Render cancelled. RECC stopped the job.'))
    }

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window) return
      if (event.origin !== window.location.origin) return
      const data = event.data
      if (!isReccMessage(data)) return
      if (data.id !== id) return

      if (data.type === 'reply') {
        if (!data.ok) {
          finish(new ReccError(String(data.code || 'rejected'), String(data.message || 'RECC refused that job.')))
          return
        }
        accepted = true
        clearTimeout(timer)
        return
      }

      if (data.type !== 'event') return
      if (data.kind === 'progress' || data.kind === 'started') {
        options.onProgress?.({
          phase: typeof data.phase === 'string' ? data.phase : data.kind,
          percent: typeof data.percent === 'number' ? data.percent : 0,
          frame: typeof data.frame === 'number' ? data.frame : undefined,
          totalFrames: typeof data.totalFrames === 'number' ? data.totalFrames : undefined,
        } as ReccProgress)
        return
      }
      if (data.kind === 'done') {
        finish(undefined, {
          downloadId: typeof data.downloadId === 'number' ? data.downloadId : 0,
          filename: typeof data.filename === 'string' ? data.filename : '',
          bytes: typeof data.bytes === 'number' ? data.bytes : 0,
          frames: typeof data.frames === 'number' ? data.frames : 0,
          seconds: typeof data.seconds === 'number' ? data.seconds : 0,
          audio: data.audio === true,
        })
        return
      }
      if (data.kind === 'cancelled') {
        finish(new ReccError('cancelled', 'Render cancelled.'))
        return
      }
      if (data.kind === 'error') {
        finish(new ReccError('render_failed', String(data.message || 'RECC could not finish the render.')))
        return
      }
      if (data.kind === 'gone') {
        finish(new ReccError('recc_closed', 'RECC was turned off or reloaded. Reload the page and try again.'))
      }
    }

    window.addEventListener('message', onMessage)
    options.signal?.addEventListener('abort', cancel)

    if (options.signal?.aborted) {
      cancel()
      return
    }
    try {
      window.postMessage({ channel: CHANNEL, v: 1, type: 'render', id, job }, window.location.origin)
    } catch (error) {
      finish(new ReccError('send_failed', error instanceof Error ? error.message : 'RECC could not take that job.'))
    }
  })
}
