#!/usr/bin/env node
/* Test the browser client's HTTP logic (discovery, status, pairing errors).
 *
 *   node companion/tests/client.test.mjs
 *
 * The page code is compiled with the project's TypeScript, then run in Node with
 * a stubbed fetch. This covers what happens when REC is offline, speaks another
 * protocol version, has no ffmpeg, is not paired, or holds a stale token. The
 * WebSocket half is covered by tests/e2e.py against the real server.
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const here = new URL('.', import.meta.url).pathname
const root = join(here, '..', '..')
const outDir = mkdtempSync(join(tmpdir(), 'rec-client-'))

execFileSync(
  'npx',
  [
    'tsc',
    'src/editor/companion/plan.ts',
    'src/editor/companion/client.ts',
    'src/vite-env.d.ts',
    '--outDir',
    outDir,
    '--module',
    'es2022',
    '--target',
    'es2022',
    '--moduleResolution',
    'bundler',
    '--skipLibCheck',
    '--strict',
  ],
  { cwd: root, stdio: 'inherit' },
)

const findFile = (dir, name) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      const found = findFile(path, name)
      if (found) return found
    } else if (entry.name === name) {
      return path
    }
  }
  return null
}

// Node needs the emitted extension; the bundler drops it.
const clientPath = findFile(outDir, 'client.js')
writeFileSync(
  clientPath,
  readFileSync(clientPath, 'utf8').replace(/from '\.\/plan'/g, "from './plan.js'"),
)

const failures = []
const check = (ok, label, detail = '') => {
  if (ok) console.log(`  ok   ${label}`)
  else {
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`)
    failures.push(label)
  }
}

const info = (overrides = {}) => ({
  app: 'rec',
  version: '1.0.0',
  protocol: 1,
  capabilities: { protocol: 1, '3d': 'none' },
  ffmpeg: { found: true, version: '7.0.2', missingEncoders: [] },
  host: { freeRamMB: 2200, platform: 'aarch64', cpuCount: 4 },
  limits: { maxPixels: 8294400, maxFrames: 200000, threads: 2 },
  output: { dir: '/home/pi/Videos/ReEdit', writable: true },
  paired: true,
  ...overrides,
})

let routes = {}
globalThis.fetch = async (url, init = {}) => {
  const key = `${init.method ?? 'GET'} ${String(url).replace(/^http:\/\/127\.0\.0\.1/, '')}`
  const handler = routes[key] ?? routes[String(url)]
  if (!handler) throw new TypeError(`fetch failed for ${key}`)
  const [status, body] = await handler(init)
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

const store = new Map()
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
}

const { checkStatus, discover, loadPairing, pairWithCode, savePairing, RecError } =
  await import(pathToFileURL(clientPath).href)

const tokens = new Map()

const withRec = (infoBody) => {
  routes = {}
  for (let port = 6971; port <= 6985; port++) {
    routes[`GET :${port}/rec/info`] = () => [200, infoBody]
  }
}

console.log('\nclient discovery\n')

routes = {}
check((await discover()) === null, 'no REC anywhere means no discovery')
check((await checkStatus(null)).state === 'offline', 'status is offline when REC is not running')

withRec(info())
routes['GET :6971/rec/verify'] = (init) =>
  init.headers['x-rec-token'] === 'good' ? [200, { ok: true }] : [401, { ok: false }]
routes['POST :6971/rec/pair'] = (init) => {
  const body = JSON.parse(init.body)
  if (body.protocol !== 1) return [409, { ok: false, error: 'protocol_mismatch', message: 'protocol mismatch' }]
  if (body.code === 'ABCD-1234') {
    const token = 'good'
    tokens.set(token, true)
    return [200, { ok: true, token, version: '1.0.0', protocol: 1, outputDir: '/home/pi/Videos/ReEdit' }]
  }
  return [403, { ok: false, error: 'bad', message: 'That pairing code is not right. Check the REC terminal.' }]
}

const found = await discover()
check(found?.port === 6971, 'discover finds the port', JSON.stringify(found?.port))
check(found?.info.host.freeRamMB === 2200, 'discover keeps the host facts', JSON.stringify(found?.info.host))

check((await checkStatus(null)).state === 'unpaired', 'a running REC without a token needs pairing')

const unpaired = await checkStatus({ port: 6971, token: 'stale' })
check(unpaired.state === 'unpaired', 'an expired token asks for pairing again', unpaired.state)

savePairing({ port: 6971, token: 'good' })
check(loadPairing()?.token === 'good', 'the token is remembered locally')
check((await checkStatus(loadPairing())).state === 'ready', 'a valid token is ready to render')

const paired = await pairWithCode(6971, 'ABCD-1234')
check(paired.token === 'good' && paired.outputDir.endsWith('ReEdit'), 'pairing returns the token and output folder')

let error = null
try {
  await pairWithCode(6971, 'WRONG-CODE')
} catch (e) {
  error = e
}
check(error instanceof RecError && error.code === 'bad', 'a wrong code surfaces as a clear error', String(error))
check(
  error?.message.includes('Check the REC terminal'),
  'the wrong-code message says what to do',
  String(error?.message),
)

withRec(info({ protocol: 2, version: '2.0.0' }))
const mismatch = await checkStatus(null)
check(mismatch.state === 'mismatch', 'another protocol version stops the page', mismatch.state)
check(mismatch.info.protocol === 2, 'the page can show the version it found')

withRec(info({ ffmpeg: { found: false, version: null, missingEncoders: [] } }))
const missing = await checkStatus(null)
check(missing.state === 'unusable' && missing.reason === 'ffmpeg_missing',
  'a REC without ffmpeg is reported as unusable', JSON.stringify(missing))

savePairing(null)
check(loadPairing() === null, 'pairing can be forgotten')

console.log('')
if (failures.length) {
  console.log(`${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('client checks passed')
