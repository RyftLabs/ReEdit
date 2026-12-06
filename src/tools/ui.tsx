import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Icon, Spinner, toast, type IconName } from '../ui/kit'
import { loadImage, seekVideo } from '../lib/utils'

/* -------------------------------------------------------------------------
   Loading hooks
   ---------------------------------------------------------------------- */

export type LoadedImage = {
  file: File
  img: HTMLImageElement
  url: string
  width: number
  height: number
}

export function useImageFile() {
  const [data, setData] = useState<LoadedImage | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const urlRef = useRef<string | null>(null)

  const load = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setError('That file is not an image this browser can open. Try PNG, JPEG, WebP, AVIF or GIF.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const url = URL.createObjectURL(file)
      const img = await loadImage(url)
      if (!img.naturalWidth) throw new Error('That image has no pixels to work with.')
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
      urlRef.current = url
      setData({
        file,
        img,
        url,
        width: img.naturalWidth,
        height: img.naturalHeight,
      })
    } catch (e) {
      const message = e instanceof Error ? e.message : 'That image could not be decoded.'
      setError(message)
      if (data) toast(message, { error: true })
    } finally {
      setBusy(false)
    }
  }

  const reset = () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = null
    setData(null)
    setError(null)
  }

  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    },
    [],
  )

  return { data, busy, error, load, reset, setError }
}

export type LoadedVideo = {
  file: File
  video: HTMLVideoElement
  url: string
  duration: number
  width: number
  height: number
}

export function useVideoFile() {
  const [data, setData] = useState<LoadedVideo | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const urlRef = useRef<string | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)

  const load = async (file: File) => {
    if (!file.type.startsWith('video/') && !/\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name)) {
      setError('That file is not a video. Try MP4, WebM or MOV (browser codec support varies).')
      return
    }
    setBusy(true)
    setError(null)
    if (videoRef.current) {
      videoRef.current.pause()
      videoRef.current.removeAttribute('src')
      videoRef.current.load()
    }
    const url = URL.createObjectURL(file)
    const video = videoRef.current ?? document.createElement('video')
    videoRef.current = video
    video.src = url
    video.preload = 'auto'
    video.muted = true
    video.playsInline = true
    video.crossOrigin = 'anonymous'
    video.style.position = 'fixed'
    video.style.left = '-99999px'
    video.style.top = '0'
    video.style.width = '2px'
    video.style.height = '2px'
    video.style.opacity = '0'
    video.style.pointerEvents = 'none'
    if (!video.parentElement) document.body.appendChild(video)

    try {
      await new Promise<void>((resolve, reject) => {
        const onReady = () => resolve()
        const onFail = () =>
          reject(new Error('This browser cannot decode that video. Try an MP4 with H.264 or a WebM.'))
        video.addEventListener('loadedmetadata', onReady, { once: true })
        video.addEventListener('error', onFail, { once: true })
        setTimeout(() => {
          if (video.readyState >= 1) resolve()
        }, 5000)
      })
      if (!video.videoWidth) throw new Error('That video has no decodable picture track.')
      let duration = video.duration
      // Browser recordings often report Infinity until the element is seeked.
      // Without this, the trim/retime tools believe the clip is 0s long.
      if (!Number.isFinite(duration) || duration <= 0) {
        await new Promise<void>((resolve) => {
          let done = false
          const finish = () => {
            if (done) return
            done = true
            video.removeEventListener('durationchange', onChange)
            video.removeEventListener('seeked', finish)
            resolve()
          }
          const onChange = () => {
            if (Number.isFinite(video.duration) && video.duration > 0) finish()
          }
          video.addEventListener('durationchange', onChange)
          video.addEventListener('seeked', finish, { once: true })
          try {
            video.currentTime = 1e7
          } catch {
            finish()
            return
          }
          setTimeout(finish, 2500)
        })
        duration = video.duration
        try {
          video.currentTime = 0
        } catch {
          /* ignore */
        }
      }
      if (!Number.isFinite(duration) || duration <= 0) {
        throw new Error('This video’s duration could not be read. Try an MP4 or re-encode the clip.')
      }
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
      urlRef.current = url
      setData({
        file,
        video,
        url,
        duration,
        width: video.videoWidth,
        height: video.videoHeight,
      })
    } catch (e) {
      const message = e instanceof Error ? e.message : 'That video could not be opened.'
      setError(message)
      if (data) toast(message, { error: true })
      URL.revokeObjectURL(url)
    } finally {
      setBusy(false)
    }
  }

  const reset = () => {
    const v = videoRef.current
    if (v) {
      v.pause()
      v.removeAttribute('src')
      v.load()
    }
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = null
    setData(null)
    setError(null)
  }

  useEffect(
    () => () => {
      const v = videoRef.current
      if (v) {
        v.pause()
        v.remove()
      }
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    },
    [],
  )

  return { data, busy, error, load, reset, setError }
}

