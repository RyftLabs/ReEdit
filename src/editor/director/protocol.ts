/* The Director protocol, version 2 — conversation plus edit plans.
 *
 * Director is a real creative partner now: every turn is an envelope
 * `{ reply, plan }`, where `reply` is what the editor reads and `plan` is the
 * optional machine-readable cut. Plans are strict: every asset, look,
 * transition, font, animation and graphic is checked before it can reach the
 * timeline. Nothing here talks to the network.
 */

import {
  ASPECTS,
  LOOKS,
  NEUTRAL_ADJUST,
  TRANSITIONS,
  type Adjustments,
  type AspectId,
  type TransitionKind,
} from '../../lib/looks'
import { uid } from '../../lib/utils'
import { FX_IDS, TEXT_ANIMATIONS, type ClipFx, type FxId } from '../../lib/animations'
import {
  DEFAULT_GRAPHIC,
  GRAPHIC_IDS,
  GRAPHIC_PRESETS,
  type GraphicBlend,
  type GraphicProps,
} from '../../lib/graphics'
import {
  DEFAULT_SVG,
  SVG_ANIMATIONS,
  SVG_TEMPLATES,
  sanitizeSvg,
  type SvgAnimation,
  type SvgBlend,
  type SvgProps,
} from '../../lib/svg'
import { FONTS, resolveFontId } from '../../lib/fonts'
import {
  DEFAULT_POSTER,
  POSTER_STYLE_IDS,
  POSTER_STYLES,
  type PosterSpec,
  type PosterStyle,
} from '../../lib/posters'
import { TEXT_PRESETS } from '../textPresets'
import {
  DEFAULT_SHAPE,
  DEFAULT_TEXT,
  DEFAULT_TRANSFORM,
  baseTracks,
  makeGraphicClip,
  makeMediaClip,
  makePosterClip,
  makeShapeClip,
  makeSvgClip,
  makeTextClip,
  projectDuration,
  type Asset,
  type Clip,
  type Project,
  type ShapeProps,
  type TextProps,
  type Track,
  type TrackKind,
} from '../model'
import { DirectorError } from './errors'

export type DirectorMode = 'rebuild' | 'append'
/** Where an appended plan lands: a new section after the cut, or the playhead. */
export type AppendPlacement = 'cut' | 'playhead'

export type DirectorPlan = Record<string, unknown>

export type DirectorReply = {
  reply: string
  plan: DirectorPlan | null
}

export type DirectorResult = {
  project: Project
  warnings: string[]
  baseClipCount: number
  addedClipIds: string[]
  createdTracks: string[]
  duration: number
  appendedAfter: number
}

type Obj = Record<string, unknown>

const MAX_CLIPS = 400
const MAX_TRACKS = 12

const asObj = (value: unknown): Obj =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Obj) : {}

const num = (value: unknown, fallback: number) => {
  const n = typeof value === 'string' ? Number.parseFloat(value) : value
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback
}

const str = (value: unknown, fallback = '') =>
  typeof value === 'string' ? value.trim() : fallback

const bool = (value: unknown, fallback: boolean) =>
  typeof value === 'boolean' ? value : fallback

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

const round = (value: number, places = 3) => {
  const f = 10 ** places
  return Math.round(value * f) / f
}

/** A deterministic seed so preview and Apply render the same generated art. */
function stableSeed(value: unknown, salt: string): number {
  const text = `${salt}:${JSON.stringify(value) ?? ''}`
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return Math.abs(hash) % 100000
}

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i
const CSS_COLOUR = /^(rgba?|hsla?)\(\s*[\d.%\s,/+-]+\)$/i

/** Accept hex, rgb()/hsl() and a short allow-list of CSS colour names. */
function colour(value: unknown, fallback: string): string {
  const raw = str(value)
  if (!raw) return fallback
  if (HEX.test(raw)) {
    const hex = raw.replace('#', '')
    return `#${hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex}`.toLowerCase()
  }
  if (/^(transparent|none)$/i.test(raw)) return 'transparent'
  if (CSS_COLOUR.test(raw)) return raw.replace(/\s+/g, ' ')
  if (/^[a-z]{3,20}$/i.test(raw)) return raw.toLowerCase()
  return fallback
}

const ASPECT_IDS = new Set(ASPECTS.map((a) => a.id))
const LOOK_IDS = new Set(LOOKS.map((l) => l.id))
const TRANSITION_IDS = new Set(TRANSITIONS.map((t) => t.id))
const FPS = new Set([24, 25, 30, 50, 60])
const TEXT_ANIMATION_IDS = new Set<string>(TEXT_ANIMATIONS.map((a) => a.id))
const SHAPE_KINDS = new Set<ShapeProps['kind']>([
  'rect',
  'ellipse',
  'line',
  'star',
  'triangle',
  'hexagon',
  'diamond',
  'ring',
  'cross',
  'burst',
  'pill',
])
const BLENDS = new Set<ShapeProps['blend']>(['normal', 'screen', 'multiply', 'overlay'])
const GRAPHIC_BLENDS = new Set<GraphicBlend>([
  'normal',
  'screen',
  'multiply',
  'overlay',
  'soft-light',
  'lighten',
])
const SVG_BLENDS = new Set<SvgBlend>([
  'normal',
  'screen',
  'multiply',
  'overlay',
  'soft-light',
  'lighten',
])
const SVG_ANIMATION_IDS = new Set<string>(SVG_ANIMATIONS.map((a) => a.id))
const SVG_TEMPLATE_IDS = new Set<string>(SVG_TEMPLATES.map((t) => t.id))

/* --------------------------------------------------------------- extraction */

