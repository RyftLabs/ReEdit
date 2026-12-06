/* Procedural motion graphics, drawn frame by frame on a 2D canvas.
 *
 * These are the Director's "generated" animations, images and video clips: no
 * network, no model runtime, no assets. A small declarative spec becomes a
 * deterministic, seekable animation that previews live and exports like any
 * other clip. Every preset is a pure function of time, so scrubbing is exact.
 */

export type GraphicPreset =
  | 'aurora'
  | 'light-leak'
  | 'bokeh'
  | 'particles'
  | 'starfield'
  | 'grid'
  | 'rings'
  | 'bars'
  | 'waveform'
  | 'sunburst'
  | 'orbit'
  | 'confetti'
  | 'mesh'
  | 'rain'
  | 'countdown'
  | 'spotlight'
  | 'vortex'
  | 'sparks'
  | 'ticker'
  | 'grain'
  | 'blob'
  | 'speedlines'
  | 'halftone'
  | 'glitch-bars'
  | 'hud'
  | 'neon-frame'

export type GraphicBlend = 'normal' | 'screen' | 'multiply' | 'overlay' | 'soft-light' | 'lighten'

export type GraphicProps = {
  preset: GraphicPreset
  colors: [string, string]
  background: string
  density: number
  speed: number
  seed: number
  x: number
  y: number
  width: number
  height: number
  rotation: number
  opacity: number
  blend: GraphicBlend
}

export const DEFAULT_GRAPHIC: GraphicProps = {
  preset: 'aurora',
  colors: ['#7cf5c8', '#7b5cff'],
  background: 'transparent',
  density: 6,
  speed: 1,
  seed: 7,
  x: 0.5,
  y: 0.5,
  width: 100,
  height: 100,
  rotation: 0,
  opacity: 100,
  blend: 'screen',
}

export type GraphicPresetInfo = {
  id: GraphicPreset
  name: string
  group: 'Atmosphere' | 'Particles' | 'Graphics' | 'Effect'
  hint: string
  colors: [string, string]
  background: string
  blend: GraphicBlend
  density: number
  duration: number
  overlay: boolean
}

