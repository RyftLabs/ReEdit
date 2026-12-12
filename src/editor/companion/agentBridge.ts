/* The tab's side of the agent (MCP) channel.
 *
 * Freebuff Desktop talks to companion/mcp.py, which talks to REC, which talks to
 * this bridge. The project and its media never leave IndexedDB: REC only sends
 * requests, this file runs them against the editor store, and every change is
 * one undo step.
 *
 * If REC is not paired, or not running, the bridge is idle. It retries quietly.
 */

import { makeArrowClip, makeTextClip, nextFreeStart, outputSize, projectDuration } from '../model'
import type { Clip, Project } from '../model'
import { addAgentClip, addAgentModel, getState, updateAgentClip } from '../store'
import { loadPairing, renderOnDevice, RecError } from './client'
import { buildRecPlan, REC_PROTOCOL } from './plan'
import {
  AgentFailure,
  describeLayers,
  runAgentOp,
  type AgentLayer,
  type AgentRender,
  type AgentRenderArgs,
  type AgentSummary,
  type AgentHost,
  type AgentModelFile,
  type CameraPoseArgs,
} from './agentOps'
import { renderClipSprite } from './sprite'

const RETRY_MS = 5000
const FILE_TIMEOUT_MS = 60_000

type PendingFile = {
  id: string
  name: string
  size: number
  chunks: BlobPart[]
  received: number
  resolve: (file: AgentModelFile) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

const summaryOf = (project: Project): AgentSummary => ({
  name: project.name,
  aspect: project.aspect,
  fps: project.fps,
  duration: Math.round(projectDuration(project) * 1000) / 1000,
  layerCount: project.clips.length,
})

const layerOf = (clip: Clip, project: Project): AgentLayer => ({
  id: clip.id,
  type: clip.kind,
  track: project.tracks.find((track) => track.id === clip.trackId)?.name ?? clip.trackId,
  start: Math.round(clip.start * 1000) / 1000,
  duration: Math.round(clip.duration * 1000) / 1000,
  name: clip.name,
})

const seconds = (value: number) => `${Math.round(value * 100) / 100}s`

/** One running agent render. The tab owns the job; REC only reports it. */
let render: AgentRender | null = null
let renderAbort: AbortController | null = null

/** The bridge that is currently listening, so the host can push render events. */
let active: AgentBridge | null = null
const pushEvent = (kind: string, snapshot: AgentRender) => active?.sendEvent(kind, snapshot)

export default class AgentBridge {
  private ws: WebSocket | null = null
  private stopped = false
  private retry: ReturnType<typeof setTimeout> | null = null
  private file: PendingFile | null = null

  start(): () => void {
    this.connect()
    return () => this.stop()
  }

  stop(): void {
    this.stopped = true
    if (this.retry) clearTimeout(this.retry)
    this.retry = null
    this.dropFile(new Error('The bridge stopped.'))
    const ws = this.ws
    this.ws = null
    if (ws) {
      try {
        ws.close()
      } catch {
        /* already closed */
      }
    }
  }

  /* ------------------------------------------------------------ connection */

  private connect(): void {
    if (this.stopped) return
    const pairing = loadPairing()
    if (!pairing) {
      this.scheduleRetry()
      return
    }
    let socket: WebSocket
    try {
      socket = new WebSocket(`ws://127.0.0.1:${pairing.port}/rec/ws?token=${encodeURIComponent(pairing.token)}`)
    } catch {
      this.scheduleRetry()
      return
    }
    socket.binaryType = 'arraybuffer'
    this.ws = socket

    socket.addEventListener('open', () => {
      this.send({ type: 'hello', protocol: REC_PROTOCOL, app: 'reedit', appVersion: '2.0.0', role: 'page' })
    })
    socket.addEventListener('message', (event) => this.onMessage(event))
    socket.addEventListener('close', () => {
      this.ws = null
      this.dropFile(new Error('REC closed the connection.'))
      this.scheduleRetry()
    })
    socket.addEventListener('error', () => {
      /* close follows; the retry is set there */
    })
  }

  private scheduleRetry(): void {
    if (this.stopped || this.retry) return
    this.retry = setTimeout(() => {
      this.retry = null
      this.connect()
    }, RETRY_MS)
  }

  /** Tell REC where the render is, so an agent can poll it. */
  sendEvent(kind: string, snapshot: AgentRender): void {
    this.send({ type: 'page.event', kind, render: snapshot })
  }

  private send(payload: Record<string, unknown>): boolean {
    const ws = this.ws
    if (!ws || ws.readyState !== WebSocket.OPEN) return false
    try {
      ws.send(JSON.stringify(payload))
      return true
    } catch {
      return false
    }
  }

  /* -------------------------------------------------------------- messages */

  private onMessage(event: MessageEvent): void {
    if (typeof event.data !== 'string') {
      if (this.file && event.data instanceof ArrayBuffer) {
        this.file.chunks.push(event.data)
        this.file.received += event.data.byteLength
      }
      return
    }
    let message: Record<string, unknown>
    try {
      message = JSON.parse(event.data) as Record<string, unknown>
    } catch {
      return
    }
    switch (message.type) {
      case 'welcome':
        return
      case 'page.request':
        void this.onRequest(String(message.id ?? ''), String(message.op ?? ''), message.args)
        return
      case 'page.file.begin':
        if (this.file && this.file.id === message.id) {
          this.file.name = typeof message.name === 'string' ? message.name : this.file.name
          this.file.size = typeof message.size === 'number' ? message.size : this.file.size
        }
        return
      case 'page.file.end':
        this.finishFile(message)
        return
      default:
        return
    }
  }

  private async onRequest(id: string, op: string, rawArgs: unknown): Promise<void> {
    const args = rawArgs && typeof rawArgs === 'object' ? (rawArgs as Record<string, unknown>) : {}
    try {
      let file: AgentModelFile | undefined
      if (op === 'add3d') file = await this.pullFile(id)
      const result = await runAgentOp(op, args, host, file)
      this.send({ type: 'page.response', id, ok: true, result })
    } catch (error) {
      const code = error instanceof AgentFailure ? error.code : error instanceof RecError ? error.code : 'tab_error'
      const message =
        error instanceof Error ? error.message : 'The ReEdit tab could not do that.'
      this.send({ type: 'page.response', id, ok: false, error: code, message })
    }
  }

  /* ------------------------------------------------------------ file pull */

  private pullFile(id: string): Promise<AgentModelFile> {
    this.dropFile(new Error('A newer request replaced this one.'))
    return new Promise<AgentModelFile>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.dropFile(new Error('REC did not finish sending the model file.'))
      }, FILE_TIMEOUT_MS)
      this.file = { id, name: 'model.glb', size: 0, chunks: [], received: 0, resolve, reject, timer }
      // The file bytes follow this pull, but only because REC holds them.
      this.send({ type: 'page.file.pull', id })
    })
  }

  private finishFile(message: Record<string, unknown>): void {
    const pending = this.file
    if (!pending) return
    this.file = null
    clearTimeout(pending.timer)
    if (message.id !== pending.id) {
      pending.reject(new Error('REC sent a file for a different request.'))
      return
    }
    const bytes = typeof message.bytes === 'number' ? message.bytes : pending.received
    if (bytes !== pending.received) {
      pending.reject(new Error(`The model file arrived incomplete (${pending.received} of ${bytes} bytes).`))
      return
    }
    const blob = new Blob(pending.chunks, { type: 'application/octet-stream' })
    pending.resolve({ name: pending.name, size: blob.size, blob })
  }

  private dropFile(error: Error): void {
    const pending = this.file
    if (!pending) return
    this.file = null
    clearTimeout(pending.timer)
    pending.reject(error)
  }
}

