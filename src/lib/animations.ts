/* Titles and clips share one motion vocabulary.
 *
 * TEXT_ANIMATIONS are drawn inside the text painter (per line, per glyph or
 * with a reveal mask). CLIP_FX are applied to the finished frame of any clip —
 * media, title, shape, graphic or SVG — as an entrance, an exit or a loop.
 */

export type TextAnimation =
  | 'none'
  | 'fade'
  | 'slideUp'
  | 'slideDown'
  | 'slideLeft'
  | 'slideRight'
  | 'pop'
  | 'typewriter'
  | 'words'
  | 'blur'
  | 'trackIn'
  | 'riseBlur'
  | 'wipe'
  | 'shimmer'
  | 'glitch'
  | 'bounce'
  | 'rotateIn'
  | 'scaleIn'
  | 'flip'
  | 'neon'
  | 'wave'
  | 'split'
  | 'underline'
  | 'stamp'
  | 'zoomOut'
  | 'flicker'
  | 'maskUp'
  | 'maskDown'

export const TEXT_ANIMATIONS: { id: TextAnimation; name: string; hint: string }[] = [
  { id: 'none', name: 'None', hint: 'Cut in on the frame' },
  { id: 'fade', name: 'Fade up', hint: 'Quiet opacity ramp' },
  { id: 'slideUp', name: 'Slide up', hint: 'Rises into place' },
  { id: 'slideDown', name: 'Slide down', hint: 'Drops into place' },
  { id: 'slideLeft', name: 'Slide left', hint: 'Enters from the right' },
  { id: 'slideRight', name: 'Slide right', hint: 'Enters from the left' },
  { id: 'pop', name: 'Pop in', hint: 'Snappy scale settle' },
  { id: 'typewriter', name: 'Typewriter', hint: 'Characters type on' },
  { id: 'words', name: 'Line stagger', hint: 'Lines fade one by one' },
  { id: 'blur', name: 'Blur in', hint: 'Focus pull entrance' },
  { id: 'trackIn', name: 'Tracking in', hint: 'Letters tighten up' },
  { id: 'riseBlur', name: 'Rise + blur', hint: 'Lift with a focus pull' },
  { id: 'wipe', name: 'Wipe reveal', hint: 'Left-to-right mask' },
  { id: 'shimmer', name: 'Shimmer', hint: 'Light sweeps the type' },
  { id: 'glitch', name: 'Glitch', hint: 'RGB channel slip' },
  { id: 'bounce', name: 'Bounce', hint: 'Overshoot settle' },
  { id: 'rotateIn', name: 'Rotate in', hint: 'Tilts upright' },
  { id: 'scaleIn', name: 'Scale in', hint: 'Grows from small' },
  { id: 'flip', name: 'Flip in', hint: 'Horizontal card flip' },
  { id: 'neon', name: 'Neon', hint: 'Glowing outline' },
  { id: 'wave', name: 'Wave', hint: 'Lines ripple in' },
  { id: 'split', name: 'Split reveal', hint: 'Lines arrive from both sides' },
  { id: 'underline', name: 'Underline', hint: 'Rule draws under the title' },
  { id: 'stamp', name: 'Stamp', hint: 'Slams down from above' },
  { id: 'zoomOut', name: 'Zoom out', hint: 'Settles from huge' },
  { id: 'flicker', name: 'Flicker', hint: 'Filmic light flicker' },
  { id: 'maskUp', name: 'Mask up', hint: 'Revealed from below' },
  { id: 'maskDown', name: 'Mask down', hint: 'Revealed from above' },
]

export const textAnimationName = (id: string) =>
  TEXT_ANIMATIONS.find((a) => a.id === id)?.name ?? 'Custom'

export type FxId =
  | 'none'
  | 'fadeIn'
  | 'fadeOut'
  | 'slideUpIn'
  | 'slideDownIn'
  | 'slideLeftIn'
  | 'slideRightIn'
  | 'zoomIn'
  | 'zoomOutIn'
  | 'spinIn'
  | 'blurIn'
  | 'bounceIn'
  | 'dropIn'
  | 'flipIn'
  | 'fadeOutSoft'
  | 'slideUpOut'
  | 'slideDownOut'
  | 'slideLeftOut'
  | 'slideRightOut'
  | 'zoomOut'
  | 'spinOut'
  | 'blurOut'
  | 'dropOut'
  | 'float'
  | 'pulse'
  | 'shake'
  | 'wobble'
  | 'swing'
  | 'breathe'
  | 'glitchLoop'
  | 'blink'
  | 'orbit'
  | 'drift'
  | 'slideLoop'

