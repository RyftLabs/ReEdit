// ReEdit static shell for Freebuff Sites: serve dist/ and let the SPA handle routes.
export default {
  async fetch(request, env) {
    return env.ASSETS.fetch(request)
  },
}