export const GRAPHIC_PRESETS: GraphicPresetInfo[] = [
  {
    id: 'aurora',
    name: 'Aurora',
    group: 'Atmosphere',
    hint: 'Slow colour curtains',
    colors: ['#57f2c2', '#ff5fa2'],
    background: '#05060c',
    blend: 'screen',
    density: 6,
    duration: 8,
    overlay: false,
  },
  {
    id: 'light-leak',
    name: 'Light leak',
    group: 'Effect',
    hint: 'Warm anamorphic flare',
    colors: ['#ff8a3c', '#ff3d6e'],
    background: 'transparent',
    blend: 'screen',
    density: 5,
    duration: 4,
    overlay: true,
  },
  {
    id: 'bokeh',
    name: 'Bokeh',
    group: 'Atmosphere',
    hint: 'Soft floating highlights',
    colors: ['#ffd7a1', '#7fb4ff'],
    background: 'transparent',
    blend: 'screen',
    density: 5,
    duration: 7,
    overlay: true,
  },
  {
    id: 'particles',
    name: 'Embers',
    group: 'Particles',
    hint: 'Rising embers',
    colors: ['#ffb347', '#ff4d2e'],
    background: 'transparent',
    blend: 'screen',
    density: 7,
    duration: 7,
    overlay: true,
  },
  {
    id: 'starfield',
    name: 'Starfield',
    group: 'Particles',
    hint: 'Warp-speed stars',
    colors: ['#eaf6ff', '#8aa4ff'],
    background: '#03040a',
    blend: 'normal',
    density: 7,
    duration: 8,
    overlay: false,
  },
  {
    id: 'grid',
    name: 'Retro grid',
    group: 'Graphics',
    hint: 'Scrolling perspective grid',
    colors: ['#4df0ff', '#ff3ea5'],
    background: '#05030d',
    blend: 'normal',
    density: 6,
    duration: 6,
    overlay: false,
  },
  {
    id: 'rings',
    name: 'Sonar rings',
    group: 'Graphics',
    hint: 'Pulsing concentric rings',
    colors: ['#c8ff4d', '#1de9b6'],
    background: 'transparent',
    blend: 'screen',
    density: 5,
    duration: 6,
    overlay: true,
  },
  {
    id: 'bars',
    name: 'Audio bars',
    group: 'Graphics',
    hint: 'Equalizer wall',
    colors: ['#c8ff4d', '#35d6ff'],
    background: 'transparent',
    blend: 'screen',
    density: 7,
    duration: 8,
    overlay: true,
  },
  {
    id: 'waveform',
    name: 'Waveform',
    group: 'Graphics',
    hint: 'Layered sine waves',
    colors: ['#7cf5c8', '#5865ff'],
    background: 'transparent',
    blend: 'screen',
    density: 6,
    duration: 8,
    overlay: true,
  },
  {
    id: 'sunburst',
    name: 'Sunburst',
    group: 'Graphics',
    hint: 'Rotating rays',
    colors: ['#ffd166', '#ff6b35'],
    background: 'transparent',
    blend: 'screen',
    density: 6,
    duration: 6,
    overlay: true,
  },
  {
    id: 'orbit',
    name: 'Orbits',
    group: 'Graphics',
    hint: 'Planets on elliptical paths',
    colors: ['#9be7ff', '#ff9de2'],
    background: 'transparent',
    blend: 'screen',
    density: 5,
    duration: 9,
    overlay: true,
  },
  {
    id: 'confetti',
    name: 'Confetti',
    group: 'Particles',
    hint: 'Falling colour chips',
    colors: ['#ff5d8f', '#ffd166'],
    background: 'transparent',
    blend: 'normal',
    density: 8,
    duration: 5,
    overlay: true,
  },
  {
    id: 'mesh',
    name: 'Gradient mesh',
    group: 'Atmosphere',
    hint: 'Drifting colour field',
    colors: ['#5b8cff', '#ff5fa2'],
    background: '#080813',
    blend: 'normal',
    density: 6,
    duration: 10,
    overlay: false,
  },
  {
    id: 'rain',
    name: 'Code rain',
    group: 'Particles',
    hint: 'Falling glyph columns',
    colors: ['#7dffb0', '#0f6b45'],
    background: '#030806',
    blend: 'normal',
    density: 7,
    duration: 8,
    overlay: false,
  },
  {
    id: 'countdown',
    name: 'Countdown',
    group: 'Graphics',
    hint: 'Big numbers count down',
    colors: ['#ffffff', '#c8ff4d'],
    background: '#07070b',
    blend: 'normal',
    density: 4,
    duration: 3,
    overlay: false,
  },
  {
    id: 'spotlight',
    name: 'Spotlight',
    group: 'Effect',
    hint: 'Traveling stage light',
    colors: ['#fff3c4', '#000000'],
    background: 'transparent',
    blend: 'screen',
    density: 5,
    duration: 7,
    overlay: true,
  },
  {
    id: 'vortex',
    name: 'Vortex',
    group: 'Particles',
    hint: 'Spiral particle tunnel',
    colors: ['#8be9ff', '#6d4bff'],
    background: '#04040c',
    blend: 'normal',
    density: 7,
    duration: 8,
    overlay: false,
  },
  {
    id: 'sparks',
    name: 'Sparks',
    group: 'Particles',
    hint: 'Radial spark burst',
    colors: ['#ffe9a3', '#ff7a18'],
    background: 'transparent',
    blend: 'screen',
    density: 7,
    duration: 4,
    overlay: true,
  },
  {
    id: 'ticker',
    name: 'Ticker tape',
    group: 'Graphics',
    hint: 'Scrolling type band',
    colors: ['#fdfaf2', '#c8ff4d'],
    background: 'transparent',
    blend: 'normal',
    density: 5,
    duration: 8,
    overlay: true,
  },
  {
    id: 'grain',
    name: 'Film grain',
    group: 'Effect',
    hint: 'Animated 35mm grain',
    colors: ['#ffffff', '#000000'],
    background: 'transparent',
    blend: 'overlay',
    density: 4,
    duration: 6,
    overlay: true,
  },
  {
    id: 'blob',
    name: 'Morph blob',
    group: 'Graphics',
    hint: 'Liquid organic shape',
    colors: ['#7b5cff', '#ff5fa2'],
    background: 'transparent',
    blend: 'screen',
    density: 5,
    duration: 8,
    overlay: true,
  },
  {
    id: 'speedlines',
    name: 'Speed lines',
    group: 'Effect',
    hint: 'Manga motion streaks',
    colors: ['#ffffff', '#c8ff4d'],
    background: 'transparent',
    blend: 'screen',
    density: 8,
    duration: 4,
    overlay: true,
  },
  {
    id: 'halftone',
    name: 'Halftone',
    group: 'Effect',
    hint: 'Printed dot texture',
    colors: ['#0b0b10', '#c8ff4d'],
    background: 'transparent',
    blend: 'multiply',
    density: 7,
    duration: 6,
    overlay: true,
  },
  {
    id: 'glitch-bars',
    name: 'Datamosh bars',
    group: 'Effect',
    hint: 'Digital bar displacement',
    colors: ['#ff2d95', '#2df2ff'],
    background: 'transparent',
    blend: 'screen',
    density: 7,
    duration: 5,
    overlay: true,
  },
  {
    id: 'hud',
    name: 'HUD reticle',
    group: 'Graphics',
    hint: 'Targeting interface',
    colors: ['#8ef7ff', '#c8ff4d'],
    background: 'transparent',
    blend: 'screen',
    density: 6,
    duration: 7,
    overlay: true,
  },
  {
    id: 'neon-frame',
    name: 'Neon frame',
    group: 'Graphics',
    hint: 'Glowing animated border',
    colors: ['#ff3ea5', '#4df0ff'],
    background: 'transparent',
    blend: 'screen',
    density: 5,
    duration: 6,
    overlay: true,
  },
]

