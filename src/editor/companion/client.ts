/* Browser side of REC (ReEdit Companion).
 *
 * Talks to the local Python program over 127.0.0.1: a small HTTP pair step, then
 * one WebSocket for the job. Media is streamed in 256 KB slices so the tab never
 * holds a whole file in memory.
 */

import {
  REC_PORT_END,
  REC_PORT_START,
  REC_PROTOCOL,
  type RecInfo,
  type RecMediaRequest,
  type RecPlan,
  type RecProgress,
  type RecResult,
} from './plan'

const STORAGE_KEY = 'reedit.rec.v1'
const CHUNK = 256 * 1024
const MAX_BUFFERED = 4 * 1024 * 1024
const RENDER_IDLE_TIMEOUT = 180_000

export type RecPairing = { port: number; token: string }

export type RecDiscovery = { port: number; info: RecInfo }

export type RecStatus =
  | { state: 'offline' }
  | { state: 'unpaired'; port: number; info: RecInfo }
  | { state: 'mismatch'; port: number; info: RecInfo }
  | { state: 'unusable'; port: number; info: RecInfo; reason: string }
  | { state: 'ready'; port: number; info: RecInfo }

export class RecError extends Error {
  code: string
  detail?: string

  constructor(code: string, message: string, detail?: string) {
    super(message)
    this.name = 'RecError'
    this.code = code
    this.detail = detail
  }
}

/* --------------------------------------------------------------- pairing */

export function loadPairing(): RecPairing | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<RecPairing>
    if (typeof parsed.port === 'number' && typeof parsed.token === 'string' && parsed.token) {
      return { port: parsed.port, token: parsed.token }
    }
  } catch {
    /* a blocked or broken store just means "not paired" */
  }
  return null
}

export function savePairing(pairing: RecPairing | null): void {
  try {
    if (pairing) localStorage.setItem(STORAGE_KEY, JSON.stringify(pairing))
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------- discovery */

const isRecInfo = (value: unknown): value is RecInfo => {
  const info = value as RecInfo
  return !!info && typeof info === 'object' && info.app === 'rec' && typeof info.protocol === 'number'
}

export async function probePort(port: number, timeoutMs = 450): Promise<RecInfo | null> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const response = await fetch(`http://127.0.0.1:${port}/rec/info`, {
      signal: controller.signal,
      cache: 'no-store',
      mode: 'cors',
      credentials: 'omit',
    })
    clearTimeout(timer)
    if (!response.ok) return null
    const data = (await response.json()) as unknown
    return isRecInfo(data) ? data : null
  } catch {
    return null
  }
}

/** Find a running REC. The remembered port wins, then the fixed range. */
export async function discover(preferred?: number | null): Promise<RecDiscovery | null> {
  const ports: number[] = []
  if (preferred) ports.push(preferred)
  for (let port = REC_PORT_START; port <= REC_PORT_END; port++) {
    if (!ports.includes(port)) ports.push(port)
  }
  const results = await Promise.all(ports.map(async (port) => ({ port, info: await probePort(port) })))
  const found = results.filter((entry): entry is RecDiscovery => entry.info !== null)
  if (!found.length) return null
  const matching = found.filter((entry) => entry.info.protocol === REC_PROTOCOL)
  const pool = matching.length ? matching : found
  return pool.find((entry) => entry.port === preferred) ?? pool.sort((a, b) => a.port - b.port)[0]
}

/** Is this token still the one REC knows? */
export async function verifyToken(port: number, token: string): Promise<boolean> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2500)
    const response = await fetch(`http://127.0.0.1:${port}/rec/verify`, {
      headers: { 'x-rec-token': token },
      signal: controller.signal,
      cache: 'no-store',
      credentials: 'omit',
    })
    clearTimeout(timer)
    return response.ok
  } catch {
    return false
  }
}

export async function checkStatus(pairing: RecPairing | null): Promise<RecStatus> {
  const found = await discover(pairing?.port)
  if (!found) return { state: 'offline' }
  if (found.info.protocol !== REC_PROTOCOL) {
    return { state: 'mismatch', port: found.port, info: found.info }
  }
  if (!found.info.ffmpeg.found) {
    return { state: 'unusable', port: found.port, info: found.info, reason: 'ffmpeg_missing' }
  }
  if (!pairing || pairing.port !== found.port) {
    return { state: 'unpaired', port: found.port, info: found.info }
  }
  if (!(await verifyToken(found.port, pairing.token))) {
    return { state: 'unpaired', port: found.port, info: found.info }
  }
  return { state: 'ready', port: found.port, info: found.info }
}

