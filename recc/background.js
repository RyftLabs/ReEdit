/* RECC service worker: the switchboard.
 *
 * It carries requests from ReEdit tabs to one offscreen document, and the
 * answers back. It does no rendering and keeps no project: the offscreen
 * document owns the job, so the work continues when the tab is in the
 * background.
 */

importScripts('lib/protocol.js')

const api = self.RECC

const sessions = new Map() // session id -> page port
const assembler = api.createAssembler()

let offscreenPort = null
let offscreenReady = null
let busy = false
let activeSession = ''

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'recc-page') onPagePort(port)
  else if (port.name === 'recc-offscreen') onOffscreenPort(port)
})

chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage()
})

/* --------------------------------------------- origins the user added */

const USER_SCRIPT_ID = 'recc-user'

async function restoreUserOrigins() {
  const stored = await chrome.storage.local.get('origins')
  const origins = Array.isArray(stored.origins) ? stored.origins.filter((item) => typeof item === 'string') : []
  const granted = []
  for (const origin of origins) {
    const pattern = origin.replace(/\/+$/, '') + '/*'
    const has = await chrome.permissions.contains({ origins: [pattern] }).catch(() => false)
    if (has) granted.push(pattern)
  }
  await chrome.scripting.unregisterContentScripts({ ids: [USER_SCRIPT_ID] }).catch(() => undefined)
  if (!granted.length) return
  try {
    await chrome.scripting.registerContentScripts([
      {
        id: USER_SCRIPT_ID,
        matches: granted,
        js: ['lib/protocol.js', 'content.js'],
        run_at: 'document_idle',
      },
    ])
  } catch (error) {
    console.warn('RECC could not put its button on the origins you added:', error)
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void restoreUserOrigins()
})
chrome.runtime.onStartup.addListener(() => {
  void restoreUserOrigins()
})
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message && message.type === 'recc.refresh-origins') {
    restoreUserOrigins()
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, message: String(error && error.message) }))
    return true
  }
  return false
})

/* ------------------------------------------------------------- page ports */

function onPagePort(port) {
  const session = 's' + Math.random().toString(36).slice(2) + Date.now().toString(36)
  sessions.set(session, port)
  port.onMessage.addListener((envelope) => {
    try {
      onPageMessage(session, port, envelope)
    } catch (error) {
      postToPage(port, api.replyError(envelope && envelope.message && envelope.message.id, 'recc_error', String(error && error.message)))
    }
  })
  port.onDisconnect.addListener(() => {
    sessions.delete(session)
    if (activeSession === session) {
      // The tab went away in the middle of a job: stop the work.
      if (offscreenPort) offscreenPort.postMessage({ type: 'recc.cancel', session: session, id: '' })
    }
  })
}

function postToPage(port, message) {
  try {
    port.postMessage(message)
  } catch {
    /* the tab closed */
  }
}

function onPageMessage(session, port, envelope) {
  const message = envelope && envelope.message
  if (!api.isMessage(message)) return
  const id = String(message.id || '')

  if (message.type === 'status') {
    postToPage(port, api.reply(id, { version: api.VERSION, busy: busy, route: 'recc' }))
    return
  }

  if (message.type === 'cancel') {
    if (!busy) {
      postToPage(port, api.replyError(id, 'no_job', 'Nothing is rendering, so there is nothing to cancel.'))
      return
    }
    if (offscreenPort) offscreenPort.postMessage({ type: 'recc.cancel', session: activeSession, id: id })
    postToPage(port, api.reply(id, { cancelled: true }))
    return
  }

  if (message.type === 'render.begin') {
    assembler.begin(id, message.job)
    return
  }
  if (message.type === 'render.chunk') {
    assembler.chunk(id, String(message.assetId || ''), Number(message.index) || 0, message.data)
    return
  }
  if (message.type === 'render.end') {
    const built = assembler.end(id)
    if (!built || built.error) {
      postToPage(port, api.replyError(id, (built && built.error) || 'unknown_job', (built && built.message) || 'RECC lost that job.'))
      return
    }
    if (busy) {
      postToPage(port, api.replyError(id, 'busy', 'RECC is already rendering another job. Wait for it, or cancel it first.'))
      return
    }
    busy = true
    activeSession = session
    openOffscreen()
      .then((offscreen) => {
        offscreen.postMessage({ type: 'recc.run', session: session, message: { type: 'render', id: id, job: built.job } })
      })
      .catch((error) => {
        busy = false
        activeSession = ''
        postToPage(port, api.replyError(id, 'offscreen_failed', 'RECC could not start its offscreen document: ' + (error && error.message)))
      })
    return
  }
}

/* -------------------------------------------------------- offscreen ports */

let closingQuietly = false

function onOffscreenPort(port) {
  offscreenPort = port
  if (offscreenReady === null) offscreenReady = Promise.resolve()
  port.onMessage.addListener((packet) => {
    if (!packet || typeof packet !== 'object') return
    if (packet.type === 'recc.idle') {
      busy = false
      activeSession = ''
      closeOffscreen()
      return
    }
    const pagePort = sessions.get(String(packet.session || ''))
    if (pagePort && api.isMessage(packet.message)) postToPage(pagePort, packet.message)
  })
  port.onDisconnect.addListener(() => {
    offscreenPort = null
    offscreenReady = null
    busy = false
    if (closingQuietly) {
      closingQuietly = false
      return
    }
    for (const [, pagePort] of sessions) {
      postToPage(pagePort, api.event('', 'gone', { version: api.VERSION }))
    }
  })
}

async function openOffscreen() {
  if (offscreenPort) return offscreenPort
  if (offscreenReady === null) {
    offscreenReady = (async () => {
      const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })
      if (!contexts.length) {
        await chrome.offscreen.createDocument({
          url: 'offscreen.html',
          reasons: ['DOM_PARSER'],
          justification: 'Composite and encode the MP4 in the background so the render does not stop when the tab is hidden.',
        })
      }
    })()
  }
  try {
    await offscreenReady
  } catch (error) {
    offscreenReady = null
    throw error
  }
  const started = Date.now()
  while (!offscreenPort && Date.now() - started < 6000) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  if (!offscreenPort) throw new Error('the offscreen document did not say hello')
  return offscreenPort
}

function closeOffscreen() {
  closingQuietly = true
  // If the close never lands, do not swallow a later disconnect for good.
  setTimeout(() => {
    closingQuietly = false
  }, 2000)
  offscreenPort = null
  offscreenReady = null
  chrome.offscreen.closeDocument().catch(() => {
    /* already gone */
  })
}