/* -------------------------------------------------------------------- host */

const host: AgentHost = {
  status: () => {
    const state = getState()
    return {
      title: typeof document === 'undefined' ? '' : document.title,
      project: state.project.name,
      summary: summaryOf(state.project),
    }
  },

  layers: () => describeLayers(getState().project),

  addText: async (args) => {
    const state = getState()
    const start = nextFreeStart(state.project, 'text', args.start, args.duration)
    const clip = makeTextClip(start, { text: args.text, x: args.x, y: args.y }, args.duration)
    addAgentClip(clip)
    const project = getState().project
    return {
      changed: `Text layer "${clip.name}" added on the Text track at ${seconds(start)} for ${seconds(args.duration)}.`,
      layer: layerOf(clip, project),
      undo: 'One undo step. Ctrl+Z takes it back.',
    }
  },

  addArrow: async (args) => {
    const state = getState()
    const start = nextFreeStart(state.project, 'overlay', args.start, args.duration)
    const clip = makeArrowClip(
      start,
      { x1: args.fromX, y1: args.fromY, x2: args.toX, y2: args.toY },
      args.duration,
    )
    addAgentClip(clip)
    const project = getState().project
    return {
      changed: `Arrow added on the Overlay track at ${seconds(start)} for ${seconds(args.duration)}.`,
      layer: layerOf(clip, project),
      undo: 'One undo step. Ctrl+Z takes it back.',
    }
  },

  addModel: async (file: AgentModelFile, args) => {
    const named = new File([file.blob], file.name, { type: 'application/octet-stream' })
    const added = await addAgentModel(named, {
      trackId: args.track,
      start: args.start,
      duration: args.duration,
    })
    if (!added) {
      throw new AgentFailure(
        'bad_model',
        `${file.name} could not be read as a 3D model. Send a .glb, .gltf or .obj file that the tab can open.`,
      )
    }
    const project = getState().project
    const meshes = added.parsed.meshes
    return {
      changed:
        `3D layer "${added.clip.name}" added at ${seconds(added.clip.start)} for ${seconds(added.clip.duration)} ` +
        `(${meshes} mesh${meshes === 1 ? '' : 'es'}, ${added.parsed.triangles} triangles). ` +
        'It is drawn in the tab; REC cannot render a project that holds a 3D layer.',
      layer: layerOf(added.clip, project),
      undo: 'One undo step. Ctrl+Z takes it back.',
    }
  },

  setCamera: async (args) => {
    const state = getState()
    const clip = state.project.clips.find((c) => c.id === args.layerId)
    if (!clip) {
      throw new AgentFailure('not_found', `No layer with id ${args.layerId}. Call project_info for the ids.`)
    }
    if (clip.kind !== 'model' || !clip.model) {
      throw new AgentFailure('not_3d', `Layer ${args.layerId} is a ${clip.kind} layer, not a 3D layer.`)
    }
    type Pose = { azimuth: number; elevation: number; distance: number }
    const merge = (base: Pose, patch?: CameraPoseArgs): Pose => ({
      azimuth: patch?.azimuth ?? base.azimuth,
      elevation: patch?.elevation ?? base.elevation,
      distance: patch?.distance ?? base.distance,
    })
    updateAgentClip(args.layerId, (next) => {
      if (!next.model) return
      next.model.cameraStart = merge(next.model.cameraStart, args.start)
      if (args.end) {
        next.model.cameraEnd = merge(next.model.cameraEnd, args.end)
        next.model.cameraMove = true
      }
      if (args.easing) next.model.easing = args.easing as typeof next.model.easing
    })
    const after = getState().project.clips.find((c) => c.id === args.layerId) ?? clip
    const model = after.model
    const started = `${model?.cameraStart.azimuth}°, ${model?.cameraStart.elevation}°, distance ${model?.cameraStart.distance}`
    const ended = `${model?.cameraEnd.azimuth}°, ${model?.cameraEnd.elevation}°, distance ${model?.cameraEnd.distance}`
    return {
      changed: model?.cameraMove
        ? `Camera of "${after.name}" moves from ${started} to ${ended} with ${model.easing}.`
        : `Camera of "${after.name}" starts at ${started}.`,
      layer: layerOf(after, getState().project),
      undo: 'One undo step. Ctrl+Z takes it back.',
    }
  },

  setTurntable: async (args) => {
    const state = getState()
    const clip = state.project.clips.find((c) => c.id === args.layerId)
    if (!clip) {
      throw new AgentFailure('not_found', `No layer with id ${args.layerId}. Call project_info for the ids.`)
    }
    if (clip.kind !== 'model' || !clip.model) {
      throw new AgentFailure('not_3d', `Layer ${args.layerId} is a ${clip.kind} layer, not a 3D layer.`)
    }
    updateAgentClip(args.layerId, (next) => {
      if (!next.model) return
      next.model.turntable = args.on
      if (args.degreesPerSecond != null) next.model.turntableSpeed = args.degreesPerSecond
    })
    const after = getState().project.clips.find((c) => c.id === args.layerId) ?? clip
    const speed = after.model?.turntableSpeed ?? 0
    return {
      changed: args.on
        ? `Turntable on for "${after.name}" at ${speed}°/s.`
        : `Turntable off for "${after.name}".`,
      layer: layerOf(after, getState().project),
      undo: 'One undo step. Ctrl+Z takes it back.',
    }
  },

  startRender: async (args: AgentRenderArgs) => {
    if (render && (render.state === 'starting' || render.state === 'running')) {
      throw new AgentFailure('busy', 'The tab is already rendering. Wait for it, or cancel it first.')
    }
    const pairing = loadPairing()
    if (!pairing) {
      throw new AgentFailure('not_paired', 'This tab is not paired with REC. Pair it in Export → Render on device.')
    }
    const state = getState()
    const project = state.project
    const fallback = outputSize(project.aspect, 1080)
    const width = args.width ?? fallback.w
    const height = args.height ?? fallback.h
    const fps = args.fps ?? project.fps
    const quality = args.quality ?? 0.65
    const built = buildRecPlan(project, state.assets, { width, height, fps, quality })
    if (built.blocked) {
      throw new AgentFailure('blocked', built.blocked)
    }

    const id = `agent-${Date.now().toString(36)}`
    const abort = new AbortController()
    renderAbort = abort
    render = { id, state: 'starting', phase: 'connect', percent: 0, width, height, fps }
    const update = (patch: Partial<AgentRender>, kind: string) => {
      if (!render || render.id !== id) return
      render = { ...render, ...patch }
      pushEvent(kind, render)
    }

    const assets = state.assets
    void renderOnDevice({
      pairing,
      plan: built.plan,
      media: built.media,
      output: args.output?.replace(/\.mp4$/i, '') || 'reedit-agent',
      signal: abort.signal,
      getBlob: async (request) => {
        if (request.role === 'sprite') {
          const clip = project.clips.find((c) => c.id === request.clipId)
          if (!clip) return null
          return renderClipSprite(clip, project, assets, width, height)
        }
        return assets[request.sourceId]?.file ?? null
      },
      onPhase: (phase, detail) => update({ phase, message: detail }, 'render.progress'),
      onUpload: (sent, total) =>
        update({ phase: 'upload', percent: total > 0 ? (sent / total) * 100 : 0 }, 'render.progress'),
      onProgress: (progress) =>
        update(
          {
            state: 'running',
            phase: 'render',
            percent: progress.percent,
            frame: progress.frame,
            totalFrames: progress.totalFrames,
            etaSeconds: progress.etaSeconds,
          },
          'render.progress',
        ),
    })
      .then((result) => {
        update(
          {
            state: 'done',
            phase: 'done',
            percent: 100,
            path: result.path,
            bytes: result.bytes,
            seconds: result.seconds,
            frame: result.frames,
            totalFrames: result.frames,
            etaSeconds: 0,
          },
          'render.done',
        )
      })
      .catch((error: unknown) => {
        const cancelled = error instanceof RecError && error.code === 'cancelled'
        update(
          {
            state: cancelled ? 'cancelled' : 'error',
            phase: cancelled ? 'cancelled' : 'error',
            message: error instanceof Error ? error.message : 'The render failed.',
          },
          cancelled ? 'render.cancelled' : 'render.error',
        )
      })
      .finally(() => {
        if (renderAbort === abort) renderAbort = null
      })

    return { ...render, warnings: built.warnings }
  },

  renderState: () => render,

  cancelRender: () => {
    if (!render || (render.state !== 'starting' && render.state !== 'running')) {
      throw new AgentFailure('no_render', 'No render is running in the tab, so there is nothing to cancel.')
    }
    const abort = renderAbort
    render = { ...render, message: 'Stopping ffmpeg…' }
    abort?.abort()
    return render
  },
}

/*
 * The editor page starts the bridge once and stops it on unmount. Starting it
 * again (a hot reload, or React's dev double mount) replaces the old one, so the
 * tab never holds two agent connections to the same REC.
 */
export function startAgentBridge(): () => void {
  if (active) active.stop()
  const bridge = new AgentBridge()
  active = bridge
  const stop = bridge.start()
  return () => {
    stop()
    if (active === bridge) active = null
  }
}