export const graphicById = (id: string): GraphicPresetInfo =>
  GRAPHIC_PRESETS.find((g) => g.id === id) ?? GRAPHIC_PRESETS[0]

export const GRAPHIC_IDS = new Set<string>(GRAPHIC_PRESETS.map((g) => g.id))

/* ------------------------------------------------------------------ helpers */

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const raw = hex.replace('#', '').trim()
  if (/^[0-9a-f]{3}$/i.test(raw)) {
    return [parseInt(raw[0] + raw[0], 16), parseInt(raw[1] + raw[1], 16), parseInt(raw[2] + raw[2], 16)]
  }
  if (/^[0-9a-f]{6}$/i.test(raw)) {
    return [parseInt(raw.slice(0, 2), 16), parseInt(raw.slice(2, 4), 16), parseInt(raw.slice(4, 6), 16)]
  }
  const named: Record<string, string> = {
    white: '#ffffff',
    black: '#000000',
    red: '#ff3b30',
    lime: '#c8ff4d',
    cyan: '#35d6ff',
  }
  if (named[raw.toLowerCase()]) return hexToRgb(named[raw.toLowerCase()])
  return [255, 255, 255]
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.max(0, Math.min(r, Math.min(w, h) / 2))
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

/* ------------------------------------------------------------------ drawing */

