/* Paint one vector clip (text, shape, graphic, SVG mark, poster) to a PNG.
 *
 * REC cannot draw ReEdit's vector layers with ffmpeg, so the page renders each
 * one once, on a transparent canvas at the export size, and REC composites that
 * picture. One PNG per clip, never one per frame.
 */

import { ensureProjectFonts } from '../../lib/fonts'
import { preloadSvgs } from '../../lib/svg'
import { canvasToBlob, makeCanvas } from '../../lib/utils'
import type { Asset, Clip, Project } from '../model'
import { renderFrame } from '../render'

export async function renderClipSprite(
  clip: Clip,
  project: Project,
  assets: Record<string, Asset>,
  width: number,
  height: number,
): Promise<Blob> {
  const solo: Project = {
    ...project,
    bg: { kind: 'color', color: 'rgba(0,0,0,0)' },
    tracks: project.tracks.filter((track) => track.id === clip.trackId),
    clips: [{ ...clip, start: 0, transition: { type: 'none', duration: 0 } }],
  }

  const canvas = makeCanvas(width, height)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is unavailable, so ReEdit cannot make that picture.')

  await Promise.all([preloadSvgs(solo), ensureProjectFonts(solo)])
  // Settle the clip's own animation so the PNG holds the readable state.
  const at = Math.min(Math.max(0.1, clip.duration * 0.6), 1, Math.max(0.1, clip.duration - 0.02))
  renderFrame(ctx, solo, at, assets, () => null, width, height)
  return canvasToBlob(canvas, 'image/png')
}