/** Pull the first JSON object out of a model reply, tolerating fences and prose. */
export function extractDirectorJson(reply: string): Obj {
  const raw = reply.replace(/^\uFEFF/, '').trim()
  if (!raw) {
    throw new DirectorError('EMPTY', 'The model returned an empty reply.', 'Try a model with JSON output support.')
  }
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidates: string[] = []
  if (fenced?.[1]) candidates.push(fenced[1].trim())
  candidates.push(raw)
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start >= 0 && end > start) candidates.push(raw.slice(start, end + 1))

  for (const candidate of candidates) {
    const parsed = tryParse(candidate)
    if (parsed) return parsed
  }
  throw new DirectorError(
    'BAD_JSON',
    'The model did not return a readable JSON reply.',
    `${raw.slice(0, 280)}${raw.length > 280 ? '…' : ''}`,
  )
}

function tryParse(text: string): Obj | null {
  const attempts = [text, text.replace(/,\s*([}\]])/g, '$1')]
  for (const attempt of attempts) {
    try {
      const value: unknown = JSON.parse(attempt)
      if (value && typeof value === 'object' && !Array.isArray(value)) return value as Obj
    } catch {
      /* next attempt */
    }
  }
  return null
}

/** Read `{ reply, plan }`, top-level plans, or plain prose without throwing. */
export function extractDirectorReply(reply: string): DirectorReply {
  const raw = reply.trim()
  if (!raw) return { reply: '', plan: null }
  let parsed: Obj | null = null
  try {
    parsed = extractDirectorJson(raw)
  } catch {
    parsed = null
  }
  if (!parsed) {
    return { reply: cleanProse(raw), plan: null }
  }

  const planCandidate = asObj(parsed.plan)
  let plan: DirectorPlan | null = null
  if (Array.isArray(planCandidate.clips)) plan = planCandidate
  else if (Array.isArray(parsed.clips)) plan = parsed

  const spoken =
    str(parsed.reply) ||
    str(parsed.message) ||
    str(parsed.summary) ||
    (plan ? 'Here is a cut for you to review.' : cleanProse(raw))
  return { reply: cleanProse(spoken), plan }
}