export async function pairWithCode(port: number, code: string): Promise<{ token: string; version: string; outputDir: string }> {
  let response: Response
  try {
    response = await fetch(`http://127.0.0.1:${port}/rec/pair`, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, protocol: REC_PROTOCOL, app: 'reedit' }),
    })
  } catch {
    throw new RecError('offline', 'REC is not answering on this port. Is it still running?')
  }
  let body: Record<string, unknown> = {}
  try {
    body = (await response.json()) as Record<string, unknown>
  } catch {
    /* an empty or broken body is handled below */
  }
  if (response.ok && typeof body.token === 'string') {
    return {
      token: body.token,
      version: typeof body.version === 'string' ? body.version : 'unknown',
      outputDir: typeof body.outputDir === 'string' ? body.outputDir : '',
    }
  }
  const code_name = typeof body.error === 'string' ? body.error : 'pairing_failed'
  const message = typeof body.message === 'string' ? body.message : 'Pairing failed.'
  throw new RecError(code_name, message)
}

/* ------------------------------------------------------------- websocket */

type ServerMessage = { type?: string } & Record<string, unknown>

class Channel {
  private ws: WebSocket
  private inbox: ServerMessage[] = []
  private waiters: (() => void)[] = []
  closed = false
  failure: RecError | null = null

  constructor(ws: WebSocket) {
    this.ws = ws
    ws.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') return
      try {
        this.inbox.push(JSON.parse(event.data) as ServerMessage)
      } catch {
        return
      }
      this.wake()
    })
    ws.addEventListener('close', () => {
      this.closed = true
      this.wake()
    })
    ws.addEventListener('error', () => {
      this.failure = this.failure ?? new RecError('closed', 'The connection to REC dropped.')
      this.closed = true
      this.wake()
    })
  }

  private wake() {
    const waiters = this.waiters
    this.waiters = []
    waiters.forEach((resolve) => resolve())
  }

  send(payload: Record<string, unknown>): void {
    if (this.closed) throw this.failure ?? new RecError('closed', 'The connection to REC dropped.')
    this.ws.send(JSON.stringify(payload))
  }

  sendBuffer(buffer: ArrayBuffer): void {
    if (this.closed) throw this.failure ?? new RecError('closed', 'The connection to REC dropped.')
    this.ws.send(buffer)
  }

  /** Wait for the next message, or throw when REC went away. */
  async next(timeoutMs: number): Promise<ServerMessage> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const message = this.inbox.shift()
      if (message) return message
      if (this.closed) throw this.failure ?? new RecError('closed', 'REC closed the connection.')
      const remaining = deadline - Date.now()
      if (remaining <= 0) throw new RecError('timeout', 'REC did not answer in time.')
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.min(remaining, 250))
        this.waiters.push(() => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
  }

  async waitFor(types: string[], timeoutMs: number): Promise<ServerMessage> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const message = await this.next(Math.max(250, deadline - Date.now()))
      if (message.type && types.includes(message.type)) return message
      if (message.type === 'error' && !types.includes('error')) {
        throw new RecError(
          typeof message.code === 'string' ? message.code : 'error',
          typeof message.message === 'string' ? message.message : 'REC reported an error.',
          typeof message.detail === 'string' ? message.detail : undefined,
        )
      }
      if (Date.now() > deadline) throw new RecError('timeout', 'REC did not answer in time.')
    }
  }

  async drain(): Promise<void> {
    while (this.ws.bufferedAmount > MAX_BUFFERED) {
      if (this.closed) throw this.failure ?? new RecError('closed', 'The connection to REC dropped.')
      await new Promise((resolve) => setTimeout(resolve, 12))
    }
  }

  close(): void {
    this.closed = true
    try {
      this.ws.close()
    } catch {
      /* ignore */
    }
  }
}

function openSocket(port: number, token: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    let socket: WebSocket
    try {
      socket = new WebSocket(`ws://127.0.0.1:${port}/rec/ws?token=${encodeURIComponent(token)}`)
    } catch {
      reject(new RecError('blocked', 'This page cannot open a local WebSocket.'))
      return
    }
    const timer = setTimeout(() => {
      try {
        socket.close()
      } catch {
        /* ignore */
      }
      reject(new RecError('timeout', 'REC did not accept the connection in time.'))
    }, 6000)
    socket.addEventListener('open', () => {
      clearTimeout(timer)
      resolve(socket)
    })
    socket.addEventListener('error', () => {
      clearTimeout(timer)
      reject(
        new RecError(
          'blocked',
          'The browser blocked the local connection. Open ReEdit from http://localhost:3000 (or the local build) so ws://127.0.0.1 is allowed.',
        ),
      )
    })
  })
}

/* ---------------------------------------------------------------- render */

