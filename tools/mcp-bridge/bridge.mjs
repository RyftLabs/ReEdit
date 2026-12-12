#!/usr/bin/env node
/* ReEdit MCP bridge: an MCP server that drives ReEdit through RECC.
 *
 * RECC is a Chrome/Edge extension. A Manifest V3 extension cannot hold an MCP
 * server: its service worker is stopped when idle and it cannot listen on a
 * port. So this small program is the MCP server. It speaks Model Context
 * Protocol on stdin and stdout, and it talks to the open ReEdit tab over
 * 127.0.0.1. The tab carries each request to RECC, which renders in its
 * offscreen document. No Python and no ffmpeg are needed.
 *
 *   node tools/mcp-bridge/bridge.mjs
 *   node tools/mcp-bridge/bridge.mjs --port 6972 --token <token>
 *
 * The tab polls POST /bridge/poll every two seconds. A request waits in a queue
 * until the tab takes it, and the answer comes back on POST /bridge/answer.
 * Only 127.0.0.1 is used. Node 18 or newer, standard library only.
 */

import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const SERVER_NAME = 'reedit-recc-bridge'
const SERVER_VERSION = '1.0.0'
const DEFAULT_PROTOCOL = '2025-06-18'
const SUPPORTED_PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05']
const DEFAULT_PORT = 6972
const PORT_TRIES = 8
const TOOL_TIMEOUT = 60_000
const RENDER_TIMEOUT = 30 * 60_000
const TAB_STALE_MS = 15_000
const MAX_FILE_BYTES = 256 * 1024 * 1024
const MODEL_EXTENSIONS = ['.glb', '.gltf', '.obj']
/** The page origins that may call this bridge. */
const ALLOWED_ORIGINS = new Set([
  'https://edit.freebuff.site',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
])

const INSTRUCTIONS =
  'ReEdit is a video editor that runs in a browser tab. Projects and media live in the tab, ' +
  'so every tool here needs an open ReEdit tab with the RECC extension on this computer. ' +
  'RECC renders in the background and saves the MP4 to the Downloads folder. ' +
  'Each tool that changes the project is one undo step in the tab.'

const log = (message) => process.stderr.write(`reedit-bridge: ${message}\n`)

class ToolError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

/* ------------------------------------------------------------------- state */

/** The last tab that polled, and when. */
let tab = null
let tabSeenAt = 0
/** The agent is in an MCP session, so the tab shows it as connected. */
let agentActive = false
/** Requests waiting for the tab: id -> {resolve, reject, timer, op}. */
const waiting = new Map()
/** The last render state the tab reported, for render_progress. */
let lastRender = null
let nextId = 1

const newId = () => `r${nextId++}`

function tabIsFresh() {
  return tab !== null && Date.now() - tabSeenAt < TAB_STALE_MS
}

function askTab(op, args, timeout = TOOL_TIMEOUT, file = null) {
  if (!tabIsFresh()) {
    return Promise.reject(
      new ToolError(
        'no_tab',
        'No ReEdit tab is connected to the bridge. Open ReEdit with the RECC extension on, ' +
          'keep the tab open, and try again.',
      ),
    )
  }
  const id = newId()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      waiting.delete(id)
      reject(new ToolError('timeout', `The ReEdit tab did not answer in ${Math.round(timeout / 1000)} seconds.`))
    }, timeout)
    waiting.set(id, { resolve, reject, timer, op })
    tab.queue.push(file ? { type: 'request', id, op, args, file } : { type: 'request', id, op, args })
  })
}

/* -------------------------------------------------------------------- http */

function corsHeaders(origin) {
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return {}
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  }
}

function send(res, status, body, origin) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    ...corsHeaders(origin),
  })
  res.end(text)
}

function readBody(req, limit = 400 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new ToolError('too_big', 'That request is too large for the bridge.'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        resolve(text ? JSON.parse(text) : {})
      } catch {
        reject(new ToolError('bad_json', 'The bridge got a body that is not JSON.'))
      }
    })
    req.on('error', reject)
  })
}

