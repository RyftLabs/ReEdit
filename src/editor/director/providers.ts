/* Browser-direct Director providers.
 *
 * Every request goes from this tab straight to the endpoint the user chose.
 * There is no ReEdit server, no telemetry and no key escrow: the key lives in
 * memory (or localStorage when the user opts in) and is only ever sent to the
 * provider as an authentication header or query parameter.
 *
 * Four wire dialects cover the ecosystem:
 *   openai    → OpenAI, Groq, Mistral, xAI, DeepSeek, OpenRouter, Ollama,
 *               LM Studio, vLLM, LiteLLM, Together, Fireworks, anything
 *               OpenAI-compatible
 *   anthropic → Claude
 *   google    → Gemini
 */

import { DirectorError, type DirectorErrorCode } from './errors'

export type DirectorProtocol = 'openai' | 'anthropic' | 'google'
export type ProviderId =
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'groq'
  | 'mistral'
  | 'xai'
  | 'deepseek'
  | 'openrouter'
  | 'ollama'
  | 'custom'

export type DirectorProvider = {
  id: ProviderId
  name: string
  protocol: DirectorProtocol
  baseUrl: string
  key: 'required' | 'optional' | 'none'
  keyUrl?: string
  blurb: string
  models: string[]
  local?: boolean
}

export const DIRECTOR_PROVIDERS: DirectorProvider[] = [
  {
    id: 'openai',
    name: 'OpenAI',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    key: 'required',
    keyUrl: 'https://platform.openai.com/api-keys',
    blurb: 'GPT-4.1 and o-series',
    models: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o', 'gpt-4o-mini', 'o4-mini'],
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    key: 'required',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    blurb: 'Claude Sonnet & Opus',
    models: ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-opus-4-1'],
  },
  {
    id: 'google',
    name: 'Google Gemini',
    protocol: 'google',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    key: 'required',
    keyUrl: 'https://aistudio.google.com/apikey',
    blurb: 'Gemini 2.5 · free tier',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
  },
  {
    id: 'groq',
    name: 'Groq',
    protocol: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    key: 'required',
    keyUrl: 'https://console.groq.com/keys',
    blurb: 'Llama & Kimi, very fast',
    models: ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'moonshotai/kimi-k2-instruct', 'llama-3.1-8b-instant'],
  },
  {
    id: 'mistral',
    name: 'Mistral',
    protocol: 'openai',
    baseUrl: 'https://api.mistral.ai/v1',
    key: 'required',
    keyUrl: 'https://console.mistral.ai/api-keys',
    blurb: 'Mistral Large & Small',
    models: ['mistral-large-latest', 'mistral-medium-latest', 'mistral-small-latest'],
  },
  {
    id: 'xai',
    name: 'xAI',
    protocol: 'openai',
    baseUrl: 'https://api.x.ai/v1',
    key: 'required',
    keyUrl: 'https://console.x.ai',
    blurb: 'Grok',
    models: ['grok-4', 'grok-3', 'grok-3-mini'],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    key: 'required',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    blurb: 'DeepSeek Chat & Reasoner',
    models: ['deepseek-chat', 'deepseek-reasoner'],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    key: 'required',
    keyUrl: 'https://openrouter.ai/keys',
    blurb: 'Hundreds of models, one key',
    models: [
      'openai/gpt-4.1-mini',
      'anthropic/claude-sonnet-4.5',
      'google/gemini-2.5-flash',
      'meta-llama/llama-3.3-70b-instruct',
    ],
  },
  {
    id: 'ollama',
    name: 'Ollama / LM Studio',
    protocol: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    key: 'none',
    blurb: 'Fully local models',
    models: ['llama3.2', 'qwen2.5:14b', 'mistral-nemo'],
    local: true,
  },
  {
    id: 'custom',
    name: 'Custom / compatible',
    protocol: 'openai',
    baseUrl: '',
    key: 'optional',
    blurb: 'Any OpenAI-compatible URL',
    models: [],
  },
]

export const providerById = (id: ProviderId) =>
  DIRECTOR_PROVIDERS.find((p) => p.id === id) ?? DIRECTOR_PROVIDERS[0]

