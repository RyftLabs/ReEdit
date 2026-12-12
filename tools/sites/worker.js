// ReEdit static shell for Freebuff Sites.
//
// Assets are matched by the platform first. Only a navigation request (no file
// extension) falls back to index.html for the SPA router, so a missing asset,
// ZIP or model can never arrive as a 200 HTML page.
const EXTENSION = /\.[a-z0-9]{1,8}$/i

export default {
  async fetch(request, env) {
    const response = await env.ASSETS.fetch(request)
    if (response.status < 400) return response
    const url = new URL(request.url)
    if (EXTENSION.test(url.pathname)) {
      return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } })
    }
    const shell = await env.ASSETS.fetch(new Request(new URL('/index.html', url.origin), request))
    return shell.status < 400 ? shell : response
  },
}
