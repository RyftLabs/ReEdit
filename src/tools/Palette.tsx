import { useEffect, useMemo, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { downloadBlob, makeCanvas, safeName } from '../lib/utils'
import { Icon, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import { Dropzone, ExportCard, Note, Panel, Stage, useImageFile } from './ui'

const tool = getTool('palette')!

type Swatch = { hex: string; share: number; r: number; g: number; b: number }

function toHex(r: number, g: number, b: number) {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
}

function extractPalette(img: HTMLImageElement, count: number): Swatch[] {
  const size = 140
  const canvas = makeCanvas(size, size)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, 0, 0, size, size)
  const data = ctx.getImageData(0, 0, size, size).data
  const pixels: number[][] = []
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 40) continue
    pixels.push([data[i], data[i + 1], data[i + 2]])
  }
  if (!pixels.length) return []
  // seed centres spread through the pixel list, then Lloyd iterations
  const centres = Array.from({ length: count }, (_, i) => {
    const p = pixels[Math.floor(((i + 0.5) * pixels.length) / count)]
    return [p[0], p[1], p[2]]
  })
  const counts = new Array(count).fill(0)
  for (let iter = 0; iter < 12; iter++) {
    const sums = Array.from({ length: count }, () => [0, 0, 0])
    counts.fill(0)
    for (const p of pixels) {
      let best = 0
      let bestD = Infinity
      for (let c = 0; c < centres.length; c++) {
        const dr = p[0] - centres[c][0]
        const dg = p[1] - centres[c][1]
        const db = p[2] - centres[c][2]
        const d = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11
        if (d < bestD) {
          bestD = d
          best = c
        }
      }
      sums[best][0] += p[0]
      sums[best][1] += p[1]
      sums[best][2] += p[2]
      counts[best]++
    }
    for (let c = 0; c < centres.length; c++) {
      if (counts[c]) centres[c] = sums[c].map((v) => v / counts[c])
    }
  }
  const total = counts.reduce((a, b) => a + b, 0) || 1
  return centres
    .map((c, i) => ({
      hex: toHex(c[0], c[1], c[2]),
      r: Math.round(c[0]),
      g: Math.round(c[1]),
      b: Math.round(c[2]),
      share: counts[i] / total,
    }))
    .filter((s) => s.share > 0.002)
    .sort((a, b) => b.share - a.share)
}

