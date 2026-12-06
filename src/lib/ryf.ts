/* RYF v1 — a small, self-describing encrypted container.
   See knowledge/ryf.md for the byte layout and the project-archive use. */

export const RYF_MAX_BYTES = 256 * 1024 * 1024
export const RYF_MIN_PASSPHRASE = 12

const HEADER_SIZE = 40
const VERSION = 1
const KDF_PBKDF2_SHA256 = 1
const CIPHER_AES_256_GCM = 1
const PBKDF2_ROUNDS = 310_000
const MIN_ROUNDS = 10_000
const MAX_ROUNDS = 2_000_000
const SALT_BYTES = 16
const NONCE_BYTES = 12
const TAG_BITS = 128
const MAX_METADATA_BYTES = 64 * 1024
const MAGIC = new Uint8Array([0x52, 0x59, 0x46, 0x31]) // "RYF1"

export type RyfErrorCode =
  | 'NOT_RYF'
  | 'UNSUPPORTED_VERSION'
  | 'UNSUPPORTED_FORMAT'
  | 'CORRUPT'
  | 'BAD_PASSWORD'
  | 'PASSWORD_TOO_SHORT'
  | 'PASSWORD_REQUIRED'
  | 'FILE_TOO_LARGE'
  | 'UNSUPPORTED_BROWSER'

export class RyfError extends Error {
  readonly code: RyfErrorCode

  constructor(code: RyfErrorCode, message: string) {
    super(message)
    this.name = 'RyfError'
    this.code = code
  }
}

export function isRyfError(error: unknown): error is RyfError {
  return error instanceof RyfError
}

export type RyfOpened = {
  blob: Blob
  name: string
  type: string
  size: number
}

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

function subtle(): SubtleCrypto {
  const c = globalThis.crypto
  if (!c?.subtle) {
    throw new RyfError(
      'UNSUPPORTED_BROWSER',
      'Web Crypto is unavailable. Open ReEdit over HTTPS or on localhost in a current browser.',
    )
  }
  return c.subtle
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  globalThis.crypto.getRandomValues(bytes)
  return bytes
}

function cleanRyfName(input: string): string {
  const last = input.replace(/\\/g, '/').split('/').pop() ?? ''
  const clean = last
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 255)
  return clean && !/^\.+$/.test(clean) ? clean : ''
}

/** Strip paths and control characters before a name is stored or restored. */
export function sanitizeRyfName(input: string): string {
  return cleanRyfName(input) || 'file'
}

function buildHeader(rounds: number, salt: Uint8Array, nonce: Uint8Array): Uint8Array {
  const header = new Uint8Array(HEADER_SIZE)
  header.set(MAGIC, 0)
  header[4] = VERSION
  header[5] = KDF_PBKDF2_SHA256
  header[6] = CIPHER_AES_256_GCM
  header[7] = 0
  new DataView(header.buffer).setUint32(8, rounds, false)
  header.set(salt, 12)
  header.set(nonce, 28)
  return header
}

