import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/* -------------------------------------------------------------------------
   Icon set — hand-drawn 24px stroke glyphs, no icon font, no network.
   ---------------------------------------------------------------------- */

export type IconName =
  | 'scissors'
  | 'crop'
  | 'resize'
  | 'compress'
  | 'convert'
  | 'wand'
  | 'brush'
  | 'image'
  | 'film'
  | 'gif'
  | 'music'
  | 'screen'
  | 'sparkle'
  | 'layers'
  | 'transition'
  | 'text'
  | 'type'
  | 'sticker'
  | 'undo'
  | 'redo'
  | 'play'
  | 'pause'
  | 'skipBack'
  | 'skipForward'
  | 'stepBack'
  | 'stepForward'
  | 'download'
  | 'upload'
  | 'plus'
  | 'trash'
  | 'copy'
  | 'eye'
  | 'zoom'
  | 'chevronRight'
  | 'chevronLeft'
  | 'chevronDown'
  | 'x'
  | 'check'
  | 'settings'
  | 'sliders'
  | 'grid'
  | 'clock'
  | 'speed'
  | 'volume'
  | 'volumeOff'
  | 'arrowRight'
  | 'arrowUpRight'
  | 'arrowDown'
  | 'search'
  | 'palette'
  | 'pdf'
  | 'shield'
  | 'bolt'
  | 'keyboard'
  | 'monitor'
  | 'rotate'
  | 'flip'
  | 'sun'
  | 'contrast'
  | 'droplet'
  | 'frames'
  | 'wave'
  | 'split'
  | 'lock'
  | 'unlock'
  | 'more'
  | 'info'
  | 'stop'
  | 'mic'
  | 'record'
  | 'aspect'
  | 'blur'
  | 'pixelate'
  | 'watermark'
  | 'circle'
  | 'square'
  | 'star'
  | 'cpu'
  | 'cloudOff'
  | 'home'
  | 'tools'
  | 'expand'
  | 'collapse'
  | 'flame'
  | 'cube'
  | 'arrowLine'

