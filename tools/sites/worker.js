// ReEdit static shell for Freebuff Sites.
//
// The platform serves assets before the Worker, so a failure here means the
// file is genuinely missing. A navigation request (no file extension) gets
// index.html for the SPA router; any request for a file answers a plain 404,
// so a broken download cannot arrive as a 200 HTML page.
const EXTENSION = /\.[a-z0-9]{1,8}$/i
const SHELL = new URL('/index.html', 'https://site.local')

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (!EXTENSION.test(url.pathname)) {
      const shell = await env.ASSETS.fetch(new Request(SHELL, { method: 'GET' }))
      if (shell.status === 200) {
        return new Response(shell.body, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        })
      }
    }
    return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } })
  },
}
