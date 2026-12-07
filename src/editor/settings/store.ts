/* Shared, browser-local settings and API key vault.
 *
 * Director, Motion Lab and the Settings dialog all read the same snapshot, so
 * switching a key in one place immediately changes the model used everywhere.
 * Keys are only ever stored in this browser (and only when the user asks to
 * remember them); nothing is sent to ReEdit.
 */

import { useSyncExternalStore } from 'react'
import {
  DIRECTOR_PROVIDERS,
  loadDirectorSettings,
  providerById,
  saveDirectorSettings,
  type DirectorSettings,
  type ProviderId,
} from '../director/providers'

export type SavedApiKey = {
  id: string
  label: string
  provider: ProviderId
  key: string
  addedAt: number
  /** The endpoint this key belongs to, so switching restores it. */
  baseUrl?: string
  /** The model last used with this key. */
  model?: string
}

export type SettingsSnapshot = {
  settings: DirectorSettings
  keys: SavedApiKey[]
}

const KEYS_STORAGE = 'reedit.apiKeys.v1'
const MAX_KEYS = 24
const MAX_KEY_LENGTH = 600
const MAX_LABEL = 60

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `key-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function providerExists(value: unknown): value is ProviderId {
  return typeof value === 'string' && DIRECTOR_PROVIDERS.some((p) => p.id === value)
}

function normalizeKeys(value: unknown): SavedApiKey[] {
  const raw = isRecord(value) && Array.isArray(value.keys) ? value.keys : Array.isArray(value) ? value : []
  const seen = new Set<string>()
  const keys: SavedApiKey[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const key = typeof item.key === 'string' ? item.key.trim().slice(0, MAX_KEY_LENGTH) : ''
    if (!key || !providerExists(item.provider)) continue
    let id = typeof item.id === 'string' && item.id ? item.id.slice(0, 100) : newId()
    if (seen.has(id)) id = newId()
    seen.add(id)
    keys.push({
      id,
      provider: item.provider,
      key,
      label:
        typeof item.label === 'string' && item.label.trim()
          ? item.label.trim().slice(0, MAX_LABEL)
          : `${providerById(item.provider).name} key`,
      addedAt:
        typeof item.addedAt === 'number' && Number.isFinite(item.addedAt) ? item.addedAt : Date.now(),
      baseUrl:
        typeof item.baseUrl === 'string' && item.baseUrl.trim()
          ? item.baseUrl.trim().slice(0, 600)
          : undefined,
      model:
        typeof item.model === 'string' && item.model.trim()
          ? item.model.trim().slice(0, 200)
          : undefined,
    })
    if (keys.length >= MAX_KEYS) break
  }
  return keys
}

function loadSavedKeys(remember: boolean): SavedApiKey[] {
  if (!remember) {
    try {
      localStorage.removeItem(KEYS_STORAGE)
    } catch {
      /* private mode */
    }
    return []
  }
  try {
    const raw = localStorage.getItem(KEYS_STORAGE)
    if (!raw) return []
    return normalizeKeys(JSON.parse(raw))
  } catch {
    return []
  }
}

function persistSavedKeys(keys: SavedApiKey[], remember: boolean) {
  try {
    if (!remember) {
      localStorage.removeItem(KEYS_STORAGE)
      return
    }
    localStorage.setItem(KEYS_STORAGE, JSON.stringify({ version: 1, keys }))
  } catch {
    /* Private mode: the keys still work for this session. */
  }
}

function loadInitial(): SettingsSnapshot {
  const settings = loadDirectorSettings()
  const keys = loadSavedKeys(settings.remember)
  // A saved key is persisted only in the vault; fill the live credential back
  // in from the active entry instead of storing the secret twice.
  const active = settings.activeKeyId
    ? keys.find((key) => key.id === settings.activeKeyId)
    : null
  if (active) settings.apiKey = active.key
  return reconcile({ settings, keys })
}

/** Keep the active key id honest without ever exposing key material. */
function reconcile(snapshot: SettingsSnapshot): SettingsSnapshot {
  const { settings, keys } = snapshot
  const active = settings.activeKeyId ? keys.find((k) => k.id === settings.activeKeyId) : null
  const match =
    active ??
    keys.find((k) => k.provider === settings.provider && k.key === settings.apiKey.trim()) ??
    null
  return {
    settings: {
      ...settings,
      activeKeyId: match && match.provider === settings.provider && match.key === settings.apiKey.trim()
        ? match.id
        : undefined,
    },
    keys,
  }
}

let snapshot = loadInitial()
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

function commit(next: SettingsSnapshot) {
  snapshot = reconcile(next)
  const persisted = snapshot.settings.activeKeyId
    ? { ...snapshot.settings, apiKey: '' }
    : snapshot.settings
  saveDirectorSettings(persisted)
  persistSavedKeys(snapshot.keys, snapshot.settings.remember)
  emit()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const getSnapshot = () => snapshot

export function useSettingsStore(): SettingsSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** Apply a patch to the shared Director settings and persist it. */
export function updateSettings(update: Partial<DirectorSettings>) {
  const settings = { ...snapshot.settings, ...update }
  // The active saved key owns its endpoint and model, so these edits survive
  // switching to another key and back.
  const keys = settings.activeKeyId
    ? snapshot.keys.map((key) =>
        key.id === settings.activeKeyId
          ? { ...key, baseUrl: settings.baseUrl, model: settings.model }
          : key,
      )
    : snapshot.keys
  commit({ ...snapshot, settings, keys })
}

/** Switch provider. A saved key for that provider is used automatically. */
export function selectProvider(providerId: ProviderId) {
  if (providerId === snapshot.settings.provider) return
  const provider = providerById(providerId)
  const saved = snapshot.keys.find((key) => key.provider === providerId)
  commit({
    ...snapshot,
    settings: {
      ...snapshot.settings,
      provider: providerId,
      model: saved?.model?.trim() || provider.models[0] || '',
      baseUrl: saved?.baseUrl?.trim() || provider.baseUrl,
      apiKey: saved?.key ?? '',
      activeKeyId: saved?.id,
    },
  })
}

/** Make one saved key the live credential, switching provider when needed. */
export function activateSavedKey(id: string): boolean {
  const key = snapshot.keys.find((item) => item.id === id)
  if (!key) return false
  const provider = providerById(key.provider)
  const sameProvider = key.provider === snapshot.settings.provider
  const keepModel = sameProvider && snapshot.settings.model.trim()
  const keepBaseUrl = sameProvider && snapshot.settings.baseUrl.trim()
  commit({
    ...snapshot,
    settings: {
      ...snapshot.settings,
      provider: key.provider,
      model: key.model?.trim() || (keepModel ? snapshot.settings.model : provider.models[0] || ''),
      baseUrl: key.baseUrl?.trim() || (keepBaseUrl ? snapshot.settings.baseUrl : provider.baseUrl),
      apiKey: key.key,
      activeKeyId: key.id,
    },
  })
  return true
}

/** Save a key (new or duplicate) and make it active. */
export function addSavedKey(input: {
  provider: ProviderId
  label?: string
  key: string
  baseUrl?: string
  model?: string
}): SavedApiKey | null {
  const cleanKey = input.key.trim().slice(0, MAX_KEY_LENGTH)
  if (!cleanKey) return null
  const provider = providerById(input.provider)
  const label =
    (input.label ?? '').trim().slice(0, MAX_LABEL) || `${provider.name} key`
  const sameProvider = input.provider === snapshot.settings.provider
  const providedBaseUrl = input.baseUrl?.trim()
  const providedModel = input.model?.trim()
  const connectionModel =
    providedModel ||
    (sameProvider && snapshot.settings.model.trim()) ||
    provider.models[0] ||
    ''
  const connectionBaseUrl =
    providedBaseUrl ||
    (sameProvider && snapshot.settings.baseUrl.trim()) ||
    provider.baseUrl
  const existing = snapshot.keys.find(
    (item) => item.provider === input.provider && item.key === cleanKey,
  )
  const entry: SavedApiKey = existing ?? {
    id: newId(),
    label,
    provider: input.provider,
    key: cleanKey,
    addedAt: Date.now(),
    baseUrl: connectionBaseUrl || undefined,
    model: connectionModel || undefined,
  }
  const saved = existing
    ? {
        ...existing,
        label,
        baseUrl: connectionBaseUrl || existing.baseUrl,
        model: connectionModel || existing.model,
      }
    : entry
  const nextKeys = existing
    ? snapshot.keys.map((item) => (item.id === existing.id ? saved : item))
    : [entry, ...snapshot.keys].slice(0, MAX_KEYS)
  commit({
    ...snapshot,
    keys: nextKeys,
    settings: {
      ...snapshot.settings,
      provider: input.provider,
      model: saved.model?.trim() || provider.models[0] || '',
      baseUrl: saved.baseUrl?.trim() || provider.baseUrl,
      apiKey: cleanKey,
      activeKeyId: saved.id,
    },
  })
  return saved
}

/** Save whatever is currently typed in Director's key field. */
export function saveActiveKey(label?: string): SavedApiKey | null {
  const active = snapshot.settings.apiKey.trim()
  if (!active) return null
  return addSavedKey({
    provider: snapshot.settings.provider,
    label: label ?? `${providerById(snapshot.settings.provider).name} key`,
    key: active,
  })
}

/** Remove one saved key, falling back to another key for the same provider. */
export function removeSavedKey(id: string): boolean {
  const exists = snapshot.keys.some((key) => key.id === id)
  if (!exists) return false
  const removingActive = snapshot.settings.activeKeyId === id
  const remaining = snapshot.keys.filter((key) => key.id !== id)
  // Removing the live key should fall back to another key for the same
  // provider before disconnecting the model entirely.
  const replacement = removingActive
    ? remaining.find((key) => key.provider === snapshot.settings.provider) ?? null
    : null
  commit({
    ...snapshot,
    keys: remaining,
    settings: removingActive
      ? {
          ...snapshot.settings,
          apiKey: replacement?.key ?? '',
          activeKeyId: replacement?.id,
          baseUrl:
            replacement?.baseUrl?.trim() || snapshot.settings.baseUrl,
          model: replacement?.model?.trim() || snapshot.settings.model,
        }
      : snapshot.settings,
  })
  return true
}

/** Clear every saved key and the live key, leaving provider/model untouched. */
export function clearSavedKeys() {
  commit({
    ...snapshot,
    keys: [],
    settings: { ...snapshot.settings, apiKey: '', activeKeyId: undefined },
  })
}