const P: Record<IconName, React.ReactNode> = {
  skipBack: (
    <>
      <path d="M19 5v14L8 12z" />
      <path d="M5 5v14" />
    </>
  ),
  skipForward: (
    <>
      <path d="M5 5v14l11-7z" />
      <path d="M19 5v14" />
    </>
  ),
  stepBack: (
    <>
      <path d="M15 6l-6 6 6 6" />
      <path d="M19 6v12" />
    </>
  ),
  stepForward: (
    <>
      <path d="M9 6l6 6-6 6" />
      <path d="M5 6v12" />
    </>
  ),
  scissors: (
    <>
      <circle cx="6" cy="6" r="2.6" />
      <circle cx="6" cy="18" r="2.6" />
      <path d="M8.2 7.6 20 19M20 5 8.2 16.4" />
    </>
  ),
  crop: <path d="M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14" />,
  resize: (
    <>
      <rect x="3" y="3" width="12" height="12" rx="1.5" />
      <path d="M14 21h7v-7M21 21l-6-6" />
    </>
  ),
  compress: <path d="M9 3v4a2 2 0 0 1-2 2H3M15 3v4a2 2 0 0 0 2 2h4M9 21v-4a2 2 0 0 0-2-2H3M15 21v-4a2 2 0 0 1 2-2h4" />,
  convert: <path d="M4 7h13l-3-3M20 17H7l3 3M4 7l16 10" />,
  wand: (
    <>
      <path d="M4 20 15 9M14 4l1 3 3 1-3 1-1 3-1-3-3-1 3-1z" />
      <path d="M20 13l.6 1.7 1.7.6-1.7.6-.6 1.7-.6-1.7-1.7-.6 1.7-.6z" />
    </>
  ),
  brush: (
    <>
      <path d="M4 20s-1-4 2-6 5 1 5 1M12 15l7-11 3 3-8 8z" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.6" />
      <path d="m4 17 5-5 4 4 3-3 4 4" />
    </>
  ),
  film: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4" />
    </>
  ),
  gif: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="M10 10.5a2.2 2.2 0 1 0 0 3.4V12M12.6 10v4M15.4 14v-4h3M15.4 12h2.3" />
    </>
  ),
  music: (
    <>
      <path d="M9 18V6l10-2v12" />
      <circle cx="6.5" cy="18" r="2.6" />
      <circle cx="16.5" cy="16" r="2.6" />
    </>
  ),
  screen: (
    <>
      <rect x="2.5" y="4" width="19" height="12.5" rx="2" />
      <path d="M9 20.5h6M12 16.5v4" />
    </>
  ),
  sparkle: (
    <>
      <path d="M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7z" />
      <path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" />
    </>
  ),
  layers: <path d="m12 3 9 5-9 5-9-5 9-5M3 13l9 5 9-5M3 17.5l9 5 9-5" />,
  transition: (
    <>
      <rect x="3" y="6" width="7" height="12" rx="1.5" />
      <rect x="14" y="6" width="7" height="12" rx="1.5" />
      <path d="M11 12h2" strokeDasharray="1 2" />
    </>
  ),
  text: <path d="M5 5h14M12 5v14M8 19h8" />,
  type: <path d="M4 7V5h12v2M10 5v14M7 19h6M18 12v7M18 12l3-1v7M18 12l-3 1v7" />,
  sticker: (
    <>
      <path d="M14 3H6a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h7l8-8V6a3 3 0 0 0-3-3z" />
      <path d="M14 21v-5a2 2 0 0 1 2-2h5" />
    </>
  ),
  undo: <path d="M4 10h9a5 5 0 0 1 0 10H8M4 10l4-4M4 10l4 4" />,
  redo: <path d="M20 10h-9a5 5 0 0 0 0 10h5M20 10l-4-4M20 10l-4 4" />,
  play: <path d="M7 4.5 19.5 12 7 19.5z" fill="currentColor" stroke="none" />,
  pause: <path d="M7 4h3.5v16H7zM13.5 4H17v16h-3.5z" fill="currentColor" stroke="none" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" stroke="none" />,
  download: <path d="M12 3v12M7.5 10.5 12 15l4.5-4.5M4 20h16" />,
  upload: <path d="M12 16V4M7.5 8.5 12 4l4.5 4.5M4 20h16" />,
  plus: <path d="M12 5v14M5 12h14" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />,
  copy: (
    <>
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M15 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  zoom: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m16.5 16.5 4.5 4.5M8 11h6M11 8v6" />
    </>
  ),
  chevronRight: <path d="m9 5 7 7-7 7" />,
  chevronLeft: <path d="m15 5-7 7 7 7" />,
  chevronDown: <path d="m5 9 7 7 7-7" />,
  x: <path d="M5 5l14 14M19 5 5 19" />,
  check: <path d="m4 12.5 5 5L20 6.5" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </>
  ),
  grid: (
    <>
      <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5.5l3.5 2" />
    </>
  ),
  speed: (
    <>
      <path d="M4 18a9 9 0 1 1 16 0" />
      <path d="m12 14 4-4" />
      <circle cx="12" cy="14" r="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  volume: <path d="M4 9v6h3.5L13 20V4L7.5 9zM17 9a4 4 0 0 1 0 6M19.5 6.5a7.5 7.5 0 0 1 0 11" />,
  volumeOff: <path d="M4 9v6h3.5L13 20V4L7.5 9zM17 10l4 4M21 10l-4 4" />,
  arrowRight: <path d="M4 12h15M14 6.5 19.5 12 14 17.5" />,
  arrowUpRight: <path d="M7 17 17 7M9 7h8v8" />,
  arrowDown: <path d="M12 4v15M6.5 13.5 12 19l5.5-5.5" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m16.5 16.5 4.5 4.5" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3a9 9 0 1 0 0 18c1.6 0 2-1 1.4-2-.7-1.1.2-2.4 1.6-2.4H18a3.5 3.5 0 0 0 3.5-3.5C21.5 7 17.3 3 12 3z" />
      <circle cx="8" cy="9" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="12" cy="7" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="7" cy="13.5" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  pdf: (
    <>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <path d="M14 3v6h6" />
    </>
  ),
  shield: <path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z" />,
  bolt: <path d="M13 2 4 14h6l-1 8 9-12h-6z" />,
  keyboard: (
    <>
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6" />
    </>
  ),
  monitor: (
    <>
      <rect x="2.5" y="4" width="19" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </>
  ),
  rotate: <path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5" />,
  flip: <path d="M12 3v18M8 7 3 12l5 5zM16 7l5 5-5 5z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  contrast: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3v18A9 9 0 0 0 12 3z" fill="currentColor" stroke="none" />
    </>
  ),
  droplet: <path d="M12 3s6 6.2 6 10.2a6 6 0 0 1-12 0C6 9.2 12 3 12 3z" />,
  frames: (
    <>
      <path d="M3 8h18M3 16h18" />
      <rect x="3" y="3" width="18" height="18" rx="2" />
    </>
  ),
  wave: <path d="M2 12h3l2-6 3 12 3-10 2 6 2-3h5" />,
  split: (
    <>
      <path d="M12 3v18" strokeDasharray="3 3" />
      <path d="M6 7h4v10H6zM14 7h4v10h-4z" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>
  ),
  unlock: (
    <>
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 7.5-2" />
    </>
  ),
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="2.5" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5h.01" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" />
    </>
  ),
  record: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />
    </>
  ),
  aspect: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M8 9h8v6H8z" strokeDasharray="2 2" />
    </>
  ),
  blur: (
    <>
      <circle cx="9" cy="10" r="5" />
      <circle cx="15" cy="14" r="4" opacity=".55" />
    </>
  ),
  pixelate: (
    <>
      <path d="M4 4h5v5H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />
    </>
  ),
  watermark: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M7 17 17 7M13 7h4v4" opacity=".7" />
    </>
  ),
  circle: <circle cx="12" cy="12" r="8.5" />,
  square: <rect x="4" y="4" width="16" height="16" rx="2" />,
  star: <path d="m12 3 2.6 6.1 6.4.6-4.9 4.3 1.5 6.4L12 17l-5.6 3.4 1.5-6.4L3 9.7l6.4-.6z" />,
  cpu: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <path d="M10 6V2M14 6V2M10 22v-4M14 22v-4M6 10H2M6 14H2M22 10h-4M22 14h-4" />
    </>
  ),
  cloudOff: <path d="M3 3l18 18M6.5 6.7A5 5 0 0 0 7 19h10a4.5 4.5 0 0 0 2.5-1M18.5 15.5A4.5 4.5 0 0 0 17 7h-1a6 6 0 0 0-9.4-2.6" />,
  home: <path d="M4 11 12 4l8 7v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />,
  tools: <path d="m14 6 2-2 4 4-2 2M3 21l6-6M14 6 8 12M14 6l4 4M8 12l-5 5a2 2 0 0 0 2 2l5-5" />,
  expand: <path d="M9 3H3v6M15 3h6v6M21 15v6h-6M3 15v6h6" />,
  collapse: <path d="M3 9h6V3M21 9h-6V3M15 21v-6h6M9 21v-6H3" />,
  flame: <path d="M12 3s5 4.5 5 9a5 5 0 0 1-10 0c0-1.5.6-3 1.5-4.5C9.5 10 12 10 12 8c0-2-1-3.5 0-5z" />,
  cube: (
    <>
      <path d="M12 2.8 20 7v10l-8 4.2L4 17V7z" />
      <path d="m4 7 8 4.4L20 7M12 11.4V21" />
    </>
  ),
  arrowLine: (
    <>
      <path d="M3 21 15 9" />
      <path d="M9.5 9H15v5.5" />
    </>
  ),
}