/* -------------------------------------------------------------------------
   Layout pieces
   ---------------------------------------------------------------------- */

export function Dropzone({
  onFiles,
  accept,
  multiple = false,
  title,
  hint,
  formats,
  icon = 'upload',
  compact,
}: {
  onFiles: (files: File[]) => void
  accept: string
  multiple?: boolean
  title: string
  hint?: string
  formats?: string[]
  icon?: IconName
  compact?: boolean
}) {
  const [dragging, setDragging] = useState(false)
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)

  const handleFiles = (files: FileList | null) => {
    if (!files?.length) return
    onFiles(Array.from(files))
  }

  return (
    <div
      className={`tl-drop ${dragging ? 'dragging' : ''}`}
      style={compact ? { padding: '30px 20px' } : undefined}
      onClick={() => inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        handleFiles(e.dataTransfer.files)
      }}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
    >
      <span className="tl-drop-icon">
        <Icon name={icon} size={24} />
      </span>
      <h3>{title}</h3>
      <p>{hint ?? 'Drop a file here, or click to choose one. It is opened locally and never uploaded.'}</p>
      <span className="btn btn-primary btn-sm" style={{ marginTop: 4 }}>
        <Icon name="upload" size={14} /> Choose file{multiple ? 's' : ''}
      </span>
      {formats && (
        <div className="tl-drop-formats">
          {formats.map((f) => (
            <span key={f}>{f}</span>
          ))}
        </div>
      )}
      <span className="tl-drop-privacy">
        <Icon name="shield" size={12} /> Stays on this device
      </span>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={accept}
        multiple={multiple}
        hidden
        onChange={(e) => handleFiles(e.target.files)}
      />
    </div>
  )
}

export function Stage({
  title,
  toolbar,
  children,
  footer,
  wide,
  noPad,
}: {
  title: ReactNode
  toolbar?: ReactNode
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
  noPad?: boolean
}) {
  return (
    <section className="tl-stage">
      <div className="tl-stage-bar">
        <span className="tl-stage-title">{title}</span>
        {toolbar && <div className="tl-stage-tools">{toolbar}</div>}
      </div>
      <div className={`tl-canvas-wrap ${wide ? 'wide' : ''}`} style={noPad ? { padding: 0 } : undefined}>
        {children}
      </div>
      {footer && <div className="tl-stage-foot">{footer}</div>}
    </section>
  )
}

export function Panel({
  title,
  right,
  children,
  icon,
}: {
  title: string
  right?: ReactNode
  children: ReactNode
  icon?: IconName
}) {
  return (
    <section className="tl-panel">
      <div className="tl-panel-head">
        {icon && <Icon name={icon} size={13} />}
        {title}
        {right && <span className="right">{right}</span>}
      </div>
      <div className="tl-panel-body">{children}</div>
    </section>
  )
}

export function Field({
  label,
  hint,
  children,
  value,
}: {
  label: string
  hint?: ReactNode
  children: ReactNode
  value?: ReactNode
}) {
  return (
    <label className="field">
      <span className="field-label">
        <span>{label}</span>
        {hint ? <span className="field-value">{hint}</span> : value ? <span className="field-value">{value}</span> : null}
      </span>
      {children}
    </label>
  )
}

export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix,
  disabled,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  min?: number
  max?: number
  step?: number
  suffix?: string
  disabled?: boolean
}) {
  const [text, setText] = useState(String(value))
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setText(String(value))
  }, [value])
  const commit = (raw: string) => {
    const n = parseFloat(raw)
    if (!Number.isFinite(n)) return
    let v = n
    if (min != null) v = Math.max(min, v)
    if (max != null) v = Math.min(max, v)
    onChange(v)
  }
  return (
    <label className="field">
      <span className="field-label">
        <span>{label}</span>
        {suffix && <span className="field-value">{suffix}</span>}
      </span>
      <input
        className="input"
        type="number"
        inputMode="decimal"
        value={text}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onFocus={() => (focused.current = true)}
        onChange={(e) => {
          setText(e.target.value)
          commit(e.target.value)
        }}
        onBlur={() => {
          focused.current = false
          setText(String(value))
        }}
      />
    </label>
  )
}

export function SelectField<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select className="select" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
}

export function ColorField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (v: string) => void
}) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <label className="tl-color">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
        <span>{value}</span>
      </label>
    </div>
  )
}