async function deriveKey(
  passphrase: string,
  salt: Uint8Array,
  rounds: number,
  usage: 'encrypt' | 'decrypt',
): Promise<CryptoKey> {
  const material = await subtle().importKey(
    'raw',
    encoder.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  )
  return subtle().deriveKey(
    {
      name: 'PBKDF2',
      salt: salt.buffer as ArrayBuffer,
      iterations: rounds,
      hash: 'SHA-256',
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  )
}

/**
 * Seal a file with RYF v1.
 *
 * The returned Blob is `header || ciphertext || tag`. The original name and
 * type travel inside the authenticated ciphertext; the caller supplies the
 * download name separately.
 */
export async function sealRyf(
  data: Blob,
  passphrase: string,
  name: string,
  type = 'application/octet-stream',
): Promise<Blob> {
  if (typeof passphrase !== 'string' || passphrase.length < RYF_MIN_PASSPHRASE) {
    throw new RyfError(
      'PASSWORD_TOO_SHORT',
      `Use at least ${RYF_MIN_PASSPHRASE} characters for the passphrase.`,
    )
  }
  if (!data || typeof data.arrayBuffer !== 'function' || typeof data.size !== 'number') {
    throw new RyfError('CORRUPT', 'There is no file to seal.')
  }
  if (data.size > RYF_MAX_BYTES) {
    throw new RyfError('FILE_TOO_LARGE', 'RYF files must be 256 MB or smaller.')
  }

  const bytes = new Uint8Array(await data.arrayBuffer())
  if (bytes.length > RYF_MAX_BYTES) {
    throw new RyfError('FILE_TOO_LARGE', 'RYF files must be 256 MB or smaller.')
  }

  const safeName = sanitizeRyfName(name)
  const metadata = encoder.encode(
    JSON.stringify({
      v: 1,
      name: safeName,
      type: (type || '').slice(0, 255),
      size: bytes.length,
    }),
  )
  if (metadata.length < 2 || metadata.length > MAX_METADATA_BYTES) {
    throw new RyfError('CORRUPT', 'The file metadata is too large to seal.')
  }

  const plaintext = new Uint8Array(4 + metadata.length + bytes.length)
  new DataView(plaintext.buffer).setUint32(0, metadata.length, false)
  plaintext.set(metadata, 4)
  plaintext.set(bytes, 4 + metadata.length)

  const salt = randomBytes(SALT_BYTES)
  const nonce = randomBytes(NONCE_BYTES)
  const header = buildHeader(PBKDF2_ROUNDS, salt, nonce)
  const key = await deriveKey(passphrase, salt, PBKDF2_ROUNDS, 'encrypt')
  const ciphertext = new Uint8Array(
    await subtle().encrypt(
      {
        name: 'AES-GCM',
        iv: nonce.buffer as ArrayBuffer,
        additionalData: header.buffer as ArrayBuffer,
        tagLength: TAG_BITS,
      },
      key,
      plaintext.buffer as ArrayBuffer,
    ),
  )

  return new Blob([header.buffer as ArrayBuffer, ciphertext.buffer as ArrayBuffer], {
    type: 'application/x-ryf',
  })
}

/**
 * Open an RYF v1 file. A wrong passphrase and a modified file are deliberately
 * indistinguishable: both fail the GCM tag check with `BAD_PASSWORD`.
 */
export async function openRyf(
  file: Blob,
  passphrase: string,
  sourceName = 'sealed.ryf',
): Promise<RyfOpened> {
  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    throw new RyfError('PASSWORD_REQUIRED', 'Enter the passphrase for this archive.')
  }
  if (!file || typeof file.arrayBuffer !== 'function' || typeof file.size !== 'number') {
    throw new RyfError('NOT_RYF', 'That is not an RYF file.')
  }
  if (file.size < HEADER_SIZE + 16) {
    throw new RyfError('NOT_RYF', 'That file is too short to be an RYF archive.')
  }
  if (file.size > RYF_MAX_BYTES + 1024 * 1024) {
    throw new RyfError('FILE_TOO_LARGE', 'RYF files must be 256 MB or smaller.')
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.length < HEADER_SIZE + 16) {
    throw new RyfError('NOT_RYF', 'That file is too short to be an RYF archive.')
  }

  for (let i = 0; i < MAGIC.length; i++) {
    if (bytes[i] !== MAGIC[i]) throw new RyfError('NOT_RYF', 'That is not an RYF file.')
  }

  const header = bytes.slice(0, HEADER_SIZE)
  const view = new DataView(header.buffer)
  if (header[4] !== VERSION) {
    throw new RyfError('UNSUPPORTED_VERSION', 'This RYF format version is not supported.')
  }
  if (header[5] !== KDF_PBKDF2_SHA256 || header[6] !== CIPHER_AES_256_GCM || header[7] !== 0) {
    throw new RyfError('UNSUPPORTED_FORMAT', 'This RYF file uses an unsupported format.')
  }

  const rounds = view.getUint32(8, false)
  if (rounds < MIN_ROUNDS || rounds > MAX_ROUNDS) {
    throw new RyfError('CORRUPT', 'This RYF file has an invalid key-derivation count.')
  }

  const salt = header.slice(12, 28)
  const nonce = header.slice(28, 40)
  const key = await deriveKey(passphrase, salt, rounds, 'decrypt')

  let plaintext: Uint8Array
  try {
    plaintext = new Uint8Array(
      await subtle().decrypt(
        {
          name: 'AES-GCM',
          iv: nonce.buffer as ArrayBuffer,
          additionalData: header.buffer as ArrayBuffer,
          tagLength: TAG_BITS,
        },
        key,
        bytes.slice(HEADER_SIZE).buffer as ArrayBuffer,
      ),
    )
  } catch {
    throw new RyfError('BAD_PASSWORD', 'Wrong passphrase, or this file was changed after export.')
  }

  if (plaintext.length < 6) {
    throw new RyfError('CORRUPT', 'This RYF file has no readable metadata.')
  }
  const metadataLength = new DataView(plaintext.buffer).getUint32(0, false)
  if (
    metadataLength < 2 ||
    metadataLength > MAX_METADATA_BYTES ||
    4 + metadataLength > plaintext.length
  ) {
    throw new RyfError('CORRUPT', 'This RYF file has invalid metadata.')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(decoder.decode(plaintext.slice(4, 4 + metadataLength)))
  } catch {
    throw new RyfError('CORRUPT', 'This RYF file has invalid metadata.')
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as { v?: unknown }).v !== 1 ||
    typeof (parsed as { name?: unknown }).name !== 'string' ||
    typeof (parsed as { type?: unknown }).type !== 'string' ||
    typeof (parsed as { size?: unknown }).size !== 'number' ||
    !Number.isSafeInteger((parsed as { size: number }).size) ||
    (parsed as { size: number }).size < 0
  ) {
    throw new RyfError('CORRUPT', 'This RYF file has invalid metadata.')
  }

  const meta = parsed as { v: 1; name: string; type: string; size: number }
  const payload = plaintext.slice(4 + metadataLength)
  if (payload.length !== meta.size) {
    throw new RyfError('CORRUPT', 'This RYF file has a metadata or length mismatch.')
  }

  const fallback = sanitizeRyfName(sourceName.replace(/\.ryf$/i, ''))
  const name = cleanRyfName(meta.name) || fallback
  const type = meta.type.slice(0, 255)

  return {
    blob: new Blob([payload.buffer as ArrayBuffer], { type }),
    name,
    type,
    size: payload.length,
  }
}

/** True when the first four bytes are the RYF magic. Renaming is safe. */
export async function looksLikeRyf(file: Blob): Promise<boolean> {
  if (!file || file.size < 4) return false
  const bytes = new Uint8Array(await file.slice(0, 4).arrayBuffer())
  return MAGIC.every((b, i) => bytes[i] === b)
}