function handleHttp(req, res) {
  const origin = req.headers.origin
  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders(origin))
    res.end()
    return
  }
  if (req.method !== 'POST') {
    send(res, 405, { ok: false, error: 'method' }, origin)
    return
  }
  const path = (req.url || '').split('?')[0]
  readBody(req)
    .then((body) => {
      if (path === '/bridge/poll') {
        if (!tab) tab = { queue: [] }
        tabSeenAt = Date.now()
        tab.recc = typeof body.recc === 'string' ? body.recc : ''
        tab.title = body.tab && typeof body.tab.title === 'string' ? body.tab.title : ''
        const requests = tab.queue.splice(0, tab.queue.length)
        send(res, 200, { ok: true, agent: agentActive, requests }, origin)
        return
      }
      if (path === '/bridge/answer') {
        const id = String(body.id || '')
        const pending = waiting.get(id)
        if (!pending) {
          send(res, 200, { ok: true, ignored: true }, origin)
          return
        }
        waiting.delete(id)
        clearTimeout(pending.timer)
        if (body.ok) pending.resolve(body.result && typeof body.result === 'object' ? body.result : {})
        else pending.reject(new ToolError(String(body.error || 'tab_error'), String(body.message || 'The tab refused that.')))
        send(res, 200, { ok: true }, origin)
        return
      }
      if (path === '/bridge/event') {
        const render = body.render && typeof body.render === 'object' ? body.render : null
        if (render) lastRender = render
        send(res, 200, { ok: true }, origin)
        return
      }
      if (path === '/bridge/status') {
        send(
          res,
          200,
          {
            ok: true,
            tab: tabIsFresh() ? { title: tab.title, recc: tab.recc } : null,
            agent: agentActive,
          },
          origin,
        )
        return
      }
      send(res, 404, { ok: false, error: 'not_found' }, origin)
    })
    .catch((error) => {
      send(res, 400, { ok: false, error: error.code || 'bad_request', message: error.message }, origin)
    })
}

function listen(server, port, tries) {
  return new Promise((resolve, reject) => {
    let attempt = 0
    const tryPort = (candidate) => {
      const onError = (error) => {
        server.removeListener('listening', onListening)
        if (error.code === 'EADDRINUSE' && attempt < tries - 1) {
          attempt += 1
          tryPort(candidate + 1)
          return
        }
        reject(error)
      }
      const onListening = () => {
        server.removeListener('error', onError)
        resolve(candidate)
      }
      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(candidate, '127.0.0.1')
    }
    tryPort(port)
  })
}

/* ------------------------------------------------------------------- tools */

const number = (args, key, low, high, fallback) => {
  const value = args[key]
  if (value == null) return fallback
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new ToolError('bad_args', `${key} must be a number.`)
  return Math.max(low, Math.min(high, value))
}

const text = (args, key) => {
  const value = args[key]
  if (typeof value !== 'string' || !value.trim()) throw new ToolError('bad_args', `${key} must be some text.`)
  return value
}

const clean = (payload) => Object.fromEntries(Object.entries(payload).filter(([, value]) => value != null))

function pose(args, key) {
  const value = args[key]
  if (value == null) return null
  if (typeof value !== 'object') throw new ToolError('bad_args', `${key} must be an object with azimuth, elevation and distance.`)
  const out = {}
  for (const field of ['azimuth', 'elevation', 'distance']) {
    if (value[field] == null) continue
    if (typeof value[field] !== 'number' || !Number.isFinite(value[field])) {
      throw new ToolError('bad_args', `${key}.${field} must be a number.`)
    }
    out[field] = value[field]
  }
  if (!Object.keys(out).length) throw new ToolError('bad_args', `${key} needs at least one of azimuth, elevation or distance.`)
  return out
}

/** Read a model file here, because the tab cannot open a path on disk. */
function readModel(path) {
  const full = resolve(path)
  const lower = full.toLowerCase()
  if (!MODEL_EXTENSIONS.some((extension) => lower.endsWith(extension))) {
    throw new ToolError('bad_file_type', 'The model must be a .glb, .gltf or .obj file.')
  }
  let bytes
  try {
    bytes = readFileSync(full)
  } catch {
    throw new ToolError('file_missing', `The bridge could not read ${full}.`)
  }
  if (!bytes.length) throw new ToolError('file_empty', `${full} is empty.`)
  if (bytes.length > MAX_FILE_BYTES) throw new ToolError('file_too_big', `${full} is larger than 256 MB.`)
  return { name: full.split(/[\\/]/).pop(), size: bytes.length, base64: bytes.toString('base64') }
}