export function Icon({
  name,
  size = 18,
  strokeWidth = 1.6,
  className,
  style,
}: {
  name: IconName
  size?: number
  strokeWidth?: number
  className?: string
  style?: React.CSSProperties
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
      aria-hidden="true"
    >
      {P[name]}
    </svg>
  )
}

/* -------------------------------------------------------------------------
   Buttons & controls
   ---------------------------------------------------------------------- */

export function Button({
  children,
  variant = 'outline',
  size,
  block,
  icon,
  trailing,
  className = '',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'outline' | 'ghost' | 'light'
  size?: 'sm' | 'lg'
  block?: boolean
  icon?: IconName
  trailing?: IconName
}) {
  return (
    <button
      {...rest}
      className={`btn btn-${variant} ${size ? `btn-${size}` : ''} ${block ? 'btn-block' : ''} ${className}`}
    >
      {icon && <Icon name={icon} size={size === 'lg' ? 18 : 16} />}
      {children}
      {trailing && <Icon name={trailing} size={size === 'lg' ? 18 : 16} />}
    </button>
  )
}

export function IconButton({
  icon,
  label,
  active,
  size = 17,
  className = '',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: IconName
  label: string
  active?: boolean
  size?: number
}) {
  return (
    <button
      {...rest}
      aria-label={label}
      title={label}
      className={`btn-icon ${active ? 'active' : ''} ${className}`}
    >
      <Icon name={icon} size={size} />
    </button>
  )
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className = '',
  acid,
  full,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: React.ReactNode }[]
  className?: string
  acid?: boolean
  full?: boolean
}) {
  return (
    <div className={`segmented ${acid ? 'acid' : ''} ${full ? 'full' : ''} ${className}`} role="group">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
  disabled,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
  format?: (v: number) => string
  disabled?: boolean
}) {
  const pct = ((value - min) / (max - min)) * 100
  return (
    <label className="field" style={{ opacity: disabled ? 0.45 : 1 }}>
      <span className="field-label">
        <span>{label}</span>
        <span className="field-value">{format ? format(value) : value}</span>
      </span>
      <input
        type="range"
        className="slider"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        style={{ ['--fill' as string]: `${pct}%` }}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </label>
  )
}

