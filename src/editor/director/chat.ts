/* Director's persistent conversation.
 *
 * The thread lives in localStorage, survives closing the panel and reloads,
 * and is capped so it can never grow without bound. Only text and plan specs
 * are stored — never media, frames or API keys.
 */

import type { AppendPlacement, DirectorMode } from './protocol'

export type DirectorPlanSettings = {
  mode: DirectorMode
  appendPlacement: AppendPlacement
  autoPreview: boolean
}

export type DirectorPlanSnapshot = {
  mode: DirectorMode
  json: Record<string, unknown>
  summary: string
  notes: string[]
  addedCount: number
  baseClipCount: number
  duration: number
  warnings: string[]
}

export type DirectorChatMessage = {
  id: string
  role: 'user' | 'assistant'
  text: string
  at: number
  mode?: DirectorMode
  plan?: DirectorPlanSnapshot | null
  error?: string | null
  hint?: string | null
  /** Labels of the frames that were sent with this turn, never the images. */
  attached?: string[]
  appliedAt?: number | null
  /** IDs the applied plan actually put on the timeline, so undo can re-open Apply. */
  appliedClipIds?: string[]
}

export type DirectorChatState = {
  version: 2
  messages: DirectorChatMessage[]
  updatedAt: number
}

const KEY = 'reedit.director.chat.v2'
const PLAN_KEY = 'reedit.director.plan.v2'
const MAX_MESSAGES = 80
const MAX_TEXT = 12000

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const str = (value: unknown, fallback = '') =>
  typeof value === 'string' ? value.slice(0, MAX_TEXT) : fallback

const num = (value: unknown, fallback = 0) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

export function newChatId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `m-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function normalizeMessage(value: unknown): DirectorChatMessage | null {
  if (!isRecord(value)) return null
  const role = value.role === 'assistant' ? 'assistant' : value.role === 'user' ? 'user' : null
  if (!role) return null
  const text = str(value.text)
  const planRaw = value.plan
  let plan: DirectorPlanSnapshot | null = null
  if (isRecord(planRaw) && isRecord(planRaw.json) && Array.isArray((planRaw.json as Record<string, unknown>).clips)) {
    plan = {
      mode: planRaw.mode === 'append' ? 'append' : 'rebuild',
      json: planRaw.json as Record<string, unknown>,
      summary: str(planRaw.summary),
      notes: Array.isArray(planRaw.notes)
        ? planRaw.notes.filter((n): n is string => typeof n === 'string').slice(0, 12)
        : [],
      addedCount: Math.max(0, num(planRaw.addedCount)),
      baseClipCount: Math.max(0, num(planRaw.baseClipCount)),
      duration: Math.max(0, num(planRaw.duration)),
      warnings: Array.isArray(planRaw.warnings)
        ? planRaw.warnings.filter((n): n is string => typeof n === 'string').slice(0, 12)
        : [],
    }
  }
  const attached = Array.isArray(value.attached)
    ? value.attached.filter((n): n is string => typeof n === 'string').slice(0, 12)
    : []
  if (!text && !plan) return null
  return {
    id: str(value.id) || newChatId(),
    role,
    text,
    at: num(value.at, Date.now()),
    mode: value.mode === 'append' ? 'append' : value.mode === 'rebuild' ? 'rebuild' : undefined,
    plan,
    error: typeof value.error === 'string' ? value.error.slice(0, 2000) : null,
    hint: typeof value.hint === 'string' ? value.hint.slice(0, 2000) : null,
    attached,
    appliedAt: typeof value.appliedAt === 'number' ? value.appliedAt : null,
    appliedClipIds: Array.isArray(value.appliedClipIds)
      ? value.appliedClipIds.filter((n): n is string => typeof n === 'string').slice(0, 200)
      : undefined,
  }
}

export function loadChat(): DirectorChatState {
  const empty: DirectorChatState = { version: 2, messages: [], updatedAt: 0 }
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return empty
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || !Array.isArray(parsed.messages)) return empty
    const messages = parsed.messages
      .map(normalizeMessage)
      .filter((m): m is DirectorChatMessage => Boolean(m))
      .slice(-MAX_MESSAGES)
    return { version: 2, messages, updatedAt: num(parsed.updatedAt) }
  } catch {
    return empty
  }
}

export function saveChat(messages: DirectorChatMessage[]): void {
  try {
    const trimmed = messages.slice(-MAX_MESSAGES).map((m) => ({
      ...m,
      text: m.text.slice(0, MAX_TEXT),
    }))
    localStorage.setItem(
      KEY,
      JSON.stringify({ version: 2, messages: trimmed, updatedAt: Date.now() }),
    )
  } catch {
    /* Private mode or a full quota: the live thread still works in this tab. */
  }
}

export function clearChat(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}

const DEFAULT_PLAN_SETTINGS: DirectorPlanSettings = {
  mode: 'rebuild',
  appendPlacement: 'cut',
  autoPreview: false,
}

/** Plan behaviour is a real setting: rebuild vs append, and where append lands. */
export function loadPlanSettings(): DirectorPlanSettings {
  try {
    const raw = localStorage.getItem(PLAN_KEY)
    if (!raw) return { ...DEFAULT_PLAN_SETTINGS }
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return { ...DEFAULT_PLAN_SETTINGS }
    return {
      mode: parsed.mode === 'append' ? 'append' : 'rebuild',
      appendPlacement: parsed.appendPlacement === 'playhead' ? 'playhead' : 'cut',
      autoPreview: parsed.autoPreview === true,
    }
  } catch {
    return { ...DEFAULT_PLAN_SETTINGS }
  }
}

export function savePlanSettings(settings: DirectorPlanSettings): void {
  try {
    localStorage.setItem(PLAN_KEY, JSON.stringify(settings))
  } catch {
    /* the live setting still works in this tab */
  }
}

export function chatSummary(messages: DirectorChatMessage[]): { turns: number; plans: number } {
  return {
    turns: messages.filter((m) => m.role === 'user').length,
    plans: messages.filter((m) => m.plan).length,
  }
}

/** A compact recap for the model when the stored thread is long. */
export function recentHistory(messages: DirectorChatMessage[], limit = 14): { role: 'user' | 'assistant'; content: string }[] {
  return messages
    .slice(-limit)
    .filter((m) => m.text.trim())
    .map((m) => ({
      role: m.role,
      content:
        m.role === 'assistant' && m.plan
          ? `${m.text}\n[Planned a ${m.plan.mode} cut with ${m.plan.addedCount} clips; ${m.plan.warnings.length} editor fixes.]`
          : m.text,
    }))
}
