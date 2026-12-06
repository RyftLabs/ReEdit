import type { Asset, Project } from './model'

/* The editor is local-first, so the session lives in IndexedDB: one record for
   the project and one record per media file. No network, no account, and a full
   reload restores the cut with its footage. */

const DB_NAME = 'reedit-session'
const DB_VERSION = 1
const SESSION_STORE = 'session'
const ASSET_STORE = 'assets'
const SESSION_KEY = 'current'

type SessionRecord = { project: Project; savedAt: number }

type AssetRecord = {
  id: string
  name: string
  kind: Asset['kind']
  duration: number
  width: number
  height: number
  thumbs: string[]
  type: string
  blob: Blob
}

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null)
      return
    }
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION)
    } catch {
      resolve(null)
      return
    }
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(SESSION_STORE)) db.createObjectStore(SESSION_STORE)
      if (!db.objectStoreNames.contains(ASSET_STORE)) db.createObjectStore(ASSET_STORE, { keyPath: 'id' })
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => db.close()
      resolve(db)
    }
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })
  return dbPromise
}

function complete(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Local storage failed.'))
    tx.onabort = () => reject(tx.error ?? new Error('Local storage was cancelled.'))
  })
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Local storage failed.'))
  })
}

export async function loadSession(): Promise<{ project: Project; assets: Asset[] } | null> {
  const db = await openDb()
  if (!db) return null
  try {
    const tx = db.transaction([SESSION_STORE, ASSET_STORE], 'readonly')
    // Issue both requests before awaiting so the read transaction never idles.
    const sessionRequest = tx.objectStore(SESSION_STORE).get(SESSION_KEY) as IDBRequest<
      SessionRecord | undefined
    >
    const assetsRequest = tx.objectStore(ASSET_STORE).getAll() as IDBRequest<AssetRecord[]>
    const [session, records] = await Promise.all([
      requestResult(sessionRequest),
      requestResult(assetsRequest),
    ])
    if (!session?.project || !Array.isArray(session.project.clips) || !Array.isArray(session.project.tracks)) {
      return null
    }
    const assets: Asset[] = []
    for (const record of records) {
      if (!record?.blob || !record.id) continue
      const file = new File([record.blob], record.name || 'media', {
        type: record.type || record.blob.type || '',
      })
      assets.push({
        id: record.id,
        name: record.name,
        kind: record.kind,
        url: URL.createObjectURL(file),
        file,
        duration: record.duration,
        width: record.width,
        height: record.height,
        thumbs: Array.isArray(record.thumbs) ? record.thumbs : [],
      })
    }
    return { project: session.project, assets }
  } catch {
    return null
  }
}

export async function saveProject(project: Project): Promise<boolean> {
  const db = await openDb()
  if (!db) return false
  try {
    const tx = db.transaction(SESSION_STORE, 'readwrite')
    tx.objectStore(SESSION_STORE).put({ project, savedAt: Date.now() } satisfies SessionRecord, SESSION_KEY)
    await complete(tx)
    return true
  } catch {
    return false
  }
}

export async function saveAsset(asset: Asset): Promise<boolean> {
  const db = await openDb()
  if (!db) return false
  const record: AssetRecord = {
    id: asset.id,
    name: asset.name,
    kind: asset.kind,
    duration: asset.duration,
    width: asset.width,
    height: asset.height,
    thumbs: asset.thumbs,
    type: asset.file.type,
    blob: asset.file,
  }
  try {
    const tx = db.transaction(ASSET_STORE, 'readwrite')
    tx.objectStore(ASSET_STORE).put(record)
    await complete(tx)
    return true
  } catch {
    return false
  }
}

export async function forgetAsset(id: string): Promise<void> {
  const db = await openDb()
  if (!db) return
  try {
    const tx = db.transaction(ASSET_STORE, 'readwrite')
    tx.objectStore(ASSET_STORE).delete(id)
    await complete(tx)
  } catch {
    /* no-op */
  }
}

export async function clearSession(): Promise<boolean> {
  const db = await openDb()
  if (!db) return false
  try {
    const tx = db.transaction([SESSION_STORE, ASSET_STORE], 'readwrite')
    tx.objectStore(SESSION_STORE).delete(SESSION_KEY)
    tx.objectStore(ASSET_STORE).clear()
    await complete(tx)
    return true
  } catch {
    return false
  }
}
