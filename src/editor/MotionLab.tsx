import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, Icon, IconButton, Segmented, Slider, toast } from '../ui/kit'
import { formatShort } from '../lib/utils'
import {
  GRAPHIC_GROUPS,
  GRAPHIC_PRESETS,
  graphicById,
  graphicFromPreset,
  type GraphicBlend,
  type GraphicPreset,
  type GraphicProps,
} from '../lib/graphics'
import {
  SVG_ANIMATIONS,
  SVG_GROUPS,
  SVG_TEMPLATES,
  preloadSvgs,
  svgForClip,
  svgTemplate,
  type SvgAnimation,
  type SvgProps,
} from '../lib/svg'
import { TEXT_ANIMATIONS } from '../lib/animations'
import { FONTS, ensureFonts, ensureProjectFonts, resolveFontId } from '../lib/fonts'
import {
  POSTER_FONT_SPECS,
  POSTER_STYLES,
  drawPoster,
  type PosterSpec,
  type PosterStyle,
} from '../lib/posters'
import { aspectRatio } from '../lib/looks'
import {
  baseTracks,
  createProject,
  makeGraphicClip,
  makeSvgClip,
  makeTextClip,
  type Clip,
  type Project,
  type TextProps,
} from './model'
import { renderFrame } from './render'
import {
  addGeneratedAsset,
  addGraphicClip,
  addSvgClip,
  addTextClip,
  useEditorState,
} from './store'
import { isConnectionReady, providerById, requestDirector } from './director/providers'
import { useSettingsStore } from './settings/store'
import { extractDirectorJson } from './director/protocol'
import { TEXT_PRESETS } from './textPresets'

type LabMode = 'graphic' | 'svg' | 'image' | 'text'

type MotionIdea =
  | { kind: 'graphic'; props: Partial<GraphicProps>; duration: number; reply: string }
  | { kind: 'svg'; props: Partial<SvgProps>; duration: number; reply: string }
  | { kind: 'text'; props: Partial<TextProps>; duration: number; reply: string }
  | { kind: 'image'; image: PosterSpec; duration: number; reply: string }

const AI_EXAMPLES = [
  'A slow aurora backdrop in mint and violet for the opening eight seconds.',
  'A gold star badge that stamps in, then floats gently.',
  'A kinetic title: NIGHT DRIVE, condensed caps, glitch reveal.',
  'A minimal still poster for AFTERGLOW with a warm sunset palette.',
]

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  // Keep the blob alive long enough for the browser to finish a large video
  // download before releasing it.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function ideaClip(idea: MotionIdea): Clip | null {
  if (idea.kind === 'graphic') {
    return makeGraphicClip(0, idea.props, idea.duration, 'overlay')
  }
  if (idea.kind === 'svg') {
    return makeSvgClip(0, idea.props, idea.duration, 'overlay')
  }
  if (idea.kind === 'text') {
    return makeTextClip(0, idea.props, idea.duration)
  }
  return null
}

function previewProjectFor(clip: Clip): Project {
  const project = createProject('Motion Lab')
  project.bg = { kind: 'color', color: '#0b0b10' }
  project.tracks = baseTracks()
  project.clips = [clip]
  return project
}

/** A still should match the project's shape, not always 16:9. */
function outputSizeFor(ratio: number): { w: number; h: number } {
  if (ratio >= 1) return { w: 1920, h: Math.round(1920 / ratio) }
  return { w: Math.round(1920 * ratio), h: 1920 }
}