export function Note({
  children,
  tone = 'info',
  icon,
}: {
  children: ReactNode
  tone?: 'info' | 'warn' | 'ok'
  icon?: IconName
}) {
  return (
    <div className={`tl-note ${tone === 'info' ? '' : tone}`}>
      <Icon name={icon ?? (tone === 'warn' ? 'info' : tone === 'ok' ? 'check' : 'info')} size={14} />
      <div>{children}</div>
    </div>
  )
}

export function ChipGroup<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div className="tl-chips">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={`tl-chip ${value === o.value ? 'on' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function ProgressOverlay({
  title,
  detail,
  progress,
  onCancel,
}: {
  title: string
  detail?: string
  progress: number
  onCancel?: () => void
}) {
  return (
    <div className="modal-backdrop">
      <div className="tl-progress-card">
        <Spinner size={22} />
        <h3>{title}</h3>
        {detail && <p>{detail}</p>}
        <div className="progress">
          <i style={{ width: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%` }} />
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
            {Math.round(Math.min(1, Math.max(0, progress)) * 100)}%
          </span>
          {onCancel && (
            <button className="btn btn-outline btn-sm" onClick={onCancel}>
              Cancel
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export function ExportCard({
  filename,
  onFilename,
  ext,
  onExport,
  busy,
  progress,
  label = 'Download',
  disabled,
  sizeHint,
  children,
}: {
  filename: string
  onFilename: (v: string) => void
  ext: string
  onExport: () => void
  busy?: boolean
  progress?: number
  label?: string
  disabled?: boolean
  sizeHint?: string
  children?: ReactNode
}) {
  return (
    <section className="tl-export">
      <div className="tl-export-title">
        <span>Export</span>
        {sizeHint && <span>{sizeHint}</span>}
      </div>
      <div className="tl-file-row">
        <input
          className="input"
          value={filename}
          onChange={(e) => onFilename(e.target.value)}
          aria-label="File name"
          spellCheck={false}
        />
        <span className="tl-ext">.{ext}</span>
      </div>
      {busy && typeof progress === 'number' && (
        <div className="tl-busy">
          <div className="tl-busy-label">
            <span>Working locally…</span>
            <b>{Math.round(progress * 100)}%</b>
          </div>
          <div className="progress">
            <i style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        </div>
      )}
      {children}
      <button
        className="btn btn-primary btn-block"
        onClick={onExport}
        disabled={busy || disabled}
      >
        {busy ? <Spinner size={15} /> : <Icon name="download" size={16} />}
        {busy ? 'Rendering…' : label}
      </button>
      <span
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          fontSize: 10,
          color: 'var(--muted-2)',
        }}
      >
        <Icon name="lock" size={11} /> Processed in this tab · nothing uploaded
      </span>
    </section>
  )
}

/* -------------------------------------------------------------------------
   Media helpers
   ---------------------------------------------------------------------- */

export function fitSize(sw: number, sh: number, maxW: number, maxH: number, upscale = false) {
  const scale = Math.min(maxW / sw, maxH / sh, upscale ? Infinity : 1)
  return { w: Math.max(1, Math.round(sw * scale)), h: Math.max(1, Math.round(sh * scale)) }
}