/** A saved key or typed key is ready for a request. */
export function isConnectionReady(settings: DirectorSettings): boolean {
  const provider = providerById(settings.provider)
  return (
    (provider.key !== 'required' || settings.apiKey.trim().length > 0) &&
    (provider.id !== 'custom' || settings.baseUrl.trim().length > 0) &&
    settings.model.trim().length > 0
  )
}

/** A short, safe endpoint label for custom providers. */
export function endpointLabel(baseUrl: string): string {
  const clean = baseUrl.trim()
  if (!clean) return ''
  try {
    const url = new URL(clean)
    const path = url.pathname.replace(/\/+$/, '')
    return `${url.host}${path && path !== '/' ? path : ''}`
  } catch {
    return clean
  }
}

/* ------------------------------------------------------------------ settings */

const STORAGE_KEY = 'reedit.director.settings.v1'
const REMEMBER_KEY = 'reedit.director.remember.v1'

export type DirectorSettings = {
  provider: ProviderId
  model: string
  baseUrl: string
  apiKey: string
  remember: boolean
  /** The saved vault entry this key came from, when it has one. */
  activeKeyId?: string
}

export const DEFAULT_SETTINGS: DirectorSettings = {
  provider: 'openai',
  model: 'gpt-4.1-mini',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  remember: true,
}

