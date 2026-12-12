import { Icon, Toggle } from '../../ui/kit'
import {
  DIRECTOR_PROVIDERS,
  endpointLabel,
  isConnectionReady,
  keyHint,
  providerById,
  type ProviderId,
} from '../director/providers'
import LocalMcp from './LocalMcp'
import SavedKeys from './SavedKeys'
import { selectProvider, updateSettings, useSettingsStore } from './store'

export default function AiSettings() {
  const { settings, keys } = useSettingsStore()
  const provider = providerById(settings.provider)
  const ready = isConnectionReady(settings)
  const activeSaved = settings.activeKeyId
    ? keys.find((key) => key.id === settings.activeKeyId) ?? null
    : null
  const activeEndpoint =
    provider.id === 'custom' && settings.baseUrl.trim()
      ? endpointLabel(settings.baseUrl)
      : provider.name
  return (
    <>
                <section className="st-section">
                  <header className="st-section-head">
                    <span className="st-eyebrow">Model setup</span>
                    <h2>Bring your own model</h2>
                    <p>
                      Director plans and Motion Lab generation use the provider and key you pick here.
                      Requests go from this tab straight to that provider.
                    </p>
                  </header>
                  <div className="st-panel">
                    <div className="st-connection">
                      <span className="st-provider-mark"><span className={`st-key-dot provider-${settings.provider}`} /></span>
                      <div className="st-connection-copy">
                        <b>{provider.name}</b>
                        <em>{provider.blurb}</em>
                      </div>
                      <span className={`st-ready ${ready ? 'ok' : ''}`}>
                        <Icon name={ready ? 'check' : 'lock'} size={12} />
                        {ready ? 'Ready' : 'Setup needed'}
                      </span>
                    </div>

                    <div className="st-grid-2">
                      <label className="st-field">
                        <span>Provider</span>
                        <select
                          value={settings.provider}
                          onChange={(event) => selectProvider(event.target.value as ProviderId)}
                        >
                          {DIRECTOR_PROVIDERS.map((entry) => (
                            <option key={entry.id} value={entry.id}>
                              {entry.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="st-field">
                        <span>Model</span>
                        <input
                          type="text"
                          value={settings.model}
                          onChange={(event) => updateSettings({ model: event.target.value })}
                          placeholder="Type any model id"
                          autoComplete="off"
                          spellCheck={false}
                          list="st-model-list"
                        />
                        <datalist id="st-model-list">
                          {provider.models.map((model) => (
                            <option key={model} value={model} />
                          ))}
                        </datalist>
                      </label>
                    </div>
                    {provider.models.length > 0 && (
                      <div className="st-model-chips">
                        {provider.models.slice(0, 5).map((model) => (
                          <button
                            key={model}
                            type="button"
                            className={settings.model === model ? 'on' : ''}
                            onClick={() => updateSettings({ model })}
                          >
                            {model}
                          </button>
                        ))}
                      </div>
                    )}
                    {(provider.id === 'custom' || provider.id === 'ollama') && (
                      <label className="st-field">
                        <span>API base URL</span>
                        <input
                          type="text"
                          value={settings.baseUrl}
                          onChange={(event) => updateSettings({ baseUrl: event.target.value })}
                          placeholder="https://api.example.com/v1"
                          autoComplete="off"
                          spellCheck={false}
                        />
                        <small>OpenAI-compatible: /chat/completions is appended automatically.</small>
                      </label>
                    )}
                    <div className="st-current-key">
                      <span className={`st-key-dot provider-${settings.provider}`} />
                      <div>
                        <b>
                          {activeSaved
                            ? activeSaved.label
                            : settings.apiKey
                              ? 'Active key'
                              : provider.key === 'required'
                                ? 'No key connected'
                                : 'No key required'}
                        </b>
                        <em>
                          {settings.apiKey
                            ? `${activeEndpoint} · ${keyHint(settings.apiKey)}`
                            : provider.key === 'required'
                              ? 'Add a saved key below to start.'
                              : !ready
                                ? 'Complete the endpoint and model above to start.'
                                : provider.local
                                  ? 'Local endpoints do not need a key.'
                                  : 'This endpoint can be used without a key.'}
                        </em>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="st-mcp-jump"
                      onClick={() =>
                        document.getElementById('st-local-mcp')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                      }
                    >
                      <Icon name="cpu" size={15} />
                      <span>
                        <b>Local MCP via REC / RECC</b>
                        <em>No API key · local renderer and agent connection</em>
                      </span>
                      <Icon name="arrowDown" size={14} />
                    </button>
                  </div>
                </section>

                <section className="st-section">
                  <div className="st-panel st-panel-keys">
                    <SavedKeys />
                  </div>
                </section>

                <section className="st-section" id="st-local-mcp">
                  <header className="st-section-head">
                    <span className="st-eyebrow">No API key</span>
                    <h2>Local MCP via REC or RECC</h2>
                    <p>
                      Connect the editor to a local companion instead of a cloud key. REC renders
                      with ffmpeg and opens an MCP server for an AI agent; RECC renders in the
                      background in this browser. Both stay on this machine.
                    </p>
                  </header>
                  <LocalMcp />
                </section>

                <section className="st-section">
                  <div className="st-panel">
                    <Toggle
                      label="Remember keys and settings"
                      hint={
                        settings.remember
                          ? 'Saved keys and the active connection survive a reload. Stored in this browser only.'
                          : 'Keys and settings stay in memory only and clear on reload or when this tab closes.'
                      }
                      checked={settings.remember}
                      onChange={(value) => updateSettings({ remember: value })}
                    />
                  </div>
                </section>
    </>
  )
}
