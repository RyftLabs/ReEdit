import { setLite, useLite } from '../../lib/lite'
import { Icon, Toggle } from '../../ui/kit'

export default function EditorSettings() {
  const lite = useLite()
  return (
    <>
                <section className="st-section">
                  <header className="st-section-head">
                    <span className="st-eyebrow">Performance</span>
                    <h2>Make the editor lighter</h2>
                    <p>
                      Lite mode keeps every tool and effect, but spends less GPU, CPU and memory on the
                      preview and thumbnails. It auto-enables on very small devices.
                    </p>
                  </header>
                  <div className="st-panel">
                    <div className="st-pref-row">
                      <div>
                        <b>Lite mode</b>
                        <p>Lower monitor resolution, fewer thumbnails and a capped preview rate.</p>
                      </div>
                      <Toggle
                        label={lite ? 'On' : 'Off'}
                        checked={lite}
                        onChange={(value) => setLite(value)}
                      />
                    </div>
                  </div>
                </section>

                <section className="st-section">
                  <header className="st-section-head">
                    <span className="st-eyebrow">Local project</span>
                    <h2>Your cut saves itself</h2>
                    <p>
                      ReEdit autosaves the timeline and media in this browser after every edit. Use
                      Project → Export project for a portable encrypted archive.
                    </p>
                  </header>
                  <div className="st-fact-list">
                    <div><Icon name="check" size={14} /><span>Autosave is always on</span><em>Local</em></div>
                    <div><Icon name="shield" size={14} /><span>No uploads, no account</span><em>Private</em></div>
                    <div><Icon name="film" size={14} /><span>Media stays in this tab</span><em>No server</em></div>
                  </div>
                </section>
    </>
  )
}
