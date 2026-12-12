import { useEffect, useState } from 'react'
import { Button, Icon, Logo } from '../ui/kit'
import { toggleLite, useLite } from '../lib/lite'
import { navigate } from '../router'
import { TOOLS } from '../tools/catalog'

export function SiteNav() {
  const [scrolled, setScrolled] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const lite = useLite()

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    const close = () => setMenuOpen(false)
    window.addEventListener('hashchange', close)
    return () => window.removeEventListener('hashchange', close)
  }, [])

  useEffect(() => {
    if (!menuOpen) return
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Element
      if (target.closest('.nav-mobile') || target.closest('.nav-menu-btn')) return
      setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  return (
    <header className={`nav ${scrolled ? 'nav-scrolled' : ''}`}>
      <div className="nav-inner">
        <a className="nav-brand" href="#/" aria-label="ReEdit home">
          <Logo size={28} />
          <span className="nav-wordmark">ReEdit</span>
          <span className="nav-version">1.0</span>
        </a>
        <nav className="nav-links" aria-label="Primary">
          <a href="#/editor">Editor</a>
          <a href="#/tools">Tools</a>
          <a href="#/companions">Companions</a>
          <a href="#/#director">Director</a>
          <a href="#/#suite">Suite</a>
          <a href="#/#privacy">Privacy</a>
        </nav>
        <div className="nav-actions">
          <button
            className={`nav-lite ${lite ? 'on' : ''}`}
            onClick={toggleLite}
            aria-pressed={lite}
            title={lite ? 'Lite mode is on — lower preview resolution and fewer effects' : 'Turn on Lite mode for slower devices'}
          >
            <Icon name="bolt" size={12} />
            <span>Lite</span>
          </button>
          <span className="nav-local">
            <span className="pulse-dot" /> 100% on-device
          </span>
          <Button variant="primary" size="sm" icon="play" onClick={() => navigate('/editor')}>
            Open editor
          </Button>
          <button
            className="nav-menu-btn"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-controls="nav-mobile"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          >
            <Icon name={menuOpen ? 'x' : 'more'} size={20} />
          </button>
        </div>
      </div>
      {menuOpen && (
        <nav
          id="nav-mobile"
          className="nav-mobile"
          aria-label="Mobile"
          onClick={(e) => {
            if ((e.target as Element).closest('a, button')) setMenuOpen(false)
          }}
        >
          <a href="#/editor">Editor</a>
          <a href="#/tools">All {TOOLS.length} tools</a>
          <a href="#/companions">Companions · REC / RECC</a>
          <a href="#/#director">Director</a>
          <a href="#/#suite">Suite</a>
          <a href="#/#privacy">Privacy</a>
          <button className="btn btn-primary btn-sm btn-block" onClick={() => navigate('/editor')}>
            <Icon name="play" size={14} /> Open editor
          </button>
        </nav>
      )}
    </header>
  )
}

export function SiteFooter() {
  const photo = [
    ['background-remover', 'Background Remover'],
    ['image-resize', 'Image Resizer'],
    ['image-crop', 'Crop & Straighten'],
    ['photo-enhancer', 'Photo Enhancer'],
    ['image-compress', 'Compressor'],
    ['photo-filters', 'Filter Studio'],
  ]
  const video = [
    ['video-trim', 'Video Trimmer'],
    ['video-to-gif', 'Video to GIF'],
    ['video-compress', 'Compressor'],
    ['video-resize', 'Resizer'],
    ['video-speed', 'Speed Changer'],
    ['screen-recorder', 'Screen Recorder'],
  ]
  const gif = [
    ['gif-maker', 'GIF Maker'],
    ['gif-resize', 'GIF Resizer'],
    ['gif-splitter', 'GIF Splitter'],
    ['gif-speed', 'GIF Speed'],
  ]

  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-brand">
          <a className="nav-brand" href="#/">
            <Logo size={28} />
            <span className="nav-wordmark">ReEdit</span>
          </a>
          <p>
            A studio-grade editor and {TOOLS.length} creative tools that run entirely in your
            browser. Your files never leave this device.
          </p>
          <div className="footer-badges">
            <span className="badge">
              <Icon name="cloudOff" size={12} /> No cloud
            </span>
            <span className="badge">
              <Icon name="shield" size={12} /> Private
            </span>
            <span className="badge">
              <Icon name="bolt" size={12} /> Instant
            </span>
          </div>
        </div>
        <div className="site-footer-col">
          <h4>Suite</h4>
          <a href="#/editor">Video editor</a>
          <a href="#/editor?director=1">Director</a>
          <a href="#/tools">All {TOOLS.length} tools</a>
          <a href="#/companions">REC / RECC companions</a>
          <a href="#/#suite">Popular tools</a>
          <a href="#/#privacy">How it works</a>
        </div>
        <div className="site-footer-col">
          <h4>Photo</h4>
          {photo.map(([id, label]) => (
            <a key={id} href={`#/tools/${id}`}>
              {label}
            </a>
          ))}
        </div>
        <div className="site-footer-col">
          <h4>Video</h4>
          {video.map(([id, label]) => (
            <a key={id} href={`#/tools/${id}`}>
              {label}
            </a>
          ))}
        </div>
        <div className="site-footer-col">
          <h4>GIF</h4>
          {gif.map(([id, label]) => (
            <a key={id} href={`#/tools/${id}`}>
              {label}
            </a>
          ))}
        </div>
      </div>
      <div className="site-footer-bottom">
        <span>© {new Date().getFullYear()} ReEdit. Built for the open web.</span>
        <span className="mono">no uploads · no tracking · no watermark</span>
      </div>
    </footer>
  )
}
