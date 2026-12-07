import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLite } from '../../lib/lite'
import { Icon } from '../../ui/kit'
import { isConnectionReady, providerById } from '../director/providers'
import AiSettings from './AiSettings'
import EditorSettings from './EditorSettings'
import PrivacySettings from './PrivacySettings'
import { useSettingsStore } from './store'

type SettingsTab = 'ai' | 'editor' | 'data'

const TABS: { id: SettingsTab; label: string; icon: 'cpu' | 'sliders' | 'shield' }[] = [
  { id: 'ai', label: 'AI & keys', icon: 'cpu' },
  { id: 'editor', label: 'Editor', icon: 'sliders' },
  { id: 'data', label: 'Privacy & data', icon: 'shield' },
]

export default function SettingsDialog({
  onClose,
  returnFocusSelector,
}: {
  onClose: () => void
  returnFocusSelector?: string
}) {
  const { settings, keys } = useSettingsStore()
  const [tab, setTab] = useState<SettingsTab>('ai')
  const lite = useLite()
  const provider = providerById(settings.provider)
  const moveTab = (current: SettingsTab, delta: number) => {
    const index = TABS.findIndex((item) => item.id === current)
    const next = TABS[(index + delta + TABS.length) % TABS.length]
    setTab(next.id)
    document.getElementById(`st-tab-${next.id}`)?.focus()
  }
  const ready = isConnectionReady(settings)
  const rootRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const timer = window.setTimeout(() => closeRef.current?.focus(), 30)
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        onClose()
        return
      }
      if (event.key !== 'Tab') return
      const root = rootRef.current
      if (!root) return
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null)
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    // Capture phase so Escape closes only this dialog, not the Director panel
    // underneath it. Both listen on window.
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = prevOverflow
      const fallback = returnFocusSelector
        ? document.querySelector<HTMLElement>(returnFocusSelector)
        : null
      const target =
        previous && previous !== document.body && previous.isConnected ? previous : fallback
      target?.focus()
    }
  }, [onClose, returnFocusSelector])

  return createPortal(
    <div
      className="st-backdrop"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="st-dialog" role="dialog" aria-modal="true" aria-labelledby="st-title" ref={rootRef}>
        <header className="st-top">
          <div className="st-brand">
            <span className="st-mark"><Icon name="settings" size={18} /></span>
            <div>
              <span className="st-eyebrow">ReEdit · local workspace</span>
              <b id="st-title">Settings</b>
            </div>
          </div>
          <div className="st-top-meta">
            <span className={`st-status ${ready ? 'ok' : ''}`}>
              <span className="pulse-dot" /> {ready ? 'Configured' : 'Setup needed'}
            </span>
            <button
              ref={closeRef}
              type="button"
              className="btn-icon st-close"
              aria-label="Close settings"
              title="Close settings"
              onClick={onClose}
            >
              <Icon name="x" size={17} />
            </button>
          </div>
        </header>

        <div className="st-shell">
          <nav className="st-nav" role="tablist" aria-label="Settings sections">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`st-tab-${item.id}`}
                aria-selected={tab === item.id}
                aria-controls={`st-panel-${item.id}`}
                tabIndex={tab === item.id ? 0 : -1}
                className={tab === item.id ? 'on' : ''}
                onClick={() => setTab(item.id)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                    event.preventDefault()
                    moveTab(item.id, 1)
                  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                    event.preventDefault()
                    moveTab(item.id, -1)
                  } else if (event.key === 'Home' || event.key === 'End') {
                    event.preventDefault()
                    const next = event.key === 'Home' ? TABS[0] : TABS[TABS.length - 1]
                    setTab(next.id)
                    document.getElementById(`st-tab-${next.id}`)?.focus()
                  }
                }}
              >
                <Icon name={item.icon} size={15} />
                <span>
                  <b>{item.label}</b>
                  <em>
                    {item.id === 'ai'
                      ? `${provider.name} · ${keys.length} key${keys.length === 1 ? '' : 's'}`
                      : item.id === 'editor'
                        ? lite ? 'Lite mode on' : 'Full quality'
                        : 'Local only'}
                  </em>
                </span>
              </button>
            ))}
            <div className="st-nav-foot">
              <Icon name="cloudOff" size={13} />
              <span>No account<br />No server</span>
            </div>
          </nav>

          <main
            className="st-main"
            id={`st-panel-${tab}`}
            role="tabpanel"
            aria-labelledby={`st-tab-${tab}`}
          >
            {tab === 'ai' && <AiSettings />}

            {tab === 'editor' && <EditorSettings />}

            {tab === 'data' && <PrivacySettings />}
          </main>
        </div>

        <footer className="st-foot">
          <span><span className="pulse-dot" /> Your key stays in this browser</span>
          <span className="mono">v1 · local</span>
        </footer>
      </div>
    </div>,
    document.body,
  )
}
