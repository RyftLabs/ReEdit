/* The type library shared by titles, the Inspector and the Director.
 *
 * Every bundled family is self-hosted through @fontsource so the editor never
 * calls a font CDN. The three original ids (sans, serif, mono) stay first so
 * projects saved before this library existed keep rendering exactly as before.
 */

export type FontCategory = 'Sans' | 'Serif' | 'Display' | 'Mono' | 'Script' | 'System'

export type EditorFont = {
  id: string
  name: string
  stack: string
  category: FontCategory
  weights: number[]
  /** Bundled with the app, so it renders identically everywhere. */
  bundled: boolean
  hint: string
}

const SANS_WEIGHTS = [300, 400, 500, 600, 700, 800]
const DISPLAY_WEIGHTS = [400, 500, 600, 700, 800]

export const FONTS: EditorFont[] = [
  {
    id: 'sans',
    name: 'Inter',
    stack: "'Inter Variable', Inter, -apple-system, 'Segoe UI', sans-serif",
    category: 'Sans',
    weights: SANS_WEIGHTS,
    bundled: true,
    hint: 'The ReEdit interface face',
  },
  {
    id: 'serif',
    name: 'Instrument Serif',
    stack: "'Instrument Serif', Georgia, 'Times New Roman', serif",
    category: 'Serif',
    weights: [400],
    bundled: true,
    hint: 'Elegant editorial display',
  },
  {
    id: 'mono',
    name: 'JetBrains Mono',
    stack: "'JetBrains Mono Variable', ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    category: 'Mono',
    weights: [300, 400, 500, 600, 700, 800],
    bundled: true,
    hint: 'Code, counters, captions',
  },
  {
    id: 'space-grotesk',
    name: 'Space Grotesk',
    stack: "'Space Grotesk Variable', 'Inter Variable', sans-serif",
    category: 'Sans',
    weights: SANS_WEIGHTS,
    bundled: true,
    hint: 'Technical, slightly quirky',
  },
  {
    id: 'playfair',
    name: 'Playfair Display',
    stack: "'Playfair Display Variable', Georgia, serif",
    category: 'Serif',
    weights: [400, 500, 600, 700, 800],
    bundled: true,
    hint: 'High-contrast magazine serif',
  },
  {
    id: 'bricolage',
    name: 'Bricolage Grotesque',
    stack: "'Bricolage Grotesque Variable', 'Space Grotesk Variable', sans-serif",
    category: 'Display',
    weights: DISPLAY_WEIGHTS,
    bundled: true,
    hint: 'Chunky modern editorial',
  },
  {
    id: 'syne',
    name: 'Syne',
    stack: "'Syne Variable', 'Inter Variable', sans-serif",
    category: 'Display',
    weights: DISPLAY_WEIGHTS,
    bundled: true,
    hint: 'Art-gallery display sans',
  },
  {
    id: 'unbounded',
    name: 'Unbounded',
    stack: "'Unbounded Variable', 'Inter Variable', sans-serif",
    category: 'Display',
    weights: [300, 400, 500, 600, 700, 800],
    bundled: true,
    hint: 'Wide futuristic headlines',
  },
  {
    id: 'cormorant',
    name: 'Cormorant Garamond',
    stack: "'Cormorant Garamond Variable', Garamond, Georgia, serif",
    category: 'Serif',
    weights: [300, 400, 500, 600, 700],
    bundled: true,
    hint: 'Fine, airy luxury serif',
  },
  {
    id: 'archivo',
    name: 'Archivo',
    stack: "'Archivo Variable', 'Inter Variable', sans-serif",
    category: 'Sans',
    weights: SANS_WEIGHTS,
    bundled: true,
    hint: 'Neutral workhorse with weight',
  },
  {
    id: 'fraunces',
    name: 'Fraunces',
    stack: "'Fraunces Variable', Georgia, serif",
    category: 'Display',
    weights: [300, 400, 500, 600, 700, 800],
    bundled: true,
    hint: 'Soft, characterful serif',
  },
  {
    id: 'dm-sans',
    name: 'DM Sans',
    stack: "'DM Sans Variable', 'Inter Variable', sans-serif",
    category: 'Sans',
    weights: SANS_WEIGHTS,
    bundled: true,
    hint: 'Friendly geometric sans',
  },
  {
    id: 'oswald',
    name: 'Oswald',
    stack: "'Oswald Variable', 'Arial Narrow', sans-serif",
    category: 'Display',
    weights: [300, 400, 500, 600, 700],
    bundled: true,
    hint: 'Condensed poster type',
  },
  {
    id: 'manrope',
    name: 'Manrope',
    stack: "'Manrope Variable', 'Inter Variable', sans-serif",
    category: 'Sans',
    weights: SANS_WEIGHTS,
    bundled: true,
    hint: 'Modern rounded sans',
  },
  {
    id: 'lora',
    name: 'Lora',
    stack: "'Lora Variable', Georgia, serif",
    category: 'Serif',
    weights: [400, 500, 600, 700],
    bundled: true,
    hint: 'Warm readable serif',
  },
  {
    id: 'caveat',
    name: 'Caveat',
    stack: "'Caveat Variable', 'Comic Sans MS', cursive",
    category: 'Script',
    weights: [400, 500, 600, 700],
    bundled: true,
    hint: 'Handwritten notes',
  },
  {
    id: 'bebas',
    name: 'Bebas Neue',
    stack: "'Bebas Neue', 'Arial Narrow', Impact, sans-serif",
    category: 'Display',
    weights: [400],
    bundled: true,
    hint: 'Tall condensed caps',
  },
  {
    id: 'anton',
    name: 'Anton',
    stack: "'Anton', 'Arial Black', Impact, sans-serif",
    category: 'Display',
    weights: [400],
    bundled: true,
    hint: 'Heavy poster impact',
  },
  {
    id: 'impact',
    name: 'Impact',
    stack: "Impact, 'Anton', 'Arial Black', sans-serif",
    category: 'System',
    weights: [400],
    bundled: false,
    hint: 'Meme-grade system display',
  },
  {
    id: 'georgia',
    name: 'Georgia',
    stack: "Georgia, 'Iowan Old Style', serif",
    category: 'System',
    weights: [400, 700],
    bundled: false,
    hint: 'Warm screen serif',
  },
  {
    id: 'times',
    name: 'Times New Roman',
    stack: "'Times New Roman', Times, serif",
    category: 'System',
    weights: [400, 700],
    bundled: false,
    hint: 'Classic news serif',
  },
  {
    id: 'palatino',
    name: 'Palatino',
    stack: "'Palatino Linotype', Palatino, 'Book Antiqua', serif",
    category: 'System',
    weights: [400, 700],
    bundled: false,
    hint: 'Humanist book serif',
  },
  {
    id: 'helvetica',
    name: 'Helvetica Neue',
    stack: "'Helvetica Neue', Helvetica, Arial, sans-serif",
    category: 'System',
    weights: [300, 400, 500, 700, 800],
    bundled: false,
    hint: 'Swiss neutral',
  },
  {
    id: 'futura',
    name: 'Futura',
    stack: "Futura, 'Century Gothic', 'Avenir Next', sans-serif",
    category: 'System',
    weights: [400, 500, 700],
    bundled: false,
    hint: 'Geometric classic',
  },
  {
    id: 'arial-black',
    name: 'Arial Black',
    stack: "'Arial Black', 'Arial Bold', Gadget, sans-serif",
    category: 'System',
    weights: [400],
    bundled: false,
    hint: 'Blunt system heavy',
  },
  {
    id: 'trebuchet',
    name: 'Trebuchet MS',
    stack: "'Trebuchet MS', 'Lucida Grande', sans-serif",
    category: 'System',
    weights: [400, 700],
    bundled: false,
    hint: 'Friendly 90s sans',
  },
  {
    id: 'courier',
    name: 'Courier New',
    stack: "'Courier New', Courier, monospace",
    category: 'System',
    weights: [400, 700],
    bundled: false,
    hint: 'Typewriter report',
  },
  {
    id: 'verdana',
    name: 'Verdana',
    stack: 'Verdana, Geneva, sans-serif',
    category: 'System',
    weights: [400, 700],
    bundled: false,
    hint: 'Wide, legible screen sans',
  },
]

