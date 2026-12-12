/* RECC options: the built-in origins, the origins you add, and the size warning. */

;(function () {
  'use strict'

  const api = globalThis.RECC
  const BUILT_IN = [
    'https://edit.freebuff.site',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:4173',
    'http://127.0.0.1:4173',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ]

  const builtinList = document.getElementById('builtin')
  const userList = document.getElementById('user')
  const emptyNote = document.getElementById('empty')
  const errorNote = document.getElementById('error')
  const form = document.getElementById('add-form')
  const input = document.getElementById('origin-input')
  const versionNote = document.getElementById('version')
  const refresh = document.getElementById('refresh')

  versionNote.textContent = 'RECC ' + (api ? api.VERSION : '?') + ' · ' + BUILT_IN.length + ' built-in origins'

  for (const origin of BUILT_IN) {
    const item = document.createElement('li')
    const name = document.createElement('span')
    name.textContent = origin
    const tag = document.createElement('span')
    tag.className = 'tag'
    tag.textContent = 'built in'
    item.append(name, tag)
    builtinList.append(item)
  }

  function showError(message) {
    errorNote.textContent = message || ''
    errorNote.hidden = !message
  }

  function parseOrigin(raw) {
    let url
    try {
      url = new URL(String(raw).trim())
    } catch {
      return null
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (url.pathname !== '/' && url.pathname !== '') return null
    if (url.search || url.hash) return null
    return url.origin
  }

  async function readOrigins() {
    const stored = await chrome.storage.local.get('origins')
    return Array.isArray(stored.origins) ? stored.origins.filter((item) => typeof item === 'string') : []
  }

  async function writeOrigins(origins) {
    await chrome.storage.local.set({ origins: origins })
    await chrome.runtime.sendMessage({ type: 'recc.refresh-origins' }).catch(() => undefined)
  }

  async function renderUserOrigins() {
    const origins = await readOrigins()
    userList.textContent = ''
    emptyNote.hidden = origins.length > 0
    for (const origin of origins) {
      const item = document.createElement('li')
      const name = document.createElement('span')
      name.textContent = origin
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'link'
      remove.textContent = 'Remove'
      remove.addEventListener('click', () => removeOrigin(origin))
      item.append(name, remove)
      userList.append(item)
    }
  }

  async function addOrigin(origin) {
    const origins = await readOrigins()
    if (origins.includes(origin)) {
      showError('That origin is already on the list.')
      return
    }
    // Ask for this one origin, from this click. Chrome shows its own prompt.
    let granted = false
    try {
      granted = await chrome.permissions.request({ origins: [origin + '/*'] })
    } catch (error) {
      showError('Chrome refused that origin: ' + (error && error.message))
      return
    }
    if (!granted) {
      showError('RECC did not get permission for ' + origin + '.')
      return
    }
    await writeOrigins([...origins, origin])
    await renderUserOrigins()
    showError('')
    input.value = ''
  }

  async function removeOrigin(origin) {
    const origins = await readOrigins()
    await writeOrigins(origins.filter((item) => item !== origin))
    await chrome.permissions.remove({ origins: [origin + '/*'] }).catch(() => undefined)
    await renderUserOrigins()
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const origin = parseOrigin(input.value)
    if (!origin) {
      showError('Write a plain origin, like http://localhost:8080 — no path, no query.')
      return
    }
    if (BUILT_IN.includes(origin)) {
      showError('That origin is already built in.')
      return
    }
    void addOrigin(origin)
  })

  refresh.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'recc.refresh-origins' }).catch(() => undefined)
    void renderUserOrigins()
  })

  void renderUserOrigins()
})()
