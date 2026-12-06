import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Icon, Spinner, toast } from '../ui/kit'
import { downloadBlob, formatBytes } from '../lib/utils'
import {
  RYF_MAX_BYTES,
  RYF_MIN_PASSPHRASE,
  isRyfError,
} from '../lib/ryf'
import {
  createProjectArchive,
  openProjectArchive,
  ProjectArchiveError,
  type ArchivePhase,
} from './projectArchive'
import { installProjectArchive, useEditorState } from './store'

type Props = {
  mode: 'export' | 'import'
  file?: File
  onClose: () => void
}

const PHASE_COPY: Record<ArchivePhase, string> = {
  packing: 'Packing source media…',
  encrypting: 'Encrypting with PBKDF2…',
  decrypting: 'Decrypting the archive…',
  unpacking: 'Unpacking the project…',
}

function errorText(error: unknown): string {
  if (isRyfError(error) || error instanceof ProjectArchiveError) return error.message
  if (error instanceof Error) return error.message
  return 'Could not finish the project file.'
}

export default function ProjectFileDialog({ mode, file, onClose }: Props) {
  const state = useEditorState()
  const [passphrase, setPassphrase] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [phase, setPhase] = useState<ArchivePhase | null>(null)
  const [error, setError] = useState('')
  const rootRef = useRef<HTMLFormElement>(null)
  const passRef = useRef<HTMLInputElement>(null)
  const busyRef = useRef(false)
  const closeRef = useRef(onClose)

  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])

  useEffect(() => {
    busyRef.current = busy
  }, [busy])

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const focusTimer = window.setTimeout(() => passRef.current?.focus(), 30)
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busyRef.current) {
        event.preventDefault()
        closeRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const root = rootRef.current
      if (!root) return
      const list = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null)
      if (!list.length) return
      const first = list[0]
      const last = list[list.length - 1]
      if (event.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(focusTimer)
      document.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [])

  const sourceFiles = Object.values(state.assets)
  const sourceBytes = sourceFiles.reduce((sum, asset) => sum + asset.file.size, 0)
  const overLimit = sourceBytes > RYF_MAX_BYTES - 2 * 1024 * 1024
  const passReady = passphrase.length >= RYF_MIN_PASSPHRASE
  const canExport = !busy && passReady && passphrase === confirm && !overLimit
  const canImport = !busy && !!file && passphrase.length > 0

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    setError('')

    if (mode === 'export') {
      if (!passReady) {
        setError(`Use at least ${RYF_MIN_PASSPHRASE} characters for the passphrase.`)
        return
      }
      if (passphrase !== confirm) {
        setError('The passphrases do not match.')
        return
      }
      if (overLimit) {
        setError('The source media is too large. Remove unused media to stay under 256 MB.')
        return
      }
    } else {
      if (!file) {
        setError('Choose an .ryf project file first.')
        return
      }
      const hasWork = state.project.clips.length > 0 || Object.keys(state.assets).length > 0
      if (
        hasWork &&
        !window.confirm(
          'Open this project? It will replace the cut and media currently saved in this browser. Export the current project first if you need it.',
        )
      ) {
        return
      }
    }

    setBusy(true)
    try {
      if (mode === 'export') {
        const result = await createProjectArchive(
          state.project,
          state.assets,
          passphrase,
          setPhase,
        )
        downloadBlob(result.blob, result.filename)
        toast(
          `Project saved · ${formatBytes(result.blob.size)} · ${result.fileCount} source file${result.fileCount === 1 ? '' : 's'}`,
        )
      } else {
        const loaded = await openProjectArchive(file!, passphrase, file!.name, setPhase)
        installProjectArchive(loaded)
        toast(
          `Opened ${loaded.project.name} · ${loaded.assets.length} source file${loaded.assets.length === 1 ? '' : 's'}`,
        )
      }
      onClose()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
      setPhase(null)
    }
  }

  return (
    <div
      className="ed-export-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <form
        ref={rootRef}
        className="ed-export pf-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'export' ? 'Export project archive' : 'Import project archive'}
        onSubmit={submit}
      >
        <header className="ed-export-head">
          <div>
            <span className="eyebrow">Project archive · RYF v1</span>
            <h2>{mode === 'export' ? 'Export the whole project' : 'Import a project'}</h2>
          </div>
          <button
            type="button"
            className="ed-export-close"
            onClick={onClose}
            disabled={busy}
            aria-label="Close project archive dialog"
          >
            <Icon name="x" size={17} />
          </button>
        </header>

        <div className="ed-export-body">
          <div className="ed-export-summary">
            <span className="ed-export-thumb" aria-hidden="true">
              <Icon name={mode === 'export' ? 'lock' : 'upload'} size={20} />
            </span>
            <div>
              <b>{mode === 'export' ? state.project.name || 'Untitled cut' : file?.name || 'Choose a .ryf file'}</b>
              <span>
                {mode === 'export'
                  ? `${state.project.aspect} · ${state.project.clips.length} clips · ${sourceFiles.length} source file${sourceFiles.length === 1 ? '' : 's'}`
                  : `${file ? formatBytes(file.size) : 'No file selected'} · encrypted project bundle`}
              </span>
            </div>
            <span className="ed-export-badge">
              <span className="pulse-dot" /> Local
            </span>
          </div>

          <div className="ed-export-note">
            <Icon name="shield" size={14} />
            <span>
              {mode === 'export'
                ? 'The timeline, every imported source file, titles and looks travel together. The archive is sealed in this tab with AES-256-GCM.'
                : 'The archive is decrypted in this tab. The passphrase never leaves the browser and is never stored.'}
            </span>
          </div>

          {mode === 'export' && (
            <div className="pf-size">
              <span>Source media</span>
              <b className={overLimit ? 'pf-over' : undefined}>{formatBytes(sourceBytes)}</b>
              <em>RYF limit 256 MB</em>
            </div>
          )}

          <label className="insp-field pf-field">
            <span>
              Passphrase
              <em className="pf-count">
                {passphrase.length}/{RYF_MIN_PASSPHRASE}
              </em>
            </span>
            <div className="pf-pass">
              <input
                ref={passRef}
                className="insp-input"
                type={show ? 'text' : 'password'}
                value={passphrase}
                onChange={(event) => setPassphrase(event.target.value)}
                autoComplete={mode === 'export' ? 'new-password' : 'current-password'}
                spellCheck={false}
                placeholder={mode === 'export' ? `At least ${RYF_MIN_PASSPHRASE} characters` : 'Passphrase for this archive'}
                disabled={busy}
              />
              <button
                type="button"
                className="pf-show"
                onClick={() => setShow((value) => !value)}
                disabled={busy}
                aria-label={show ? 'Hide passphrase' : 'Show passphrase'}
              >
                {show ? 'Hide' : 'Show'}
              </button>
            </div>
          </label>

          {mode === 'export' && (
            <>
              <label className="insp-field pf-field">
                <span>Confirm passphrase</span>
                <input
                  className="insp-input"
                  type={show ? 'text' : 'password'}
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  autoComplete="new-password"
                  spellCheck={false}
                  placeholder="Type it again"
                  disabled={busy}
                />
              </label>
              <p className="pf-warning">
                <Icon name="info" size={12} /> There is no password recovery. If you forget this passphrase, the archive cannot be opened.
              </p>
            </>
          )}

          {mode === 'import' && (
            <p className="pf-hint">
              Choose the `.ryf` file from your device. Renaming the archive is safe — ReEdit reads its bytes, not its extension.
            </p>
          )}

          {error && <p className="ed-export-error">{error}</p>}

          {busy && (
            <div className="ed-export-progress">
              <div className="ed-export-progress-head">
                <span>
                  <Spinner size={14} /> {phase ? PHASE_COPY[phase] : 'Working…'}
                </span>
              </div>
              <div className="ed-export-bar">
                <i className="pf-indeterminate" />
              </div>
            </div>
          )}
        </div>

        <footer className="ed-export-foot">
          <span className="pf-foot-note">
            <Icon name="cloudOff" size={12} /> .ryf · never uploaded
          </span>
          <button
            className="btn btn-primary ed-export-go"
            type="submit"
            disabled={mode === 'export' ? !canExport : !canImport}
          >
            {busy ? <Spinner size={14} /> : <Icon name={mode === 'export' ? 'download' : 'lock'} size={15} />}
            {busy
              ? mode === 'export'
                ? 'Saving…'
                : 'Opening…'
              : mode === 'export'
                ? 'Export .ryf'
                : 'Open archive'}
          </button>
        </footer>
      </form>
    </div>
  )
}