export function loadDirectorSettings(): DirectorSettings {
  try {
    // "Remember off" survives a reload even though the key, provider and model
    // do not. Otherwise reloading would silently opt the user back in.
    if (localStorage.getItem(REMEMBER_KEY) === '0') {
      localStorage.removeItem(STORAGE_KEY)
      return { ...DEFAULT_SETTINGS, remember: false }
    }
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<DirectorSettings>
    const provider = DIRECTOR_PROVIDERS.some((p) => p.id === parsed.provider)
      ? (parsed.provider as ProviderId)
      : DEFAULT_SETTINGS.provider
    return {
      provider,
      model: typeof parsed.model === 'string' ? parsed.model : providerById(provider).models[0] ?? '',
      baseUrl:
        typeof parsed.baseUrl === 'string' && parsed.baseUrl
          ? parsed.baseUrl
          : providerById(provider).baseUrl,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      remember: parsed.remember !== false,
      activeKeyId: typeof parsed.activeKeyId === 'string' ? parsed.activeKeyId : undefined,
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveDirectorSettings(settings: DirectorSettings): void {
  try {
    if (!settings.remember) {
      localStorage.removeItem(STORAGE_KEY)
      localStorage.setItem(REMEMBER_KEY, '0')
      return
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    localStorage.setItem(REMEMBER_KEY, '1')
  } catch {
    /* Private mode: the key still works for this session. */
  }
}

/* ------------------------------------------------------------------ requests */

export type DirectorImage = {
  /** A small JPEG data URL made in this tab. */
  dataUrl: string
  /** Human label such as `clip.mp4 · 0:03 frame`. */
  label: string
}

export type DirectorTurn = { role: 'user' | 'assistant'; content: string }

type CallOptions = {
  signal?: AbortSignal
  settings: DirectorSettings
  system: string
  user: string
  history?: DirectorTurn[]
  images?: DirectorImage[]
}

function parseImage(dataUrl: string): { mediaType: string; data: string } | null {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl)
  if (!match) return null
  return { mediaType: match[1], data: match[2] }
}

function labelledUser(opts: CallOptions): string {
  const labels = (opts.images ?? []).map((img, i) => `${i + 1}. ${img.label}`)
  if (!labels.length) return opts.user
  return `${opts.user}\n\nATTACHED FRAMES (you can see these images):\n${labels.join('\n')}`
}

const joinUrl = (base: string, tail: string) => `${base.replace(/\/+$/, '')}/${tail.replace(/^\/+/, '')}`

function endpointFor(provider: DirectorProvider, settings: DirectorSettings): string {
  const base = settings.baseUrl.trim() || provider.baseUrl
  if (!base) {
    if (provider.id === 'custom') {
      throw new DirectorError('BAD_URL', 'Add the API base URL for your custom provider.', 'For example https://api.example.com/v1')
    }
    throw new DirectorError('BAD_URL', 'This provider has no endpoint configured.')
  }
  let parsed: URL
  try {
    parsed = new URL(base)
  } catch {
    throw new DirectorError('BAD_URL', 'That API URL is not a valid address.', base)
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new DirectorError('BAD_URL', 'Use an http:// or https:// API URL.', base)
  }
  const isLocal =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '[::1]' ||
    parsed.hostname === '0.0.0.0' ||
    /^10\./.test(parsed.hostname) ||
    /^192\.168\./.test(parsed.hostname) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(parsed.hostname)
  if (parsed.protocol === 'http:' && !isLocal) {
    throw new DirectorError(
      'BAD_URL',
      'Plain http:// is only allowed for local endpoints.',
      'Use https:// so your key is not sent in clear text.',
    )
  }
  if (provider.protocol === 'google') return base
  if (provider.protocol === 'anthropic') {
    return /\/messages\/?$/.test(base) ? base : joinUrl(base, 'messages')
  }
  return /\/chat\/completions\/?$/.test(base) ? base : joinUrl(base, 'chat/completions')
}

function requireKey(provider: DirectorProvider, settings: DirectorSettings): string {
  const key = settings.apiKey.trim()
  if (!key && provider.key === 'required') {
    throw new DirectorError('NO_KEY', `Add your ${provider.name} API key to start directing.`, provider.keyUrl)
  }
  return key
}

async function post(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new DirectorError('ABORTED', 'Direction cancelled.')
    }
    let host = url
    try {
      host = new URL(url).host
    } catch {
      /* keep the raw url */
    }
    throw new DirectorError(
      'CORS',
      `The browser could not reach ${host}.`,
      'The provider may block direct browser requests (CORS) or be offline. A local OpenAI-compatible endpoint, OpenRouter or another provider usually works.',
    )
  }
}

async function describeFailure(response: Response): Promise<{ message: string; detail: string }> {
  let detail = ''
  try {
    const body = await response.text()
    try {
      const parsed = JSON.parse(body) as Record<string, unknown>
      const err = parsed.error
      if (typeof err === 'string') detail = err
      else if (err && typeof err === 'object') {
        const obj = err as Record<string, unknown>
        detail = [obj.message, obj.type, obj.code].filter((x) => typeof x === 'string').join(' · ')
      }
      if (!detail && typeof parsed.message === 'string') detail = parsed.message
      if (!detail) detail = body.slice(0, 400)
    } catch {
      detail = body.slice(0, 400)
    }
  } catch {
    /* body already consumed or empty */
  }
  const status = response.status
  if (status === 401 || status === 403) {
    return { message: 'The provider rejected that API key.', detail: detail || `HTTP ${status}` }
  }
  if (status === 404) {
    return { message: 'That endpoint or model was not found.', detail: detail || 'Check the model name and base URL.' }
  }
  if (status === 429) {
    return { message: 'Rate limit or quota reached.', detail: detail || 'Wait a moment, or use another key or model.' }
  }
  if (status >= 500) {
    return { message: 'The provider had a server error.', detail: detail || `HTTP ${status}` }
  }
  return { message: `The provider rejected the request (HTTP ${status}).`, detail: detail || 'Check the model name and key.' }
}

function codeForStatus(status: number): DirectorErrorCode {
  if (status === 401 || status === 403) return 'AUTH'
  if (status === 404) return 'NOT_FOUND'
  if (status === 429) return 'RATE_LIMIT'
  return 'PROVIDER'
}

function textFromOpenAI(data: unknown): string {
  const choices = (data as { choices?: unknown }).choices
  if (!Array.isArray(choices) || !choices.length) return ''
  const choice = choices[0] as { message?: { content?: unknown }; text?: unknown }
  if (typeof choice.text === 'string') return choice.text
  const content = choice.message?.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text
        }
        return ''
      })
      .join('')
  }
  return ''
}