export const CLIP_FX: { id: FxId; name: string; hint: string; phase: 'in' | 'out' | 'loop' }[] = [
  { id: 'none', name: 'None', hint: 'Static', phase: 'in' },
  { id: 'fadeIn', name: 'Fade in', hint: 'Opacity ramp', phase: 'in' },
  { id: 'slideUpIn', name: 'Rise in', hint: 'Move up into place', phase: 'in' },
  { id: 'slideDownIn', name: 'Drop in', hint: 'Move down into place', phase: 'in' },
  { id: 'slideLeftIn', name: 'Enter from right', hint: 'Horizontal move', phase: 'in' },
  { id: 'slideRightIn', name: 'Enter from left', hint: 'Horizontal move', phase: 'in' },
  { id: 'zoomIn', name: 'Zoom in', hint: 'Grow from smaller', phase: 'in' },
  { id: 'zoomOutIn', name: 'Zoom out', hint: 'Settle from larger', phase: 'in' },
  { id: 'spinIn', name: 'Spin in', hint: 'Rotate upright', phase: 'in' },
  { id: 'blurIn', name: 'Blur in', hint: 'Focus pull', phase: 'in' },
  { id: 'bounceIn', name: 'Bounce in', hint: 'Overshoot', phase: 'in' },
  { id: 'dropIn', name: 'Hard drop', hint: 'Fall into the frame', phase: 'in' },
  { id: 'flipIn', name: 'Flip in', hint: 'Card flip', phase: 'in' },
  { id: 'fadeOut', name: 'Fade out', hint: 'Opacity ramp', phase: 'out' },
  { id: 'fadeOutSoft', name: 'Soft fade out', hint: 'Long tail', phase: 'out' },
  { id: 'slideUpOut', name: 'Rise out', hint: 'Lift away', phase: 'out' },
  { id: 'slideDownOut', name: 'Drop out', hint: 'Fall away', phase: 'out' },
  { id: 'slideLeftOut', name: 'Exit left', hint: 'Move left', phase: 'out' },
  { id: 'slideRightOut', name: 'Exit right', hint: 'Move right', phase: 'out' },
  { id: 'zoomOut', name: 'Zoom out', hint: 'Shrink away', phase: 'out' },
  { id: 'spinOut', name: 'Spin out', hint: 'Rotate away', phase: 'out' },
  { id: 'blurOut', name: 'Blur out', hint: 'Defocus away', phase: 'out' },
  { id: 'dropOut', name: 'Drop away', hint: 'Fall out', phase: 'out' },
  { id: 'float', name: 'Float', hint: 'Slow vertical drift', phase: 'loop' },
  { id: 'pulse', name: 'Pulse', hint: 'Breathe scale', phase: 'loop' },
  { id: 'shake', name: 'Shake', hint: 'Camera shake', phase: 'loop' },
  { id: 'wobble', name: 'Wobble', hint: 'Rock the frame', phase: 'loop' },
  { id: 'swing', name: 'Swing', hint: 'Pendulum tilt', phase: 'loop' },
  { id: 'breathe', name: 'Breathe', hint: 'Very slow scale', phase: 'loop' },
  { id: 'glitchLoop', name: 'Glitch loop', hint: 'Digital jitter', phase: 'loop' },
  { id: 'blink', name: 'Blink', hint: 'Hard on/off', phase: 'loop' },
  { id: 'orbit', name: 'Orbit', hint: 'Small circular path', phase: 'loop' },
  { id: 'drift', name: 'Drift', hint: 'Slow diagonal drift', phase: 'loop' },
  { id: 'slideLoop', name: 'Sweep', hint: 'Endless horizontal sweep', phase: 'loop' },
]

export type ClipFx = {
  in: FxId
  out: FxId
  loop: FxId
  /** 0-200 %. Scales every offset. */
  amount: number
  /** 0.1-4 ×. Speed for loop motion. */
  speed: number
}

export const DEFAULT_FX: ClipFx = { in: 'none', out: 'none', loop: 'none', amount: 100, speed: 1 }

export const FX_IDS = new Set<FxId>(CLIP_FX.map((f) => f.id))
export const IN_FX = CLIP_FX.filter((f) => f.phase === 'in')
export const OUT_FX = CLIP_FX.filter((f) => f.phase === 'out')
export const LOOP_FX = CLIP_FX.filter((f) => f.phase === 'loop')

export type FxState = {
  alpha: number
  /** Fractions of frame width/height. */
  dx: number
  dy: number
  scale: number
  rotate: number
  /** Degrees of Y-axis flip, applied by the renderer. */
  flip: number
  blur: number
}

const IDENTITY: FxState = { alpha: 1, dx: 0, dy: 0, scale: 1, rotate: 0, flip: 0, blur: 0 }

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 3)

function overshoot(t: number, amount = 0.18) {
  const x = clamp01(t)
  if (x >= 1) return 1
  const c = 1.70158 * (1 + amount)
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2)
}