export const FONT_CATEGORIES: FontCategory[] = ['Sans', 'Serif', 'Display', 'Mono', 'Script', 'System']

export const fontById = (id: string): EditorFont =>
  FONTS.find((f) => f.id === id) ?? FONTS.find((f) => f.id === 'sans') ?? FONTS[0]

export const fontStack = (id: string): string => fontById(id).stack

const ALIASES: Record<string, string> = {
  inter: 'sans',
  instrument: 'serif',
  'instrument-serif': 'serif',
  instrument_serif: 'serif',
  jetbrains: 'mono',
  'jetbrains-mono': 'mono',
  code: 'mono',
  monospace: 'mono',
  'space grotesk': 'space-grotesk',
  'space-grotesk': 'space-grotesk',
  'playfair display': 'playfair',
  'playfair-display': 'playfair',
  'bricolage grotesque': 'bricolage',
  'bricolage-grotesque': 'bricolage',
  'cormorant garamond': 'cormorant',
  'cormorant-garamond': 'cormorant',
  'dm sans': 'dm-sans',
  'dm-sans': 'dm-sans',
  'bebas neue': 'bebas',
  'bebas-neue': 'bebas',
  'arial black': 'arial-black',
  'times new roman': 'times',
  'palatino linotype': 'palatino',
  'helvetica neue': 'helvetica',
  'trebuchet ms': 'trebuchet',
  'courier new': 'courier',
  typewriter: 'courier',
  sansserif: 'sans',
  'sans-serif': 'sans',
  sans_serif: 'sans',
  display: 'unbounded',
  handwritten: 'caveat',
  handwriting: 'caveat',
}

