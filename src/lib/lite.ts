import { useEffect, useSyncExternalStore } from 'react'

/* Lite mode keeps every feature available while spending less GPU, CPU and
   memory: lower program-monitor resolution, fewer thumbnails, a capped preview
   frame rate and no decorative effects. It auto-enables on devices that ask for
   reduced data or report very little memory/compute, and can be toggled. */

const KEY = 'reedit:lite'
const listeners = new Set<() => void>()

function urlChoice(): boolean | null {
  try {
    const value = new URLSearchParams(location.search).get('lite')
    if (value === '1') return true
    if (value === '0') return false
  } catch {
    /* ignore */
  }
  return null
}

function savedChoice(): boolean | null {
  try {
    const value = localStorage.getItem(KEY)
    if (value === '1') return true
    if (value === '0') return false
  } catch {
    /* private mode / blocked storage */
  }
  return null
}

let choice = urlChoice()

export function detectLite(): boolean {
  const nav = navigator as Navigator & {
    deviceMemory?: number
    connection?: { saveData?: boolean }
  }
  if (nav.connection?.saveData) return true
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0 && nav.deviceMemory <= 2) return true
  if (
    typeof nav.hardwareConcurrency === 'number' &&
    nav.hardwareConcurrency > 0 &&
    nav.hardwareConcurrency <= 2
  ) {
    return true
  }
  try {
    if (matchMedia('(update: slow)').matches) return true
  } catch {
    /* unsupported query */
  }
  return false
}

export function isLite(): boolean {
  return choice ?? savedChoice() ?? detectLite()
}

export function applyLite(): boolean {
  const on = isLite()
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.lite = on ? '1' : '0'
  }
  return on
}

export function setLite(on: boolean) {
  choice = on
  try {
    localStorage.setItem(KEY, on ? '1' : '0')
  } catch {
    /* the choice still applies to this session */
  }
  applyLite()
  listeners.forEach((listener) => listener())
}

export function toggleLite() {
  setLite(!isLite())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useLite(): boolean {
  const on = useSyncExternalStore(subscribe, isLite, () => false)
  useEffect(() => {
    applyLite()
  }, [on])
  return on
}