export default function MotionLab({
  onClose,
  onOpenDirector,
  onOpenSettings,
}: {
  onClose: () => void
  onOpenDirector: () => void
  onOpenSettings: () => void
}) {
  const state = useEditorState()
  const [labMode, setLabMode] = useState<LabMode>('graphic')
  const [preset, setPreset] = useState<GraphicPreset>('aurora')
  const [colors, setColors] = useState<[string, string]>(['#57f2c2', '#ff5fa2'])
  const [density, setDensity] = useState(6)
  const [speed, setSpeed] = useState(1)
  const [seed, setSeed] = useState(7)
  const [duration, setDuration] = useState(8)
  const [size, setSize] = useState(100)
  const [blend, setBlend] = useState<GraphicBlend>('screen')
  const [graphicBackground, setGraphicBackground] = useState(true)

  const [svgId, setSvgId] = useState('star-badge')
  const [useCustomSvg, setUseCustomSvg] = useState(false)
  const [customSvg, setCustomSvg] = useState('')
  const [tint, setTint] = useState('#c8ff4d')
  const [accent, setAccent] = useState('#7b5cff')
  const [svgAnim, setSvgAnim] = useState<SvgAnimation>('float')
  const [svgSize, setSvgSize] = useState(36)

  const [title, setTitle] = useState('AFTERGLOW')
  const [subtitle, setSubtitle] = useState('A short film by you')
  const [posterStyle, setPosterStyle] = useState<PosterStyle>('mesh')
  const [posterColors, setPosterColors] = useState<[string, string]>(['#ff8a3c', '#ff3d6e'])

  const [text, setText] = useState('MADE IN THE BROWSER')
  const [font, setFont] = useState('bricolage')
  const [textAnim, setTextAnim] = useState<TextProps['animation']>('riseBlur')
  const [textSize, setTextSize] = useState(9)
  const [textColor, setTextColor] = useState('#fdfaf2')

  const [prompt, setPrompt] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const [aiReply, setAiReply] = useState('')
  const [aiError, setAiError] = useState('')
  const [aiIdea, setAiIdea] = useState<MotionIdea | null>(null)
  const [videoBusy, setVideoBusy] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const aiCanvasRef = useRef<HTMLCanvasElement>(null)
  const outputSize = useMemo(
    () => outputSizeFor(aspectRatio(state.project.aspect)),
    [state.project.aspect],
  )
  const previewSize = useMemo(() => {
    const ratio = aspectRatio(state.project.aspect)
    return ratio >= 1
      ? { w: 960, h: Math.round(960 / ratio) }
      : { w: Math.round(540 * ratio), h: 540 }
  }, [state.project.aspect])
  const { settings } = useSettingsStore()
  const provider = providerById(settings.provider)
  const aiReady = isConnectionReady(settings)

  const graphicSpec = useMemo(
    () =>
      graphicFromPreset(preset, {
        colors,
        density,
        speed,
        seed,
        width: size,
        height: size,
        blend,
        background: graphicBackground
          ? graphicById(preset).background === 'transparent'
            ? preset === 'light-leak'
              ? 'transparent'
              : '#080812'
            : graphicById(preset).background
          : 'transparent',
      }),
    [preset, colors, density, speed, seed, size, blend, graphicBackground],
  )

  const previewClip = useMemo(() => {
    if (labMode === 'graphic') {
      return makeGraphicClip(0, graphicSpec, duration, 'overlay')
    }
    if (labMode === 'svg') {
      const template = useCustomSvg ? 'custom' : svgId
      return makeSvgClip(
        0,
        {
          template,
          markup: useCustomSvg ? customSvg : '',
          tint,
          accent,
          animation: svgAnim,
          width: svgSize,
          height: svgSize,
          speed,
        },
        duration,
        'overlay',
      )
    }
    return makeTextClip(
      0,
      {
        text,
        fontFamily: font,
        fontSize: textSize,
        color: textColor,
        animation: textAnim,
        uppercase: true,
        letterSpacing: 2,
      },
      duration,
    )
  }, [
    labMode,
    graphicSpec,
    duration,
    useCustomSvg,
    svgId,
    customSvg,
    tint,
    accent,
    svgAnim,
    svgSize,
    text,
    font,
    textSize,
    textColor,
    textAnim,
  ])

  const previewProject = useMemo(
    () => (previewClip ? previewProjectFor(previewClip) : null),
    [previewClip],
  )
  const posterSpec: PosterSpec = {
    title,
    subtitle,
    colors: posterColors,
    style: posterStyle,
    seed,
  }

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [onClose])

  useEffect(() => {
    let raf = 0
    const started = performance.now()
    if (labMode === 'image') {
      void ensureFonts(POSTER_FONT_SPECS, `${title} ${subtitle}`)
    } else if (previewProject) {
      void ensureProjectFonts(previewProject)
    }
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const W = canvas.width
      const H = canvas.height
      if (labMode === 'image') {
        drawPoster(ctx, W, H, posterSpec)
        return
      }
      if (!previewProject) return
      const t = (((performance.now() - started) / 1000) % Math.max(0.2, duration))
      renderFrame(ctx, previewProject, t, {}, () => null, W, H)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
    // posterSpec is intentionally rebuilt from its fields
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [labMode, previewProject, duration, title, subtitle, posterStyle, posterColors, seed])

  // Warm the SVG raster cache before the one-shot previews and downloads draw.
  useEffect(() => {
    if (previewProject) void preloadSvgs(previewProject)
  }, [previewProject])

  useEffect(() => {
    const idea = aiIdea
    const canvas = aiCanvasRef.current
    if (!idea || !canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let cancelled = false
    if (idea.kind === 'image') {
      void ensureFonts(POSTER_FONT_SPECS, idea.image.title).then(() => {
        if (!cancelled) drawPoster(ctx, canvas.width, canvas.height, idea.image)
      })
      return () => {
        cancelled = true
      }
    }
    const clip = ideaClip(idea)
    if (!clip) return
    const project = previewProjectFor(clip)
    void Promise.all([preloadSvgs(project), ensureProjectFonts(project)]).then(() => {
      if (!cancelled) {
        renderFrame(ctx, project, Math.min(1.2, idea.duration / 2), {}, () => null, canvas.width, canvas.height)
      }
    })
    return () => {
      cancelled = true
    }
  }, [aiIdea])

  const pickGraphic = (id: GraphicPreset) => {
    const info = graphicById(id)
    setPreset(id)
    setColors([...info.colors] as [string, string])
    setDensity(info.density)
    setBlend(info.blend)
    setDuration(Math.round(info.duration))
    setGraphicBackground(info.background !== 'transparent')
  }

  const pickSvg = (id: string) => {
    setUseCustomSvg(false)
    setSvgId(id)
  }

  const pickTextPreset = (index: number) => {
    const template = TEXT_PRESETS[index]
    if (!template) return
    setText(template.props.text ?? text)
    setFont(resolveFontId(template.props.fontFamily ?? 'sans'))
    setTextAnim(template.props.animation ?? 'fade')
    setTextSize(template.props.fontSize ?? 9)
    setTextColor(template.props.color ?? '#fdfaf2')
    setDuration(template.duration ?? 4)
  }

  const addCurrent = async () => {
    if (labMode === 'graphic') {
      addGraphicClip(graphicSpec, duration)
      toast(`Added ${graphicById(preset).name} at ${formatShort(state.playhead)}.`)
    } else if (labMode === 'svg') {
      addSvgClip(
        {
          template: useCustomSvg ? 'custom' : svgId,
          markup: useCustomSvg ? customSvg : '',
          tint,
          accent,
          animation: svgAnim,
          width: svgSize,
          height: svgSize,
          speed,
        },
        duration,
      )
      toast(`Added an SVG ${useCustomSvg ? 'mark' : svgTemplate(svgId)?.name ?? 'mark'} at ${formatShort(state.playhead)}.`)
    } else if (labMode === 'text') {
      addTextClip(
        {
          text,
          fontFamily: font,
          fontSize: textSize,
          color: textColor,
          animation: textAnim,
          uppercase: true,
          letterSpacing: 2,
        },
        duration,
      )
      toast('Added the title to the Text lane.')
    } else {
      const canvas = document.createElement('canvas')
      canvas.width = outputSize.w
      canvas.height = outputSize.h
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      await ensureFonts(POSTER_FONT_SPECS, `${title} ${subtitle}`)
      drawPoster(ctx, canvas.width, canvas.height, posterSpec)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
      if (!blob) {
        toast('Could not render that still.', { error: true })
        return
      }
      const id = await addGeneratedAsset(blob, `${(title || 'poster').toLowerCase().replace(/\s+/g, '-')}.png`, {
        duration,
      })
      if (id) toast('Generated still added to the timeline.')
    }
  }

  const download = async () => {
    if (labMode === 'image') {
      const canvas = document.createElement('canvas')
      canvas.width = outputSize.w
      canvas.height = outputSize.h
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      await ensureFonts(POSTER_FONT_SPECS, `${title} ${subtitle}`)
      drawPoster(ctx, canvas.width, canvas.height, posterSpec)
      canvas.toBlob((blob) => {
        if (blob) saveBlob(blob, `${title.toLowerCase().replace(/\s+/g, '-') || 'poster'}.png`)
      }, 'image/png')
      return
    }
    if (labMode === 'svg') {
      const markup = svgForClip({ template: useCustomSvg ? 'custom' : svgId, markup: customSvg })
      const tinted = markup.replace(/currentColor/g, tint).replace(/%ACCENT%/g, accent)
      saveBlob(new Blob([tinted], { type: 'image/svg+xml' }), `${svgId}.svg`)
      return
    }
    if (!previewProject) return
    const scale = Math.min(1, 1920 / Math.max(outputSize.w, outputSize.h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(outputSize.w * scale)
    canvas.height = Math.round(outputSize.h * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    await Promise.all([preloadSvgs(previewProject), ensureProjectFonts(previewProject)])
    renderFrame(ctx, previewProject, Math.min(1.4, duration / 2), {}, () => null, canvas.width, canvas.height)
    canvas.toBlob((blob) => {
      if (blob) saveBlob(blob, `${labMode}-frame.png`)
    }, 'image/png')
  }

  /** Record the generated motion locally to a WebM file at project shape. */
  const downloadVideo = async () => {
    if (labMode === 'image' || !previewProject || videoBusy) return
    if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
      toast('This browser cannot record canvas video. Use Export for a video file.', { error: true })
      return
    }
    setVideoBusy(true)
    try {
      const scale = Math.min(1, 1280 / Math.max(outputSize.w, outputSize.h))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(outputSize.w * scale)
      canvas.height = Math.round(outputSize.h * scale)
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('No canvas context')
      await Promise.all([preloadSvgs(previewProject), ensureProjectFonts(previewProject)])
      const stream = canvas.captureStream(30)
      const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((type) =>
        MediaRecorder.isTypeSupported(type),
      )
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6_000_000 } : undefined)
      const chunks: BlobPart[] = []
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data)
      }
      const stopped = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve()
      })
      recorder.start(250)
      const started = performance.now()
      await new Promise<void>((resolve) => {
        const draw = () => {
          const elapsed = (performance.now() - started) / 1000
          renderFrame(ctx, previewProject, Math.min(elapsed, duration), {}, () => null, canvas.width, canvas.height)
          if (elapsed >= duration) {
            resolve()
            return
          }
          requestAnimationFrame(draw)
        }
        requestAnimationFrame(draw)
      })
      recorder.stop()
      await stopped
      stream.getTracks().forEach((track) => track.stop())
      const blob = new Blob(chunks, { type: mime ?? 'video/webm' })
      saveBlob(blob, `${labMode}-${Math.round(duration)}s.webm`)
      toast('Generated video downloaded — fully local.')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not record that motion.', { error: true })
    } finally {
      setVideoBusy(false)
    }
  }

  const runAi = async () => {
    const request = prompt.trim()
    if (!request || aiBusy) return
    if (!aiReady) {
      setAiError('Add a provider key in Director first — the generator runs through your own model.')
      return
    }
    setAiBusy(true)
    setAiError('')
    setAiReply('')
    setAiIdea(null)
    const system = `You are Motion, the animation, effect and graphic generator inside ReEdit, a local browser video editor. The editor describes a look. You answer with one JSON object that ReEdit renders locally on canvas — never an external image or video generation service.

Return exactly:
{"reply":"one or two sentences about the design","kind":"graphic"|"svg"|"image"|"text","spec":{...}}

Choose exactly one kind.
- "graphic": procedural motion overlay or background. spec: {"preset": one of ${GRAPHIC_PRESETS.map((g) => g.id).join(', ')}, "colors":["#hex","#hex"], "density":1-10, "speed":0.3-3, "seed":0-999, "duration":1-30, "blend":"normal"|"screen"|"multiply"|"overlay", "width":20-100, "height":20-100, "x":0-1,"y":0-1}
- "svg": vector mark animated as a whole. spec: {"template": one of ${SVG_TEMPLATES.map((t) => t.id).join(', ')}, "tint":"#hex", "accent":"#hex", "animation": one of ${SVG_ANIMATIONS.map((a) => a.id).join(', ')}, "width":10-100,"height":10-100,"duration":1-30}
- "image": a still poster rendered locally. spec: {"title":"...", "subtitle":"...", "style": one of ${POSTER_STYLES.map((s) => s.id).join(', ')}, "colors":["#hex","#hex"], "seed":0-999, "duration":2-20}
- "text": an animated title. spec: {"text":"...", "font": one of ${FONTS.map((f) => f.id).join(', ')}, "animation": one of ${TEXT_ANIMATIONS.map((a) => a.id).join(', ')}, "fontSize":3-20, "color":"#hex", "duration":1-20}

Rules: dark backgrounds suit light graphics. Full-bleed overlays use width/height 100 and blend screen. Keep the reply short. No markdown fences, JSON only.`
    const user = `REQUEST:\n${request}\n\nCurrent project: ${state.project.clips.length} clips, ${state.project.aspect}, ${formatShort(state.playhead)} playhead. Respond with the JSON object.`
    try {
      const reply = await requestDirector({ settings, system, user })
      const json = extractDirectorJson(reply)
      const spoken = typeof json.reply === 'string' ? json.reply : ''
      const kindRaw = typeof json.kind === 'string' ? json.kind : 'graphic'
      const spec = json.spec && typeof json.spec === 'object' && !Array.isArray(json.spec) ? (json.spec as Record<string, unknown>) : {}
      const readNum = (key: string, fallback: number) => {
        const n = typeof spec[key] === 'number' ? (spec[key] as number) : Number.parseFloat(String(spec[key] ?? ''))
        return Number.isFinite(n) ? n : fallback
      }
      const readStr = (key: string, fallback: string) => (typeof spec[key] === 'string' ? (spec[key] as string) : fallback)
      const readColors = (fallback: [string, string]): [string, string] => {
        const raw = Array.isArray(spec.colors) ? spec.colors : []
        return [
          typeof raw[0] === 'string' ? raw[0] : fallback[0],
          typeof raw[1] === 'string' ? raw[1] : fallback[1],
        ]
      }
      let idea: MotionIdea | null = null
      if (kindRaw === 'svg') {
        const template = readStr('template', 'star-badge')
        idea = {
          kind: 'svg',
          duration: Math.max(1, readNum('duration', 5)),
          reply: spoken,
          props: {
            template: SVG_TEMPLATES.some((t) => t.id === template) ? template : 'star-badge',
            tint: readStr('tint', '#c8ff4d'),
            accent: readStr('accent', '#7b5cff'),
            animation: (SVG_ANIMATIONS.some((a) => a.id === spec.animation)
              ? spec.animation
              : 'float') as SvgAnimation,
            width: Math.max(5, Math.min(100, readNum('width', 36))),
            height: Math.max(5, Math.min(100, readNum('height', 36))),
            speed: Math.max(0.2, readNum('speed', 1)),
          },
        }
      } else if (kindRaw === 'image') {
        idea = {
          kind: 'image',
          duration: Math.max(2, readNum('duration', 6)),
          reply: spoken,
          image: {
            title: readStr('title', 'AFTERGLOW'),
            subtitle: readStr('subtitle', 'Made in ReEdit'),
            colors: readColors(['#ff8a3c', '#ff3d6e']),
            style: (POSTER_STYLES.some((s) => s.id === spec.style) ? spec.style : 'mesh') as PosterStyle,
            seed: Math.max(0, Math.round(readNum('seed', Math.random() * 999))),
          },
        }
      } else if (kindRaw === 'text') {
        const anim = readStr('animation', 'riseBlur')
        idea = {
          kind: 'text',
          duration: Math.max(1, readNum('duration', 4)),
          reply: spoken,
          props: {
            text: readStr('text', 'MADE IN THE BROWSER'),
            fontFamily: resolveFontId(readStr('font', 'bricolage')),
            animation: (TEXT_ANIMATIONS.some((a) => a.id === anim) ? anim : 'fade') as TextProps['animation'],
            fontSize: Math.max(2, Math.min(24, readNum('fontSize', 9))),
            color: readStr('color', '#fdfaf2'),
            uppercase: true,
          },
        }
      } else {
        const presetRaw = readStr('preset', 'aurora')
        idea = {
          kind: 'graphic',
          duration: Math.max(1, readNum('duration', 8)),
          reply: spoken,
          props: {
            preset: (GRAPHIC_PRESETS.some((g) => g.id === presetRaw) ? presetRaw : 'aurora') as GraphicPreset,
            colors: readColors(['#57f2c2', '#ff5fa2']),
            density: Math.max(1, Math.min(10, readNum('density', 6))),
            speed: Math.max(0.2, readNum('speed', 1)),
            seed: Math.max(0, Math.round(readNum('seed', Math.random() * 999))),
            blend: (readStr('blend', 'screen') as GraphicBlend) || 'screen',
            width: Math.max(10, Math.min(100, readNum('width', 100))),
            height: Math.max(10, Math.min(100, readNum('height', 100))),
            x: Math.max(0, Math.min(1, readNum('x', 0.5))),
            y: Math.max(0, Math.min(1, readNum('y', 0.5))),
          },
        }
      }
      setAiReply(idea.reply || 'Here is a design for the cut.')
      setAiIdea(idea)
    } catch (error) {
      setAiError(error instanceof Error ? error.message : String(error))
    } finally {
      setAiBusy(false)
    }
  }

  const addIdea = async (idea: MotionIdea) => {
    if (idea.kind === 'graphic') {
      addGraphicClip(idea.props, idea.duration)
      toast('Director’s motion graphic is on the timeline.')
    } else if (idea.kind === 'svg') {
      addSvgClip(idea.props, idea.duration)
      toast('Director’s SVG mark is on the timeline.')
    } else if (idea.kind === 'text') {
      addTextClip(idea.props, idea.duration)
      toast('Director’s title is on the timeline.')
    } else {
      const canvas = document.createElement('canvas')
      canvas.width = outputSize.w
      canvas.height = outputSize.h
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      await ensureFonts(POSTER_FONT_SPECS, idea.image.title)
      drawPoster(ctx, canvas.width, canvas.height, idea.image)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
      if (!blob) return
      const id = await addGeneratedAsset(blob, `${idea.image.title.toLowerCase().replace(/\s+/g, '-') || 'poster'}.png`, {
        duration: idea.duration,
      })
      if (id) toast('Director’s generated still is on the timeline.')
    }
  }

  return createPortal(
    <div className="ml-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ml-shell" role="dialog" aria-modal="true" aria-labelledby="ml-title">
        <header className="ml-top">
          <div className="ml-brand">
            <span className="ml-mark"><Icon name="wand" size={18} /></span>
            <div>
              <span className="eyebrow">ReEdit · generated on this device</span>
              <b id="ml-title">Motion Lab</b>
            </div>
          </div>
          <div className="ml-top-actions">
            <span className="ml-local"><span className="pulse-dot" /> Local renderer</span>
            <IconButton
              icon="settings"
              label="Model settings — API keys, editor and privacy"
              onClick={onOpenSettings}
            />
            <button className="ml-director-btn" onClick={() => { onClose(); onOpenDirector() }}>
              <Icon name="sparkle" size={13} /> Open Director
            </button>
            <IconButton icon="x" label="Close Motion Lab" onClick={onClose} />
          </div>
        </header>

        <div className="ml-tabs">
          <Segmented<LabMode>
            value={labMode}
            onChange={(value) => {
              setLabMode(value)
              setAiIdea(null)
            }}
            options={[
              { value: 'graphic', label: 'Graphics' },
              { value: 'svg', label: 'SVG' },
              { value: 'image', label: 'Stills' },
              { value: 'text', label: 'Titles' },
            ]}
          />
          <span className="ml-at mono">Adds at {formatShort(state.playhead)} · exports as video</span>
        </div>

        <div className="ml-body">
          <aside className="ml-presets" aria-label="Presets">
            {labMode === 'graphic' &&
              GRAPHIC_GROUPS.map((group) => (
                <section key={group}>
                  <h3>{group}</h3>
                  <div className="ml-preset-list">
                    {GRAPHIC_PRESETS.filter((g) => g.group === group).map((g) => (
                      <button
                        key={g.id}
                        className={preset === g.id ? 'on' : ''}
                        onClick={() => pickGraphic(g.id)}
                        title={g.hint}
                      >
                        <span
                          className="ml-swatch"
                          style={{ background: `linear-gradient(135deg, ${g.colors[0]}, ${g.colors[1]})` }}
                        />
                        <span>
                          <b>{g.name}</b>
                          <em>{g.hint}</em>
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            {labMode === 'svg' &&
              SVG_GROUPS.map((group) => (
                <section key={group}>
                  <h3>{group}</h3>
                  <div className="ml-preset-list">
                    {SVG_TEMPLATES.filter((t) => t.group === group).map((t) => (
                      <button
                        key={t.id}
                        className={!useCustomSvg && svgId === t.id ? 'on' : ''}
                        onClick={() => pickSvg(t.id)}
                        title={t.hint}
                      >
                        <span
                          className="ml-svg-thumb"
                          style={{ color: tint }}
                          dangerouslySetInnerHTML={{
                            __html: t.markup.replace(/currentColor/g, 'currentColor'),
                          }}
                        />
                        <span>
                          <b>{t.name}</b>
                          <em>{t.hint}</em>
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            {labMode === 'image' && (
              <section>
                <h3>Poster styles</h3>
                <div className="ml-preset-list">
                  {POSTER_STYLES.map((style) => (
                    <button key={style.id} className={posterStyle === style.id ? 'on' : ''} onClick={() => setPosterStyle(style.id)}>
                      <span className="ml-swatch" style={{ background: `linear-gradient(135deg, ${posterColors[0]}, ${posterColors[1]})` }} />
                      <span>
                        <b>{style.name}</b>
                        <em>{style.hint}</em>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
            {labMode === 'text' && (
              <section>
                <h3>Title recipes</h3>
                <div className="ml-preset-list">
                  {TEXT_PRESETS.map((template, index) => (
                    <button key={template.id} onClick={() => pickTextPreset(index)}>
                      <span className="ml-swatch text">Aa</span>
                      <span>
                        <b>{template.name}</b>
                        <em>{template.hint}</em>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
            {labMode === 'svg' && (
              <button
                className={`ml-custom-toggle ${useCustomSvg ? 'on' : ''}`}
                onClick={() => {
                  if (!useCustomSvg && !customSvg) {
                    setCustomSvg(svgTemplate(svgId)?.markup ?? '')
                  }
                  setUseCustomSvg((v) => !v)
                }}
              >
                <Icon name="brush" size={13} /> {useCustomSvg ? 'Use a template' : 'Paste custom SVG'}
              </button>
            )}
          </aside>

          <main className="ml-main">
            <div className="ml-preview">
              <canvas ref={canvasRef} width={previewSize.w} height={previewSize.h} aria-label="Motion preview" />
              <div className="ml-preview-chip">
                <span className="pulse-dot" /> {labMode === 'image' ? 'Generated still' : 'Motion preview'} · {state.project.aspect}
              </div>
            </div>

            <div className="ml-controls">
              {labMode === 'graphic' && (
                <>
                  <div className="ml-control-grid">
                    <label className="ml-colour">
                      <span>Colour A</span>
                      <input type="color" value={colors[0]} onChange={(e) => setColors([e.target.value, colors[1]])} />
                    </label>
                    <label className="ml-colour">
                      <span>Colour B</span>
                      <input type="color" value={colors[1]} onChange={(e) => setColors([colors[0], e.target.value])} />
                    </label>
                    <label className="ml-field">
                      <span>Blend</span>
                      <select value={blend} onChange={(e) => setBlend(e.target.value as GraphicBlend)}>
                        {['normal', 'screen', 'multiply', 'overlay', 'soft-light', 'lighten'].map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    </label>
                    <label className="ml-field">
                      <span>Background</span>
                      <select value={graphicBackground ? 'on' : 'off'} onChange={(e) => setGraphicBackground(e.target.value === 'on')}>
                        <option value="on">Fill the frame</option>
                        <option value="off">Transparent</option>
                      </select>
                    </label>
                  </div>
                  <div className="ml-control-grid sliders">
                    <Slider label="Density" value={density} min={1} max={10} step={1} onChange={setDensity} />
                    <Slider label="Speed" value={speed} min={0.2} max={3} step={0.05} onChange={setSpeed} format={(v) => `${v.toFixed(2)}×`} />
                    <Slider label="Size" value={size} min={20} max={100} step={1} onChange={setSize} format={(v) => `${v}%`} />
                    <Slider label="Duration" value={duration} min={1} max={30} step={0.5} onChange={setDuration} format={(v) => `${v}s`} />
                    <Slider label="Seed" value={seed} min={0} max={999} step={1} onChange={setSeed} />
                  </div>
                </>
              )}

              {labMode === 'svg' && (
                <>
                  <div className="ml-control-grid">
                    <label className="ml-colour">
                      <span>Tint</span>
                      <input type="color" value={tint} onChange={(e) => setTint(e.target.value)} />
                    </label>
                    <label className="ml-colour">
                      <span>Accent</span>
                      <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} />
                    </label>
                    <label className="ml-field">
                      <span>Animation</span>
                      <select value={svgAnim} onChange={(e) => setSvgAnim(e.target.value as SvgAnimation)}>
                        {SVG_ANIMATIONS.map((a) => (
                          <option key={a.id} value={a.id}>{a.name}</option>
                        ))}
                      </select>
                    </label>
                    <label className="ml-field">
                      <span>Duration</span>
                      <input type="number" min={1} max={30} step={0.5} value={duration} onChange={(e) => setDuration(Number.parseFloat(e.target.value) || 5)} />
                    </label>
                  </div>
                  <div className="ml-control-grid sliders">
                    <Slider label="Size" value={svgSize} min={10} max={100} step={1} onChange={setSvgSize} format={(v) => `${v}%`} />
                    <Slider label="Speed" value={speed} min={0.2} max={3} step={0.05} onChange={setSpeed} format={(v) => `${v.toFixed(2)}×`} />
                  </div>
                  {useCustomSvg && (
                    <label className="ml-field svg-code">
                      <span>SVG markup (sanitised: no scripts or remote links)</span>
                      <textarea rows={7} value={customSvg} onChange={(e) => setCustomSvg(e.target.value)} spellCheck={false} />
                    </label>
                  )}
                </>
              )}

              {labMode === 'image' && (
                <>
                  <div className="ml-control-grid">
                    <label className="ml-field">
                      <span>Title</span>
                      <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={48} />
                    </label>
                    <label className="ml-field">
                      <span>Subtitle</span>
                      <input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} maxLength={90} />
                    </label>
                    <label className="ml-colour">
                      <span>Colour A</span>
                      <input type="color" value={posterColors[0]} onChange={(e) => setPosterColors([e.target.value, posterColors[1]])} />
                    </label>
                    <label className="ml-colour">
                      <span>Colour B</span>
                      <input type="color" value={posterColors[1]} onChange={(e) => setPosterColors([posterColors[0], e.target.value])} />
                    </label>
                  </div>
                  <div className="ml-control-grid sliders">
                    <Slider label="Seed" value={seed} min={0} max={999} step={1} onChange={setSeed} />
                    <Slider label="Duration" value={duration} min={1} max={20} step={0.5} onChange={setDuration} format={(v) => `${v}s`} />
                  </div>
                </>
              )}

              {labMode === 'text' && (
                <>
                  <label className="ml-field">
                    <span>Title copy</span>
                    <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} maxLength={120} />
                  </label>
                  <div className="ml-control-grid">
                    <label className="ml-field">
                      <span>Typeface</span>
                      <select value={font} onChange={(e) => setFont(e.target.value)}>
                        {FONTS.map((option) => (
                          <option key={option.id} value={option.id}>{option.name}</option>
                        ))}
                      </select>
                    </label>
                    <label className="ml-field">
                      <span>Animation</span>
                      <select value={textAnim} onChange={(e) => setTextAnim(e.target.value as TextProps['animation'])}>
                        {TEXT_ANIMATIONS.map((a) => (
                          <option key={a.id} value={a.id}>{a.name}</option>
                        ))}
                      </select>
                    </label>
                    <label className="ml-colour">
                      <span>Colour</span>
                      <input type="color" value={textColor} onChange={(e) => setTextColor(e.target.value)} />
                    </label>
                    <label className="ml-field">
                      <span>Duration</span>
                      <input type="number" min={1} max={30} step={0.5} value={duration} onChange={(e) => setDuration(Number.parseFloat(e.target.value) || 4)} />
                    </label>
                  </div>
                  <div className="ml-control-grid sliders">
                    <Slider label="Size" value={textSize} min={2} max={20} step={0.5} onChange={setTextSize} format={(v) => `${v}%`} />
                  </div>
                </>
              )}

              <div className="ml-actions">
                <div>
                  <b>{labMode === 'image' ? 'Generated still' : 'Motion clip'}</b>
                  <span>
                    {labMode === 'image'
                      ? 'Rendered here as a PNG and added to the media pool.'
                      : 'Rendered locally frame by frame and exported with the cut.'}
                  </span>
                </div>
                <div>
                  <Button variant="outline" size="sm" icon="download" onClick={() => void download()}>
                    {labMode === 'svg' ? 'SVG' : 'PNG'}
                  </Button>
                  {labMode !== 'image' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      icon="film"
                      disabled={videoBusy}
                      onClick={() => void downloadVideo()}
                    >
                      {videoBusy ? 'Rendering…' : 'Video'}
                    </Button>
                  )}
                  <Button variant="primary" size="sm" icon="plus" onClick={() => void addCurrent()}>
                    Add to timeline
                  </Button>
                </div>
              </div>
            </div>
          </main>

          <aside className="ml-ai" aria-label="AI motion generator">
            <div className="ml-ai-head">
              <span className="ml-ai-mark"><Icon name="sparkle" size={15} /></span>
              <div>
                <b>Generate with words</b>
                <em>Runs through your Director model</em>
              </div>
            </div>
            <p className="ml-ai-copy">
              Describe a graphic, SVG mark, still or title. The model returns a design spec and ReEdit renders it
              here — there is no external image or video service.
            </p>
            <div className="ml-ai-provider">
              <span className={`pulse-dot ${aiReady ? '' : 'off'}`} />
              {aiReady ? `${provider.name} · ${settings.model}` : 'No model configured yet'}
            </div>
            <label className="ml-field">
              <span>What should it make?</span>
              <textarea
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="A slow mint aurora behind the opening, with a soft vignette…"
              />
            </label>
            <div className="ml-ai-examples">
              {AI_EXAMPLES.map((example) => (
                <button key={example} onClick={() => setPrompt(example)}>{example}</button>
              ))}
            </div>
            <Button
              variant="primary"
              block
              icon={aiBusy ? 'rotate' : 'sparkle'}
              disabled={aiBusy || !prompt.trim() || !aiReady}
              onClick={() => void runAi()}
            >
              {aiBusy ? 'Designing…' : 'Generate a design'}
            </Button>
            {!aiReady && (
              <button className="ml-ai-link" onClick={onOpenSettings}>
                Connect a model in Settings <Icon name="arrowUpRight" size={11} />
              </button>
            )}
            {aiError && <p className="ml-ai-error">{aiError}</p>}
            {aiIdea && (
              <div className="ml-ai-result">
                {aiReply && <p>{aiReply}</p>}
                {aiIdea && (
                  <canvas
                    className="ml-ai-preview"
                    width={480}
                    height={270}
                    ref={aiCanvasRef}
                  />
                )}
                <div className="ml-ai-result-actions">
                  <span>{aiIdea.kind} · {aiIdea.duration}s</span>
                  <Button variant="primary" size="sm" icon="plus" onClick={() => void addIdea(aiIdea)}>
                    Add to timeline
                  </Button>
                </div>
              </div>
            )}
            <p className="ml-ai-foot">
              <Icon name="shield" size={11} /> No key leaves this tab except to your provider. Renders stay local.
            </p>
          </aside>
        </div>

        <footer className="ml-foot">
          <span><Icon name="cpu" size={11} /> {GRAPHIC_PRESETS.length} graphics · {SVG_TEMPLATES.length} SVG marks · {FONTS.length} fonts · {TEXT_ANIMATIONS.length} title motions</span>
          <span>Nothing here is a stock asset. Every frame is generated by this tab.</span>
        </footer>
      </div>
    </div>,
    document.body,
  )
}