function renderArgs(args) {
  const out = {}
  if (args.width != null) {
    const width = Math.round(number(args, 'width', 16, 4096))
    out.width = width - (width % 2)
  }
  if (args.height != null) {
    const height = Math.round(number(args, 'height', 16, 4096))
    out.height = height - (height % 2)
  }
  if (args.fps != null) out.fps = Math.round(number(args, 'fps', 1, 120))
  if (args.quality != null) out.quality = number(args, 'quality', 0, 1)
  if (args.output != null) out.output = text(args, 'output').replace(/[\\/]+/g, '-')
  out.wait = args.wait !== false
  return out
}

const TOOLS = [
  {
    name: 'reedit_status',
    description:
      'Show the ReEdit tab that is connected to the bridge: its page title, project name, length and ' +
      'layer count, and the RECC version. Call this first. If no tab is listed, ask the user to open ' +
      'ReEdit with the RECC extension on.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'project_info',
    description:
      'List every layer in the open ReEdit project: id, type, track name, start, duration and name, ' +
      'plus the project name, aspect, frame rate and length.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'add_3d_layer',
    description:
      'Add a 3D object layer from a file on this computer (.glb, .gltf or .obj). The bridge reads the ' +
      'file and gives it to the tab; the tab draws it with WebGL. A 3D layer stays in the tab: the ' +
      'in-tab export can render it, RECC cannot.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path to a .glb, .gltf or .obj file on this computer.' },
        track: { type: 'string', description: 'Track id to put it on, for example "overlay". Default "video".' },
        start: { type: 'number', description: 'Start time in seconds. Default: the first free spot on that track.' },
        duration: { type: 'number', description: 'Length in seconds. Default 6.' },
      },
      required: ['path'],
      additionalProperties: false,
    },
  },
  {
    name: 'add_text',
    description: 'Add a text layer to the open project. One undo step in the tab.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'The words to show.' },
        start: { type: 'number', description: 'Start time in seconds. Default 0.' },
        duration: { type: 'number', description: 'Length in seconds. Default 4.' },
        x: { type: 'number', description: 'Horizontal position, 0 is the left edge, 1 the right. Default 0.5.' },
        y: { type: 'number', description: 'Vertical position, 0 is the top edge, 1 the bottom. Default 0.5.' },
      },
      required: ['text'],
      additionalProperties: false,
    },
  },
  {
    name: 'add_arrow',
    description: 'Add an arrow from one point of the frame to another. One undo step in the tab.',
    inputSchema: {
      type: 'object',
      properties: {
        fromX: { type: 'number', description: 'Arrow tail, 0 to 1 across the frame.' },
        fromY: { type: 'number', description: 'Arrow tail, 0 to 1 down the frame.' },
        toX: { type: 'number', description: 'Arrow head, 0 to 1 across the frame.' },
        toY: { type: 'number', description: 'Arrow head, 0 to 1 down the frame.' },
        start: { type: 'number', description: 'Start time in seconds. Default 0.' },
        duration: { type: 'number', description: 'Length in seconds. Default 4.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'set_camera',
    description:
      'Move the camera of a 3D layer. Give a start pose, an end pose, or both to animate the move. ' +
      'Azimuth and elevation are degrees; distance is a multiplier on the framed distance, so 0.8 is ' +
      'closer and 1.2 is further. One undo step in the tab.',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: { type: 'string', description: 'Id of the 3D layer, from project_info.' },
        start: {
          type: 'object',
          properties: { azimuth: { type: 'number' }, elevation: { type: 'number' }, distance: { type: 'number' } },
          additionalProperties: false,
        },
        end: {
          type: 'object',
          properties: { azimuth: { type: 'number' }, elevation: { type: 'number' }, distance: { type: 'number' } },
          additionalProperties: false,
        },
        easing: {
          type: 'string',
          enum: ['linear', 'easeIn', 'easeOut', 'easeInOut', 'smooth'],
          description: 'How the move eases. Default easeInOut.',
        },
      },
      required: ['layerId'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_turntable',
    description: 'Turn the turntable of a 3D layer on or off. One undo step in the tab.',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: { type: 'string', description: 'Id of the 3D layer, from project_info.' },
        on: { type: 'boolean', description: 'true turns the turntable on, false turns it off.' },
        degreesPerSecond: { type: 'number', description: 'Speed in degrees per second. Default keeps the current speed.' },
      },
      required: ['layerId', 'on'],
      additionalProperties: false,
    },
  },
  {
    name: 'render',
    description:
      'Render the open project with RECC in the background and save the MP4 to the Downloads folder. ' +
      'With wait true (the default) the call returns when the file is saved. With wait false it ' +
      'returns at once and you poll render_progress. REFUSES a project that holds a 3D layer, because ' +
      'RECC cannot draw WebGL; use the in-tab export for those.',
    inputSchema: {
      type: 'object',
      properties: {
        width: { type: 'number', description: 'Frame width in pixels. Default: the tab\'s pick.' },
        height: { type: 'number', description: 'Frame height in pixels. Default: the tab\'s pick.' },
        fps: { type: 'number', description: 'Frames per second. Default: the project\'s rate.' },
        quality: { type: 'number', description: '0 to 1. Higher is larger and sharper. Default 0.65.' },
        output: { type: 'string', description: 'File name for the MP4, without a folder.' },
        wait: { type: 'boolean', description: 'true waits for the file, false returns at once. Default true.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'render_progress',
    description: 'Report the state of the last render: state, percent, frame, file name and errors.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'cancel_render',
    description: 'Stop the running render. RECC stops the job and keeps no file.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { idempotentHint: true },
  },
]

async function callTool(name, args) {
  switch (name) {
    case 'reedit_status': {
      const tabStatus = await askTab('status', {})
      return {
        bridge: { version: SERVER_VERSION, recc: tab.recc || 'unknown' },
        tab: tabStatus.tab || null,
      }
    }
    case 'project_info':
      return askTab('project', {})
    case 'add_text':
      return askTab(
        'addtext',
        clean({
          text: text(args, 'text'),
          start: number(args, 'start', 0, 3600),
          duration: number(args, 'duration', 0.2, 600),
          x: number(args, 'x', 0, 1),
          y: number(args, 'y', 0, 1),
        }),
      )
    case 'add_arrow':
      return askTab(
        'addarrow',
        clean({
          fromX: number(args, 'fromX', 0, 1),
          fromY: number(args, 'fromY', 0, 1),
          toX: number(args, 'toX', 0, 1),
          toY: number(args, 'toY', 0, 1),
          start: number(args, 'start', 0, 3600),
          duration: number(args, 'duration', 0.2, 600),
        }),
      )
    case 'add_3d_layer': {
      const file = readModel(text(args, 'path'))
      return askTab(
        'add3d',
        clean({
          name: file.name,
          track: typeof args.track === 'string' ? args.track : undefined,
          start: number(args, 'start', 0, 3600),
          duration: number(args, 'duration', 0.2, 600),
        }),
        TOOL_TIMEOUT,
        file,
      )
    }
    case 'set_camera': {
      const payload = { layerId: text(args, 'layerId') }
      const start = pose(args, 'start')
      const end = pose(args, 'end')
      if (start) payload.start = start
      if (end) payload.end = end
      if (!start && !end) throw new ToolError('bad_args', 'Give set_camera a start pose, an end pose, or both.')
      if (args.easing != null) payload.easing = String(args.easing)
      return askTab('setcamera', payload)
    }
    case 'set_turntable': {
      if (typeof args.on !== 'boolean') throw new ToolError('bad_args', 'on must be true or false.')
      return askTab(
        'setturntable',
        clean({
          layerId: text(args, 'layerId'),
          on: args.on,
          degreesPerSecond: number(args, 'degreesPerSecond', 0, 360),
        }),
      )
    }
    case 'render': {
      const options = renderArgs(args)
      const started = await askTab('render', options, TOOL_TIMEOUT)
      const snapshot = started.render || null
      if (snapshot) lastRender = snapshot
      if (!options.wait) return { render: snapshot }
      const deadline = Date.now() + RENDER_TIMEOUT
      for (;;) {
        if (lastRender && ['done', 'error', 'cancelled'].includes(lastRender.state)) {
          if (lastRender.state === 'error') {
            throw new ToolError('render_failed', lastRender.message || 'RECC could not finish the render.')
          }
          if (lastRender.state === 'cancelled') throw new ToolError('cancelled', 'The render was cancelled.')
          return { render: lastRender }
        }
        if (Date.now() > deadline) {
          throw new ToolError('timeout', 'The render did not finish in 30 minutes. Poll render_progress.')
        }
        await new Promise((resolve) => setTimeout(resolve, 500))
      }
    }
    case 'render_progress':
      return { render: lastRender }
    case 'cancel_render':
      return askTab('render.cancel', {})
    default:
      throw new ToolError('unknown_tool', `Unknown tool: ${name}`)
  }
}

/* ----------------------------------------------------------------- jsonrpc */

const reply = (id, result, error) => {
  const payload = { jsonrpc: '2.0', id }
  if (error) payload.error = error
  else payload.result = result
  return payload
}

async function handle(message) {
  const method = message.method
  const id = message.id
  const params = message.params && typeof message.params === 'object' ? message.params : {}

  if (id == null && typeof method === 'string' && method.startsWith('notifications/')) return null

  if (method === 'initialize') {
    agentActive = true
    const requested = params.protocolVersion
    const version = SUPPORTED_PROTOCOLS.includes(requested) ? requested : DEFAULT_PROTOCOL
    return reply(id, {
      protocolVersion: version,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      instructions: INSTRUCTIONS,
    })
  }
  if (method === 'ping') return reply(id, {})
  if (method === 'tools/list') return reply(id, { tools: TOOLS })
  if (method === 'tools/call') {
    const name = String(params.name || '')
    const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {}
    if (!TOOLS.some((tool) => tool.name === name)) {
      return reply(id, null, { code: -32602, message: `Unknown tool: ${name}` })
    }
    try {
      const result = await callTool(name, args)
      return reply(id, { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] })
    } catch (error) {
      const code = error instanceof ToolError ? error.code : 'bridge_error'
      const message = error instanceof Error ? error.message : String(error)
      log(`tool ${name} failed: ${message}`)
      return reply(id, { content: [{ type: 'text', text: `${message}\n\n(code: ${code})` }], isError: true })
    }
  }
  if (method === 'resources/list' || method === 'prompts/list') {
    return reply(id, method.startsWith('resources') ? { resources: [] } : { prompts: [] })
  }
  if (id == null) return null
  return reply(id, null, { code: -32601, message: `Method not found: ${method}` })
}

/* -------------------------------------------------------------------- main */

function parseArgs(argv) {
  const out = { port: DEFAULT_PORT, token: '' }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--port') out.port = Number(argv[++i]) || DEFAULT_PORT
    else if (argv[i] === '--token') out.token = String(argv[++i] || '')
  }
  return out
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const token = options.token || randomBytes(16).toString('hex')
  const server = createServer((req, res) => {
    // A page can only reach this bridge from an allowed origin. A program
    // without an Origin header (a test, curl) is allowed, because it is local.
    const origin = req.headers.origin
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' })
      res.end('Origin not allowed')
      return
    }
    handleHttp(req, res)
  })
  const port = await listen(server, options.port, PORT_TRIES)
  log(`listening on http://127.0.0.1:${port} (token ${token.slice(0, 6)}…)`)

  let buffer = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk) => {
    buffer += chunk
    let index
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      if (!line) continue
      let message
      try {
        message = JSON.parse(line)
      } catch {
        process.stdout.write(`${JSON.stringify(reply(null, null, { code: -32700, message: 'Parse error' }))}\n`)
        continue
      }
      if (!message || typeof message !== 'object') {
        process.stdout.write(`${JSON.stringify(reply(null, null, { code: -32600, message: 'Invalid request' }))}\n`)
        continue
      }
      handle(message)
        .then((answer) => {
          if (answer) process.stdout.write(`${JSON.stringify(answer)}\n`)
        })
        .catch((error) => {
          log(`internal error: ${error && error.message}`)
        })
    }
  })
  process.stdin.on('end', () => {
    server.close()
    process.exit(0)
  })
}

main().catch((error) => {
  log(`could not start: ${error && error.message}`)
  process.exit(1)
})
