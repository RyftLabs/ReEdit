import { useEffect } from 'react'
import { SiteFooter, SiteNav } from './components/SiteNav'
import { ToolPage } from './components/ToolPage'
import EditorPage from './editor/EditorPage'
import Companions from './pages/Companions'
import Home from './pages/Home'
import ToolsIndex from './pages/Tools'
import { useLite } from './lib/lite'
import { useRoute } from './router'
import { getTool } from './tools/catalog'
import { TOOL_COMPONENTS } from './tools/registry'
import { Icon, ToastHost } from './ui/kit'

function NotFound() {
  return (
    <div className="tl">
      <div className="tl-wrap" style={{ paddingTop: 140, textAlign: 'center' }}>
        <span className="eyebrow">404</span>
        <h1 style={{ fontSize: 40, letterSpacing: '-0.03em', margin: '14px 0' }}>
          This cut doesn’t exist.
        </h1>
        <p className="muted" style={{ marginBottom: 24 }}>
          The page may have moved. Head back to the suite.
        </p>
        <a className="btn btn-primary" href="#/">
          <Icon name="home" size={16} /> Back home
        </a>
      </div>
    </div>
  )
}

function ToolRoute({ id }: { id: string }) {
  const tool = getTool(id)
  const Component = TOOL_COMPONENTS[id]
  if (!tool || !Component) {
    return (
      <ToolPage tool={getTool('image-resize') ?? { id: '', name: 'Tools', blurb: '', category: 'Photo', icon: 'tools', tags: [], meta: '' }}>
        <div className="tl-panel">
          <div className="tl-panel-body">
            <p>That tool could not be found.</p>
            <a className="btn btn-outline btn-sm" href="#/tools">
              Browse all tools
            </a>
          </div>
        </div>
      </ToolPage>
    )
  }
  return <Component />
}

export default function App() {
  useLite()
  const route = useRoute()

  useEffect(() => {
    if (route.name !== 'home' || !route.anchor) return
    const target = document.getElementById(route.anchor)
    if (!target) return
    const frame = requestAnimationFrame(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    return () => cancelAnimationFrame(frame)
  }, [route])

  return (
    <>
      {route.name === 'home' && (
        <>
          <SiteNav />
          <Home />
          <SiteFooter />
        </>
      )}
      {route.name === 'tools' && <ToolsIndex />}
      {route.name === 'tool' && <ToolRoute id={route.id} />}
      {route.name === 'editor' && <EditorPage />}
      {route.name === 'companions' && <Companions />}
      {route.name === 'notfound' && <NotFound />}
      <ToastHost />
    </>
  )
}