export default function PaletteTool() {
  const { data, load, reset, error } = useImageFile()
  const [count, setCount] = useState(6)
  const [swatches, setSwatches] = useState<Swatch[]>([])
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => {
    if (!data) return
    setSwatches(extractPalette(data.img, count))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, count])

  const copy = async (hex: string) => {
    try {
      await navigator.clipboard.writeText(hex)
      setCopied(hex)
      setTimeout(() => setCopied(null), 1400)
    } catch {
      toast('Clipboard access was blocked by the browser.', { error: true })
    }
  }

  const sheet = useMemo(
    () =>
      swatches.map((s) => `${s.hex}  ${Math.round(s.share * 100)}%  rgb(${s.r}, ${s.g}, ${s.b})`).join('\n'),
    [swatches],
  )

  const downloadSheet = () => {
    if (!swatches.length) return
    const w = 1600
    const h = 900
    const canvas = makeCanvas(w, h)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#0b0b0f'
    ctx.fillRect(0, 0, w, h)
    const n = swatches.length
    const gap = 18
    const cw = (w - 100 - gap * (n - 1)) / n
    const ch = 380
    swatches.forEach((s, i) => {
      const x = 50 + i * (cw + gap)
      ctx.fillStyle = s.hex
      ctx.fillRect(x, 180, cw, ch)
      ctx.fillStyle = 'rgba(255,255,255,0.65)'
      ctx.font = '500 22px Inter, system-ui, sans-serif'
      ctx.fillText(s.hex.toUpperCase(), x, 610)
      ctx.fillStyle = 'rgba(255,255,255,0.35)'
      ctx.font = '400 15px ui-monospace, monospace'
      ctx.fillText(`rgb(${s.r}, ${s.g}, ${s.b})`, x, 642)
      ctx.fillStyle = 'rgba(255,255,255,0.25)'
      ctx.fillText(`${Math.round(s.share * 100)}% of pixels`, x, 668)
    })
    ctx.fillStyle = '#f4f1ea'
    ctx.font = '500 44px Inter, system-ui, sans-serif'
    ctx.fillText('Colour palette', 50, 96)
    ctx.fillStyle = 'rgba(255,255,255,0.4)'
    ctx.font = '400 18px ui-monospace, monospace'
    ctx.fillText('REEDIT · LOCAL COLOUR EXTRACTION', 50, 130)
    canvas.toBlob((blob) => {
      if (blob) downloadBlob(blob, safeName('palette', 'png'))
    }, 'image/png')
  }

  return (
    <ToolPage tool={tool} badges={[{ label: '5–8 swatches', icon: 'palette' }, { label: 'Exports sheet', icon: 'download' }]}>
      <div className="tl-layout">
        <div className="tl-main">
          {!data ? (
            <>
              <Dropzone
                onFiles={(f) => f[0] && load(f[0])}
                accept="image/*"
                title="Drop an image for its palette"
                hint="The strongest colours are clustered locally, with hex codes, RGB values and how much of the frame each one covers."
                formats={['JPG', 'PNG', 'WEBP']}
                icon="palette"
              />
              {error && <Note tone="warn">{error}</Note>}
            </>
          ) : (
            <>
              <Stage
                title={
                  <>
                    <Icon name="palette" size={13} /> {data.file.name}
                  </>
                }
                toolbar={
                  <>
                    <span className="badge">{swatches.length} colours</span>
                    <button className="btn btn-ghost btn-sm" onClick={reset}>
                      <Icon name="x" size={13} /> Replace
                    </button>
                  </>
                }
                footer={
                  <>
                    <span className="tl-info">click any swatch to copy its hex</span>
                    <span className="spacer" />
                    <span>{data.width}×{data.height}</span>
                  </>
                }
              >
                <div style={{ width: '100%', maxWidth: 860 }}>
                  <img
                    src={data.url}
                    alt="Palette source"
                    style={{ width: '100%', maxHeight: '46vh', objectFit: 'contain', borderRadius: 4 }}
                  />
                  <div
                    style={{
                      display: 'flex',
                      marginTop: 12,
                      borderRadius: 10,
                      overflow: 'hidden',
                      border: '1px solid var(--line)',
                      height: 74,
                    }}
                  >
                    {swatches.map((s) => (
                      <button
                        key={s.hex}
                        style={{ background: s.hex, flex: Math.max(0.4, s.share * 10) }}
                        onClick={() => copy(s.hex)}
                        aria-label={`Copy ${s.hex}`}
                        title={`${s.hex} · ${Math.round(s.share * 100)}%`}
                      />
                    ))}
                  </div>
                </div>
              </Stage>
              <Note icon="info">
                Colours are clustered in RGB with perceptual weighting, so dominant surfaces win over
                stray highlights. Copy individually, or export a labelled palette sheet.
              </Note>
            </>
          )}
        </div>

        <aside className="tl-side">
          <Panel title="Palette" icon="droplet" right={copied ? 'copied' : undefined}>
            {swatches.length ? (
              <div className="tl-color-list">
                {swatches.map((s) => (
                  <button key={s.hex} className="tl-color-item" onClick={() => copy(s.hex)}>
                    <i style={{ background: s.hex }} />
                    {s.hex.toUpperCase()}
                    <span className="pct">{Math.round(s.share * 100)}%</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="muted" style={{ fontSize: 12 }}>
                Open an image to cluster its colours.
              </p>
            )}
            <Slider label="Colours" value={count} min={3} max={8} onChange={setCount} />
            <button
              className="btn btn-outline btn-sm"
              onClick={() => copy(sheet)}
              disabled={!swatches.length}
            >
              <Icon name="copy" size={13} /> Copy all as text
            </button>
          </Panel>

          <ExportCard
            filename="reedit-palette"
            onFilename={() => undefined}
            ext="png"
            onExport={downloadSheet}
            disabled={!swatches.length}
            label="Download palette sheet"
          />
        </aside>
      </div>
    </ToolPage>
  )
}
