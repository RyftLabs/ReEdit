// ReEdit static shell for Freebuff Sites.
//
// Assets are matched by the platform before the Worker runs, so inside the
// Worker a 404 means the file is genuinely missing. A navigation request (no
// file extension) falls back to index.html for the SPA router; any request for
// a file answers a plain 404, so a broken download cannot arrive as a 200 page.
const EXTENSION = /\.[a-z0-9]{1,8}$/i

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (!EXTENSION.test(url.pathname)) {
      const shell = await env.ASSETS.fetch(new Request(new URL('/index.html', url.origin), request))
      if (shell.status < 400) return shell
    }
    return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } })
  },
}