/** Accept a font id, a family name or one of the old three ids. */
export function resolveFontId(raw: string, fallback = 'sans'): string {
  const value = raw.trim().toLowerCase()
  if (!value) return fallback
  const direct = FONTS.find((f) => f.id.toLowerCase() === value)
  if (direct) return direct.id
  const byName = FONTS.find((f) => f.name.toLowerCase() === value)
  if (byName) return byName.id
  if (ALIASES[value]) return ALIASES[value]
  const partial = FONTS.find((f) => f.name.toLowerCase().includes(value) || value.includes(f.name.toLowerCase()))
  return partial?.id ?? fallback
}

export function weightsFor(id: string): number[] {
  return fontById(id).weights
}

/** Font CSS is imported once in main.tsx; this keeps the list in one place. */
export type FontLoadSpec = {
  id: string
  weight?: number
  italic?: boolean
  sample?: string
}

const loadedFontSpecs = new Set<string>()

/**
 * Wait for the exact faces canvas is about to draw with. Canvas silently falls
 * back to a system font while a webfont is still loading, so exports and
 * one-shot renders must await this instead of relying on incidental CSS loads.
 */
export async function ensureFonts(specs: FontLoadSpec[], fallbackSample = 'Aa'): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return
  const jobs = new Map<string, string>()
  for (const spec of specs) {
    const weight = spec.weight ?? 400
    const family = fontStack(spec.id)
    const key = `${spec.italic ? 'italic ' : ''}${weight} 32px ${family}`
    if (!loadedFontSpecs.has(key)) jobs.set(key, (spec.sample || fallbackSample).slice(0, 80))
  }
  await Promise.all(
    [...jobs].map(async ([spec, sample]) => {
      try {
        await document.fonts.load(spec, sample)
        loadedFontSpecs.add(spec)
      } catch {
        /* a missing optional face falls back like before */
      }
    }),
  )
  try {
    await document.fonts.ready
  } catch {
    /* ignore font readiness failures */
  }
}

type ProjectFontClip = {
  kind?: string
  text?: { fontFamily: string; fontWeight?: number; italic?: boolean; text?: string }
  poster?: { title?: string; subtitle?: string }
}

/** Await every typeface used by a project's text clips. */
export async function ensureProjectFonts(project: { clips: ProjectFontClip[] }): Promise<void> {
  const specs: FontLoadSpec[] = []
  for (const clip of project.clips) {
    if (clip.kind === 'poster') {
      specs.push(
        { id: 'bebas', weight: 400, sample: clip.poster?.title ?? 'AFTERGLOW' },
        { id: 'space-grotesk', weight: 500, sample: clip.poster?.subtitle ?? 'A ReEdit motion still' },
        { id: 'mono', weight: 500, sample: 'REEDIT · MOTION LAB' },
      )
      continue
    }
    if (clip.kind !== 'text' || !clip.text) continue
    specs.push({
      id: clip.text.fontFamily,
      weight: clip.text.fontWeight ?? 400,
      italic: clip.text.italic === true,
      sample: clip.text.text || 'Aa',
    })
  }
  await ensureFonts(specs)
}

export const BUNDLED_FONT_IMPORTS = [
  '@fontsource-variable/inter',
  '@fontsource/instrument-serif/400.css',
  '@fontsource/instrument-serif/400-italic.css',
  '@fontsource-variable/space-grotesk/wght.css',
  '@fontsource-variable/playfair-display/wght.css',
  '@fontsource-variable/jetbrains-mono/wght.css',
  '@fontsource-variable/bricolage-grotesque/wght.css',
  '@fontsource-variable/syne/wght.css',
  '@fontsource-variable/unbounded/wght.css',
  '@fontsource-variable/cormorant-garamond/wght.css',
  '@fontsource-variable/archivo/wght.css',
  '@fontsource-variable/fraunces/wght.css',
  '@fontsource-variable/dm-sans/wght.css',
  '@fontsource-variable/oswald/wght.css',
  '@fontsource-variable/manrope/wght.css',
  '@fontsource-variable/lora/wght.css',
  '@fontsource-variable/caveat/wght.css',
  '@fontsource/bebas-neue/latin-400.css',
  '@fontsource/anton/latin-400.css',
]
