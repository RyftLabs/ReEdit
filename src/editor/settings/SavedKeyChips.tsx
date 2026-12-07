import { Icon, toast } from '../../ui/kit'
import { endpointLabel, keyHint, providerById } from '../director/providers'
import { activateSavedKey, useSettingsStore } from './store'

/** A compact key switcher for Director's model panel. */
export default function SavedKeyChips({ onManage }: { onManage?: () => void }) {
  const { settings, keys } = useSettingsStore()
  if (!keys.length) return null
  return (
    <div className="dir-key-switch">
      <div className="dir-label-row">
        <span className="dir-key-switch-label">Saved keys</span>
        {onManage && (
          <button type="button" className="dir-link" onClick={onManage}>
            Manage <Icon name="arrowUpRight" size={11} />
          </button>
        )}
      </div>
      <div className="dir-key-chips" role="group" aria-label="Saved API keys">
        {keys.map((key) => {
          const active = settings.activeKeyId === key.id
          const provider = providerById(key.provider)
          return (
            <button
              type="button"
              key={key.id}
              className={`dir-key-chip ${active ? 'on' : ''}`}
              aria-pressed={active}
              title={`${key.label} · ${key.baseUrl ? endpointLabel(key.baseUrl) : provider.name} · ${keyHint(key.key)}`}
              onClick={() => {
                if (active) return
                if (activateSavedKey(key.id)) toast(`Using ${key.label} · ${provider.name}`)
              }}
            >
              <span className={`dir-key-dot provider-${key.provider}`} />
              <span>
                <b>{key.label}</b>
                <em>
                  {key.provider === 'custom' && key.baseUrl
                    ? endpointLabel(key.baseUrl)
                    : provider.name}{' '}
                  · {keyHint(key.key)}
                </em>
              </span>
              {active && <Icon name="check" size={12} />}
            </button>
          )
        })}
      </div>
    </div>
  )
}
