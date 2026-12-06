/* Opt-in vision for the Director.
 *
 * ReEdit never sends media anywhere unless the editor explicitly approves it.
 * With consent, this module makes small labelled JPEG frames of the chosen
 * assets and attaches them to the provider request. The originals never move:
 * frames are downscaled in this tab and only exist for the current turn.
 */

import type { Asset } from '../model'

export type VisionConsent = {
  granted: boolean
  images: boolean
  videos: boolean
  remember: boolean
}

export const DEFAULT_VISION: VisionConsent = {
  granted: false,
  images: true,
  videos: true,
  remember: true,
}

const KEY = 'reedit.director.vision.v1'

/** Consent that is not remembered still lasts for this tab, not just one panel. */
let tabConsent: VisionConsent | null = null

export function loadVisionConsent(): VisionConsent {
  if (tabConsent) return { ...tabConsent }
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULT_VISION }
    const parsed = JSON.parse(raw) as Partial<VisionConsent>
    return {
      granted: parsed.granted === true,
      images: parsed.images !== false,
      videos: parsed.videos !== false,
      remember: parsed.remember !== false,
    }
  } catch {
    return { ...DEFAULT_VISION }
  }
}

export function saveVisionConsent(consent: VisionConsent): void {
  tabConsent = { ...consent }
  try {
    if (!consent.remember) {
      localStorage.removeItem(KEY)
      return
    }
    localStorage.setItem(KEY, JSON.stringify(consent))
  } catch {
    /* private mode */
  }
}

export type VisionFrame = {
  label: string
  dataUrl: string
}

const MAX_FRAMES = 8
const MAX_EDGE = 640
const JPEG_QUALITY = 0.72

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(2, Math.round(width))
  canvas.height = Math.max(2, Math.round(height))
  return canvas
}

function fitSize(width: number, height: number) {
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height))
  return { w: Math.max(2, Math.round(width * scale)), h: Math.max(2, Math.round(height * scale)) }
}

function frameFrom(source: CanvasImageSource, width: number, height: number): string | null {
  const { w, h } = fitSize(width, height)
  const canvas = makeCanvas(w, h)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#0b0b10'
  ctx.fillRect(0, 0, w, h)
  try {
    ctx.drawImage(source, 0, 0, w, h)
  } catch {
    return null
  }
  try {
    return canvas.toDataURL('image/jpeg', JPEG_QUALITY)
  } catch {
    return null
  }
}

async function captureImage(asset: Asset): Promise<VisionFrame | null> {
  const image = new Image()
  image.src = asset.url
  const ready = new Promise<boolean>((resolve) => {
    image.onload = () => resolve(true)
    image.onerror = () => resolve(false)
    window.setTimeout(() => resolve(image.complete && image.naturalWidth > 0), 4000)
  })
  if (!(await ready)) return null
  const dataUrl = frameFrom(image, image.naturalWidth || 640, image.naturalHeight || 360)
  return dataUrl ? { label: `${asset.name} · still`, dataUrl } : null
}

async function captureVideo(asset: Asset): Promise<VisionFrame[]> {
  const duration = Math.max(0.2, asset.duration || 1)
  const el = document.createElement('video')
  el.src = asset.url
  el.preload = 'auto'
  el.muted = true
  el.playsInline = true
  el.crossOrigin = 'anonymous'
  el.style.cssText = 'position:fixed;left:-10000px;top:0;width:2px;height:2px;opacity:0;pointer-events:none;'
  document.body.appendChild(el)
  const frames: VisionFrame[] = []
  try {
    const loaded = await new Promise<boolean>((resolve) => {
      el.onloadeddata = () => resolve(true)
      el.onerror = () => resolve(false)
      window.setTimeout(() => resolve(el.readyState >= 2), 5000)
    })
    if (!loaded) return []
    const times = [0.18, 0.5, 0.82]
    for (const fraction of times) {
      const target = Math.min(Math.max(0.02, duration * fraction), Math.max(0.02, duration - 0.06))
      await new Promise<void>((resolve) => {
        let done = false
        const finish = () => {
          if (done) return
          done = true
          el.removeEventListener('seeked', finish)
          resolve()
        }
        el.addEventListener('seeked', finish)
        try {
          el.currentTime = target
        } catch {
          finish()
          return
        }
        window.setTimeout(finish, 1800)
      })
      const dataUrl = frameFrom(el, el.videoWidth || asset.width || 640, el.videoHeight || asset.height || 360)
      if (dataUrl) {
        frames.push({
          label: `${asset.name} · ${Math.floor(target / 60)}:${String(Math.floor(target % 60)).padStart(2, '0')} frame`,
          dataUrl,
        })
      }
    }
  } finally {
    el.pause()
    el.removeAttribute('src')
    el.load()
    el.remove()
  }
  return frames
}

/**
 * Small, labelled frames for every asset the editor allowed. At most eight
 * frames leave the tab; videos get up to two each and images one.
 */
export async function captureVision(
  assets: Asset[],
  consent: VisionConsent,
  signal?: AbortSignal,
): Promise<VisionFrame[]> {
  const images = consent.images ? assets.filter((a) => a.kind === 'image') : []
  const videos = consent.videos ? assets.filter((a) => a.kind === 'video') : []
  const frames: VisionFrame[] = []
  const add = (frame: VisionFrame | null) => {
    if (frame && frames.length < MAX_FRAMES) frames.push(frame)
  }

  for (const asset of images) {
    if (signal?.aborted) break
    add(await captureImage(asset))
  }
  let videoBudget = MAX_FRAMES - frames.length
  for (const asset of videos) {
    if (signal?.aborted || videoBudget < 2) break
    const captured = await captureVideo(asset)
    for (const frame of captured.slice(0, Math.min(2, videoBudget))) {
      add(frame)
      videoBudget--
    }
  }
  return frames
}

export function visionMediaCount(
  assets: Asset[],
  consent: VisionConsent,
): { images: number; videos: number; frames: number } {
  const images = consent.images ? assets.filter((a) => a.kind === 'image').length : 0
  const videos = consent.videos ? assets.filter((a) => a.kind === 'video').length : 0
  return {
    images,
    videos,
    frames: Math.min(MAX_FRAMES, images + videos * 2),
  }
}