function paint(
  ctx: CanvasRenderingContext2D,
  preset: GraphicPreset,
  colors: [string, string],
  t: number,
  duration: number,
  w: number,
  h: number,
  density: number,
  seed: number,
) {
  const a = colors[0]
  const b = colors[1]
  const d = Math.max(1, Math.min(10, density))
  const minSide = Math.min(w, h)
  const rand = mulberry32(seed * 7919 + 17)

  switch (preset) {
    case 'aurora': {
      ctx.globalCompositeOperation = 'screen'
      for (let i = 0; i < 4; i++) {
        const px = w * (0.5 + Math.sin(t * (0.18 + i * 0.04) + i * 1.7) * 0.34)
        const py = h * (0.55 + Math.cos(t * (0.14 + i * 0.03) + i * 2.1) * 0.24)
        const radius = minSide * (0.4 + i * 0.07)
        const g = ctx.createRadialGradient(px, py, 0, px, py, radius)
        g.addColorStop(0, rgba(i % 2 ? b : a, 0.38))
        g.addColorStop(0.42, rgba(i % 2 ? a : b, 0.16))
        g.addColorStop(1, rgba(b, 0))
        ctx.fillStyle = g
        ctx.fillRect(0, 0, w, h)
      }
      ctx.globalCompositeOperation = 'source-over'
      break
    }
    case 'light-leak': {
      ctx.globalCompositeOperation = 'screen'
      for (let i = 0; i < 2; i++) {
        const y = h * (0.15 + i * 0.6 + Math.sin(t * 0.3 + i) * 0.12)
        const g = ctx.createLinearGradient(0, y - h * 0.2, w, y + h * 0.2)
        g.addColorStop(0, rgba(a, 0))
        g.addColorStop(0.42, rgba(a, 0.28))
        g.addColorStop(0.5, rgba(b, 0.42))
        g.addColorStop(0.62, rgba(a, 0.2))
        g.addColorStop(1, rgba(a, 0))
        ctx.fillStyle = g
        ctx.fillRect(0, 0, w, h)
      }
      const flare = ctx.createRadialGradient(w * 0.78, h * 0.2, 0, w * 0.78, h * 0.2, minSide * 0.5)
      flare.addColorStop(0, rgba('#ffffff', 0.22))
      flare.addColorStop(0.4, rgba(a, 0.18))
      flare.addColorStop(1, rgba(a, 0))
      ctx.fillStyle = flare
      ctx.fillRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'source-over'
      break
    }
    case 'bokeh': {
      ctx.globalCompositeOperation = 'screen'
      const count = 14 + d * 4
      for (let i = 0; i < count; i++) {
        const baseX = rand()
        const baseY = rand()
        const size = minSide * (0.02 + rand() * 0.07)
        const x = w * (baseX + Math.sin(t * (0.1 + rand() * 0.2) + i) * 0.03)
        const y = h * ((baseY - t * 0.012 * (0.4 + rand())) % 1.2 + 1.2) % 1.2 * h
        const g = ctx.createRadialGradient(x, y, 0, x, y, size)
        g.addColorStop(0, rgba(i % 3 ? a : b, 0.3))
        g.addColorStop(0.7, rgba(i % 3 ? a : b, 0.1))
        g.addColorStop(1, rgba(b, 0))
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(x, y, size, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalCompositeOperation = 'source-over'
      break
    }
    case 'particles':
    case 'sparks': {
      ctx.globalCompositeOperation = 'screen'
      const count = 24 + d * 14
      for (let i = 0; i < count; i++) {
        const life = (t * (0.06 + rand() * 0.1) + rand()) % 1
        const px = w * rand()
        const drift = Math.sin(t * 0.8 + i) * w * 0.03
        let x = px + drift
        let y = h * (1 - life)
        let r = Math.max(0.8, minSide * 0.002 * (1 + rand() * 2))
        let alpha = Math.sin(Math.PI * life) * 0.85
        if (preset === 'sparks') {
          const angle = rand() * Math.PI * 2
          const radius = life * Math.max(w, h) * 0.55
          x = w / 2 + Math.cos(angle) * radius
          y = h / 2 + Math.sin(angle) * radius * 0.7
          r = Math.max(0.6, minSide * 0.003 * (1 - life) * 2)
          alpha = (1 - life) * 0.9
        }
        ctx.fillStyle = rgba(i % 4 ? a : '#ffffff', alpha)
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalCompositeOperation = 'source-over'
      break
    }
    case 'starfield': {
      ctx.fillStyle = '#03040a'
      ctx.fillRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'screen'
      const count = 60 + d * 26
      for (let i = 0; i < count; i++) {
        const angle = rand() * Math.PI * 2
        const depth = (rand() + t * 0.18 * (0.5 + rand())) % 1
        const radius = depth * Math.hypot(w, h) * 0.55
        const x = w / 2 + Math.cos(angle) * radius
        const y = h / 2 + Math.sin(angle) * radius * 0.75
        const size = 0.6 + depth * 2.4
        ctx.strokeStyle = rgba(i % 5 ? '#ffffff' : b, 0.35 + depth * 0.5)
        ctx.lineWidth = size
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x - Math.cos(angle) * depth * 12, y - Math.sin(angle) * depth * 9)
        ctx.stroke()
        if (depth > 0.82) {
          ctx.fillStyle = rgba(a, 0.8)
          ctx.fillRect(x - 0.8, y - 0.8, 1.8, 1.8)
        }
      }
      ctx.globalCompositeOperation = 'source-over'
      break
    }
    case 'grid': {
      const horizon = h * 0.52
      const sky = ctx.createLinearGradient(0, 0, 0, horizon)
      sky.addColorStop(0, rgba(b, 0.22))
      sky.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = sky
      ctx.fillRect(0, 0, w, horizon)
      const glow = ctx.createRadialGradient(w / 2, horizon, 0, w / 2, horizon, minSide * 0.5)
      glow.addColorStop(0, rgba(a, 0.32))
      glow.addColorStop(1, rgba(a, 0))
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = rgba(a, 0.55)
      ctx.lineWidth = Math.max(1, minSide * 0.0015)
      for (let i = -10; i <= 10; i++) {
        ctx.beginPath()
        ctx.moveTo(w / 2 + i * (w / 18), horizon)
        ctx.lineTo(w / 2 + i * (w / 3.4), h)
        ctx.stroke()
      }
      const scroll = (t * 0.18) % 1
      for (let i = 0; i < 14; i++) {
        const z = ((i / 14 + scroll) % 1) ** 2.3
        const y = horizon + z * (h - horizon)
        ctx.strokeStyle = rgba(b, 0.16 + z * 0.5)
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(w, y)
        ctx.stroke()
      }
      break
    }
    case 'rings':
    case 'hud': {
      const cx = w / 2
      const cy = h / 2
      ctx.globalCompositeOperation = 'screen'
      ctx.lineWidth = Math.max(1, minSide * 0.003)
      const rings = preset === 'hud' ? 4 : 5
      for (let i = 0; i < rings; i++) {
        const phase = (t * 0.22 + i / rings) % 1
        const radius = phase * minSide * 0.46
        ctx.strokeStyle = rgba(i % 2 ? b : a, (1 - phase) * 0.8)
        ctx.beginPath()
        ctx.arc(cx, cy, radius, 0, Math.PI * 2)
        ctx.stroke()
      }
      if (preset === 'hud') {
        const r = minSide * 0.24
        ctx.strokeStyle = rgba(a, 0.85)
        for (let i = 0; i < 4; i++) {
          const angle = (Math.PI / 2) * i + t * 0.3
          ctx.beginPath()
          ctx.moveTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r)
          ctx.lineTo(cx + Math.cos(angle) * r * 1.18, cy + Math.sin(angle) * r * 1.18)
          ctx.stroke()
        }
        ctx.beginPath()
        ctx.arc(cx, cy, r, t * 0.5, t * 0.5 + Math.PI * 0.6)
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(cx - r * 1.3, cy)
        ctx.lineTo(cx + r * 1.3, cy)
        ctx.moveTo(cx, cy - r * 1.3)
        ctx.lineTo(cx, cy + r * 1.3)
        ctx.globalAlpha = 0.25
        ctx.stroke()
        ctx.globalAlpha = 1
      }
      ctx.globalCompositeOperation = 'source-over'
      break
    }
    case 'bars':
    case 'waveform': {
      const count = preset === 'bars' ? 18 + d * 4 : 3
      ctx.globalCompositeOperation = 'screen'
      for (let layer = 0; layer < count; layer++) {
        if (preset === 'bars') {
          const bw = w / count
          const value = Math.abs(Math.sin(t * 1.6 + layer * 0.55)) * 0.55 + 0.12
          const bh = value * h * 0.55
          const x = layer * bw + bw * 0.18
          const g = ctx.createLinearGradient(0, h, 0, h - bh)
          g.addColorStop(0, rgba(a, 0.85))
          g.addColorStop(1, rgba(b, 0.5))
          ctx.fillStyle = g
          roundRect(ctx, x, h / 2 - bh / 2, bw * 0.64, bh, bw * 0.3)
          ctx.fill()
        } else {
          ctx.strokeStyle = rgba(layer % 2 ? b : a, 0.7 - layer * 0.12)
          ctx.lineWidth = Math.max(1.2, minSide * 0.004)
          ctx.beginPath()
          for (let x = 0; x <= w; x += Math.max(2, w / 160)) {
            const y =
              h / 2 +
              Math.sin((x / w) * Math.PI * 2 * (2 + layer) + t * (1.4 + layer * 0.4)) * h * (0.16 + layer * 0.05)
            if (x === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
          ctx.stroke()
        }
      }
      ctx.globalCompositeOperation = 'source-over'
      break
    }
    case 'sunburst': {
      const cx = w / 2
      const cy = h / 2
      ctx.globalCompositeOperation = 'screen'
      ctx.translate(cx, cy)
      ctx.rotate(t * 0.12)
      const rays = 22
      for (let i = 0; i < rays; i++) {
        const a0 = (i / rays) * Math.PI * 2
        const a1 = a0 + (Math.PI * 2) / rays / 2
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.hypot(w, h) * 0.55)
        g.addColorStop(0, rgba(i % 2 ? a : b, 0.22))
        g.addColorStop(1, rgba(i % 2 ? a : b, 0))
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.arc(0, 0, Math.hypot(w, h) * 0.55, a0, a1)
        ctx.closePath()
        ctx.fill()
      }
      ctx.globalCompositeOperation = 'source-over'
      break
    }
    case 'orbit': {
      ctx.globalCompositeOperation = 'screen'
      const bodies = 6
      for (let i = 0; i < bodies; i++) {
        const rx = w * (0.16 + (i % 3) * 0.13)
        const ry = h * (0.1 + (i % 4) * 0.07)
        const speed = 0.3 + i * 0.11
        ctx.strokeStyle = rgba(i % 2 ? b : a, 0.18)
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.ellipse(w / 2, h / 2, rx, ry, 0, 0, Math.PI * 2)
        ctx.stroke()
        const angle = t * speed + i * 1.4
        const x = w / 2 + Math.cos(angle) * rx
        const y = h / 2 + Math.sin(angle) * ry
        const radius = Math.max(1.5, minSide * 0.008 * (1 + (i % 3) * 0.5))
        const g = ctx.createRadialGradient(x, y, 0, x, y, radius * 3)
        g.addColorStop(0, rgba(i % 2 ? a : b, 0.95))
        g.addColorStop(1, rgba(i % 2 ? a : b, 0))
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(x, y, radius * 3, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalCompositeOperation = 'source-over'
      break
    }
    case 'confetti': {
      const count = 20 + d * 12
      for (let i = 0; i < count; i++) {
        const fall = (t * (0.12 + rand() * 0.12) + rand()) % 1
        const x = w * ((rand() + Math.sin(t * 1.2 + i) * 0.02) % 1)
        const y = -h * 0.05 + fall * h * 1.1
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(t * (1 + rand() * 2) + i)
        ctx.fillStyle = rgba(i % 3 === 0 ? '#ffffff' : i % 2 ? a : b, 0.85)
        ctx.fillRect(-minSide * 0.004, -minSide * 0.012, minSide * 0.01, minSide * 0.024)
        ctx.restore()
      }
      break
    }
    case 'mesh': {
      for (let i = 0; i < 3; i++) {
        const x = w * (0.3 + Math.sin(t * 0.17 + i * 2.1) * 0.28)
        const y = h * (0.4 + Math.cos(t * 0.13 + i * 1.3) * 0.3)
        const g = ctx.createRadialGradient(x, y, 0, x, y, Math.max(w, h) * 0.55)
        g.addColorStop(0, rgba(i % 2 ? a : b, 0.45))
        g.addColorStop(1, rgba(i % 2 ? a : b, 0))
        ctx.fillStyle = g
        ctx.fillRect(0, 0, w, h)
      }
      break
    }
    case 'rain': {
      ctx.fillStyle = 'rgba(3,8,6,0.55)'
      ctx.fillRect(0, 0, w, h)
      const cols = Math.max(10, Math.round((w / 26) * (d / 6)))
      const glyphs = '01アイウエオカキクケコ日日中本字'
      ctx.font = `${Math.max(9, minSide * 0.022)}px ${'JetBrains Mono Variable, monospace'}`
      ctx.textAlign = 'center'
      for (let i = 0; i < cols; i++) {
        const x = (i + 0.5) * (w / cols)
        const speed = 0.12 + rand() * 0.3
        const offset = rand()
        const head = ((t * speed + offset) % 1) * h
        for (let tail = 0; tail < 9; tail++) {
          const y = head - tail * minSide * 0.028
          if (y < -20 || y > h + 20) continue
          ctx.fillStyle = rgba(tail === 0 ? '#ffffff' : a, (1 - tail / 9) * 0.55)
          ctx.fillText(glyphs[Math.floor(rand() * glyphs.length)], x, y)
        }
      }
      break
    }
    case 'countdown': {
      const remain = Math.max(0, duration - t)
      const current = Math.max(1, Math.ceil(remain))
      const phase = remain % 1
      ctx.save()
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const size = minSide * 0.42 * (1 + (1 - phase) * 0.25)
      ctx.font = `800 ${size}px ${'Bebas Neue, Anton, Impact, sans-serif'}`
      ctx.globalAlpha = 0.15 + phase * 0.85
      ctx.fillStyle = a
      ctx.fillText(String(current), w / 2, h / 2)
      ctx.lineWidth = Math.max(1, minSide * 0.004)
      ctx.strokeStyle = rgba(b, 0.55)
      ctx.beginPath()
      ctx.arc(w / 2, h / 2, minSide * 0.32, -Math.PI / 2, -Math.PI / 2 + phase * Math.PI * 2)
      ctx.stroke()
      ctx.restore()
      break
    }
    case 'spotlight': {
      ctx.globalCompositeOperation = 'screen'
      const x = w * (0.5 + Math.sin(t * 0.4) * 0.3)
      const y = h * (0.42 + Math.cos(t * 0.31) * 0.18)
      const g = ctx.createRadialGradient(x, y, 0, x, y, minSide * 0.52)
      g.addColorStop(0, rgba(a, 0.55))
      g.addColorStop(0.35, rgba(a, 0.18))
      g.addColorStop(1, rgba(a, 0))
      ctx.fillStyle = g
      ctx.fillRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'source-over'
      break
    }
    case 'vortex': {
      ctx.translate(w / 2, h / 2)
      const count = 30 + d * 16
      for (let i = 0; i < count; i++) {
        const base = rand()
        const depth = (base + t * 0.09) % 1
        const radius = depth * Math.min(w, h) * 0.62
        const angle = base * Math.PI * 12 + t * (0.5 + base) + depth * 6
        const x = Math.cos(angle) * radius
        const y = Math.sin(angle) * radius * 0.9
        ctx.fillStyle = rgba(i % 3 ? a : b, (1 - depth) * 0.75)
        const size = Math.max(0.7, (1 - depth) * minSide * 0.012)
        ctx.beginPath()
        ctx.arc(x, y, size, 0, Math.PI * 2)
        ctx.fill()
      }
      break
    }
    case 'ticker': {
      const bandH = h * 0.16
      const y = h / 2 - bandH / 2
      ctx.fillStyle = rgba('#07070b', 0.82)
      ctx.fillRect(0, y, w, bandH)
      ctx.fillStyle = rgba(b, 0.18)
      ctx.fillRect(0, y, w, Math.max(1, bandH * 0.02))
      ctx.fillRect(0, y + bandH, w, Math.max(1, bandH * 0.02))
      const text = 'REEDIT  ·  DIRECTOR  ·  LOCAL ONLY  ·  MOTION LAB  ·  '
      ctx.font = `700 ${Math.max(10, bandH * 0.42)}px ${'Space Grotesk Variable, sans-serif'}`
      ctx.textBaseline = 'middle'
      const unit = ctx.measureText(text).width
      const shift = (t * 90) % unit
      for (let i = -1; i <= Math.ceil(w / unit) + 1; i++) {
        ctx.fillStyle = i % 2 ? rgba(a, 0.85) : rgba('#fdfaf2', 0.9)
        ctx.fillText(text, i * unit - shift, y + bandH / 2)
      }
      break
    }
    case 'grain': {
      const cell = Math.max(2, Math.round(minSide / (110 + d * 10)))
      const cols = Math.ceil(w / cell)
      const rows = Math.ceil(h / cell)
      const frameSeed = Math.floor(t * 24)
      const r = mulberry32(seed * 31 + frameSeed * 977)
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const v = r()
          if (v < 0.55) continue
          ctx.fillStyle = v > 0.86 ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.5)'
          ctx.fillRect(x * cell, y * cell, cell, cell)
        }
      }
      break
    }
    case 'blob':
    case 'neon-frame': {
      if (preset === 'neon-frame') {
        const inset = minSide * 0.05
        const pulse = 0.55 + Math.sin(t * 2) * 0.25
        ctx.lineWidth = Math.max(2, minSide * 0.006)
        ctx.shadowColor = a
        ctx.shadowBlur = minSide * 0.03 * pulse
        ctx.strokeStyle = rgba(a, pulse)
        roundRect(ctx, inset, inset, w - inset * 2, h - inset * 2, minSide * 0.03)
        ctx.stroke()
        ctx.shadowBlur = minSide * 0.02
        ctx.strokeStyle = rgba(b, 0.55)
        roundRect(ctx, inset * 2.2, inset * 2.2, w - inset * 4.4, h - inset * 4.4, minSide * 0.04)
        ctx.stroke()
        ctx.shadowBlur = 0
        break
      }
      const cx = w / 2
      const cy = h / 2
      const radius = minSide * 0.32
      const points = 96
      const g = ctx.createRadialGradient(cx, cy, radius * 0.15, cx, cy, radius * 1.4)
      g.addColorStop(0, rgba(a, 0.8))
      g.addColorStop(0.55, rgba(b, 0.45))
      g.addColorStop(1, rgba(b, 0))
      ctx.fillStyle = g
      ctx.beginPath()
      for (let i = 0; i <= points; i++) {
        const angle = (i / points) * Math.PI * 2
        const wobble =
          1 +
          Math.sin(angle * 3 + t * 1.1) * 0.12 +
          Math.cos(angle * 5 - t * 0.8) * 0.08 +
          Math.sin(angle * 7 + t * 0.5) * 0.04
        const x = cx + Math.cos(angle) * radius * wobble * 1.25
        const y = cy + Math.sin(angle) * radius * wobble
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.closePath()
      ctx.fill()
      break
    }
    case 'speedlines': {
      const count = 20 + d * 14
      ctx.globalCompositeOperation = 'screen'
      for (let i = 0; i < count; i++) {
        const angle = rand() * Math.PI * 2
        const inner = minSide * (0.32 + rand() * 0.18)
        const length = minSide * (0.18 + rand() * 0.45)
        const phase = (t * (0.6 + rand()) + rand() * 4) % 4
        ctx.strokeStyle = rgba(i % 4 ? a : b, 0.12 + (phase / 4) * 0.38)
        ctx.lineWidth = Math.max(0.7, minSide * 0.0018 * (1 + rand() * 2))
        ctx.beginPath()
        ctx.moveTo(w / 2 + Math.cos(angle) * inner, h / 2 + Math.sin(angle) * inner)
        ctx.lineTo(w / 2 + Math.cos(angle) * (inner + length), h / 2 + Math.sin(angle) * (inner + length))
        ctx.stroke()
      }
      ctx.globalCompositeOperation = 'source-over'
      break
    }
    case 'halftone': {
      const step = Math.max(5, minSide / (22 + d * 4))
      for (let y = step / 2; y < h; y += step) {
        for (let x = step / 2; x < w; x += step) {
          const wave = (Math.sin(x * 0.02 + t * 1.4) + Math.cos(y * 0.015 - t) + 2) / 4
          const r = step * (0.12 + wave * 0.34)
          ctx.fillStyle = rgba(b, 0.35 + wave * 0.4)
          ctx.beginPath()
          ctx.arc(x, y, r, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      break
    }
    case 'glitch-bars': {
      const count = 5 + Math.round(d / 2)
      ctx.globalCompositeOperation = 'screen'
      for (let i = 0; i < count; i++) {
        const phase = Math.sin(t * 2.4 + i * 1.7)
        if (phase < 0.1) continue
        const y = h * rand() * 0.95
        const bh = h * (0.01 + rand() * 0.06)
        ctx.fillStyle = rgba(i % 2 ? a : b, 0.12 + phase * 0.28)
        ctx.fillRect(0, y, w, bh)
        ctx.fillStyle = rgba('#ffffff', 0.1)
        ctx.fillRect(0, y + bh * 0.4, w, Math.max(1, bh * 0.08))
      }
      ctx.globalCompositeOperation = 'source-over'
      break
    }
    default:
      break
  }
}

/** Draw one graphic clip. `time` is seconds from the clip start. */
export function drawGraphic(
  ctx: CanvasRenderingContext2D,
  props: GraphicProps,
  time: number,
  duration: number,
  frameW: number,
  frameH: number,
) {
  const w = Math.max(4, (props.width / 100) * frameW)
  const h = Math.max(4, (props.height / 100) * frameH)
  const t = Math.max(0, time) * Math.max(0.1, props.speed)
  ctx.save()
  ctx.globalAlpha *= Math.max(0, Math.min(1, props.opacity / 100))
  if (props.blend !== 'normal') ctx.globalCompositeOperation = props.blend
  ctx.translate(props.x * frameW, props.y * frameH)
  ctx.rotate((props.rotation * Math.PI) / 180)
  ctx.translate(-w / 2, -h / 2)
  ctx.beginPath()
  ctx.rect(0, 0, w, h)
  ctx.clip()
  if (props.background && props.background !== 'transparent') {
    ctx.fillStyle = props.background
    ctx.fillRect(0, 0, w, h)
  }
  paint(ctx, props.preset, props.colors, t, Math.max(0.1, duration), w, h, props.density, props.seed)
  ctx.restore()
}

/** A ready-to-use animation spec for the Director and the Motion Lab. */
export function graphicFromPreset(
  id: GraphicPreset,
  overrides: Partial<GraphicProps> = {},
): GraphicProps {
  const info = graphicById(id)
  return {
    ...DEFAULT_GRAPHIC,
    preset: id,
    colors: [...info.colors] as [string, string],
    background: info.background,
    blend: info.blend,
    density: info.density,
    ...overrides,
  }
}

export const GRAPHIC_GROUPS: GraphicPresetInfo['group'][] = [
  'Atmosphere',
  'Particles',
  'Graphics',
  'Effect',
]
