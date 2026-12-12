#!/usr/bin/env node
/* Build the RECC extension ZIP, and check it.
 *
 *   node tools/release/recc_zip.mjs            # write dist-release/recc-v<version>.zip
 *   node tools/release/recc_zip.mjs --check    # build, then check the ZIP
 *
 * The ZIP holds the recc/ folder at its root, so "Load unpacked" works after an
 * unzip. The version comes from recc/manifest.json. The same bytes are built
 * every time: files are sorted, and every entry gets a fixed date.
 *
 * The ZIP is a release asset. It is never committed: dist-release/ is ignored.
 */

import { readFileSync, readdirSync, statSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { join, relative, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateRawSync, inflateRawSync, crc32 } from 'node:zlib'

const root = fileURLToPath(new URL('../../', import.meta.url))
const source = join(root, 'recc')
const outDir = join(root, 'dist-release')

/** Files that never belong in the extension. */
const SKIP = new Set(['.DS_Store', 'Thumbs.db'])
const SKIP_DIRS = new Set(['tests', '__pycache__', 'node_modules'])

function walk(dir) {
  const out = []
  for (const name of readdirSync(dir).sort()) {
    if (SKIP.has(name)) continue
    const full = join(dir, name)
    const stat = statSync(full)
    if (stat.isDirectory()) {
      if (SKIP_DIRS.has(name)) continue
      out.push(...walk(full))
    } else if (stat.isFile()) {
      out.push(full)
    }
  }
  return out
}

/** One ZIP entry with a fixed date (1980-01-01 00:00), so the bytes repeat. */
function entry(name, data) {
  const nameBytes = Buffer.from(name, 'utf8')
  const crc = crc32(data)
  const deflated = deflateRawSync(data, { level: 9 })
  const useDeflate = deflated.length < data.length
  const body = useDeflate ? deflated : data
  const header = Buffer.alloc(30)
  header.writeUInt32LE(0x04034b50, 0)
  header.writeUInt16LE(20, 4) // version needed
  header.writeUInt16LE(0x0800, 6) // UTF-8 names
  header.writeUInt16LE(useDeflate ? 8 : 0, 8)
  header.writeUInt16LE(0, 10) // time
  header.writeUInt16LE(0x21, 12) // date: 1980-01-01
  header.writeUInt32LE(crc, 14)
  header.writeUInt32LE(body.length, 18)
  header.writeUInt32LE(data.length, 22)
  header.writeUInt16LE(nameBytes.length, 26)
  header.writeUInt16LE(0, 28)
  return { nameBytes, header, body, crc, compressed: body.length, size: data.length, method: useDeflate ? 8 : 0 }
}

function central(record, offset) {
  const header = Buffer.alloc(46)
  header.writeUInt32LE(0x02014b50, 0)
  header.writeUInt16LE(20, 4) // made by
  header.writeUInt16LE(20, 6) // version needed
  header.writeUInt16LE(0x0800, 8)
  header.writeUInt16LE(record.method, 10)
  header.writeUInt16LE(0, 12)
  header.writeUInt16LE(0x21, 14)
  header.writeUInt32LE(record.crc, 16)
  header.writeUInt32LE(record.compressed, 20)
  header.writeUInt32LE(record.size, 24)
  header.writeUInt16LE(record.nameBytes.length, 28)
  header.writeUInt16LE(0, 30)
  header.writeUInt16LE(0, 32)
  header.writeUInt16LE(0, 34)
  header.writeUInt16LE(0, 36)
  header.writeUInt32LE(0, 38)
  header.writeUInt32LE(offset, 42)
  return Buffer.concat([header, record.nameBytes])
}

export function buildZip() {
  const manifest = JSON.parse(readFileSync(join(source, 'manifest.json'), 'utf8'))
  const files = walk(source)
  const locals = []
  const centrals = []
  let offset = 0
  for (const file of files) {
    const name = relative(source, file).split('\\').join('/')
    const record = entry(name, readFileSync(file))
    const local = Buffer.concat([record.header, record.nameBytes, record.body])
    locals.push(local)
    centrals.push(central(record, offset))
    offset += local.length
  }
  const directory = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)
  return { version: manifest.version, zip: Buffer.concat([...locals, directory, end]), files: files.length }
}

/** Read the ZIP back: every entry, its CRC and its size. */
export function checkZip(buffer) {
  const problems = []
  const names = []
  let at = 0
  while (at + 4 <= buffer.length && buffer.readUInt32LE(at) === 0x04034b50) {
    const method = buffer.readUInt16LE(at + 8)
    const crc = buffer.readUInt32LE(at + 14)
    const compressed = buffer.readUInt32LE(at + 18)
    const size = buffer.readUInt32LE(at + 22)
    const nameLength = buffer.readUInt16LE(at + 26)
    const extra = buffer.readUInt16LE(at + 28)
    const name = buffer.slice(at + 30, at + 30 + nameLength).toString('utf8')
    const body = buffer.slice(at + 30 + nameLength + extra, at + 30 + nameLength + extra + compressed)
    const data = method === 8 ? inflateRawSync(body) : body
    if (data.length !== size) problems.push(`${name}: size ${data.length} is not ${size}`)
    if (crc32(data) !== crc) problems.push(`${name}: CRC does not match`)
    names.push(name)
    at += 30 + nameLength + extra + compressed
  }
  if (!names.includes('manifest.json')) problems.push('manifest.json is not at the root')
  if (!names.includes('background.js')) problems.push('background.js is missing')
  if (names.some((name) => name.startsWith('tests/'))) problems.push('the tests folder is in the ZIP')
  return { names, problems }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isMain) {
  const { version, zip, files } = buildZip()
  mkdirSync(outDir, { recursive: true })
  const target = join(outDir, `recc-v${version}.zip`)
  writeFileSync(target, zip)
  console.log(`recc-v${version}.zip · ${files} files · ${zip.length} bytes`)
  console.log(`  ${relative(root, target)}`)
  if (process.argv.includes('--check')) {
    const { names, problems } = checkZip(zip)
    if (problems.length) {
      problems.forEach((problem) => console.log(`  FAIL ${problem}`))
      process.exit(1)
    }
    console.log(`  ok   ${names.length} entries read back, every CRC matches`)
  }
  if (!existsSync(join(source, 'manifest.json'))) {
    console.log('  FAIL recc/manifest.json is missing')
    process.exit(1)
  }
}
