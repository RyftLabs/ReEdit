import { useEffect, useState } from 'react'

export type Route =
  | { name: 'home'; anchor?: string }
  | { name: 'tools'; category?: string; query?: string }
  | { name: 'tool'; id: string }
  | { name: 'editor' }
  | { name: 'companions' }
  | { name: 'notfound'; path: string }

export function parseHash(hash: string): Route {
  // Bare section links such as #director and #suite belong to the homepage.
  // Without this they fall through to the 404 route.
  const raw = hash.replace(/^#/, '')
  if (raw && !raw.startsWith('/')) return { name: 'home', anchor: raw.split('?')[0] }
  const clean = hash.replace(/^#/, '').replace(/^\/+/, '')
  const [pathPart, queryPart] = clean.split('?')
  const parts = pathPart.split('/').filter(Boolean)
  const params = new URLSearchParams(queryPart ?? '')
  if (parts.length === 0) return { name: 'home' }
  // Section anchors such as #/#suite or #director keep the homepage mounted and
  // scroll to the section instead of falling through to the 404 page.
  if (pathPart.startsWith('#')) return { name: 'home', anchor: pathPart.slice(1) }
  if (parts[0] === 'tools') {
    if (parts[1]) return { name: 'tool', id: parts[1] }
    return { name: 'tools', category: params.get('category') ?? undefined, query: params.get('q') ?? undefined }
  }
  if (parts[0] === 'editor') return { name: 'editor' }
  if (parts[0] === 'companions') return { name: 'companions' }
  return { name: 'notfound', path: clean }
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(location.hash))
  useEffect(() => {
    const onChange = () => setRoute(parseHash(location.hash))
    window.addEventListener('hashchange', onChange)
    if (!location.hash) history.replaceState(null, '', '#/')
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}

export function navigate(path: string) {
  const target = path.startsWith('#') ? path : `#${path.startsWith('/') ? path : `/${path}`}`
  if (location.hash === target) return
  location.hash = target
  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
}

export const toolPath = (id: string) => `/tools/${id}`
export const editorPath = '/editor'