async function callOpenAI(url: string, provider: DirectorProvider, opts: CallOptions): Promise<string> {
  const key = requireKey(provider, opts.settings)
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (key) headers.Authorization = `Bearer ${key}`
  if (provider.id === 'openrouter') {
    headers['HTTP-Referer'] = location.origin
    headers['X-Title'] = 'ReEdit Director'
  }
  const images = (opts.images ?? [])
    .map((image) => parseImage(image.dataUrl))
    .filter((v): v is { mediaType: string; data: string } => Boolean(v))
  const buildMessages = (includeImages: boolean) => {
    const history = (opts.history ?? []).map((turn) => ({ role: turn.role, content: turn.content }))
    const text = labelledUser(opts)
    const content = includeImages && images.length
      ? [
          { type: 'text', text },
          ...images.map((image) => ({
            type: 'image_url',
            image_url: { url: `data:${image.mediaType};base64,${image.data}`, detail: 'auto' },
          })),
        ]
      : text
    return [
      { role: 'system', content: opts.system },
      ...history,
      { role: 'user', content },
    ]
  }
  let includeImages = images.length > 0
  const body: Record<string, unknown> = {
    model: opts.settings.model.trim(),
    messages: buildMessages(includeImages),
    temperature: 0.25,
    max_tokens: 8192,
    stream: false,
  }

  let response = await post(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: opts.signal,
  })

  // Reasoning models and strict gateways reject individual parameters. Retry
  // without the offending field instead of failing the whole edit.
  for (let attempt = 0; attempt < 4 && response.status === 400; attempt++) {
    const probe = await response.clone().text()
    let changed = false
    if (/max_completion_tokens/i.test(probe) && 'max_completion_tokens' in body) {
      delete body.max_completion_tokens
      changed = true
    } else if (/max_tokens/i.test(probe) && 'max_tokens' in body) {
      delete body.max_tokens
      body.max_completion_tokens = 8192
      changed = true
    }
    if (/temperature/i.test(probe) && 'temperature' in body) {
      delete body.temperature
      changed = true
    }
    if (includeImages && /image|vision|content|multimodal/i.test(probe)) {
      includeImages = false
      body.messages = buildMessages(false)
      changed = true
    }
    if (!changed) break
    response = await post(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: opts.signal,
    })
  }

  if (!response.ok) {
    const failure = await describeFailure(response)
    throw new DirectorError(codeForStatus(response.status), failure.message, failure.detail, response.status)
  }
  const data: unknown = await response.json().catch(() => null)
  const text = textFromOpenAI(data)
  if (!text) {
    const err = (data as { error?: { message?: string } } | null)?.error?.message
    throw new DirectorError('EMPTY', 'The provider returned no text.', err ?? 'Try a different model.')
  }
  return text
}

async function callAnthropic(url: string, provider: DirectorProvider, opts: CallOptions): Promise<string> {
  const key = requireKey(provider, opts.settings)
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true',
  }
  if (key) headers['x-api-key'] = key
  const images = (opts.images ?? [])[0]
  const hasImages = Boolean(images)
  const buildMessages = (includeImages: boolean) => {
    const history = (opts.history ?? []).map((turn) => ({ role: turn.role, content: turn.content }))
    const parts: unknown[] = [{ type: 'text', text: labelledUser(opts) }]
    if (includeImages) {
      for (const image of opts.images ?? []) {
        const parsed = parseImage(image.dataUrl)
        if (!parsed) continue
        parts.push({
          type: 'image',
          source: { type: 'base64', media_type: parsed.mediaType, data: parsed.data },
        })
      }
    }
    return [...history, { role: 'user', content: parts }]
  }
  const body: Record<string, unknown> = {
    model: opts.settings.model.trim(),
    max_tokens: 8192,
    temperature: 0.25,
    system: opts.system,
    messages: buildMessages(hasImages),
  }
  let response = await post(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: opts.signal,
  })
  if (response.status === 400 && hasImages) {
    const probe = await response.clone().text()
    if (/image|vision|content|multimodal/i.test(probe)) {
      body.messages = buildMessages(false)
      response = await post(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: opts.signal,
      })
    }
  }
  if (!response.ok) {
    const failure = await describeFailure(response)
    throw new DirectorError(codeForStatus(response.status), failure.message, failure.detail, response.status)
  }
  const data = (await response.json().catch(() => null)) as
    | { content?: { type?: string; text?: string }[]; stop_reason?: string }
    | null
  const text = (data?.content ?? [])
    .filter((part) => part.type === 'text' || typeof part.text === 'string')
    .map((part) => part.text ?? '')
    .join('')
  if (!text) {
    throw new DirectorError('EMPTY', 'Claude returned no text.', data?.stop_reason ? `Stop reason: ${data.stop_reason}` : undefined)
  }
  return text
}

