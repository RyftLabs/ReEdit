// ReEdit static shell for Freebuff Sites.
//
// Serve the app from dist/ (copied to tools/sites/assets before each deploy),
// then fall back to index.html for SPA routes. A request for a file that does
// not exist answers 404, so a broken download cannot arrive as a 200 HTML page.
const EXTENSION = /\.[a-z0-9]{1,8}$/i

export default {
  async fetch(request, env) {
    const response = await env.ASSETS.fetch(request)
    if (response.status < 400) return response
    const url = new URL(request.url)
    if (EXTENSION.test(url.pathname)) {
      return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } })
    }
    return env.ASSETS.fetch(new Request(new URL('/index.html', url.origin), request))
  },
}