/** Combine the entrance, exit and loop motions for a clip at local time. */
export function fxState(fx: ClipFx | undefined, local: number, duration: number): FxState {
  if (!fx) return IDENTITY
  const out: FxState = { ...IDENTITY }
  const amp = Math.max(0, Math.min(2, (fx.amount ?? 100) / 100))
  const speed = Math.max(0.1, Math.min(4, fx.speed ?? 1))
  const t = local * speed
  const pin = clamp01(local / 0.55)
  const pout = clamp01((duration - local) / 0.45)
  const ein = easeOut(pin)
  const eout = easeOut(pout)

  switch (fx.in) {
    case 'fadeIn':
      out.alpha *= pin
      break
    case 'slideUpIn':
      out.alpha *= pin
      out.dy += (1 - ein) * 0.16 * amp
      break
    case 'slideDownIn':
      out.alpha *= pin
      out.dy -= (1 - ein) * 0.16 * amp
      break
    case 'slideLeftIn':
      out.alpha *= pin
      out.dx += (1 - ein) * 0.2 * amp
      break
    case 'slideRightIn':
      out.alpha *= pin
      out.dx -= (1 - ein) * 0.2 * amp
      break
    case 'zoomIn':
      out.alpha *= pin
      out.scale *= 0.8 + 0.2 * ein
      break
    case 'zoomOutIn':
      out.alpha *= pin
      out.scale *= 1.25 - 0.25 * ein
      break
    case 'spinIn':
      out.alpha *= pin
      out.rotate += (1 - ein) * -24 * amp
      break
    case 'blurIn':
      out.alpha *= pin
      out.blur += (1 - ein) * 22 * amp
      break
    case 'bounceIn':
      out.alpha *= clamp01(pin * 2)
      out.scale *= 0.6 + 0.4 * overshoot(pin)
      break
    case 'dropIn':
      out.alpha *= clamp01(pin * 1.6)
      out.dy -= (1 - ein) * 0.28 * amp
      break
    case 'flipIn':
      out.alpha *= pin
      out.flip += (1 - ein) * 90 * amp
      break
    default:
      break
  }

  switch (fx.out) {
    case 'fadeOut':
    case 'fadeOutSoft':
      out.alpha *= fx.out === 'fadeOutSoft' ? Math.min(1, pout * 1.1) : pout
      break
    case 'slideUpOut':
      out.alpha *= pout
      out.dy -= (1 - eout) * 0.16 * amp
      break
    case 'slideDownOut':
      out.alpha *= pout
      out.dy += (1 - eout) * 0.16 * amp
      break
    case 'slideLeftOut':
      out.alpha *= pout
      out.dx -= (1 - eout) * 0.2 * amp
      break
    case 'slideRightOut':
      out.alpha *= pout
      out.dx += (1 - eout) * 0.2 * amp
      break
    case 'zoomOut':
      out.alpha *= pout
      out.scale *= 0.8 + 0.2 * eout
      break
    case 'spinOut':
      out.alpha *= pout
      out.rotate += (1 - eout) * 24 * amp
      break
    case 'blurOut':
      out.alpha *= pout
      out.blur += (1 - eout) * 20 * amp
      break
    case 'dropOut':
      out.alpha *= pout
      out.dy += (1 - eout) * 0.26 * amp
      break
    default:
      break
  }

  switch (fx.loop) {
    case 'float':
      out.dy += Math.sin(t * 1.6) * 0.012 * amp
      break
    case 'pulse':
      out.scale *= 1 + Math.sin(t * 2.4) * 0.025 * amp
      break
    case 'shake':
      out.dx += Math.sin(t * 17) * 0.004 * amp
      out.dy += Math.cos(t * 19.4) * 0.003 * amp
      break
    case 'wobble':
      out.rotate += Math.sin(t * 3.1) * 2.4 * amp
      break
    case 'swing':
      out.rotate += Math.sin(t * 1.9) * 5 * amp
      break
    case 'breathe':
      out.scale *= 1 + Math.sin(t * 0.9) * 0.018 * amp
      break
    case 'glitchLoop': {
      const j = Math.sin(t * 31.7) * Math.sin(t * 7.3)
      out.dx += j * 0.006 * amp
      out.rotate += j * 0.6
      break
    }
    case 'blink':
      out.alpha *= 0.45 + 0.55 * (Math.sin(t * 5.2) > -0.25 ? 1 : 0)
      break
    case 'orbit':
      out.dx += Math.cos(t * 1.5) * 0.02 * amp
      out.dy += Math.sin(t * 1.5) * 0.02 * amp
      break
    case 'drift':
      out.dx += Math.sin(t * 0.7) * 0.014 * amp
      out.dy += Math.cos(t * 0.55) * 0.01 * amp
      break
    case 'slideLoop':
      out.dx += (((t * 0.06) % 0.12) - 0.06) * amp
      break
    default:
      break
  }

  out.alpha = clamp01(out.alpha)
  return out
}
