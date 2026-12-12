/* The operations an AI agent can ask the open tab to do (see companion/mcp.py).
 *
 * This module holds the checking and the answer shape only. It has no store and
 * no browser imports, so a Node test can run it with a fake host. The real host
 * is wired to the editor store in agentBridge.ts, which is what makes every
 * change one undo step.
 *
 * Wire format: REC sends {type:"page.request", id, op, args}; the page answers
 * {type:"page.response", id, ok, result | error, message}. companion/PROTOCOL.md
 * documents it.
 */

export type AgentLayer = {
  id: string
  /** A clip kind: media, text, shape, graphic, svg, poster, arrow or model. */
  type: string
  /** Track name, e.g. "Video 1". */
  track: string
  start: number
  duration: number
  name: string
}

export type AgentSummary = {
  name: string
  aspect: string
  fps: number
  /** Project length in seconds. */
  duration: number
  layerCount: number
}

export type AgentRender = {
  id: string
  state: 'starting' | 'running' | 'done' | 'error' | 'cancelled'
  phase?: string
  percent?: number
  frame?: number
  totalFrames?: number
  etaSeconds?: number | null
  path?: string
  bytes?: number
  seconds?: number
  message?: string
  width?: number
  height?: number
  fps?: number
  /** What REC will not draw exactly as the preview shows it. */
  warnings?: string[]
}

export type AgentModelFile = { name: string; size: number; blob: Blob }

export type AgentChange = {
  /** One short sentence: what the tab now holds. */
  changed: string
  layer: AgentLayer
  /** Always one step, so Ctrl+Z takes the whole change back. */
  undo: string
}

export type CameraPoseArgs = { azimuth?: number; elevation?: number; distance?: number }

export type AgentRenderArgs = {
  width?: number
  height?: number
  fps?: number
  quality?: number
  output?: string
  wait: boolean
}

/** What the bridge must give agentOps. The bridge owns the store and the render. */
export type AgentHost = {
  status(): { title: string; project: string; summary: AgentSummary }
  layers(): AgentLayer[]
  addText(args: { text: string; start: number; duration: number; x: number; y: number }): Promise<AgentChange>
  addArrow(args: {
    fromX: number
    fromY: number
    toX: number
    toY: number
    start: number
    duration: number
  }): Promise<AgentChange>
  addModel(
    file: AgentModelFile,
    args: { start: number; duration: number; track?: string },
  ): Promise<AgentChange>
  setCamera(args: {
    layerId: string
    start?: CameraPoseArgs
    end?: CameraPoseArgs
    easing?: string
  }): Promise<AgentChange>
  setTurntable(args: { layerId: string; on: boolean; degreesPerSecond?: number }): Promise<AgentChange>
  startRender(args: AgentRenderArgs): Promise<AgentRender>
  renderState(): AgentRender | null
  cancelRender(): AgentRender
}

export class AgentFailure extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'AgentFailure'
    this.code = code
  }
}

const EASINGS = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'smooth']

type Range = { min: number; max: number; def?: number }

function num(args: Record<string, unknown>, key: string, range: Range): number | undefined {
  const value = args[key]
  if (value == null) return range.def
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.min(range.max, Math.max(range.min, value))
  }
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Math.min(range.max, Math.max(range.min, Number(value)))
  }
  throw new AgentFailure('bad_args', `${key} must be a number.`)
}

function text(args: Record<string, unknown>, key: string, maxLength: number): string {
  const value = args[key]
  if (typeof value !== 'string' || !value.trim()) {
    throw new AgentFailure('bad_args', `${key} must be some text.`)
  }
  return value.slice(0, maxLength)
}

function pose(value: unknown, key: string): CameraPoseArgs | undefined {
  if (value == null) return undefined
  if (typeof value !== 'object') {
    throw new AgentFailure('bad_args', `${key} must be an object with azimuth, elevation or distance.`)
  }
  const source = value as Record<string, unknown>
  const out: CameraPoseArgs = {}
  for (const field of ['azimuth', 'elevation', 'distance'] as const) {
    const raw = source[field]
    if (raw == null) continue
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      throw new AgentFailure('bad_args', `${key}.${field} must be a number.`)
    }
    out[field] = raw
  }
  if (out.azimuth != null) out.azimuth = Math.min(180, Math.max(-180, out.azimuth))
  if (out.elevation != null) out.elevation = Math.min(85, Math.max(-85, out.elevation))
  if (out.distance != null) out.distance = Math.min(3, Math.max(0.2, out.distance))
  if (!Object.keys(out).length) {
    throw new AgentFailure('bad_args', `${key} needs at least one of azimuth, elevation or distance.`)
  }
  return out
}