async function callGoogle(url: string, provider: DirectorProvider, opts: CallOptions): Promise<string> {
  const key = requireKey(provider, opts.settings)
  const model = opts.settings.model.trim().replace(/^models\//, '')
  if (!model) throw new DirectorError('NO_MODEL', 'Choose a Gemini model.')
  const endpoint = `${url.replace(/\/+$/, '')}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`
  let includeSystem = true
  let includeMime = true
  let includeTemperature = true
  let includeImages = (opts.images?.length ?? 0) > 0
  let response: Response

  const buildContents = () => {
    const history = (opts.history ?? []).map((turn) => ({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.content }],
    }))
    const parts: Record<string, unknown>[] = [
      { text: includeSystem ? labelledUser(opts) : `${opts.system}\n\n${labelledUser(opts)}` },
    ]
    if (includeImages) {
      for (const image of opts.images ?? []) {
        const parsed = parseImage(image.dataUrl)
        if (!parsed) continue
        parts.push({ inline_data: { mime_type: parsed.mediaType, data: parsed.data } })
      }
    }
    return [...history, { role: 'user', parts }]
  }

  for (let attempt = 0; ; attempt++) {
    const body: Record<string, unknown> = {
      contents: buildContents(),
    }
    if (includeSystem) body.systemInstruction = { parts: [{ text: opts.system }] }
    const generationConfig: Record<string, unknown> = { maxOutputTokens: 8192 }
    if (includeTemperature) generationConfig.temperature = 0.25
    if (includeMime) generationConfig.responseMimeType = 'application/json'
    body.generationConfig = generationConfig

    response = await post(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: opts.signal,
    })
    if (response.status !== 400 || attempt >= 4) break
    const probe = await response.clone().text()
    let changed = false
    if (/systemInstruction|system instruction/i.test(probe) && includeSystem) {
      includeSystem = false
      changed = true
    }
    if (/responseMimeType|response mime/i.test(probe) && includeMime) {
      includeMime = false
      changed = true
    }
    if (/temperature/i.test(probe) && includeTemperature) {
      includeTemperature = false
      changed = true
    }
    if (includeImages && /image|vision|inline_data|multimodal/i.test(probe)) {
      includeImages = false
      changed = true
    }
    if (!changed) break
  }

  if (!response.ok) {
    const failure = await describeFailure(response)
    throw new DirectorError(codeForStatus(response.status), failure.message, failure.detail, response.status)
  }
  const data = (await response.json().catch(() => null)) as
    | {
        candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[]
        promptFeedback?: { blockReason?: string }
      }
    | null
  const candidate = data?.candidates?.[0]
  const text = (candidate?.content?.parts ?? []).map((part) => part.text ?? '').join('')
  if (!text) {
    const blocked = data?.promptFeedback?.blockReason
    throw new DirectorError(
      'EMPTY',
      blocked ? 'Gemini blocked that request.' : 'Gemini returned no text.',
      blocked ?? candidate?.finishReason ?? 'Try a different model or a shorter brief.',
    )
  }
  return text
}

/** Send one planning request and return the raw model text. */
export async function requestDirector(opts: CallOptions): Promise<string> {
  const provider = providerById(opts.settings.provider)
  if (!opts.settings.model.trim() && provider.protocol !== 'google') {
    throw new DirectorError('NO_MODEL', 'Choose or type a model name.')
  }
  const url = endpointFor(provider, opts.settings)
  if (provider.protocol === 'anthropic') return callAnthropic(url, provider, opts)
  if (provider.protocol === 'google') return callGoogle(url, provider, opts)
  return callOpenAI(url, provider, opts)
}

/** A masked, human-readable key hint. Never reveal a short key in full. */
export function keyHint(key: string): string {
  const clean = key.trim()
  if (!clean) return ''
  return clean.length > 8 ? `•••• ${clean.slice(-4)}` : '••••'
}
