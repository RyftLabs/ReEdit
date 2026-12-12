/* The page side of the agent bridge that uses RECC instead of REC.
 *
 * RECC is a browser extension, so it cannot hold an MCP server: an MV3 service
 * worker is stopped when it is idle, and it cannot listen on a port. The MCP
 * server therefore lives in tools/mcp-bridge/bridge.mjs on this computer. That
 * bridge finds this tab over 127.0.0.1, and this module carries each request
 * from the tab to RECC with the same messages the Export panel already uses.
 *
 * The operations are the ones in agentOps.ts, so an agent gets the same tools
 * and the same answers with RECC as with REC. Every change is one undo step.
 */

import { makeArrowClip, makeTextClip, nextFreeStart, outputSize, projectDuration } from '../model'
import type { Clip, Project } from '../model'
import { addAgentClip, addAgentModel, getState, updateAgentClip } from '../store'
import { blobToBase64, probeRecc, renderWithRecc, ReccError, type ReccMedia } from './recc'
import { buildRecPlan } from './plan'
import { renderClipSprite } from './sprite'
import {
  AgentFailure,
  describeLayers,
  runAgentOp,
  type AgentHost,
  type AgentLayer,
  type AgentModelFile,
  type AgentRender,
  type AgentRenderArgs,
  type AgentSummary,
} from './agentOps'

/** How often the tab asks the bridge whether an agent is there. */
const POLL_MS = 2000

