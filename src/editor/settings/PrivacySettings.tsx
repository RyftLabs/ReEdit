import { useState } from 'react'
import { Button, Icon, toast } from '../../ui/kit'
import { clearChat, loadChat } from '../director/chat'
import { clearSavedKeys, useSettingsStore } from './store'

export default function PrivacySettings() {
  const { settings, keys } = useSettingsStore()
  const [chatCount, setChatCount] = useState(() => loadChat().messages.length)

  const clearKeys = () => {
    if (!keys.length && !settings.apiKey.trim()) return
    if (!window.confirm('Remove every saved API key and disconnect the active key? This cannot be undone.')) return
    clearSavedKeys()
    toast('Saved API keys cleared')
  }

  const clearConversation = () => {
    if (!chatCount) return
    if (!window.confirm('Clear the Director conversation saved in this browser?')) return
    clearChat()
    window.dispatchEvent(new Event('reedit:chat-cleared'))
    setChatCount(0)
    toast('Director conversation cleared')
  }

  return (
    <>
                <section className="st-section">
                  <header className="st-section-head">
                    <span className="st-eyebrow">Privacy</span>
                    <h2>Everything stays here</h2>
                    <p>
                      ReEdit is a local editor. There is no ReEdit account, no ReEdit telemetry and
                      no upload pipeline. The only request ReEdit makes is the model call you
                      configure.
                    </p>
                  </header>
                  <div className="st-fact-list">
                    <div>
                      <Icon name="lock" size={14} />
                      <span>API keys</span>
                      <em>{keys.length ? `${keys.length} saved` : 'None'}</em>
                    </div>
                    <div>
                      <Icon name="sparkle" size={14} />
                      <span>Director conversation</span>
                      <em>{chatCount} message{chatCount === 1 ? '' : 's'}</em>
                    </div>
                    <div>
                      <Icon name="shield" size={14} />
                      <span>Store mode</span>
                      <em>{settings.remember ? 'On this device' : 'Memory only'}</em>
                    </div>
                  </div>
                </section>

                <section className="st-section">
                  <header className="st-section-head">
                    <span className="st-eyebrow">Local data</span>
                    <h3>Clear what this browser keeps</h3>
                    <p>These actions only touch this browser. Your current project and media stay untouched.</p>
                  </header>
                  <div className="st-danger-list">
                    <div>
                      <div>
                        <b>Saved API keys</b>
                        <p>Remove every saved key and disconnect the active one.</p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        icon="trash"
                        disabled={!keys.length && !settings.apiKey}
                        onClick={clearKeys}
                      >
                        Clear keys
                      </Button>
                    </div>
                    <div>
                      <div>
                        <b>Director conversation</b>
                        <p>Delete the stored chat and every plan card in it.</p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        icon="trash"
                        disabled={!chatCount}
                        onClick={clearConversation}
                      >
                        Clear chat
                      </Button>
                    </div>
                  </div>
                </section>

                <p className="st-fineprint">
                  <Icon name="cloudOff" size={12} /> ReEdit has no account and no server, and adds no telemetry.
                </p>
    </>
  )
}
