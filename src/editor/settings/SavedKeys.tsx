import { useState } from 'react'
import { Button, Icon, toast } from '../../ui/kit'
import {
  DIRECTOR_PROVIDERS,
  endpointLabel,
  keyHint,
  providerById,
  type ProviderId,
} from '../director/providers'
import {
  activateSavedKey,
  addSavedKey,
  removeSavedKey,
  saveActiveKey,
  useSettingsStore,
} from './store'

export default function SavedKeys() {
  const { settings, keys } = useSettingsStore()
  const [adding, setAdding] = useState(false)
  const [draftProvider, setDraftProvider] = useState<ProviderId>(settings.provider)
  const [draftLabel, setDraftLabel] = useState('')
  const [draftKey, setDraftKey] = useState('')
  const [draftBaseUrl, setDraftBaseUrl] = useState('')
  const [draftModel, setDraftModel] = useState('')
  const [showKey, setShowKey] = useState(false)

  const draftInfo = providerById(draftProvider)
  const activeSaved = settings.activeKeyId
    ? keys.find((key) => key.id === settings.activeKeyId) ?? null
    : null
  const adHocKey = settings.apiKey.trim() && !activeSaved

  const beginAdd = () => {
    const available = DIRECTOR_PROVIDERS.filter((provider) => provider.key !== 'none')
    const next = available.some((provider) => provider.id === settings.provider)
      ? settings.provider
      : available[0].id
    const info = providerById(next)
    setDraftProvider(next)
    setDraftBaseUrl(next === settings.provider ? settings.baseUrl : info.baseUrl)
    setDraftModel(next === settings.provider ? settings.model : info.models[0] ?? '')
    setDraftLabel('')
    setDraftKey('')
    setShowKey(false)
    setAdding(true)
  }

  const customIncomplete =
    draftProvider === 'custom' && (!draftBaseUrl.trim() || !draftModel.trim())

  const save = () => {
    if (!draftKey.trim() || customIncomplete) return
    const saved = addSavedKey({
      provider: draftProvider,
      label: draftLabel,
      key: draftKey,
      baseUrl: draftProvider === 'custom' ? draftBaseUrl : undefined,
      model: draftProvider === 'custom' ? draftModel : undefined,
    })
    if (!saved) return
    toast(`Using ${saved.label} · ${providerById(saved.provider).name}`)
    setAdding(false)
    setDraftKey('')
    setDraftLabel('')
    setShowKey(false)
  }

  return (
    <div className="st-keys">
      <div className="st-block-head">
        <div>
          <span className="st-eyebrow">Credentials</span>
          <h3>API keys</h3>
          <p>Switch the key Director uses, or keep a few ready for different providers.</p>
        </div>
        {!adding && keys.length > 0 && (
          <Button size="sm" variant="outline" icon="plus" onClick={beginAdd}>
            Add key
          </Button>
        )}
      </div>

      {keys.length === 0 && !adding && (
        <div className="st-empty">
          <span className="st-empty-icon"><Icon name="lock" size={18} /></span>
          <div>
            <b>No key saved yet</b>
            <p>
              Add a key for OpenAI, Anthropic, Gemini, Groq or any OpenAI-compatible endpoint.
              It is stored only in this browser. No key? Use Local MCP via REC or RECC below.
            </p>
          </div>
          <Button size="sm" variant="primary" icon="plus" onClick={beginAdd}>
            Connect a key
          </Button>
        </div>
      )}

      {keys.length > 0 && (
        <div className="st-key-list" role="list" aria-label="Saved API keys">
          {keys.map((key) => {
            const active = settings.activeKeyId === key.id
            const provider = providerById(key.provider)
            return (
              <div className={`st-key ${active ? 'on' : ''}`} key={key.id} role="listitem">
                <button
                  type="button"
                  className="st-key-main"
                  aria-pressed={active}
                  title={key.baseUrl ? `${key.label} · ${endpointLabel(key.baseUrl)}` : key.label}
                  onClick={() => {
                    if (active) return
                    if (activateSavedKey(key.id)) toast(`Using ${key.label} · ${provider.name}`)
                  }}
                >
                  <span className={`st-key-dot provider-${key.provider}`} />
                  <span className="st-key-copy">
                    <b>{key.label}</b>
                    <em>
                      {key.provider === 'custom' && key.baseUrl
                        ? endpointLabel(key.baseUrl)
                        : provider.name}{' '}
                      · {keyHint(key.key)}
                    </em>
                  </span>
                  <span className={`st-key-state ${active ? 'on' : ''}`}>
                    {active ? <><Icon name="check" size={12} /> In use</> : 'Use'}
                  </span>
                </button>
                <button
                  type="button"
                  className="st-key-remove"
                  aria-label={`Remove saved key ${key.label}`}
                  title={`Remove ${key.label}`}
                  onClick={() => {
                    if (
                      !window.confirm(
                        `Remove the saved key “${key.label}”? If it is in use, ReEdit will switch to another saved key for ${provider.name} when one exists.`,
                      )
                    )
                      return
                    if (removeSavedKey(key.id)) toast('Saved key removed')
                  }}
                >
                  <Icon name="trash" size={14} />
                </button>
              </div>
            )
          })}
        </div>
      )}

      {adHocKey && !adding && (
        <div className="st-adhoc">
          <span className="st-key-dot" />
          <div>
            <b>Unsaved key</b>
            <em>{providerById(settings.provider).name} · {keyHint(settings.apiKey)}</em>
          </div>
          <Button
            size="sm"
            variant="outline"
            icon="lock"
            onClick={() => {
              const saved = saveActiveKey()
              if (saved) toast(`Saved ${saved.label}`)
            }}
          >
            Save this key
          </Button>
        </div>
      )}

      {adding && (
        <div className="st-add-key">
          <div className="st-add-head">
            <div>
              <span className="st-eyebrow">New credential</span>
              <b>Add an API key</b>
            </div>
            <button
              type="button"
              className="st-icon-x"
              aria-label="Cancel adding a key"
              onClick={() => setAdding(false)}
            >
              <Icon name="x" size={15} />
            </button>
          </div>
          <div className="st-grid-2">
            <label className="st-field">
              <span>Provider</span>
              <select
                value={draftProvider}
                onChange={(event) => {
                  const next = event.target.value as ProviderId
                  const info = providerById(next)
                  setDraftProvider(next)
                  setDraftBaseUrl(next === settings.provider ? settings.baseUrl : info.baseUrl)
                  setDraftModel(next === settings.provider ? settings.model : info.models[0] ?? '')
                }}
              >
                {DIRECTOR_PROVIDERS.filter((provider) => provider.key !== 'none').map((provider) => (
                  <option key={provider.id} value={provider.id}>
                    {provider.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="st-field">
              <span>Label <em>optional</em></span>
              <input
                value={draftLabel}
                onChange={(event) => setDraftLabel(event.target.value)}
                placeholder={`${draftInfo.name} key`}
                maxLength={60}
                autoComplete="off"
              />
            </label>
          </div>
          {draftProvider === 'custom' && (
            <div className="st-grid-2">
              <label className="st-field">
                <span>API base URL</span>
                <input
                  value={draftBaseUrl}
                  onChange={(event) => setDraftBaseUrl(event.target.value)}
                  placeholder="https://api.example.com/v1"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <label className="st-field">
                <span>Model</span>
                <input
                  value={draftModel}
                  onChange={(event) => setDraftModel(event.target.value)}
                  placeholder="Model id"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
            </div>
          )}
          <label className="st-field">
            <span>
              API key
            </span>
            <div className="st-secret">
              <Icon name="lock" size={14} />
              <input
                type={showKey ? 'text' : 'password'}
                value={draftKey}
                onChange={(event) => setDraftKey(event.target.value)}
                placeholder={`Paste your ${draftInfo.name} key`}
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                className="st-secret-action"
                aria-label={showKey ? 'Hide API key' : 'Show API key'}
                onClick={() => setShowKey((value) => !value)}
              >
                <Icon name="eye" size={14} />
              </button>
            </div>
          </label>
          <div className="st-add-foot">
            <p>
              {draftInfo.local
                ? 'Local endpoints cannot be reached from an https page. Run ReEdit locally or use an https tunnel.'
                : draftProvider === 'custom'
                  ? 'The endpoint, model and key are saved together so switching back reconnects.'
                  : 'The key is sent only to the provider you choose, straight from this tab.'}
              {draftInfo.keyUrl && (
                <>
                  {' '}
                  <a href={draftInfo.keyUrl} target="_blank" rel="noreferrer">
                    Get a {draftInfo.name} key <Icon name="arrowUpRight" size={10} />
                  </a>
                </>
              )}
            </p>
            <div className="st-add-actions">
              <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="primary"
                icon="check"
                onClick={save}
                disabled={!draftKey.trim() || customIncomplete}
              >
                Save &amp; use
              </Button>
            </div>
          </div>
        </div>
      )}

      <p className="st-fineprint">
        <Icon name="shield" size={12} /> Keys are never uploaded, logged or sent to ReEdit.{' '}
        {settings.remember
          ? 'Saved keys stay in this browser until you remove them.'
          : 'They stay in memory only and clear on reload or when this tab closes.'}
      </p>
    </div>
  )
}