/** Run one request from REC. Throws AgentFailure when the request is wrong. */
export async function runAgentOp(
  op: string,
  args: Record<string, unknown>,
  host: AgentHost,
  file?: AgentModelFile,
): Promise<Record<string, unknown>> {
  switch (op) {
    case 'status': {
      const status = host.status()
      return { tab: { title: status.title, project: status.project, ...status.summary } }
    }

    case 'project': {
      const summary = host.status().summary
      return { project: summary, layers: host.layers() }
    }

    case 'addtext': {
      const change = await host.addText({
        text: text(args, 'text', 500),
        start: num(args, 'start', { min: 0, max: 3600, def: 0 }) ?? 0,
        duration: num(args, 'duration', { min: 0.2, max: 600, def: 4 }) ?? 4,
        x: num(args, 'x', { min: 0, max: 1, def: 0.5 }) ?? 0.5,
        y: num(args, 'y', { min: 0, max: 1, def: 0.5 }) ?? 0.5,
      })
      return { ...change }
    }

    case 'addarrow': {
      const change = await host.addArrow({
        fromX: num(args, 'fromX', { min: 0, max: 1, def: 0.3 }) ?? 0.3,
        fromY: num(args, 'fromY', { min: 0, max: 1, def: 0.42 }) ?? 0.42,
        toX: num(args, 'toX', { min: 0, max: 1, def: 0.62 }) ?? 0.62,
        toY: num(args, 'toY', { min: 0, max: 1, def: 0.58 }) ?? 0.58,
        start: num(args, 'start', { min: 0, max: 3600, def: 0 }) ?? 0,
        duration: num(args, 'duration', { min: 0.2, max: 600, def: 4 }) ?? 4,
      })
      return { ...change }
    }

    case 'add3d': {
      if (!file) {
        throw new AgentFailure('no_file', 'REC did not send the model file.')
      }
      const name = typeof args.name === 'string' ? args.name : file.name
      const change = await host.addModel(
        { ...file, name },
        {
          start: num(args, 'start', { min: 0, max: 3600, def: 0 }) ?? 0,
          duration: num(args, 'duration', { min: 0.2, max: 600, def: 6 }) ?? 6,
          track: typeof args.track === 'string' ? args.track : undefined,
        },
      )
      return { ...change }
    }

    case 'setcamera': {
      const layerId = text(args, 'layerId', 120)
      const start = pose(args.start, 'start')
      const end = pose(args.end, 'end')
      if (!start && !end) {
        throw new AgentFailure('bad_args', 'Give set_camera a start pose, an end pose, or both.')
      }
      const easing = typeof args.easing === 'string' ? args.easing : undefined
      if (easing && !EASINGS.includes(easing)) {
        throw new AgentFailure('bad_args', `easing must be one of ${EASINGS.join(', ')}.`)
      }
      return { ...(await host.setCamera({ layerId, start, end, easing })) }
    }

    case 'setturntable': {
      const layerId = text(args, 'layerId', 120)
      if (typeof args.on !== 'boolean') {
        throw new AgentFailure('bad_args', 'on must be true or false.')
      }
      const degreesPerSecond = num(args, 'degreesPerSecond', { min: 0, max: 360 })
      return { ...(await host.setTurntable({ layerId, on: args.on, degreesPerSecond })) }
    }

    case 'render': {
      const width = num(args, 'width', { min: 16, max: 4096 })
      const height = num(args, 'height', { min: 16, max: 4096 })
      const fps = num(args, 'fps', { min: 1, max: 120 })
      const quality = num(args, 'quality', { min: 0, max: 1 })
      const output = typeof args.output === 'string' ? args.output : undefined
      const render = await host.startRender({
        width: width ? Math.round(width / 2) * 2 : undefined,
        height: height ? Math.round(height / 2) * 2 : undefined,
        fps: fps ? Math.round(fps) : undefined,
        quality,
        output,
        wait: args.wait !== false,
      })
      return { render }
    }

    case 'render.state':
      return { render: host.renderState() }

    case 'render.cancel':
      return { render: host.cancelRender() }

    default:
      throw new AgentFailure('unknown_op', `The tab does not know the operation ${JSON.stringify(op)}.`)
  }
}

/** The layers an agent sees for one project. Pure, so it can be tested. */
export function describeLayers(
  project: { clips: { id: string; kind: string; trackId: string; name: string; start: number; duration: number }[]; tracks: { id: string; name: string }[] },
): AgentLayer[] {
  const trackName = new Map(project.tracks.map((track) => [track.id, track.name]))
  return [...project.clips]
    .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id))
    .map((clip) => ({
      id: clip.id,
      type: clip.kind,
      track: trackName.get(clip.trackId) ?? clip.trackId,
      start: Math.round(clip.start * 1000) / 1000,
      duration: Math.round(clip.duration * 1000) / 1000,
      name: clip.name,
    }))
}
