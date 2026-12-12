#!/usr/bin/env node
/* Check the MCP bridge without a browser.
 *
 *   node tools/mcp-bridge/test.mjs
 *
 * It starts bridge.mjs on a test port, speaks MCP to it on stdin and stdout,
 * and plays the ReEdit tab over HTTP: it polls, answers, and reports a render.
 * That covers the handshake, the tool list, every tool's arguments, the model
 * file path, the render wait, and the cancel.
 */

import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 6990
const BASE = `http://127.0.0.1:${PORT}`
const failures = []
const check = (ok, label, detail = '') => {
  if (ok) console.log(`  ok   ${label}`)
  else {
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`)
    failures.push(label)
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const post = async (path, body) => {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://edit.freebuff.site' },
    body: JSON.stringify(body),
  })
  return { status: response.status, body: await response.json() }
}

const bridge = spawn(process.execPath, [new URL('./bridge.mjs', import.meta.url).pathname, '--port', String(PORT)], {
  stdio: ['pipe', 'pipe', 'pipe'],
})

let buffer = ''
const answers = new Map()
bridge.stdout.setEncoding('utf8')
bridge.stdout.on('data', (chunk) => {
  buffer += chunk
  let index
  while ((index = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, index).trim()
    buffer = buffer.slice(index + 1)
    if (!line) continue
    const message = JSON.parse(line)
    const waiter = answers.get(message.id)
    if (waiter) {
      answers.delete(message.id)
      waiter(message)
    }
  }
})
bridge.stderr.setEncoding('utf8')
bridge.stderr.on('data', (chunk) => process.stderr.write(`  bridge: ${chunk}`))

let nextId = 1
const rpc = (method, params) =>
  new Promise((resolve, reject) => {
    const id = nextId++
    const timer = setTimeout(() => reject(new Error(`${method} timed out`)), 10_000)
    answers.set(id, (message) => {
      clearTimeout(timer)
      resolve(message)
    })
    bridge.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
  })

const call = async (name, args = {}) => {
  const message = await rpc('tools/call', { name, arguments: args })
  const text = message.result?.content?.[0]?.text ?? ''
  return { isError: message.result?.isError === true, text, json: safeJson(text) }
}

const safeJson = (text) => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Play the tab: poll, answer each request with a canned result. */
let stopTab = false
let renderState = null
const seen = []
async function playTab() {
  while (!stopTab) {
    const { body } = await post('/bridge/poll', { recc: '1.0.0', tab: { title: 'Test cut · ReEdit' } })
    for (const request of body.requests ?? []) {
      seen.push(request)
      if (request.op === 'status') {
        await post('/bridge/answer', {
          id: request.id,
          ok: true,
          result: { tab: { title: 'Test cut · ReEdit', project: 'Test cut', duration: 6, layerCount: 2 } },
        })
      } else if (request.op === 'addtext') {
        await post('/bridge/answer', {
          id: request.id,
          ok: true,
          result: { changed: `Text layer "${request.args.text}" added.`, undo: 'One undo step.' },
        })
      } else if (request.op === 'add3d') {
        const bytes = Buffer.from(request.file?.base64 ?? '', 'base64').length
        await post('/bridge/answer', {
          id: request.id,
          ok: true,
          result: { changed: `3D layer "${request.file?.name}" added.`, bytes },
        })
      } else if (request.op === 'render') {
        renderState = { id: 'agent-1', state: 'running', percent: 0, phase: 'render' }
        await post('/bridge/answer', { id: request.id, ok: true, result: { render: renderState } })
        setTimeout(() => {
          renderState = { id: 'agent-1', state: 'done', percent: 100, path: 'test-cut-720p.mp4', bytes: 1234 }
          void post('/bridge/event', { kind: 'render.done', render: renderState })
        }, 400)
      } else if (request.op === 'render.cancel') {
        renderState = { id: 'agent-1', state: 'cancelled' }
        await post('/bridge/answer', { id: request.id, ok: true, result: { render: renderState } })
      } else {
        await post('/bridge/answer', { id: request.id, ok: false, error: 'unknown_op', message: 'no' })
      }
    }
    await sleep(100)
  }
}

const folder = mkdtempSync(join(tmpdir(), 'reedit-bridge-'))
const model = join(folder, 'cube.obj')
writeFileSync(model, 'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n')

try {
  await sleep(600)
  console.log('\nhandshake\n')
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
  check(init.result?.protocolVersion === '2025-06-18', 'initialize answers the protocol', JSON.stringify(init.error))
  check(init.result?.serverInfo?.name === 'reedit-recc-bridge', 'the server names itself', init.result?.serverInfo?.name)

  const list = await rpc('tools/list', {})
  const names = (list.result?.tools ?? []).map((tool) => tool.name)
  check(names.length === 10, 'ten tools are listed', String(names.length))
  check(names.includes('render') && names.includes('add_3d_layer'), 'the render and 3D tools are there', names.join(','))

  console.log('\nno tab\n')
  const before = await call('reedit_status')
  check(before.isError && before.text.includes('no_tab'), 'a tool without a tab says no_tab', before.text.slice(0, 80))

  const tab = playTab()
  await sleep(300)

  console.log('\nwith a tab\n')
  const status = await call('reedit_status')
  check(!status.isError && status.json?.tab?.project === 'Test cut', 'reedit_status reads the tab', status.text.slice(0, 80))

  const text = await call('add_text', { text: 'Hello', start: 1, duration: 2 })
  check(!text.isError && text.json?.changed?.includes('Hello'), 'add_text reaches the tab', text.text.slice(0, 80))
  const sentText = seen.find((request) => request.op === 'addtext')
  check(sentText?.args?.start === 1 && sentText?.args?.duration === 2, 'the text arguments arrive', JSON.stringify(sentText?.args))

  const model3d = await call('add_3d_layer', { path: model, duration: 3 })
  check(!model3d.isError && model3d.json?.bytes > 0, 'add_3d_layer sends the file', model3d.text.slice(0, 80))
  const sentModel = seen.find((request) => request.op === 'add3d')
  check(sentModel?.file?.name === 'cube.obj', 'the model keeps its name', sentModel?.file?.name)

  const badModel = await call('add_3d_layer', { path: join(folder, 'notes.txt') })
  check(badModel.isError && badModel.text.includes('bad_file_type'), 'a wrong file type is refused', badModel.text.slice(0, 60))

  const render = await call('render', { width: 1280, height: 720 })
  check(!render.isError && render.json?.render?.state === 'done', 'render waits for the file', render.text.slice(0, 80))
  check(render.json?.render?.path === 'test-cut-720p.mp4', 'the file name comes back', render.json?.render?.path)

  const progress = await call('render_progress')
  check(progress.json?.render?.state === 'done', 'render_progress reads the last state', progress.text.slice(0, 60))

  const cancelled = await call('cancel_render')
  check(!cancelled.isError && cancelled.json?.render?.state === 'cancelled', 'cancel_render reaches the tab', cancelled.text.slice(0, 60))

  console.log('\norigin\n')
  const blocked = await fetch(`${BASE}/bridge/poll`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://example.com' },
    body: '{}',
  })
  check(blocked.status === 403, 'another origin is refused', String(blocked.status))

  stopTab = true
  await tab
} catch (error) {
  check(false, 'the test ran', String(error && error.message))
} finally {
  stopTab = true
  bridge.stdin.end()
  bridge.kill()
  rmSync(folder, { recursive: true, force: true })
}

console.log(failures.length ? `\n${failures.length} failed\n` : '\nall passed\n')
process.exit(failures.length ? 1 : 0)