export function useObjectUrl(blob: Blob | null | undefined) {
  const [url, setUrl] = useState<string>('')
  useEffect(() => {
    if (!blob) {
      setUrl('')
      return
    }
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url
}

export function useThumbnails(video: HTMLVideoElement | null, duration: number, count = 8) {
  const [thumbs, setThumbs] = useState<string[]>([])
  useEffect(() => {
    if (!video || !duration) return
    let cancelled = false
    const run = async () => {
      const out: string[] = []
      const canvas = document.createElement('canvas')
      canvas.width = 160
      canvas.height = 90
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      for (let i = 0; i < count; i++) {
        if (cancelled) return
        const t = (duration * (i + 0.5)) / count
        await seekVideo(video, t)
        const scale = Math.max(160 / video.videoWidth, 90 / video.videoHeight)
        const w = video.videoWidth * scale
        const h = video.videoHeight * scale
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, 160, 90)
        ctx.drawImage(video, (160 - w) / 2, (90 - h) / 2, w, h)
        out.push(canvas.toDataURL('image/jpeg', 0.62))
        if (!cancelled) setThumbs([...out])
      }
      await seekVideo(video, 0)
    }
    run()
    return () => {
      cancelled = true
    }
  }, [video, duration, count])
  return thumbs
}

/** Live canvas preview of a video element, driven by rAF. */
export function VideoCanvas({
  video,
  draw,
  width,
  height,
  className,
  style,
}: {
  video: HTMLVideoElement | null
  draw: (ctx: CanvasRenderingContext2D, video: HTMLVideoElement | null, w: number, h: number) => void
  width: number
  height: number
  className?: string
  style?: React.CSSProperties
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const drawRef = useRef(draw)
  drawRef.current = draw
  useEffect(() => {
    let raf = 0
    let last = 0
    const tick = (now: number) => {
      const canvas = ref.current
      if (canvas && now - last > 28) {
        last = now
        const ctx = canvas.getContext('2d')
        if (ctx) drawRef.current(ctx, video, canvas.width, canvas.height)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [video])
  return (
    <canvas
      ref={ref}
      width={Math.max(1, Math.round(width))}
      height={Math.max(1, Math.round(height))}
      className={className}
      style={style}
    />
  )
}

/** Poll the video's clock for UI readouts without re-rendering at 60fps. */
export function useVideoTime(video: HTMLVideoElement | null) {
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    if (!video) return
    const id = setInterval(() => {
      setTime(video.currentTime)
      setPlaying(!video.paused && !video.ended)
    }, 80)
    return () => clearInterval(id)
  }, [video])
  return { time, playing }
}

export function VideoRange({
  duration,
  start,
  end,
  onChange,
  thumbs,
}: {
  duration: number
  start: number
  end: number
  onChange: (start: number, end: number) => void
  thumbs: string[]
}) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ which: 'start' | 'end'; rect: DOMRect } | null>(null)
  const safeDuration = Math.max(0.001, duration)
  const minGap = Math.min(0.15, safeDuration / 4)

  useEffect(() => {
    if (!drag) return
    const move = (e: PointerEvent) => {
      const ratio = Math.min(1, Math.max(0, (e.clientX - drag.rect.left) / drag.rect.width))
      const t = ratio * safeDuration
      if (drag.which === 'start') onChange(Math.min(t, end - minGap), end)
      else onChange(start, Math.max(t, start + minGap))
    }
    const up = () => setDrag(null)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
  }, [drag, end, start, minGap, onChange, safeDuration])

  const begin = (which: 'start' | 'end') => (e: React.PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!trackRef.current) return
    setDrag({ which, rect: trackRef.current.getBoundingClientRect() })
  }

  const adjust = (which: 'start' | 'end', delta: number) => {
    if (which === 'start') onChange(Math.min(Math.max(0, start + delta), end - minGap), end)
    else onChange(start, Math.max(Math.min(safeDuration, end + delta), start + minGap))
  }

  const keyDown = (which: 'start' | 'end') => (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.01
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault()
      adjust(which, -step)
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault()
      adjust(which, step)
    } else if (e.key === 'Home') {
      e.preventDefault()
      adjust(which, -safeDuration)
    } else if (e.key === 'End') {
      e.preventDefault()
      adjust(which, safeDuration)
    }
  }

  return (
    <div className="tl-range">
      <div className="tl-range-top">
        <span>IN {start.toFixed(2)}s</span>
        <span>{(end - start).toFixed(2)}s selected</span>
        <span>OUT {end.toFixed(2)}s</span>
      </div>
      <div className="tl-range-track" ref={trackRef}>
        <div className="tl-range-film">
          {(thumbs.length ? thumbs : Array.from({ length: 8 }, () => '')).map((t, i) => (
            <i key={i} style={t ? { backgroundImage: `url(${t})` } : undefined} />
          ))}
        </div>
        <div
          className="tl-range-sel"
          style={{ left: `${(start / safeDuration) * 100}%`, width: `${((end - start) / safeDuration) * 100}%` }}
        />
        <div
          className="tl-range-handle"
          style={{ left: `calc(${(start / safeDuration) * 100}% - 2px)` }}
          onPointerDown={begin('start')}
          onKeyDown={keyDown('start')}
          role="slider"
          aria-label="Trim start"
          aria-valuemin={0}
          aria-valuemax={Math.round((end - minGap) * 100) / 100}
          aria-valuenow={Math.round(start * 100) / 100}
          tabIndex={0}
        />
        <div
          className="tl-range-handle"
          style={{ left: `calc(${(end / safeDuration) * 100}% - 5px)` }}
          onPointerDown={begin('end')}
          onKeyDown={keyDown('end')}
          role="slider"
          aria-label="Trim end"
          aria-valuemin={Math.round((start + minGap) * 100) / 100}
          aria-valuemax={Math.round(safeDuration * 100) / 100}
          aria-valuenow={Math.round(end * 100) / 100}
          tabIndex={0}
        />
      </div>
    </div>
  )
}

export function useFileDrop(onFiles: (files: File[]) => void) {
  const [dragging, setDragging] = useState(false)
  const handlers = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault()
      setDragging(true)
    },
    onDragLeave: () => setDragging(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      setDragging(false)
      onFiles(Array.from(e.dataTransfer.files))
    },
  }
  return { dragging, handlers }
}