export type RenderOptions = {
  pairing: RecPairing
  plan: RecPlan
  media: RecMediaRequest[]
  /** Hand back the file (media) or PNG (sprite) for one request. */
  getBlob: (request: RecMediaRequest) => Promise<Blob | null>
  output: string
  onPhase?: (phase: 'connect' | 'prepare' | 'upload' | 'wait' | 'render', detail?: string) => void
  onUpload?: (sent: number, total: number, assetId: string) => void
  onProgress?: (progress: RecProgress) => void
  signal?: AbortSignal
}

const jobId = () => `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

export async function renderOnDevice(options: RenderOptions): Promise<RecResult> {
  const { pairing, plan, media, getBlob, output, onPhase, onUpload, onProgress, signal } = options
  if (signal?.aborted) throw new RecError('cancelled', 'Render cancelled.')

  onPhase?.('connect')
  const ws = await openSocket(pairing.port, pairing.token)
  const channel = new Channel(ws)
  const id = jobId()
  let cancelled = false

  const cancel = () => {
    if (cancelled) return
    cancelled = true
    try {
      channel.send({ type: 'job.cancel', jobId: id })
    } catch {
      /* the socket is already gone */
    }
    if (onPhase) onPhase('wait', 'Stopping ffmpeg…')
  }
  signal?.addEventListener('abort', cancel)

  try {
    // role "render": this socket only carries a job. The agent bridge is the
    // session that REC may ask to read or change the project.
    channel.send({ type: 'hello', protocol: REC_PROTOCOL, app: 'reedit', appVersion: '2.0.0', role: 'render' })
    const greeting = await channel.next(8000)
    if (greeting.type === 'error' || greeting.type === 'hello.rejected') {
      throw new RecError(
        typeof greeting.code === 'string' ? greeting.code : 'protocol_mismatch',
        typeof greeting.message === 'string'
          ? greeting.message
          : `This page speaks protocol ${REC_PROTOCOL} but REC speaks ${String(greeting.protocol ?? '?')}.`,
      )
    }
    if (greeting.type !== 'welcome') {
      throw new RecError('handshake', 'REC did not say hello. Check that REC is the program on that port.')
    }

    onPhase?.('prepare')
    channel.send({
      type: 'job.prepare',
      jobId: id,
      plan,
      media: media.map((item) => ({ assetId: item.assetId, kind: item.kind, size: item.size, role: item.role })),
    })
    await channel.waitFor(['job.ready'], 30_000)

    let uploaded = 0
    const totalBytes = media.reduce((sum, item) => sum + (item.size || 0), 0)
    for (const item of media) {
      if (signal?.aborted) throw new RecError('cancelled', 'Render cancelled.')
      onPhase?.('upload', item.name)
      const blob = await getBlob(item)
      if (!blob) throw new RecError('missing_media', `Could not read ${item.name}.`)
      channel.send({ type: 'upload.begin', jobId: id, assetId: item.assetId, size: blob.size })
      let sent = 0
      for (let offset = 0; offset < blob.size; offset += CHUNK) {
        if (signal?.aborted) throw new RecError('cancelled', 'Render cancelled.')
        const slice = blob.slice(offset, Math.min(offset + CHUNK, blob.size))
        const buffer = await slice.arrayBuffer()
        channel.sendBuffer(buffer)
        sent += buffer.byteLength
        uploaded += buffer.byteLength
        onUpload?.(uploaded, totalBytes, item.assetId)
        await channel.drain()
      }
      channel.send({ type: 'upload.end', jobId: id, assetId: item.assetId })
      await channel.waitFor(['upload.done'], 60_000)
    }

    if (signal?.aborted) throw new RecError('cancelled', 'Render cancelled.')
    onPhase?.('render')
    channel.send({ type: 'job.start', jobId: id, output })
    const started = await channel.waitFor(['job.started'], 30_000)
    if (typeof started.path === 'string') onPhase?.('render', started.path)

    for (;;) {
      const message = await channel.next(RENDER_IDLE_TIMEOUT)
      if (message.type === 'progress') {
        onProgress?.(message as unknown as RecProgress)
        continue
      }
      if (message.type === 'job.done') {
        return message as unknown as RecResult
      }
      if (message.type === 'job.cancelled') {
        throw new RecError('cancelled', 'Render cancelled. REC stopped ffmpeg.')
      }
      if (message.type === 'job.error') {
        throw new RecError(
          typeof message.code === 'string' ? message.code : 'render_failed',
          typeof message.message === 'string' ? message.message : 'REC could not finish this render.',
          typeof message.detail === 'string' ? message.detail : undefined,
        )
      }
      if (message.type === 'error') {
        throw new RecError(
          typeof message.code === 'string' ? message.code : 'error',
          typeof message.message === 'string' ? message.message : 'REC reported an error.',
        )
      }
    }
  } finally {
    signal?.removeEventListener('abort', cancel)
    channel.close()
  }
}
