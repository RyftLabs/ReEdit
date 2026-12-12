/* RECC content script: a small door between the ReEdit page and the extension.
 *
 * The page cannot call chrome.*; this isolated-world script can. It listens for
 * window messages with the RECC channel, forwards the ones that ask for work to
 * the service worker, and posts the answers back. Nothing else is touched: no
 * page variables, no page storage, no page network.
 */

;(function () {
  'use strict'

  const api = globalThis.RECC
  if (!api) return

  let port = null
  let portOpen = false

  const toPage = (message) => {
    try {
      window.postMessage(message, window.location.origin)
    } catch {
      /* the page went away */
    }
  }

  const connect = () => {
    try {
      port = chrome.runtime.connect({ name: 'recc-page' })
    } catch {
      port = null
      portOpen = false
      return
    }
    portOpen = true
    port.onMessage.addListener((message) => {
      if (api.isMessage(message)) toPage(message)
    })
    port.onDisconnect.addListener(() => {
      portOpen = false
      port = null
      // The extension was reloaded or disabled: tell the page so it can hide
      // the button instead of waiting for a timeout.
      toPage(api.event('', 'gone', { version: api.VERSION }))
    })
  }

  connect()

  window.addEventListener('message', (event) => {
    if (event.source !== window) return
    if (event.origin !== window.location.origin) return
    const data = event.data
    if (!api.isMessage(data)) return

    if (data.type === 'hello') {
      toPage(api.make('ready', { version: api.VERSION, canRender: true }))
      return
    }
    if (data.type === 'status' || data.type === 'render' || data.type === 'cancel') {
      if (!portOpen) connect()
      if (!port || !portOpen) {
        toPage(api.replyError(data.id, 'recc_closed', 'RECC was reloaded or turned off. Reload the page and try again.'))
        return
      }
      try {
        send({ channel: api.CHANNEL, v: 1, from: 'page', origin: window.location.origin, message: data })
      } catch (error) {
        toPage(api.replyError(data.id, 'recc_closed', 'RECC could not reach its background worker: ' + (error && error.message)))
      }
    }
  })

  /** A render carries files, so it goes as a head, many pieces and an end. */
  function send(envelope) {
    if (envelope.message.type !== 'render') {
      port.postMessage(envelope)
      return
    }
    const transfer = api.planTransfer(envelope.message)
    port.postMessage(Object.assign({}, envelope, { message: transfer.head }))
    for (const piece of transfer.pieces) {
      port.postMessage(Object.assign({}, envelope, { message: piece }))
    }
    port.postMessage(Object.assign({}, envelope, { message: transfer.end }))
  }

  // Tell a page that is already listening. A page that loads later sends hello.
  toPage(api.make('ready', { version: api.VERSION, canRender: true }))
})()