function cleanProse(text: string): string {
  return text
    .replace(/^```(?:json|markdown|md)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim()
    .slice(0, 12000)
}

/* ------------------------------------------------------------------- prompt */

const PROTOCOL = `{
  "version": 1,
  "summary": "one sentence describing the edit",
  "newSection": false,
  "notes": ["short editorial decisions"],
  "project": { "name": "optional project name", "aspect": "16:9", "fps": 30, "background": "#0b0b10" },
  "tracks": [ { "id": "b-roll", "name": "B-roll", "kind": "video" } ],
  "clips": [
    {
      "type": "media",
      "asset": "<asset id from MEDIA>",
      "track": "video",
      "start": 0,
      "duration": 4.5,
      "in": 0,
      "speed": 1,
      "volume": 100,
      "opacity": 100,
      "look": "none",
      "lookIntensity": 100,
      "scale": 100, "x": 0, "y": 0, "rotation": 0,
      "cropTop": 0, "cropRight": 0, "cropBottom": 0, "cropLeft": 0,
      "adjustments": { "brightness": 0, "contrast": 0, "saturation": 0, "warmth": 0, "fade": 0, "vignette": 0 },
      "transition": "crossfade",
      "transitionDuration": 0.6,
      "fx": { "in": "fadeIn", "out": "fadeOut", "loop": "none", "amount": 100, "speed": 1 }
    },
    {
      "type": "text",
      "text": "SUMMER IN LISBON",
      "track": "text",
      "start": 0.8,
      "duration": 3,
      "font": "playfair",
      "fontSize": 9,
      "weight": 600,
      "italic": false,
      "color": "#fdfaf2",
      "align": "center",
      "x": 0.5,
      "y": 0.5,
      "background": "transparent",
      "shadow": true,
      "uppercase": true,
      "letterSpacing": 0,
      "lineHeight": 1.12,
      "animation": "riseBlur",
      "textPreset": "title",
      "fx": { "in": "none", "out": "fadeOut", "loop": "none", "amount": 100, "speed": 1 }
    },
    {
      "type": "shape",
      "shape": "rect",
      "track": "overlay",
      "start": 0,
      "duration": 2,
      "color": "#c8ff4d",
      "width": 28,
      "height": 18,
      "x": 0.5,
      "y": 0.5,
      "rotation": 0,
      "opacity": 100,
      "radius": 12,
      "blend": "normal"
    },
    {
      "type": "graphic",
      "preset": "aurora",
      "track": "overlay",
      "start": 0,
      "duration": 8,
      "colors": ["#57f2c2", "#ff5fa2"],
      "background": "#05060c",
      "density": 6,
      "speed": 1,
      "seed": 7,
      "x": 0.5, "y": 0.5, "width": 100, "height": 100,
      "rotation": 0, "opacity": 100, "blend": "normal"
    },
    {
      "type": "svg",
      "template": "star-badge",
      "track": "overlay",
      "start": 1,
      "duration": 4,
      "width": 30,
      "height": 30,
      "x": 0.5,
      "y": 0.5,
      "tint": "#c8ff4d",
      "animation": "float",
      "fx": { "in": "zoomIn", "out": "fadeOut", "loop": "none", "amount": 100, "speed": 1 }
    },
    {
      "type": "poster",
      "title": "AFTERGLOW",
      "subtitle": "A short film by you",
      "style": "mesh",
      "colors": ["#ff8a3c", "#ff3d6e"],
      "seed": 12,
      "track": "video",
      "start": 0,
      "duration": 4,
      "transition": "crossfade",
      "fx": { "in": "fadeIn", "out": "fadeOut", "loop": "none", "amount": 100, "speed": 1 }
    }
  ]
}`

function assetLine(asset: Asset) {
  const size = asset.kind === 'image' ? 'still' : `${round(asset.duration, 2)}s`
  const dims = asset.width && asset.height ? `${asset.width}x${asset.height}` : ''
  return `- id "${asset.id}" · ${asset.kind} · ${size}${dims ? ` · ${dims}` : ''} · ${asset.name}`
}

function existingLine(clip: Clip, project: Project, assets: Record<string, Asset>) {
  const track = project.tracks.find((t) => t.id === clip.trackId)?.name ?? clip.trackId
  const asset = clip.assetId ? assets[clip.assetId] : null
  const details: string[] = []
  if (asset) details.push(`asset ${asset.id}`)
  if (clip.look !== 'none') details.push(`look ${clip.look}`)
  if (clip.transition.type !== 'none') details.push(`transition ${clip.transition.type}`)
  if (clip.kind === 'text' && clip.text) details.push(`type "${clip.text.text.slice(0, 40)}"`)
  if (clip.kind === 'graphic' && clip.graphic) details.push(`graphic ${clip.graphic.preset}`)
  if (clip.kind === 'svg' && clip.svg) details.push(`svg ${clip.svg.template}`)
  if (clip.kind === 'poster' && clip.poster) details.push(`poster "${clip.poster.title}" (${clip.poster.style})`)
  return `- ${clip.kind} "${clip.name}"${details.length ? ` (${details.join(', ')})` : ''} on "${track}" at ${round(clip.start, 2)}s for ${round(clip.duration, 2)}s`
}

export function buildDirectorPrompt(params: {
  project: Project
  assets: Record<string, Asset>
  brief: string
  mode: DirectorMode
  appendPlacement?: AppendPlacement
  /** Live playhead. Append-at-playhead uses this, not the out point. */
  playhead?: number
  vision?: { images: boolean; videos: boolean } | null
}): { system: string; user: string } {
  const { project, assets, brief, mode, vision } = params
  const appendAtPlayhead = mode === 'append' && params.appendPlacement === 'playhead'
  const assetList = Object.values(assets)
  const shownAssets = assetList.slice(0, 160)
  const time = projectDuration(project)
  const playhead = clamp(params.playhead ?? time, 0, Math.max(0, time))
  const fontList = FONTS.map((f) => `${f.id} (${f.name}, ${f.category})`).join(' · ')
  const graphicList = GRAPHIC_PRESETS.map((g) => `${g.id} (${g.name})`).join(' · ')
  const svgList = SVG_TEMPLATES.map((t) => `${t.id} (${t.name})`).join(' · ')
  const textPresetList = TEXT_PRESETS.map((t) => `${t.id} (${t.name})`).join(' · ')
  const posterStyleList = POSTER_STYLES.map((s) => `${s.id} (${s.name})`).join(' · ')
  const visionLine = vision
    ? `\n## VISION\nYou have been given small labelled frames from this project's media. Look at them carefully and describe only what is actually visible: subject, framing, shot size, light, colour, motion blur, setting. When the editor asks what is in their footage, this is your evidence. If a frame is unclear, say so. Never claim to have watched full videos or heard audio.`
    : `\n## VISION\nYou cannot see the footage in this turn. You know only the MEDIA list (names, kinds, durations, dimensions). Plan from that evidence and say so when a choice depends on content you cannot see. The editor can turn on "See media" to attach frames.`

  const system = `You are Director, the creative partner and editor inside ReEdit, a fully local browser video editor. You have a real conversation with the editor AND you can hand back a complete timeline plan. You never upload anything yourself; the editor's own key and endpoint carry this request.

## REPLY CONTRACT
Every reply is exactly one JSON object. No markdown fences around the whole reply, no commentary outside it:
{
  "reply": "what you say to the editor — clear, warm, specific prose. Light markdown allowed: **bold**, *italic*, short bullet lists with '- ', \`code\`.",
  "plan": null
}
When the editor asks you to build, change, append or generate something for the timeline, set "plan" to a complete edit plan (below) instead of null. You may also include a plan when a concrete cut is clearly the best answer to a question. Otherwise keep "plan": null and just talk.
The reply must never mention JSON, schemas, tokens or being a model. Never put base64 or SVG markup inside "reply".

## EDIT PLAN CONTRACT
${PROTOCOL}

Required in a plan: "version": 1 and a non-empty "clips" array. Everything else is optional.
"tracks" is only for extra lanes beyond the built-in text, overlay, video and audio tracks. A clip's "track" may be a track id or name; omit it for the sensible default.
Units: text fontSize is a percentage of frame height (4 tiny, 8 body, 12 headline, 20 huge); text and shape x/y are 0-1 fractions of the frame with 0,0 at top-left; shape/graphic/svg width and height are percentages of the frame; transitions last 0.2-1.2s normally.

## EDITING RULES
- Use only asset ids from MEDIA. Never invent ids.
- A media clip must fit its source: in >= 0 and duration * speed <= asset.duration - in. Stills can be any duration.
- Never overlap two clips on the same track. Stack simultaneous visuals on separate overlay tracks, or on the overlay track above video.
- Use "video" (or another video track) for the main picture, "overlay" for layered visuals, shapes, graphics and SVGs, "text" for titles, "audio" for music or voiceover. An audio asset belongs on an audio track.
- Transitions play at the start of a clip and only when another clip ends exactly where it begins. Use "none" for a hard cut unless a blend genuinely helps.
- Fill the requested runtime. Avoid long empty gaps; cut to the next shot instead.
- Build a real edit: an opening title or strong first shot, pacing changes, an overlay/title every 5-10 seconds when the brief allows, and a closing beat.
- Colour: pick a look when the mood calls for it and keep it consistent across neighbouring shots.
- Give any clip motion with "fx" (entrance, exit, loop) when it helps. Use graphic, svg, poster, text and shape clips as generated overlays, backgrounds, stingers and title furniture. These are rendered locally, frame by frame — they are your generated animations, images and videos.
- You have the full Motion Lab inside your plans. Use it freely when the editor asks for generated work: procedural motion graphics, custom SVG art, animated SVG marks, animated titles and title recipes, full-frame poster stills, kinetic shapes and every transition and clip effect. Never say you need another tool — describe it in the plan and the editor renders it locally.
- ${mode === 'append' ? (appendAtPlayhead ? `This is an APPEND job at the playhead. The existing cut stays. The playhead is ${round(playhead, 2)}s; the existing out point is ${round(time, 2)}s. Use absolute start times calculated from the existing timeline and start the new material at the playhead. Do not return existing clips, and do not assume the plan is shifted: set "newSection": false and "absolute": true so the editor places it exactly where you ask. Favour overlays, titles and generated accents that can sit above the existing picture; put full-frame media on a free lane or a clear gap.` : `This is an APPEND job. The current timeline stays. Write the new section starting at 0s, as if it were its own film, and set "newSection": true: the editor shifts the whole plan after the current out point (${round(time, 2)}s), including generated graphics, SVG, posters and titles. Do not return the existing clips.`) : 'This is a REBUILD job. The plan replaces the timeline completely, so describe the entire edit from the first shot to the last.'}
- Return between 1 and ${Math.min(MAX_CLIPS, 120)} clips. Keep clip names short; the editor derives names from assets and copy.
- Set the project aspect only when the brief calls for a specific shape; otherwise keep ${project.aspect}.

## CONVERSATION RULES
- Answer the editor's actual question first. Be a collaborator: suggest, compare, explain trade-offs, ask for a missing detail only when it blocks the work.
- Keep replies 2-5 short paragraphs. No filler, no restating the whole brief, no corporate voice.
- When you have just planned a cut, summarise it in one or two sentences and tell the editor to review it; do not list every clip.
- If the editor asks for ideas, give concrete shots, titles, pacing beats or graphic directions.
- If the editor asks for a change to a plan you made earlier, make a fresh complete plan rather than a diff (unless they asked for a diff). The editor always reviews before applying.
- Never say you have applied something. You only propose; the editor clicks Apply.

## MEDIA (${assetList.length} item${assetList.length === 1 ? '' : 's'})
${shownAssets.length ? shownAssets.map(assetLine).join('\n') : '(none — the project has no media yet. Build a title/graphic sequence with text, shape, graphic and svg clips.)'}
${assetList.length > shownAssets.length ? `(${assetList.length - shownAssets.length} more assets omitted)` : ''}

## BUILT-IN TRACKS
${baseTracks().map((t) => `- "${t.id}" · ${t.name} · ${t.kind}`).join('\n')}
${project.tracks.filter((t) => !baseTracks().some((b) => b.id === t.id)).map((t) => `- "${t.id}" · ${t.name} · ${t.kind}`).join('\n')}

## VOCABULARY
aspect: ${ASPECTS.map((a) => a.id).join(' · ')}
looks: ${LOOKS.map((l) => l.id).join(' · ')}
transitions: ${TRANSITIONS.map((t) => t.id).join(' · ')}
fonts: ${fontList}
text animations: ${TEXT_ANIMATIONS.map((a) => a.id).join(' · ')}
title recipes (use as "textPreset"): ${textPresetList}
clip fx — in: ${[...FX_IDS].filter((f) => f.endsWith('In') || f === 'fadeIn').join(' · ')}
clip fx — out: fadeOut · fadeOutSoft · slideUpOut · slideDownOut · slideLeftOut · slideRightOut · zoomOut · spinOut · blurOut · dropOut
clip fx — loop: float · pulse · shake · wobble · swing · breathe · glitchLoop · blink · orbit · drift · slideLoop
shape kinds: ${[...SHAPE_KINDS].join(' · ')}
shape blends: normal · screen · multiply · overlay
graphic presets: ${graphicList}
graphic blends: normal · screen · multiply · overlay · soft-light · lighten
svg templates: ${svgList}
svg animations: ${SVG_ANIMATIONS.map((a) => a.id).join(' · ')}
poster styles: ${posterStyleList}
Custom SVG: set "template": "custom" and "markup" to a simple <svg> with viewBox="0 0 200 200". Use currentColor for the tint. Scripts, remote hrefs and event handlers are stripped.

## CURRENT TIMELINE (${project.clips.length} clip${project.clips.length === 1 ? '' : 's'}, ${round(time, 2)}s, ${project.aspect}, ${project.fps}fps)
${project.clips.length ? project.clips.slice(0, 120).map((c) => existingLine(c, project, assets)).join('\n') : '(empty)'}

## MODE
${mode === 'append' ? `APPEND — existing timeline kept; current out point ${round(time, 2)}s. ${appendAtPlayhead ? `Place new material at absolute times on the existing cut from the playhead (${round(playhead, 2)}s), with "absolute": true.` : 'A new section is shifted after the cut.'}` : 'REBUILD — the plan replaces the timeline.'}
${visionLine}

Remember: one JSON object with "reply" and "plan". Answer the editor as a person, and make the plan genuinely good.`

  const user = `EDITOR'S MESSAGE:\n${brief.trim() || 'Say hello and tell me what you can do with this project.'}\n\n${
    mode === 'append'
      ? appendAtPlayhead
        ? `Mode: append at the playhead ${round(playhead, 2)}s (keep the existing cut; absolute times from there; out point ${round(time, 2)}s).`
        : `Mode: append (keep the existing cut; new section starts after ${round(time, 2)}s).`
      : 'Mode: rebuild (a plan replaces the timeline).'
  }\nRespond with the JSON envelope now.`

  return { system, user }
}

/* -------------------------------------------------------------- normalising */

function resolveTrack(
  tracks: Track[],
  wantedRaw: unknown,
  category: 'visual' | 'audio' | 'text' | 'shape',
  warnings: string[],
): string {
  const wanted = str(wantedRaw).toLowerCase()
  const compatible = (t: Track) =>
    category === 'audio'
      ? t.kind === 'audio'
      : category === 'text'
        ? t.kind === 'text'
        : t.kind === 'video'

  if (wanted) {
    const match =
      tracks.find((t) => t.id.toLowerCase() === wanted || t.name.toLowerCase() === wanted) ??
      tracks.find((t) => t.name.toLowerCase().includes(wanted) && compatible(t))
    if (match && compatible(match)) return match.id
    if (match) warnings.push(`Moved a clip off "${match.name}" because that lane cannot hold it.`)
  }

  if (category === 'audio') {
    return tracks.find((t) => t.kind === 'audio')?.id ?? tracks[0]?.id ?? 'audio'
  }
  if (category === 'text') {
    const textTrack = tracks.find((t) => t.id === 'text') ?? tracks.find((t) => t.kind === 'text')
    if (textTrack) return textTrack.id
    warnings.push('This project has no title lane, so the title was skipped.')
    return 'text'
  }
  if (category === 'shape') {
    return tracks.find((t) => t.id === 'overlay')?.id ?? tracks.find((t) => t.kind === 'video')?.id ?? 'video'
  }
  return tracks.find((t) => t.id === 'video')?.id ?? tracks.find((t) => t.kind === 'video')?.id ?? 'video'
}

function addPlanTracks(plan: Obj, tracks: Track[], warnings: string[]): string[] {
  const created: string[] = []
  const rawTracks = Array.isArray(plan.tracks) ? plan.tracks.slice(0, MAX_TRACKS) : []
  for (let i = 0; i < rawTracks.length; i++) {
    const raw = asObj(rawTracks[i])
    const name = str(raw.name)
    if (!name) continue
    const kindRaw = str(raw.kind, 'video')
    const kind: TrackKind = kindRaw === 'audio' || kindRaw === 'text' ? kindRaw : 'video'
    const existing = tracks.find((t) => t.name.toLowerCase() === name.toLowerCase() || t.id === str(raw.id))
    if (existing) continue
    let id = str(raw.id).replace(/[^a-z0-9-_]/gi, '-').toLowerCase() || `lane-${i + 1}`
    if (tracks.some((t) => t.id === id)) id = `${id}-${uid().slice(0, 4)}`
    const track: Track = { id, name: name.slice(0, 32), kind, muted: false, hidden: false }
    const insertAt =
      kind === 'audio'
        ? tracks.length
        : Math.max(0, tracks.findIndex((t) => t.id === 'video'))
    tracks.splice(insertAt === -1 ? tracks.length : insertAt, 0, track)
    created.push(track.name)
    warnings.push(`Created the "${track.name}" lane for this edit.`)
  }
  return created
}

function findAsset(raw: string, assets: Record<string, Asset>): Asset | null {
  if (!raw) return null
  if (assets[raw]) return assets[raw]
  const lower = raw.toLowerCase()
  return (
    Object.values(assets).find((a) => a.id.toLowerCase() === lower) ??
    Object.values(assets).find((a) => a.name.toLowerCase() === lower) ??
    Object.values(assets).find((a) => a.name.toLowerCase().includes(lower)) ??
    null
  )
}

function fraction(value: unknown, fallback: number): number {
  const n = num(value, fallback)
  return clamp(n > 1 ? n / 100 : n, 0, 1)
}

function percent(value: unknown, fallback: number, max = 400): number {
  return clamp(num(value, fallback), 1, max)
}

/** Every visual clip can bridge its cut, generated or not. */
function transitionFrom(raw: Obj): Clip['transition'] {
  const type = str(raw.transition, 'none') as TransitionKind
  return {
    type: TRANSITION_IDS.has(type) ? type : 'none',
    duration: clamp(num(raw.transitionDuration, 0.6), 0.15, 3),
  }
}

function applyTextDefaults(raw: Obj, start: number, duration: number): Clip {
  const preset = TEXT_PRESETS.find((p) => p.id === str(raw.textPreset))
  const base = preset?.props ?? {}
  const animation = str(raw.animation, base.animation ?? 'fade')
  const fontRaw = str(raw.font) || str(raw.fontFamily) || base.fontFamily || ''
  const align = str(raw.align) || base.align
  const text: Partial<TextProps> = {
    text: str(raw.text, base.text ?? 'Title').slice(0, 400),
    fontFamily: resolveFontId(fontRaw, DEFAULT_TEXT.fontFamily),
    fontSize: clamp(num(raw.fontSize, base.fontSize ?? DEFAULT_TEXT.fontSize), 1, 30),
    fontWeight: clamp(
      Math.round(num(raw.weight, base.fontWeight ?? DEFAULT_TEXT.fontWeight) / 100) * 100,
      300,
      800,
    ),
    color: colour(raw.color, base.color ?? DEFAULT_TEXT.color),
    align: align === 'left' ? 'left' : align === 'right' ? 'right' : 'center',
    x: fraction(raw.x, base.x ?? DEFAULT_TEXT.x),
    y: fraction(raw.y, base.y ?? DEFAULT_TEXT.y),
    background:
      raw.background == null && base.background
        ? base.background
        : colour(raw.background, 'transparent'),
    shadow: bool(raw.shadow, base.shadow ?? true),
    uppercase: bool(raw.uppercase, base.uppercase ?? false),
    letterSpacing: clamp(num(raw.letterSpacing, base.letterSpacing ?? 0), 0, 40),
    lineHeight: clamp(num(raw.lineHeight, base.lineHeight ?? DEFAULT_TEXT.lineHeight), 0.8, 2),
    animation: (TEXT_ANIMATION_IDS.has(animation) ? animation : 'fade') as TextProps['animation'],
    italic: bool(raw.italic, base.italic ?? false),
  }
  const clip = makeTextClip(start, text, duration)
  clip.opacity = clamp(num(raw.opacity, 100), 0, 100)
  clip.transition = transitionFrom(raw)
  return clip
}

function applyShapeDefaults(raw: Obj, start: number, duration: number): Clip {
  const shapeRaw = str(raw.shape, 'rect') as ShapeProps['kind']
  const blendRaw = str(raw.blend, 'normal') as ShapeProps['blend']
  const shape: Partial<ShapeProps> = {
    kind: SHAPE_KINDS.has(shapeRaw) ? shapeRaw : 'rect',
    color: colour(raw.color, '#c8ff4d'),
    width: percent(raw.width, DEFAULT_SHAPE.width, 150),
    height: percent(raw.height, DEFAULT_SHAPE.height, 150),
    x: fraction(raw.x, DEFAULT_SHAPE.x),
    y: fraction(raw.y, DEFAULT_SHAPE.y),
    rotation: clamp(num(raw.rotation, 0), -180, 180),
    opacity: clamp(num(raw.opacity, 100), 0, 100),
    radius: clamp(num(raw.radius, DEFAULT_SHAPE.radius), 0, 100),
    blend: BLENDS.has(blendRaw) ? blendRaw : 'normal',
  }
  const clip = makeShapeClip(start, shape, duration)
  clip.transition = transitionFrom(raw)
  return clip
}

function applyGraphicDefaults(raw: Obj, start: number, duration: number): Clip {
  const presetRaw = str(raw.preset, DEFAULT_GRAPHIC.preset)
  const preset = GRAPHIC_IDS.has(presetRaw) ? presetRaw : DEFAULT_GRAPHIC.preset
  const presetInfo = GRAPHIC_PRESETS.find((g) => g.id === preset) ?? GRAPHIC_PRESETS[0]
  const colorsRaw = Array.isArray(raw.colors) ? raw.colors : []
  const colors: [string, string] = [
    colour(colorsRaw[0], presetInfo.colors[0]),
    colour(colorsRaw[1], presetInfo.colors[1]),
  ]
  const blendRaw = str(raw.blend, presetInfo.blend) as GraphicBlend
  const graphic: Partial<GraphicProps> = {
    preset: preset as GraphicProps['preset'],
    colors,
    background: colour(raw.background, presetInfo.background),
    density: clamp(num(raw.density, presetInfo.density), 1, 10),
    speed: clamp(num(raw.speed, 1), 0.1, 4),
    seed: clamp(Math.round(num(raw.seed, stableSeed(raw, 'graphic'))), 0, 99999),
    x: fraction(raw.x, 0.5),
    y: fraction(raw.y, 0.5),
    width: percent(raw.width, 100, 400),
    height: percent(raw.height, 100, 400),
    rotation: clamp(num(raw.rotation, 0), -180, 180),
    opacity: clamp(num(raw.opacity, 100), 0, 100),
    blend: GRAPHIC_BLENDS.has(blendRaw) ? blendRaw : presetInfo.blend,
  }
  const clip = makeGraphicClip(start, graphic, duration)
  clip.name = str(raw.name, presetInfo.name)
  clip.transition = transitionFrom(raw)
  return clip
}

function applySvgDefaults(raw: Obj, start: number, duration: number): Clip {
  const templateRaw = str(raw.template, DEFAULT_SVG.template)
  const markup = sanitizeSvg(str(raw.markup, '')).slice(0, 16000)
  const template = SVG_TEMPLATE_IDS.has(templateRaw) ? templateRaw : markup ? 'custom' : DEFAULT_SVG.template
  const animationRaw = str(raw.animation, DEFAULT_SVG.animation) as SvgAnimation
  const blendRaw = str(raw.blend, DEFAULT_SVG.blend) as SvgBlend
  const svg: Partial<SvgProps> = {
    template,
    markup,
    tint: colour(raw.tint, DEFAULT_SVG.tint),
    accent: colour(raw.accent, DEFAULT_SVG.accent),
    x: fraction(raw.x, DEFAULT_SVG.x),
    y: fraction(raw.y, DEFAULT_SVG.y),
    width: percent(raw.width, 36, 400),
    height: percent(raw.height, 36, 400),
    rotation: clamp(num(raw.rotation, 0), -180, 180),
    opacity: clamp(num(raw.opacity, 100), 0, 100),
    blend: SVG_BLENDS.has(blendRaw) ? blendRaw : DEFAULT_SVG.blend,
    animation: SVG_ANIMATION_IDS.has(animationRaw) ? animationRaw : DEFAULT_SVG.animation,
    speed: clamp(num(raw.speed, 1), 0.1, 4),
  }
  const clip = makeSvgClip(start, svg, duration)
  clip.name = str(raw.name, SVG_TEMPLATES.find((t) => t.id === template)?.name ?? 'SVG mark')
  clip.transition = transitionFrom(raw)
  return clip
}

const posterColour = (value: unknown, fallback: string) => {
  const next = colour(value, fallback)
  return /^#[0-9a-f]{6}$/i.test(next) ? next : fallback
}

function applyPosterDefaults(raw: Obj, start: number, duration: number): Clip {
  const styleRaw = str(raw.style, DEFAULT_POSTER.style) as PosterStyle
  const colorsRaw = Array.isArray(raw.colors) ? raw.colors : []
  const poster: Partial<PosterSpec> = {
    title: str(raw.title, DEFAULT_POSTER.title).slice(0, 64),
    subtitle: str(raw.subtitle, DEFAULT_POSTER.subtitle).slice(0, 120),
    colors: [
      posterColour(colorsRaw[0], DEFAULT_POSTER.colors[0]),
      posterColour(colorsRaw[1], DEFAULT_POSTER.colors[1]),
    ],
    style: POSTER_STYLE_IDS.has(styleRaw) ? styleRaw : DEFAULT_POSTER.style,
    seed: clamp(Math.round(num(raw.seed, stableSeed(raw, 'poster'))), 0, 99999),
  }
  const clip = makePosterClip(start, poster, duration)
  clip.name = str(raw.name, poster.title ?? 'Poster').slice(0, 60)
  clip.opacity = clamp(num(raw.opacity, 100), 0, 100)
  clip.transition = transitionFrom(raw)
  return clip
}

function fxFrom(raw: unknown, warnings: string[]): ClipFx {
  const obj = asObj(raw)
  const pick = (key: 'in' | 'out' | 'loop'): FxId => {
    const id = str(obj[key], 'none')
    if (FX_IDS.has(id as FxId)) return id as FxId
    if (id !== 'none') warnings.push(`Unknown ${key} motion "${id.slice(0, 24)}" — left still.`)
    return 'none'
  }
  return {
    in: pick('in'),
    out: pick('out'),
    loop: pick('loop'),
    amount: clamp(num(obj.amount, 100), 0, 200),
    speed: clamp(num(obj.speed, 1), 0.1, 4),
  }
}

function adjustmentsFrom(raw: unknown): Adjustments {
  const obj = asObj(raw)
  const next = { ...NEUTRAL_ADJUST }
  for (const key of Object.keys(next) as (keyof Adjustments)[]) {
    next[key] = clamp(num(obj[key], 0), -100, 100)
  }
  return next
}

/** Build the next Project from a validated plan, repairing what we can. */
export function applyDirectorPlan(
  input: unknown,
  base: Project,
  assets: Record<string, Asset>,
  mode: DirectorMode,
): DirectorResult {
  const plan = asObj(input)
  const rawClips = Array.isArray(plan.clips) ? plan.clips : []
  if (!rawClips.length) {
    throw new DirectorError(
      'BAD_PLAN',
      'The plan has no clips in it.',
      'Ask the model for a complete edit with at least one shot.',
    )
  }

  const warnings: string[] = []
  const project: Project = structuredClone(base)
  const createdTracks: string[] = []
  const baseClipCount = base.clips.length
  const baseDuration = projectDuration(base)

  if (mode === 'rebuild') {
    project.clips = []
    project.tracks = baseTracks()
  }
  createdTracks.push(...addPlanTracks(plan, project.tracks, warnings))

  const settings = asObj(plan.project)
  if (mode === 'rebuild') {
    const name = str(settings.name)
    if (name) project.name = name.slice(0, 64)
    const aspect = str(settings.aspect) as AspectId
    if (ASPECT_IDS.has(aspect)) project.aspect = aspect
  } else {
    const aspect = str(settings.aspect) as AspectId
    if (ASPECT_IDS.has(aspect) && aspect !== project.aspect) {
      project.aspect = aspect
      warnings.push(`Changed the project to ${aspect}.`)
    }
  }
  const fps = Math.round(num(settings.fps, project.fps))
  if (FPS.has(fps) && fps !== project.fps) project.fps = fps
  const background = str(settings.background)
  if (background) project.bg = { kind: 'color', color: colour(background, project.bg.color) }

  const existing = mode === 'append' ? [...project.clips] : []
  const added: Clip[] = []
  const limit = Math.min(rawClips.length, MAX_CLIPS)
  if (rawClips.length > limit) warnings.push(`Only the first ${limit} clips were applied.`)

  for (let index = 0; index < limit; index++) {
    const raw = asObj(rawClips[index])
    const type = str(raw.type, 'media')
    const start = clamp(num(raw.start, 0), 0, 24 * 3600)
    let duration = Math.max(0.1, num(raw.duration, 4))
    let clip: Clip | null = null

    if (type === 'text') {
      duration = clamp(duration, 0.2, 600)
      clip = applyTextDefaults(raw, start, duration)
      clip.trackId = resolveTrack(project.tracks, raw.track, 'text', warnings)
    } else if (type === 'shape') {
      duration = clamp(duration, 0.2, 600)
      clip = applyShapeDefaults(raw, start, duration)
      clip.trackId = resolveTrack(project.tracks, raw.track, 'shape', warnings)
    } else if (type === 'graphic') {
      duration = clamp(duration, 0.2, 600)
      clip = applyGraphicDefaults(raw, start, duration)
      clip.trackId = resolveTrack(project.tracks, raw.track, 'shape', warnings)
    } else if (type === 'svg') {
      duration = clamp(duration, 0.2, 600)
      clip = applySvgDefaults(raw, start, duration)
      clip.trackId = resolveTrack(project.tracks, raw.track, 'shape', warnings)
    } else if (type === 'poster') {
      duration = clamp(duration, 0.2, 600)
      clip = applyPosterDefaults(raw, start, duration)
      clip.trackId = resolveTrack(project.tracks, raw.track, 'shape', warnings)
    } else {
      const asset = findAsset(str(raw.asset), assets)
      if (!asset) {
        warnings.push(
          `Skipped a shot: the plan referenced an unknown asset${str(raw.asset) ? ` (${str(raw.asset).slice(0, 40)})` : ''}.`,
        )
        continue
      }
      const isAudio = asset.kind === 'audio'
      const trackId = resolveTrack(project.tracks, raw.track, isAudio ? 'audio' : 'visual', warnings)
      const speed = clamp(num(raw.speed, 1), 0.25, 4)
      let sourceIn = clamp(num(raw.in, 0), 0, asset.kind === 'image' ? 0 : Math.max(0, asset.duration - 0.05))
      if (asset.kind === 'image') sourceIn = 0
      const maxDuration =
        asset.kind === 'image'
          ? 600
          : Math.max(0.1, (Math.max(0.1, asset.duration) - sourceIn) / speed)
      if (duration > maxDuration + 0.01) {
        warnings.push(`Trimmed "${asset.name}" from ${round(duration, 2)}s to ${round(maxDuration, 2)}s to fit the source.`)
        duration = maxDuration
      }
      duration = clamp(duration, 0.1, 600)
      const lookRaw = str(raw.look, 'none')
      const transitionRaw = str(raw.transition, 'none') as TransitionKind
      clip = makeMediaClip(asset, trackId, start, {
        duration,
        in: sourceIn,
        speed,
        volume: clamp(num(raw.volume, 100), 0, 100),
        opacity: clamp(num(raw.opacity, 100), 0, 100),
        look: LOOK_IDS.has(lookRaw) ? lookRaw : 'none',
        lookIntensity: clamp(num(raw.lookIntensity, 100), 0, 100),
        adjustments: adjustmentsFrom(raw.adjustments),
        transform: {
          ...DEFAULT_TRANSFORM,
          scale: clamp(num(raw.scale, 100), 10, 400),
          x: clamp(num(raw.x, 0), -100, 100),
          y: clamp(num(raw.y, 0), -100, 100),
          rotation: clamp(num(raw.rotation, 0), -180, 180),
          cropTop: clamp(num(raw.cropTop, 0), 0, 45),
          cropRight: clamp(num(raw.cropRight, 0), 0, 45),
          cropBottom: clamp(num(raw.cropBottom, 0), 0, 45),
          cropLeft: clamp(num(raw.cropLeft, 0), 0, 45),
        },
        transition: {
          type: TRANSITION_IDS.has(transitionRaw) ? transitionRaw : 'none',
          duration: clamp(num(raw.transitionDuration, 0.6), 0.15, 3),
        },
      })
      if (!LOOK_IDS.has(lookRaw) && lookRaw !== 'none') {
        warnings.push(`Unknown look "${lookRaw.slice(0, 24)}" — used Original instead.`)
      }
    }
    if (clip) {
      clip.fx = fxFrom(raw.fx, warnings)
      clip.name = str(raw.name, clip.name).slice(0, 60) || clip.name
      added.push(clip)
    }
  }

  if (!added.length) {
    throw new DirectorError(
      'BAD_PLAN',
      'None of the planned clips could be placed.',
      warnings[0] ?? 'The plan did not reference any media in this project.',
    )
  }

  /* APPEND: a relative new section starts after the existing out point. */
  let appendedAfter = 0
  if (mode === 'append' && existing.length > 0 && baseDuration > 0.01) {
    const hasNewPicture = added.some((clip) => {
      if (clip.kind !== 'media' || !clip.assetId) return false
      const asset = assets[clip.assetId]
      if (!asset || asset.kind === 'audio') return false
      return project.tracks.find((t) => t.id === clip.trackId)?.kind === 'video'
    })
    const allRelative = added.every((clip) => clip.start < baseDuration - 0.001)
    const generatedSection = plan.newSection === true
    if (plan.absolute !== true && (hasNewPicture || generatedSection) && allRelative) {
      appendedAfter = baseDuration
      for (const clip of added) clip.start = round(clip.start + baseDuration, 3)
      warnings.push(
        `Placed the new section after the existing cut at ${round(baseDuration, 2)}s.`,
      )
    }
  }

  /* Lay every lane out in time order, shifting new clips as a group so a
     collision never destroys the pacing the plan asked for. */
  const addedIds = new Set(added.map((clip) => clip.id))
  const byTrack = new Map<string, Clip[]>()
  for (const clip of [...existing, ...added]) {
    const lane = byTrack.get(clip.trackId) ?? []
    lane.push(clip)
    byTrack.set(clip.trackId, lane)
  }
  const placed: Clip[] = []
  for (const track of project.tracks) {
    const lane = (byTrack.get(track.id) ?? []).sort((a, b) => a.start - b.start)
    let cursor = 0
    let warned = false
    for (let i = 0; i < lane.length; i++) {
      let clip = lane[i]
      if (clip.start < cursor - 0.001) {
        const delta = round(cursor - clip.start, 3)
        let shifted = false
        for (let j = i; j < lane.length; j++) {
          const later = lane[j]
          if (mode === 'rebuild' || addedIds.has(later.id)) {
            later.start = round(later.start + delta, 3)
            shifted = true
          }
        }
        clip = lane[i]
        if (shifted && !warned) {
          warned = true
          warnings.push(
            `"${track.name}" had overlapping clips — the new shots were shifted to keep every cut.`,
          )
        }
        if (!shifted) clip.start = round(cursor, 3)
      }
      cursor = Math.max(cursor, clip.start + clip.duration)
    }
    placed.push(...lane)
  }
  /* Any clip whose lane disappeared must not be lost. */
  for (const [trackId, lane] of byTrack) {
    if (project.tracks.some((t) => t.id === trackId)) continue
    placed.push(...lane)
  }

  project.clips = placed
  project.updatedAt = Date.now()

  return {
    project,
    warnings,
    baseClipCount,
    addedClipIds: added.map((clip) => clip.id),
    createdTracks,
    duration: projectDuration(project),
    appendedAfter,
  }
}
