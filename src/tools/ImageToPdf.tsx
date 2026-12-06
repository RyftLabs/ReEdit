import { useEffect, useRef, useState } from 'react'
import { ToolPage } from '../components/ToolPage'
import { makeJpegPdf, imageFileToJpegPage, PDF_PAGE_SIZES, type PdfPageSize } from '../lib/pdf'
import { downloadBlob, formatBytes, pickFiles } from '../lib/utils'
import { Icon, Slider, toast } from '../ui/kit'
import { getTool } from './catalog'
import { Dropzone, ExportCard, Note, Panel, SelectField, Stage } from './ui'

const tool = getTool('image-to-pdf')!

type Page = { id: string; file: File; url: string }

let pageSeq = 0

export default function ImageToPdfTool() {
  const [pages, setPages] = useState<Page[]>([])
  const [pageSize, setPageSize] = useState<PdfPageSize>('a4')
  const [margin, setMargin] = useState(36)
  const [quality, setQuality] = useState(88)
  const [landscape, setLandscape] = useState(false)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [filename, setFilename] = useState('reedit-document')
  const urls = useRef<string[]>([])

  useEffect(
    () => () => {
      urls.current.forEach((u) => URL.revokeObjectURL(u))
    },
    [],
  )

  const addFiles = (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith('image/'))
    if (!images.length) {
      toast('Add images (JPG, PNG or WebP) to build a PDF.', { error: true })
      return
    }
    const next = images.map((file) => {
      const url = URL.createObjectURL(file)
      urls.current.push(url)
      return { id: `p${++pageSeq}`, file, url }
    })
    setPages((p) => [...p, ...next])
  }

  const move = (index: number, dir: -1 | 1) => {
    setPages((p) => {
      const next = [...p]
      const target = index + dir
      if (target < 0 || target >= next.length) return p
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }

  const remove = (index: number) => {
    setPages((p) => p.filter((_, i) => i !== index))
  }

  const totalBytes = pages.reduce((n, p) => n + p.file.size, 0)

  const build = async () => {
    if (!pages.length) return
    setBusy(true)
    setProgress(0)
    try {
      const images = []
      for (let i = 0; i < pages.length; i++) {
        const page = await imageFileToJpegPage(pages[i].file, 2200, quality / 100)
        images.push(page)
        setProgress((i + 1) / (pages.length + 1))
      }
      const pdf = makeJpegPdf(images, { pageSize, margin, landscape })
      downloadBlob(pdf, `${filename.replace(/\.pdf$/i, '') || 'reedit-document'}.pdf`)
      setProgress(1)
      toast(`PDF ready · ${pages.length} page${pages.length === 1 ? '' : 's'} · ${formatBytes(pdf.size)}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not build the PDF.', { error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <ToolPage
      tool={tool}
      badges={[{ label: 'Multi-page PDF', icon: 'pdf' }, { label: 'No upload', icon: 'shield' }]}
    >
      <div className="tl-layout">
        <div className="tl-main">
          <Stage
            title={
              <>
                <Icon name="pdf" size={13} /> Document builder
              </>
            }
            toolbar={
              <>
                <span className="badge">{pages.length} page{pages.length === 1 ? '' : 's'}</span>
                <button className="btn btn-ghost btn-sm" onClick={() => pickFiles('image/*', true).then(addFiles)}>
                  <Icon name="plus" size={13} /> Add images
                </button>
              </>
            }
            footer={
              <>
                <span className="tl-info">
                  <Icon name="pdf" size={11} /> {pageSize === 'fit' ? 'Fit to image' : pageSize.toUpperCase()}
                  {landscape ? ' · landscape' : ' · portrait'}
                </span>
                <span className="tl-dot" />
                <span>{formatBytes(totalBytes)} of source images</span>
                <span className="spacer" />
                <span>JPEG quality {quality}%</span>
              </>
            }
          >
            {pages.length === 0 ? (
              <div style={{ width: '100%', maxWidth: 620 }}>
                <Dropzone
                  onFiles={addFiles}
                  accept="image/*"
                  multiple
                  title="Drop images to make a PDF"
                  hint="Each image becomes one page, in the order you arrange them. Perfect for scans, receipts, portfolios and photo documents."
                  formats={['JPG', 'PNG', 'WEBP']}
                  icon="pdf"
                />
              </div>
            ) : (
              <div style={{ width: '100%' }}>
                <div className="pdf-pages">
                  {pages.map((page, i) => (
                    <div className="pdf-page" key={page.id}>
                      <span className="num">{String(i + 1).padStart(2, '0')}</span>
                      <img src={page.url} alt={page.file.name} />
                      <div className="ops">
                        <button onClick={() => move(i, -1)} aria-label="Move earlier" disabled={i === 0}>
                          <Icon name="chevronLeft" size={11} />
                        </button>
                        <button onClick={() => move(i, 1)} aria-label="Move later" disabled={i === pages.length - 1}>
                          <Icon name="chevronRight" size={11} />
                        </button>
                        <button onClick={() => remove(i)} aria-label="Remove page">
                          <Icon name="x" size={11} />
                        </button>
                      </div>
                    </div>
                  ))}
                  <button
                    className="pdf-page"
                    style={{ background: 'rgba(255,255,255,0.03)', borderStyle: 'dashed', color: 'var(--muted)' }}
                    onClick={() => pickFiles('image/*', true).then(addFiles)}
                  >
                    <span
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 10.5,
                        aspectRatio: '0.707',
                        justifyContent: 'center',
                      }}
                    >
                      <Icon name="plus" size={20} />
                      Add page
                    </span>
                  </button>
                </div>
              </div>
            )}
          </Stage>
          <Note icon="info">
            Pages are re-encoded to JPEG at up to 2200 px so the PDF stays a reasonable size. Nothing
            is rendered on a server — the PDF file is assembled in this tab.
          </Note>
        </div>

        <aside className="tl-side">
          <Panel title="Page setup" icon="settings">
            <SelectField label="Page size" value={pageSize} onChange={setPageSize} options={PDF_PAGE_SIZES} />
            <label style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 12, color: 'var(--paper-dim)' }}>
              <input
                type="checkbox"
                className="checkbox"
                checked={landscape}
                onChange={(e) => setLandscape(e.target.checked)}
                disabled={pageSize === 'fit'}
              />
              Landscape orientation
            </label>
            <Slider
              label="Margin"
              value={margin}
              min={0}
              max={90}
              onChange={setMargin}
              format={(v) => `${v} pt`}
            />
            <Slider
              label="Image quality"
              value={quality}
              min={50}
              max={96}
              onChange={setQuality}
              format={(v) => `${v}%`}
            />
          </Panel>

          <ExportCard
            filename={filename}
            onFilename={setFilename}
            ext="pdf"
            onExport={build}
            busy={busy}
            progress={progress}
            disabled={!pages.length}
            label={`Build PDF · ${pages.length || 0} page${pages.length === 1 ? '' : 's'}`}
          />
        </aside>
      </div>
    </ToolPage>
  )
}
