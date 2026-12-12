#!/usr/bin/env node
/* Check what a Manifest V3 validator would check, from the files alone.
 *
 *   node recc/tests/manifest.test.mjs
 *
 * It reads recc/manifest.json and every file it names, and checks the promises
 * the README makes: ReEdit origins only, the four permissions and nothing more,
 * no remote code, no inline script, no eval, and every referenced file present.
 * Chrome itself is the authority; this catches the mistakes a review would.
 */

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const read = (name) => readFileSync(join(root, name), 'utf8')

const failures = []
const check = (ok, label, detail = '') => {
  if (ok) console.log(`  ok   ${label}`)
  else {
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`)
    failures.push(label)
  }
}

console.log('\nmanifest\n')

let manifest
try {
  manifest = JSON.parse(read('manifest.json'))
  check(true, 'manifest.json is valid JSON')
} catch (error) {
  check(false, 'manifest.json is valid JSON', String(error))
  process.exit(1)
}

check(manifest.manifest_version === 3, 'it is Manifest V3', String(manifest.manifest_version))
check(manifest.name.includes('RECC'), 'the name says RECC', manifest.name)
check(/^\d+\.\d+\.\d+$/.test(manifest.version), 'the version looks like a version', manifest.version)
check(Number(manifest.minimum_chrome_version) >= 116, 'Chrome 116 or newer is required', String(manifest.minimum_chrome_version))

const permissions = [...(manifest.permissions || [])].sort()
check(
  JSON.stringify(permissions) === JSON.stringify(['downloads', 'offscreen', 'scripting', 'storage']),
  'the permissions are exactly offscreen, downloads, storage and scripting',
  JSON.stringify(permissions),
)
check(!manifest.permissions.includes('tabs'), 'no tabs permission')
check(!manifest.permissions.includes('unlimitedStorage'), 'no unlimitedStorage')

const EDIT = ['https://edit.freebuff.site/*']
const LOCAL = [
  'http://localhost:3000/*',
  'http://127.0.0.1:3000/*',
  'http://localhost:4173/*',
  'http://127.0.0.1:4173/*',
  'http://localhost:5173/*',
  'http://127.0.0.1:5173/*',
]
const hosts = [...(manifest.host_permissions || [])].sort()
check(
  JSON.stringify(hosts) === JSON.stringify([...EDIT, ...LOCAL].sort()),
  'host permissions are ReEdit only',
  JSON.stringify(hosts),
)
check(!(manifest.host_permissions || []).includes('<all_urls>'), 'no <all_urls> host permission')
check(
  JSON.stringify(manifest.optional_host_permissions) === JSON.stringify(['https://*/*', 'http://*/*']),
  'wider hosts are optional only, asked for when a user adds an origin',
  JSON.stringify(manifest.optional_host_permissions),
)

const scripts = manifest.content_scripts || []
check(scripts.length === 1, 'there is one content script', String(scripts.length))
check(
  scripts[0] && scripts[0].js.includes('lib/protocol.js') && scripts[0].js.includes('content.js'),
  'the content script loads the protocol and itself',
  JSON.stringify(scripts[0] && scripts[0].js),
)
check(
  scripts[0] && JSON.stringify([...scripts[0].matches].sort()) === JSON.stringify([...EDIT, ...LOCAL].sort()),
  'the content script matches the same ReEdit origins',
  JSON.stringify(scripts[0] && scripts[0].matches),
)

console.log('\nfiles\n')

const needed = ['manifest.json', manifest.background.service_worker, manifest.options_page, 'offscreen.html']
for (const name of needed) {
  check(existsSync(join(root, name)), `${name} is there`, name)
}
for (const script of scripts[0].js) {
  check(existsSync(join(root, script)), `${script} is there`)
}

console.log('\nno remote or injected code\n')

const jsFiles = []
const walk = (dir) => {
  for (const entry of readdirSync(join(root, dir))) {
    const path = dir ? `${dir}/${entry}` : entry
    const full = join(root, path)
    if (statSync(full).isDirectory()) {
      if (entry !== 'tests') walk(path)
    } else if (entry.endsWith('.js') || entry.endsWith('.mjs')) {
      jsFiles.push(path)
    }
  }
}
walk('')

check(jsFiles.length >= 6, 'every script was found', String(jsFiles.length))

const offenders = []
for (const file of jsFiles) {
  const text = read(file)
  const vendored = file.startsWith('vendor/')
  if (/\beval\s*\(/.test(text)) offenders.push(`${file}: eval`)
  if (/new\s+Function\s*\(/.test(text)) offenders.push(`${file}: new Function`)
  if (/\bfetch\s*\(\s*['"]https?:/.test(text)) offenders.push(`${file}: remote fetch`)
  if (/XMLHttpRequest/.test(text)) offenders.push(`${file}: XMLHttpRequest`)
  if (/import\s*\(\s*['"]https?:/.test(text)) offenders.push(`${file}: remote import`)
  // The vendored muxer names a couple of web pages in comments; it cannot load them.
  if (!vendored && /https?:\/\/(?!127\.0\.0\.1|localhost)[a-z0-9.-]*\.(?:com|net|org|io|dev)/i.test(text)) {
    offenders.push(`${file}: remote host`)
  }
}
check(offenders.length === 0, 'no script uses eval, remote code or a network call', offenders.join(', '))
check(!/\bfetch\s*\(/.test(read('background.js')) && !/\bfetch\s*\(/.test(read('content.js')), 'the worker and the content script never fetch')

const htmlFiles = ['offscreen.html', 'options.html']
const inline = []
for (const file of htmlFiles) {
  const text = read(file)
  const tags = text.match(/<script\b[^>]*>/gi) || []
  for (const tag of tags) {
    if (!/\bsrc=/.test(tag)) inline.push(`${file}: ${tag}`)
  }
  if (/on(?:click|load|error)=/i.test(text)) inline.push(`${file}: inline handler`)
  if (/<script[^>]+src=["']https?:/i.test(text)) inline.push(`${file}: remote script`)
}
check(inline.length === 0, 'the pages use local files only, with no inline code', inline.join(', '))

const offscreen = read('offscreen.html')
check(offscreen.includes('lib/protocol.js') && offscreen.includes('offscreen.js'), 'the offscreen page loads RECC itself')
check(read('background.js').includes("importScripts('lib/protocol.js')"), 'the worker loads the same protocol file')
check(read('offscreen.js').includes("from './vendor/mp4-muxer.mjs'"), 'the offscreen renderer uses the vendored muxer')
check(existsSync(join(root, 'vendor/mp4-muxer.LICENSE.txt')), 'the vendored muxer keeps its MIT licence')
check(!read('offscreen.js').includes('chrome.runtime.getURL("http'), 'no remote URL is built at runtime')

console.log('')
if (failures.length) {
  console.log(`${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('RECC manifest checks passed')