export type BridgeStatus = {
  /** The bridge program is running and this tab is registered. */
  connected: boolean
  /** RECC answered in this browser. */
  recc: boolean
  reccVersion?: string
  /** The bridge is waiting for an agent to start an MCP session. */
  agent: boolean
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

/** One running agent render. The tab owns it; the bridge only reports it. */
let render: AgentRender | null = null
let renderAbort: AbortController | null = null

/** The bridge that is listening, so the host can push render events. */
let active: ReccAgentBridge | null = null
const pushEvent = (kind: string, snapshot: AgentRender) => active?.sendEvent(kind, snapshot)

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
        'It is drawn in the tab; RECC cannot render a project that holds a 3D layer.',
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
    const merge = (base: Pose, patch?: { azimuth?: number; elevation?: number; distance?: number }): Pose => ({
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
    const info = await probeRecc()
    if (!info) {
      throw new AgentFailure(
        'recc_missing',
        'RECC is not in this browser. Install the extension, or use REC with companion/mcp.py.',
      )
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
    render = { id, state: 'starting', phase: 'media', percent: 0, width, height, fps }
    const update = (patch: Partial<AgentRender>, kind: string) => {
      if (!render || render.id !== id) return
      render = { ...render, ...patch }
      pushEvent(kind, render)
    }

    const assets = state.assets
    void (async () => {
      const media: ReccMedia[] = []
      for (const request of built.media) {
        let blob: Blob | null = null
        if (request.role === 'sprite') {
          const clip = project.clips.find((c) => c.id === request.clipId)
          blob = clip ? await renderClipSprite(clip, project, assets, width, height) : null
        } else {
          blob = assets[request.sourceId]?.file ?? null
        }
        if (!blob) throw new ReccError('missing_media', `Could not read ${request.name}.`)
        media.push({
          assetId: request.assetId,
          kind: request.kind,
          role: request.role,
          mime: blob.type || 'application/octet-stream',
          name: request.name,
          base64: await blobToBase64(blob),
        })
      }
      update({ state: 'running', phase: 'render' }, 'render.progress')
      const done = await renderWithRecc(
        { plan: built.plan, output: args.output?.replace(/\.mp4$/i, '') || 'reedit-agent', media },
        {
          signal: abort.signal,
          onProgress: (progress) =>
            update(
              {
                state: 'running',
                phase: progress.phase,
                percent: progress.percent,
                frame: progress.frame,
                totalFrames: progress.totalFrames,
              },
              'render.progress',
            ),
        },
      )
      update(
        {
          state: 'done',
          phase: 'done',
          percent: 100,
          path: done.filename,
          bytes: done.bytes,
          seconds: done.seconds,
          frame: done.frames,
          totalFrames: done.frames,
        },
        'render.done',
      )
    })()
      .catch((error: unknown) => {
        const cancelled = error instanceof ReccError && error.code === 'cancelled'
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
    render = { ...render, message: 'Stopping RECC…' }
    abort?.abort()
    return render
  },
}

/* ------------------------------------------------------------------ bridge */

type BridgeMessage = {
  type?: string
  id?: string
  op?: string
  args?: Record<string, unknown>
  file?: { name?: string; size?: number; base64?: string }
  kind?: string
  render?: AgentRender
  status?: BridgeStatus
}

/** The bridge address. The page only ever talks to its own computer. */
const BRIDGE_BASE = 'http://127.0.0.1:6972'

export default class ReccAgentBridge {
  private stopped = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private busy = false
  private status: BridgeStatus = { connected: false, recc: false, agent: false }
  private listeners = new Set<(status: BridgeStatus) => void>()

  start(): () => void {
    void this.poll()
    return () => this.stop()
  }

  stop(): void {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.listeners.clear()
  }

  /** The last answer from the bridge, for the Settings card. */
  getStatus(): BridgeStatus {
    return this.status
  }

  /** Called on every poll, so a card can show the state without its own timer. */
  subscribe(listener: (status: BridgeStatus) => void): () => void {
    this.listeners.add(listener)
    listener(this.status)
    return () => this.listeners.delete(listener)
  }

  private setStatus(next: BridgeStatus): void {
    this.status = next
    this.listeners.forEach((listener) => listener(next))
  }

  private schedule(): void {
    if (this.stopped || this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.poll()
    }, POLL_MS)
  }

  private async poll(): Promise<void> {
    if (this.stopped) return
    if (this.busy) {
      this.schedule()
      return
    }
    const info = await probeRecc()
    if (this.stopped) return
    if (!info) {
      this.setStatus({ connected: false, recc: false, agent: false })
      this.schedule()
      return
    }
    this.busy = true
    try {
      const response = await fetch(`${BRIDGE_BASE}/bridge/poll`, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recc: info.version,
          tab: { title: typeof document === 'undefined' ? '' : document.title },
        }),
      })
      if (!response.ok) throw new Error(`bridge answered ${response.status}`)
      const data = (await response.json()) as { requests?: BridgeMessage[]; agent?: boolean }
      this.setStatus({ connected: true, recc: true, reccVersion: info.version, agent: data.agent === true })
      for (const request of data.requests ?? []) await this.handle(request)
    } catch {
      this.setStatus({ connected: false, recc: true, reccVersion: info.version, agent: false })
    } finally {
      this.busy = false
    }
    this.schedule()
  }

  /** Tell the bridge where the render is, so an agent can poll it. */
  sendEvent(kind: string, snapshot: AgentRender): void {
    void this.post('/bridge/event', { kind, render: snapshot })
  }

  private async post(path: string, body: unknown): Promise<boolean> {
    try {
      const response = await fetch(`${BRIDGE_BASE}${path}`, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      return response.ok
    } catch {
      return false
    }
  }

  private async handle(request: BridgeMessage): Promise<void> {
    const id = String(request.id ?? '')
    if (request.type === 'ping') {
      await this.post('/bridge/answer', { id, ok: true, result: { pong: true } })
      return
    }
    if (request.type !== 'request') return
    const op = String(request.op ?? '')
    const args = request.args && typeof request.args === 'object' ? request.args : {}
    try {
      let file: AgentModelFile | undefined
      if (op === 'add3d') file = this.fileOf(request.file)
      const result = await runAgentOp(op, args, host, file)
      await this.post('/bridge/answer', { id, ok: true, result })
    } catch (error) {
      const code = error instanceof AgentFailure ? error.code : error instanceof ReccError ? error.code : 'tab_error'
      const message = error instanceof Error ? error.message : 'The ReEdit tab could not do that.'
      await this.post('/bridge/answer', { id, ok: false, error: code, message })
    }
  }

  /** The bridge sends a model file as base64, because it is JSON on the wire. */
  private fileOf(file: BridgeMessage['file']): AgentModelFile {
    if (!file || typeof file.base64 !== 'string' || !file.base64) {
      throw new AgentFailure('no_file', 'The bridge did not send the model file.')
    }
    const binary = atob(file.base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    const blob = new Blob([bytes], { type: 'application/octet-stream' })
    return { name: typeof file.name === 'string' && file.name ? file.name : 'model.glb', size: blob.size, blob }
  }
}

/*
 * The editor page starts the bridge once and stops it on unmount. Starting it
 * again (a hot reload, or React's dev double mount) replaces the old one.
 */
export function startReccAgentBridge(): () => void {
  if (active) active.stop()
  const bridge = new ReccAgentBridge()
  active = bridge
  const stop = bridge.start()
  return () => {
    stop()
    if (active === bridge) active = null
  }
}

/** The bridge that is running, for the Settings card. */
export function currentReccAgentBridge(): ReccAgentBridge | null {
  return active
}
