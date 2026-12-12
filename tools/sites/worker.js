// ReEdit static shell for Freebuff Sites.
//
// A missing file (an asset, a ZIP, a model) answers 404 instead of the app
// shell, so a broken download link cannot arrive as a 200 HTML page. Only
// extension-less navigation routes fall back to index.html for the SPA router.
const EXTENSION = /\.[a-z0-9]{1,8}$/i
const FILE_DIRS = ['/assets/', '/3d/', '/companions/']

export default {
  async fetch(request, env) {
    const response = await env.ASSETS.fetch(request)
    if (response.status !== 404) return response
    const url = new URL(request.url)
    const isFile =
      EXTENSION.test(url.pathname) || FILE_DIRS.some((dir) => url.pathname.startsWith(dir))
    if (isFile) return response
    return env.ASSETS.fetch(new Request(new URL('/index.html', url.origin), request))
  },
}