export function Toggle({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
  hint?: string
}) {
  return (
    <label
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        cursor: 'pointer',
      }}
    >
      <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: 12.5, color: 'var(--paper)' }}>{label}</span>
        {hint && <span style={{ fontSize: 11, color: 'var(--muted)' }}>{hint}</span>}
      </span>
      <input
        type="checkbox"
        className="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        style={{ width: 34, height: 20, borderRadius: 99, position: 'relative' }}
      />
    </label>
  )
}

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  wide,
  footer,
}: {
  title: string
  subtitle?: string
  onClose: () => void
  children: React.ReactNode
  wide?: boolean
  footer?: React.ReactNode
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          <div>
            <div className="modal-title">{title}</div>
            {subtitle && (
              <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 4 }}>{subtitle}</div>
            )}
          </div>
          <IconButton icon="x" label="Close" onClick={onClose} />
        </div>
        <div className="modal-body">{children}</div>
        {footer && (
          <div
            style={{
              padding: '0 22px 22px',
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 10,
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}

export function Tabs<T extends string>({
  value,
  onChange,
  tabs,
  className = '',
}: {
  value: T
  onChange: (v: T) => void
  tabs: { value: T; label: React.ReactNode; icon?: IconName }[]
  className?: string
}) {
  return (
    <div className={`tabs ${className}`} role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          aria-selected={value === t.value}
          className={value === t.value ? 'active' : ''}
          onClick={() => onChange(t.value)}
        >
          {t.icon && <Icon name={t.icon} size={14} />}
          {t.label}
        </button>
      ))}
    </div>
  )
}

/* -------------------------------------------------------------------------
   Toasts
   ---------------------------------------------------------------------- */

type Toast = { id: number; text: string; error?: boolean }
let toastSeq = 0
const toastListeners = new Set<(t: Toast[]) => void>()
let toasts: Toast[] = []

export function toast(text: string, opts?: { error?: boolean }) {
  const t = { id: ++toastSeq, text, error: opts?.error }
  toasts = [...toasts, t]
  toastListeners.forEach((l) => l(toasts))
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== t.id)
    toastListeners.forEach((l) => l(toasts))
  }, 3600)
}

export function ToastHost() {
  const [list, setList] = useState<Toast[]>(toasts)
  useEffect(() => {
    toastListeners.add(setList)
    return () => {
      toastListeners.delete(setList)
    }
  }, [])
  return createPortal(
    <div className="toast-host">
      {list.map((t) => (
        <div key={t.id} className={`toast ${t.error ? 'error' : ''}`}>
          <span className="dot" />
          {t.text}
        </div>
      ))}
    </div>,
    document.body,
  )
}

/* -------------------------------------------------------------------------
   Small helpers
   ---------------------------------------------------------------------- */

export function useNow(enabled: boolean, fps = 10) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!enabled) return
    const id = setInterval(() => setTick((n) => n + 1), 1000 / fps)
    return () => clearInterval(id)
  }, [enabled, fps])
}

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="var(--acid)" />
      <path
        d="M10 24V8h6.4a4.6 4.6 0 0 1 0 9.2H13l6 6.8"
        stroke="#0a0d03"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function Spinner({ size = 16 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className="spin" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" fill="none" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none" />
    </svg>
  )
}

/** Animated value that eases toward a target — used by the decorative hero preview. */
export function useTween(target: number, speed = 0.08) {
  const [v, setV] = useState(target)
  const ref = useRef(v)
  useEffect(() => {
    let raf = 0
    const step = () => {
      ref.current += (target - ref.current) * speed
      setV(ref.current)
      if (Math.abs(target - ref.current) > 0.001) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target, speed])
  return v
}

export function useMediaQuery(query: string) {
  const [match, setMatch] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(query).matches : false,
  )
  useEffect(() => {
    const mq = window.matchMedia(query)
    const cb = () => setMatch(mq.matches)
    mq.addEventListener('change', cb)
    return () => mq.removeEventListener('change', cb)
  }, [query])
  return match
}

export const cx = (...parts: (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(' ')

export function useMemoArray<T>(...deps: T[]) {
  return useMemo(() => deps, deps)
}
