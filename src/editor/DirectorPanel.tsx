import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Button, Icon, IconButton, Segmented, Spinner, Toggle, toast } from '../ui/kit'
import { formatShort } from '../lib/utils'
import { projectDuration } from './model'
import {
  applyDirectorPlan,
  buildDirectorPrompt,
  extractDirectorReply,
  type AppendPlacement,
  type DirectorMode,
  type DirectorResult,
} from './director/protocol'
import {
  clearChat,
  loadChat,
  loadPlanSettings,
  newChatId,
  recentHistory,
  saveChat,
  savePlanSettings,
  type DirectorChatMessage,
  type DirectorPlanSettings,
  type DirectorPlanSnapshot,
} from './director/chat'
import PlanPreview from './director/PlanPreview'
import {
  DIRECTOR_PROVIDERS,
  isConnectionReady,
  keyHint,
  providerById,
  requestDirector,
  type DirectorImage,
  type DirectorProvider,
} from './director/providers'
import SavedKeyChips from './settings/SavedKeyChips'
import { saveActiveKey, selectProvider, updateSettings, useSettingsStore } from './settings/store'
import {
  captureVision,
  loadVisionConsent,
  saveVisionConsent,
  visionMediaCount,
  type VisionConsent,
  type VisionFrame,
} from './director/vision'
import { DirectorError } from './director/errors'
import { applyProjectEdit, getState, useEditorState } from './store'

type Phase = 'idle' | 'preparing' | 'working'

const STARTERS = [
  'What is in my footage? Describe each shot and suggest a story.',
  'Plan a 20-second moody teaser with golden-hour looks and a serif title.',
  'Add an animated aurora background behind the intro, then return to the cut.',
  'Make a kinetic title with an SVG star badge and a shimmer reveal.',
  'Generate a 6-second intro: motion graphic, animated SVG and a poster title card.',
  'Give every clip a gentle float and fade, keeping the current cut.',
]

function hintFor(problem: DirectorError): string {
  switch (problem.code) {
    case 'NO_KEY':
      return 'Paste a key from the provider console. It is stored only in this browser if you choose to remember it.'
    case 'AUTH':
      return 'Copy the key again and make sure it has access to the selected model.'
    case 'CORS':
      return 'Some APIs refuse browser calls. Try OpenRouter, Groq, Gemini, or a local OpenAI-compatible endpoint.'
    case 'BAD_JSON':
      return 'The model did not follow the reply format. Try again, or use a stronger model for planning.'
    case 'BAD_PLAN':
      return 'The plan described clips that do not fit this media. Ask for a simpler cut.'
    case 'RATE_LIMIT':
      return 'Wait a moment, switch model, or use another key.'
    case 'NOT_FOUND':
      return 'Check the exact model id — providers rename and retire models often.'
    case 'BAD_URL':
      return 'Use the full base URL, for example https://api.example.com/v1.'
    case 'EMPTY':
      return 'The provider returned nothing usable. Try a different model.'
    default:
      return 'Your timeline is untouched. Adjust the request, provider or model and try again.'
  }
}

function clockLabel(value: number) {
  return formatShort(value)
}

/** Tiny markdown renderer for the model's prose — no HTML, no remote links. */
function inlineMd(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = []
  const pattern = /\*\*([^*]+)\*\*|`([^`]+)`|\*([^*\n]+)\*/g
  let last = 0
  let match: RegExpExecArray | null
  let index = 0
  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index))
    if (match[1]) nodes.push(<strong key={`${keyPrefix}-b${index++}`}>{match[1]}</strong>)
    else if (match[2]) nodes.push(<code key={`${keyPrefix}-c${index++}`}>{match[2]}</code>)
    else if (match[3]) nodes.push(<em key={`${keyPrefix}-i${index++}`}>{match[3]}</em>)
    last = match.index + match[0].length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

function RichText({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/).filter((b) => b.trim())
  return (
    <>
      {blocks.map((block, bi) => {
        const lines = block.split('\n').filter((l) => l.trim())
        const heading = /^#{1,3}\s+/.test(block)
        if (heading) {
          return (
            <p className="dir-md-h" key={bi}>
              {inlineMd(block.replace(/^#{1,3}\s+/, ''), `h${bi}`)}
            </p>
          )
        }
        if (lines.length && lines.every((l) => /^[-*•]\s+/.test(l))) {
          return (
            <ul className="dir-md-list" key={bi}>
              {lines.map((line, li) => (
                <li key={li}>{inlineMd(line.replace(/^[-*•]\s+/, ''), `l${bi}-${li}`)}</li>
              ))}
            </ul>
          )
        }
        return (
          <p key={bi}>
            {lines.map((line, li) => (
              <span key={li}>
                {inlineMd(line, `p${bi}-${li}`)}
                {li < lines.length - 1 ? <br /> : null}
              </span>
            ))}
          </p>
        )
      })}
    </>
  )
}

function planSnapshot(
  json: Record<string, unknown>,
  mode: DirectorMode,
): { plan: DirectorPlanSnapshot; result: DirectorResult } | { error: string } {
  const state = getState()
  try {
    const result = applyDirectorPlan(json, state.project, state.assets, mode)
    const rawSummary = typeof json.summary === 'string' ? json.summary.trim() : ''
    const rawNotes = Array.isArray(json.notes)
      ? json.notes.filter((n): n is string => typeof n === 'string').slice(0, 8)
      : []
    return {
      plan: {
        mode,
        json,
        summary: rawSummary,
        notes: rawNotes,
        addedCount: result.addedClipIds.length,
        baseClipCount: result.baseClipCount,
        duration: result.duration,
        warnings: result.warnings,
      },
      result,
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

/** Applied means the plan's clips are still on the timeline — not just that Apply was pressed once. */
function planIsApplied(message: DirectorChatMessage, clips: { id: string }[]): boolean {
  const ids = message.appliedClipIds
  if (!ids?.length) return false
  const present = new Set(clips.map((clip) => clip.id))
  return ids.every((id) => present.has(id))
}

function PlanCard({
  message,
  onApply,
  onPreview,
  onToggleSection,
  busy,
}: {
  message: DirectorChatMessage
  onApply: (message: DirectorChatMessage) => void
  onPreview: (message: DirectorChatMessage) => void
  onToggleSection: (message: DirectorChatMessage, value: boolean) => void
  busy: boolean
}) {
  const plan = message.plan
  const state = useEditorState()
  const livePlan = useMemo(() => {
    if (!plan) return null
    const next = planSnapshot(plan.json, plan.mode)
    return 'error' in next ? null : next.plan
  }, [plan, state.project, state.assets])
  if (!plan) return null
  const applied = planIsApplied(message, state.project.clips)
  // While a plan is still a proposal, compile it against the live cut so the
  // counts and runtime never go stale after undo or a timeline edit.
  const shown = applied ? plan : livePlan ?? plan
  const clips = Array.isArray(plan.json.clips) ? plan.json.clips : []
  const generatedOnly = !clips.some((clip) => {
    if (!clip || typeof clip !== 'object') return false
    return (clip as Record<string, unknown>).type === 'media'
  })
  const canStartSection = plan.mode === 'append' && generatedOnly
  return (
    <div className={`dir-plan-card ${applied ? 'applied' : ''}`}>
      <header>
        <span className="dir-plan-badge">
          <Icon name={applied ? 'check' : 'layers'} size={12} />
          {applied
            ? 'Applied to the timeline'
            : plan.mode === 'append'
              ? plan.json.absolute === true
                ? 'Proposed addition · at playhead'
                : 'Proposed append · after cut'
              : 'Proposed rebuild'}
        </span>
        <span className="dir-plan-runtime mono">{clockLabel(shown.duration)}</span>
      </header>
      {plan.summary && <p className="dir-plan-summary">{plan.summary}</p>}
      <div className="dir-plan-stats">
        <span><b>{shown.addedCount}</b> {shown.addedCount === 1 ? 'clip' : 'clips'}</span>
        <span><b>{plan.mode === 'append' ? shown.baseClipCount + shown.addedCount : shown.addedCount}</b> total</span>
        <span><b>{shown.warnings.length}</b> editor fixes</span>
      </div>
      {canStartSection && !applied && (
        <label className="dir-plan-section">
          <input
            type="checkbox"
            checked={plan.json.newSection === true}
            onChange={(event) => onToggleSection(message, event.target.checked)}
          />
          <span>
            Start after the cut <em>as its own section</em>
          </span>
        </label>
      )}
      {shown.warnings.length > 0 && (
        <details className="dir-plan-warnings">
          <summary>{shown.warnings.length} adjustment{shown.warnings.length === 1 ? '' : 's'} the editor made</summary>
          <ul>
            {shown.warnings.slice(0, 10).map((warning, i) => (
              <li key={i}>{warning}</li>
            ))}
          </ul>
        </details>
      )}
      <div className="dir-plan-actions">
        <span>One undo step · autosaves locally</span>
        <div className="dir-plan-buttons">
          <Button
            size="sm"
            variant="outline"
            icon="play"
            disabled={busy}
            onClick={() => onPreview(message)}
          >
            Watch preview
          </Button>
          <Button
            size="sm"
            variant={applied ? 'ghost' : 'primary'}
            icon={applied ? 'check' : 'arrowRight'}
            disabled={busy || applied}
            onClick={() => onApply(message)}
          >
            {applied
              ? 'In the cut'
              : plan.mode === 'append'
                ? plan.json.absolute === true
                  ? 'Add at playhead'
                  : 'Append after cut'
                : 'Apply rebuild'}
          </Button>
        </div>
      </div>
    </div>
  )
}

export default function DirectorPanel({
  onClose,
  onOpenLab,
  onOpenSettings,
}: {
  onClose: () => void
  onOpenLab?: () => void
  onOpenSettings?: () => void
}) {
  const state = useEditorState()
  const { settings } = useSettingsStore()
  const setSettings = updateSettings
  const initialPlanSettings = useMemo(() => loadPlanSettings(), [])
  const [planSettings, setPlanSettings] = useState<DirectorPlanSettings>(initialPlanSettings)
  const [messages, setMessages] = useState<DirectorChatMessage[]>(() => loadChat().messages)
  const [draft, setDraft] = useState('')
  const [phase, setPhase] = useState<Phase>('idle')
  const [elapsed, setElapsed] = useState(0)
  const [settingsOpen, setSettingsOpen] = useState(
    () => !settings.apiKey && providerById(settings.provider).key === 'required',
  )
  const [settingsTab, setSettingsTab] = useState<'model' | 'media' | 'plan'>('model')
  const [showKey, setShowKey] = useState(false)
  const [vision, setVision] = useState<VisionConsent>(() => loadVisionConsent())
  const [consentOpen, setConsentOpen] = useState(false)
  const [consentDraft, setConsentDraft] = useState<VisionConsent>(() => loadVisionConsent())
  const [focusComposer, setFocusComposer] = useState(0)
  const [previewState, setPreviewState] = useState<{
    messageId: string
    result: DirectorResult
    base: typeof state.project
    assets: typeof state.assets
  } | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const visionRef = useRef(vision)
  const messagesRef = useRef(messages)
  const provider = providerById(settings.provider)
  const mode = planSettings.mode
  const appendPlacement = planSettings.appendPlacement
  const setMode = (next: DirectorMode) =>
    setPlanSettings((current) => ({ ...current, mode: next }))
  const setAppendPlacement = (next: AppendPlacement) =>
    setPlanSettings((current) => ({ ...current, appendPlacement: next }))
  const latestPlanMessage = [...messages].reverse().find((message) => message.plan) ?? null
  const previewMessage = previewState
    ? messages.find((message) => message.id === previewState.messageId) ?? null
    : null
  const assets = Object.values(state.assets)
  const mediaCount = assets.length
  const currentDuration = projectDuration(state.project)
  const keyReady = isConnectionReady(settings)
  const modelReady = settings.model.trim().length > 0
  const busy = phase !== 'idle'
  const startup = messages.length === 0

  visionRef.current = vision
  messagesRef.current = messages

  useEffect(() => {
    saveChat(messages)
  }, [messages])

  useEffect(() => {
    const reload = () => setMessages(loadChat().messages)
    window.addEventListener('reedit:chat-cleared', reload)
    return () => window.removeEventListener('reedit:chat-cleared', reload)
  }, [])

  useEffect(() => {
    if (settings.activeKeyId) setShowKey(false)
  }, [settings.activeKeyId])

  useEffect(() => {
    savePlanSettings(planSettings)
  }, [planSettings])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (previewState) return
        if (consentOpen) {
          e.preventDefault()
          setConsentOpen(false)
          return
        }
        if (!busy) {
          e.preventDefault()
          handleClose()
        }
        return
      }
      if (e.key !== 'Tab') return
      const root = rootRef.current
      if (!root) return
      const list = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null)
      if (!list.length) return
      const first = list[0]
      const last = list[list.length - 1]
      if (e.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, consentOpen, previewState])

  useEffect(() => {
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const timer = window.setTimeout(() => {
      if (!busy) composerRef.current?.focus()
    }, 60)
    return () => {
      window.clearTimeout(timer)
      document.body.style.overflow = prevOverflow
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!busy) return
    setElapsed(0)
    const started = Date.now()
    const timer = window.setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [busy])

  useEffect(() => {
    const el = logRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: messages.length > 1 ? 'smooth' : 'auto' })
  }, [messages, phase])

  useEffect(() => {
    if (focusComposer > 0) composerRef.current?.focus()
  }, [focusComposer])

  const handleClose = () => {
    abortRef.current?.abort()
    onClose()
  }

  const pickProvider = (next: DirectorProvider) => {
    if (next.id === settings.provider) return
    selectProvider(next.id)
  }

  const grantVision = (consent: VisionConsent) => {
    const next = { ...consent, granted: true }
    visionRef.current = next
    setVision(next)
    saveVisionConsent(next)
    setConsentOpen(false)
    toast('Director can now look at the frames you allow.')
  }

  const revokeVision = () => {
    const next = { ...visionRef.current, granted: false }
    visionRef.current = next
    setVision(next)
    saveVisionConsent(next)
  }

  const pushMessage = (message: DirectorChatMessage) => {
    messagesRef.current = [...messagesRef.current, message]
    setMessages(messagesRef.current)
  }

  const updateMessage = (id: string, patch: Partial<DirectorChatMessage>) => {
    messagesRef.current = messagesRef.current.map((m) => (m.id === id ? { ...m, ...patch } : m))
    setMessages(messagesRef.current)
  }

  /** Compile the plan against the current cut and open a real player for it. */
  const openPreview = (message: DirectorChatMessage) => {
    if (!message.plan) return
    const snapshot = getState()
    try {
      const result = applyDirectorPlan(
        message.plan.json,
        snapshot.project,
        snapshot.assets,
        message.plan.mode,
      )
      setPreviewState({
        messageId: message.id,
        result,
        base: structuredClone(snapshot.project),
        assets: { ...snapshot.assets },
      })
    } catch (error) {
      toast(error instanceof Error ? error.message : 'That plan could not be previewed.', {
        error: true,
      })
    }
  }

  const runTurn = async (textArg?: string, overrideMode?: DirectorMode) => {
    if (busy) return
    const text = (textArg ?? draft).trim()
    if (!text) return
    if (!keyReady) {
      setSettingsOpen(true)
      setSettingsTab('model')
      toast(`Add your ${provider.name} key to start.`, { error: true })
      return
    }
    if (!modelReady) {
      setSettingsOpen(true)
      setSettingsTab('model')
      toast('Choose or type a model name.', { error: true })
      return
    }

    const snapshot = getState()
    const consent = visionRef.current
    const runMode = overrideMode ?? mode
    const history = recentHistory(messagesRef.current)
    const controller = new AbortController()
    abortRef.current = controller
    setDraft('')
    setPhase(consent.granted ? 'preparing' : 'working')

    const hasVisual = snapshot.assets
      ? Object.values(snapshot.assets).some(
          (a) => (a.kind === 'image' && consent.images) || (a.kind === 'video' && consent.videos),
        )
      : false

    let frames: VisionFrame[] = []
    if (consent.granted && hasVisual) {
      try {
        frames = await captureVision(Object.values(snapshot.assets), consent, controller.signal)
      } catch {
        frames = []
      }
    }

    if (controller.signal.aborted) {
      setPhase('idle')
      abortRef.current = null
      return
    }

    const userMessage: DirectorChatMessage = {
      id: newChatId(),
      role: 'user',
      text,
      at: Date.now(),
      mode: runMode,
      attached: frames.map((f) => f.label),
    }
    pushMessage(userMessage)
    setPhase('working')

    const prompt = buildDirectorPrompt({
      project: snapshot.project,
      assets: snapshot.assets,
      brief: text,
      mode: runMode,
      appendPlacement,
      playhead: snapshot.playhead,
      vision: consent.granted && frames.length ? { images: consent.images, videos: consent.videos } : null,
    })
    const images: DirectorImage[] = frames.map((frame) => ({ dataUrl: frame.dataUrl, label: frame.label }))

    try {
      const reply = await requestDirector({
        settings,
        system: prompt.system,
        user: prompt.user,
        history,
        images,
        signal: controller.signal,
      })
      const parsed = extractDirectorReply(reply)
      let plan: DirectorPlanSnapshot | null = null
      let replyText = parsed.reply
      if (parsed.plan) {
        // Rebuild and append are distinct settings. Append can either create a
        // new section after the cut or land at the playhead, and the plan is
        // tagged so the editor never guesses between the two.
        const planned: Record<string, unknown> = { ...parsed.plan }
        if (runMode === 'append') {
          planned.newSection = appendPlacement === 'cut'
          planned.absolute = appendPlacement === 'playhead'
        } else {
          delete planned.newSection
          delete planned.absolute
        }
        const preview = planSnapshot(planned, runMode)
        if ('error' in preview) {
          replyText = `${replyText}\n\nI planned a cut, but the editor could not place it: ${preview.error}\n\nAsk me to try a simpler version.`
        } else {
          plan = preview.plan
        }
      }
      if (!replyText.trim()) {
        replyText = plan ? 'Here is a cut for you to review.' : 'I did not get a usable answer. Try again?'
      }
      const assistantMessage: DirectorChatMessage = {
        id: newChatId(),
        role: 'assistant',
        text: replyText,
        at: Date.now(),
        mode: runMode,
        plan,
        attached: [],
      }
      pushMessage(assistantMessage)
      if (plan && planSettings.autoPreview) openPreview(assistantMessage)
    } catch (error) {
      if (error instanceof DirectorError && error.code === 'ABORTED') {
        /* silent */
      } else if (error instanceof DirectorError) {
        pushMessage({
          id: newChatId(),
          role: 'assistant',
          text: '',
          at: Date.now(),
          mode: runMode,
          error: error.message,
          hint: hintFor(error),
        })
      } else {
        pushMessage({
          id: newChatId(),
          role: 'assistant',
          text: '',
          at: Date.now(),
          mode: runMode,
          error: 'Director could not finish that turn.',
          hint: error instanceof Error ? error.message : String(error),
        })
      }
    } finally {
      abortRef.current = null
      setPhase('idle')
      window.setTimeout(() => composerRef.current?.focus(), 30)
    }
  }

  const togglePlanSection = (message: DirectorChatMessage, value: boolean) => {
    if (!message.plan) return
    const next = planSnapshot(
      { ...message.plan.json, newSection: value, absolute: value ? false : message.plan.json.absolute },
      message.plan.mode,
    )
    if ('error' in next) {
      toast(next.error, { error: true })
      return
    }
    updateMessage(message.id, { plan: next.plan })
  }

  const applyPlan = (message: DirectorChatMessage) => {
    if (!message.plan) return
    const snapshot = getState()
    try {
      const result = applyDirectorPlan(
        message.plan.json,
        snapshot.project,
        snapshot.assets,
        message.plan.mode,
      )
      applyProjectEdit(result.project)
      updateMessage(message.id, {
        appliedAt: Date.now(),
        appliedClipIds: result.addedClipIds,
      })
      if (previewState?.messageId === message.id) setPreviewState(null)
      toast(
        `Director placed ${result.addedClipIds.length} clip${result.addedClipIds.length === 1 ? '' : 's'} · undo with ⌘Z`,
      )
    } catch (error) {
      toast(error instanceof Error ? error.message : 'That plan no longer fits the timeline.', {
        error: true,
      })
    }
  }

  const newThread = () => {
    if (messages.length && !window.confirm('Start a new Director conversation? The timeline is untouched.')) return
    abortRef.current?.abort()
    clearChat()
    messagesRef.current = []
    setMessages([])
    setDraft('')
    setFocusComposer((v) => v + 1)
  }

  const retry = (message: DirectorChatMessage) => {
    const index = messages.findIndex((m) => m.id === message.id)
    const previousUser = [...messages.slice(0, index)].reverse().find((m) => m.role === 'user')
    if (previousUser) void runTurn(previousUser.text, previousUser.mode ?? mode)
  }

  const copyTranscript = async () => {
    const text = messages
      .map((m) => {
        if (m.role === 'user') return `You: ${m.text}`
        if (m.error) return `Director (error): ${m.error} ${m.hint ?? ''}`
        return `Director: ${m.text}${m.plan ? `\n[Proposed ${m.plan.mode} cut, ${m.plan.addedCount} clips]` : ''}`
      })
      .join('\n\n')
    try {
      await navigator.clipboard.writeText(text)
      toast('Conversation copied.')
    } catch {
      toast('Could not copy this conversation.', { error: true })
    }
  }

  const sourceCount = visionMediaCount(assets, vision)
  const visionOn = vision.granted
  return createPortal(
    <div
      className="dir-backdrop"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && handleClose()}
    >
      <div className="dir-shell dir-shell-chat" role="dialog" aria-modal="true" aria-labelledby="director-title" ref={rootRef}>
        <header className="dir-top">
          <div className="dir-brand">
            <span className="dir-mark">
              <Icon name="sparkle" size={18} />
            </span>
            <div>
              <span className="eyebrow">ReEdit · AI edit desk</span>
              <b id="director-title">Director</b>
            </div>
          </div>
          <div className="dir-top-meta">
            <span className="dir-ondevice">
              <span className="pulse-dot" /> Your key · your browser
            </span>
            <span className="dir-provider-pill">
              {provider.name} · {settings.model || 'no model'}
            </span>
            <div className="dir-top-actions">
              <IconButton icon="plus" label="New conversation" onClick={newThread} />
              <IconButton
                icon="play"
                label="Preview the latest plan"
                disabled={!latestPlanMessage}
                onClick={() => latestPlanMessage && openPreview(latestPlanMessage)}
              />
              <IconButton icon="copy" label="Copy conversation" onClick={() => void copyTranscript()} />
              <IconButton
                icon="settings"
                label="Director settings"
                active={settingsOpen}
                onClick={() => setSettingsOpen((v) => !v)}
              />
              {onOpenLab && (
                <button className="dir-lab-btn" onClick={() => { onClose(); onOpenLab() }} title="Open the Motion Lab">
                  <Icon name="wand" size={13} /> Motion lab
                </button>
              )}
              <IconButton icon="x" label="Close Director" onClick={handleClose} disabled={busy} />
            </div>
          </div>
        </header>

        <div className={`dir-chat-shell ${settingsOpen ? '' : 'side-closed'}`}>
          <aside className="dir-side" aria-label="Director settings">
            <div className="dir-side-tabs">
              <button className={settingsTab === 'model' ? 'on' : ''} onClick={() => setSettingsTab('model')}>
                <Icon name="cpu" size={13} /> Model
              </button>
              <button className={settingsTab === 'media' ? 'on' : ''} onClick={() => setSettingsTab('media')}>
                <Icon name="eye" size={13} /> Media
              </button>
              <button className={settingsTab === 'plan' ? 'on' : ''} onClick={() => setSettingsTab('plan')}>
                <Icon name="layers" size={13} /> Plan
              </button>
            </div>

            {settingsTab === 'plan' ? (
              <div className="dir-side-scroll">
                <div className="dir-side-intro">
                  <h3>Two separate decisions</h3>
                  <p>
                    Rebuild replaces the cut. Append keeps it and adds new material. Each plan stores the
                    mode it was made with, so applying can never mix them up.
                  </p>
                </div>
                <div className="dir-mode-cards" role="radiogroup" aria-label="Plan mode">
                  <button
                    type="button"
                    className={`dir-mode-card ${mode === 'rebuild' ? 'on' : ''}`}
                    onClick={() => setMode('rebuild')}
                    role="radio"
                    aria-checked={mode === 'rebuild'}
                  >
                    <span className="dir-mode-icon"><Icon name="rotate" size={15} /></span>
                    <span>
                      <b>Rebuild</b>
                      <em>A plan becomes the whole timeline.</em>
                    </span>
                    {mode === 'rebuild' && <Icon name="check" size={13} />}
                  </button>
                  <button
                    type="button"
                    className={`dir-mode-card ${mode === 'append' ? 'on' : ''}`}
                    onClick={() => setMode('append')}
                    role="radio"
                    aria-checked={mode === 'append'}
                  >
                    <span className="dir-mode-icon"><Icon name="plus" size={15} /></span>
                    <span>
                      <b>Append</b>
                      <em>Keeps the existing cut and adds to it.</em>
                    </span>
                    {mode === 'append' && <Icon name="check" size={13} />}
                  </button>
                </div>

                <div className={`dir-place ${mode === 'append' ? '' : 'is-off'}`}>
                  <span className="dir-side-label">Append lands</span>
                  <button
                    type="button"
                    className={appendPlacement === 'cut' ? 'on' : ''}
                    onClick={() => setAppendPlacement('cut')}
                    disabled={mode !== 'append'}
                    aria-pressed={appendPlacement === 'cut'}
                  >
                    <Icon name="skipForward" size={13} />
                    <span>
                      <b>After the cut</b>
                      <em>A new section at {formatShort(currentDuration)}, existing cut untouched.</em>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={appendPlacement === 'playhead' ? 'on' : ''}
                    onClick={() => setAppendPlacement('playhead')}
                    disabled={mode !== 'append'}
                    aria-pressed={appendPlacement === 'playhead'}
                  >
                    <Icon name="play" size={13} />
                    <span>
                      <b>At the playhead</b>
                      <em>Absolute time ({formatShort(state.playhead)}) on the existing cut.</em>
                    </span>
                  </button>
                </div>

                <Toggle
                  label="Preview every plan"
                  hint={
                    planSettings.autoPreview
                      ? 'The full-cut player opens as soon as a plan arrives.'
                      : 'Plans wait for you to press Watch preview.'
                  }
                  checked={planSettings.autoPreview}
                  onChange={(v) => setPlanSettings((current) => ({ ...current, autoPreview: v }))}
                />

                <div className="dir-capabilities">
                  <span className="eyebrow">Motion Lab access</span>
                  <p>Director can invent and place every generated format, all rendered in this tab.</p>
                  <div>
                    <span>Motion graphics</span>
                    <span>SVG marks</span>
                    <span>SVG animations</span>
                    <span>Poster stills</span>
                    <span>Animated titles</span>
                    <span>Shapes &amp; effects</span>
                  </div>
                </div>

                <Button
                  block
                  variant="outline"
                  icon="play"
                  disabled={!latestPlanMessage}
                  onClick={() => latestPlanMessage && openPreview(latestPlanMessage)}
                >
                  Preview the latest plan
                </Button>
                <div className="dir-side-note">
                  <Icon name="info" size={12} />
                  <p>
                    The preview compiles the same project Apply would create, including the append shift
                    and every generated clip. Nothing touches the timeline until you apply.
                  </p>
                </div>
              </div>
            ) : settingsTab === 'model' ? (
              <div className="dir-side-scroll">
                <div className="dir-side-intro">
                  <h3>Bring your own model</h3>
                  <p>The key goes only to the provider you pick. Director has no ReEdit server.</p>
                  {onOpenSettings && (
                    <button type="button" className="dir-link dir-settings-link" onClick={onOpenSettings}>
                      <Icon name="sliders" size={12} /> Settings &amp; API keys
                    </button>
                  )}
                </div>
                <div className="dir-providers" role="group" aria-label="AI provider">
                  {DIRECTOR_PROVIDERS.map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      className={`dir-provider ${settings.provider === p.id ? 'on' : ''}`}
                      onClick={() => pickProvider(p)}
                      aria-pressed={settings.provider === p.id}
                    >
                      <span className="dir-provider-dot" />
                      <b>{p.name}</b>
                      <em>{p.blurb}</em>
                    </button>
                  ))}
                </div>

                <SavedKeyChips onManage={onOpenSettings} />

                <div className="dir-field">
                  <div className="dir-label-row">
                    <label htmlFor="director-key">
                      API key {settings.activeKeyId ? <em>saved</em> : provider.key === 'none' ? <em>not needed</em> : provider.key === 'optional' ? <em>optional</em> : null}
                    </label>
                    {provider.keyUrl && (
                      <a className="dir-link" href={provider.keyUrl} target="_blank" rel="noreferrer">
                        Get a key <Icon name="arrowUpRight" size={11} />
                      </a>
                    )}
                  </div>
                  <div className="dir-input-wrap">
                    <Icon name="lock" size={14} />
                    <input
                      id="director-key"
                      type={!settings.activeKeyId && showKey ? 'text' : 'password'}
                      value={settings.apiKey}
                      onChange={(e) =>
                        setSettings({ ...settings, apiKey: e.target.value, activeKeyId: undefined })
                      }
                      placeholder={provider.key === 'none' ? 'Local endpoint — no key' : `Paste your ${provider.name} key`}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    {!settings.activeKeyId && (
                      <button
                        type="button"
                        className="dir-input-action"
                        onClick={() => setShowKey((v) => !v)}
                        aria-label={showKey ? 'Hide API key' : 'Show API key'}
                      >
                        <Icon name="eye" size={14} />
                      </button>
                    )}
                    {settings.apiKey && (
                      <button
                        type="button"
                        className="dir-input-action"
                        onClick={() => setSettings({ ...settings, apiKey: '', activeKeyId: undefined })}
                        aria-label="Forget API key"
                        title={`Forget ${keyHint(settings.apiKey)}`}
                      >
                        <Icon name="x" size={13} />
                      </button>
                    )}
                  </div>
                  {settings.apiKey.trim() && !settings.activeKeyId && (
                    <button
                      type="button"
                      className="dir-save-key"
                      onClick={() => {
                        const saved = saveActiveKey()
                        if (saved) toast(`Saved ${saved.label}`)
                      }}
                    >
                      <Icon name="lock" size={12} /> Save this key for quick switching
                    </button>
                  )}
                  <p className="dir-hint">
                    {provider.local
                      ? 'Ollama and LM Studio run on your machine. An https page cannot call http://localhost — run ReEdit locally or use an https tunnel.'
                      : 'Never uploaded, logged or sent anywhere except the provider above.'}
                  </p>
                </div>

                <div className="dir-field">
                  <label htmlFor="director-model">Model</label>
                  <input
                    id="director-model"
                    className="dir-input"
                    list="director-models"
                    value={settings.model}
                    onChange={(e) => setSettings({ ...settings, model: e.target.value })}
                    placeholder="Type any model id"
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <datalist id="director-models">
                    {provider.models.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                  {provider.models.length > 0 && (
                    <div className="dir-model-chips">
                      {provider.models.slice(0, 4).map((m) => (
                        <button
                          type="button"
                          key={m}
                          className={settings.model === m ? 'on' : ''}
                          onClick={() => setSettings({ ...settings, model: m })}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {provider.id === 'custom' || provider.id === 'ollama' ? (
                  <div className="dir-field">
                    <label htmlFor="director-base">API base URL</label>
                    <input
                      id="director-base"
                      className="dir-input"
                      value={settings.baseUrl}
                      onChange={(e) => setSettings({ ...settings, baseUrl: e.target.value })}
                      placeholder="https://api.example.com/v1"
                      spellCheck={false}
                      autoComplete="off"
                    />
                    <p className="dir-hint">OpenAI-compatible: /chat/completions is appended automatically.</p>
                  </div>
                ) : (
                  <details className="dir-advanced">
                    <summary>Advanced endpoint</summary>
                    <div className="dir-field">
                      <label htmlFor="director-base">API base URL</label>
                      <input
                        id="director-base"
                        className="dir-input"
                        value={settings.baseUrl}
                        onChange={(e) => setSettings({ ...settings, baseUrl: e.target.value })}
                        spellCheck={false}
                        autoComplete="off"
                      />
                      <p className="dir-hint">Point this at a proxy or gateway if the provider blocks browser requests.</p>
                    </div>
                  </details>
                )}

                <Toggle
                  label="Remember on this device"
                  hint={settings.remember ? 'Settings stay in this browser’s local storage.' : 'In memory only — a reload clears this connection.'}
                  checked={settings.remember}
                  onChange={(v) => setSettings({ ...settings, remember: v })}
                />

                <div className="dir-side-note">
                  <Icon name="shield" size={12} />
                  <p>ReEdit has no account, no server and no telemetry. The only network call is the one you configure here.</p>
                </div>
              </div>
            ) : (
              <div className="dir-side-scroll">
                <div className="dir-side-intro">
                  <h3>Let Director look</h3>
                  <p>
                    Director can ask to see small frames of your images and videos. Nothing is read until you allow
                    it, and the originals never leave this tab.
                  </p>
                </div>
                <div className={`dir-vision-card ${visionOn ? 'on' : ''}`}>
                  <div className="dir-vision-head">
                    <span className="dir-vision-icon"><Icon name="eye" size={18} /></span>
                    <div>
                      <b>{visionOn ? 'Media access is on' : 'Media access is off'}</b>
                      <em>
                        {visionOn
                          ? `${sourceCount.images} image${sourceCount.images === 1 ? '' : 's'} · ${sourceCount.videos} video${sourceCount.videos === 1 ? '' : 's'} available`
                          : 'Director plans from names and durations only'}
                      </em>
                    </div>
                  </div>
                  <p className="dir-vision-copy">
                    With access, up to {sourceCount.frames || 8} downscaled JPEG frames are attached to the message you
                    send. Full videos are never uploaded, and no audio is ever sent.
                  </p>
                  <div className="dir-vision-facts">
                    <span><Icon name="image" size={12} /> Stills: one 640px frame each</span>
                    <span><Icon name="film" size={12} /> Videos: two 640px frames each</span>
                    <span><Icon name="cloudOff" size={12} /> Frames go only to {provider.name}</span>
                  </div>
                  {visionOn ? (
                    <div className="dir-vision-actions">
                      <Button variant="outline" size="sm" icon="eye" onClick={() => { setConsentDraft({ ...vision, granted: false }); setConsentOpen(true) }}>
                        Change what it sees
                      </Button>
                      <Button variant="ghost" size="sm" icon="lock" onClick={revokeVision}>
                        Revoke access
                      </Button>
                    </div>
                  ) : (
                    <Button
                      variant="primary"
                      size="sm"
                      block
                      icon="eye"
                      onClick={() => {
                        setConsentDraft({ ...vision, granted: false })
                        setConsentOpen(true)
                      }}
                    >
                      Ask me first
                    </Button>
                  )}
                </div>
                <div className="dir-context-card">
                  <span className="eyebrow">Current context</span>
                  <div>
                    <span>Media</span>
                    <b>{mediaCount} asset{mediaCount === 1 ? '' : 's'}</b>
                  </div>
                  <div>
                    <span>Timeline</span>
                    <b>{state.project.clips.length} clips · {formatShort(currentDuration)}</b>
                  </div>
                  <div>
                    <span>Project</span>
                    <b>{state.project.name} · {state.project.aspect}</b>
                  </div>
                </div>
                <div className="dir-side-note">
                  <Icon name="info" size={12} />
                  <p>
                    Frames are generated in this tab every turn and are not saved to the conversation. Turning access
                    off stops them immediately.
                  </p>
                </div>
              </div>
            )}
          </aside>

          <main className="dir-chat">
            <div className="dir-chat-log" ref={logRef} aria-live="polite">
              {startup && (
                <div className="dir-welcome">
                  <span className="dir-orbit" aria-hidden="true">
                    <i />
                    <span><Icon name="sparkle" size={24} /></span>
                  </span>
                  <span className="eyebrow">Director · creative partner</span>
                  <h2>Talk about the cut.<br />Then watch it happen.</h2>
                  <p>
                    This is a real conversation, saved on this device. Ask what is in your footage, shape an idea,
                    then ask for a cut — or ask Director to generate motion graphics, animated SVG, poster stills
                    and titles with the full Motion Lab. Every plan can be watched before you apply it.
                  </p>
                  <div className="dir-welcome-starters">
                    {STARTERS.map((starter) => (
                      <button key={starter} onClick={() => { setDraft(starter); setFocusComposer((v) => v + 1) }}>
                        <Icon name="arrowRight" size={12} />
                        {starter}
                      </button>
                    ))}
                  </div>
                  <div className="dir-welcome-facts">
                    <span><Icon name="cpu" size={12} /> {keyReady ? provider.name : 'Connect a model'}</span>
                    <span><Icon name="eye" size={12} /> {visionOn ? 'Can look at frames' : 'Cannot see media yet'}</span>
                    <span><Icon name="wand" size={12} /> Full Motion Lab access</span>
                    <span><Icon name="layers" size={12} /> {mediaCount} assets · {state.project.clips.length} clips</span>
                  </div>
                  {!keyReady && (
                    <Button variant="primary" icon="settings" onClick={() => { setSettingsOpen(true); setSettingsTab('model') }}>
                      Connect a model to begin
                    </Button>
                  )}
                </div>
              )}

              {messages.map((message) => {
                if (message.role === 'user') {
                  return (
                    <article key={message.id} className="dir-msg user">
                      <div className="dir-msg-meta">
                        <span className="dir-msg-who">You</span>
                        <span className="dir-msg-mode">{message.mode === 'append' ? 'Append' : 'Rebuild'}</span>
                      </div>
                      <div className="dir-bubble">
                        <RichText text={message.text} />
                      </div>
                      {message.attached && message.attached.length > 0 && (
                        <div className="dir-attached">
                          <Icon name="eye" size={11} />
                          <span>Looked at {message.attached.length} frame{message.attached.length === 1 ? '' : 's'}</span>
                          <em>{message.attached.slice(0, 3).join(' · ')}{message.attached.length > 3 ? ' …' : ''}</em>
                        </div>
                      )}
                    </article>
                  )
                }
                return (
                  <article key={message.id} className="dir-msg assistant">
                    <div className="dir-msg-meta">
                      <span className="dir-msg-who"><span className="dir-msg-mark"><Icon name="sparkle" size={10} /></span> Director</span>
                      <span className="dir-msg-time">{new Date(message.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                    {message.error ? (
                      <div className="dir-bubble error">
                        <b><Icon name="info" size={13} /> {message.error}</b>
                        {message.hint && <p>{message.hint}</p>}
                        <button className="dir-inline-retry" onClick={() => retry(message)}>
                          <Icon name="rotate" size={12} /> Try that turn again
                        </button>
                      </div>
                    ) : (
                      <div className="dir-bubble">
                        <RichText text={message.text} />
                        <PlanCard
                          message={message}
                          onApply={applyPlan}
                          onPreview={openPreview}
                          onToggleSection={togglePlanSection}
                          busy={busy}
                        />
                      </div>
                    )}
                  </article>
                )
              })}

              {busy && (
                <article className="dir-msg assistant working">
                  <div className="dir-msg-meta">
                    <span className="dir-msg-who"><span className="dir-msg-mark"><Spinner size={10} /></span> Director</span>
                  </div>
                  <div className="dir-thinking">
                    <span className="dir-thinking-dots"><i /><i /><i /></span>
                    <div>
                      <b>{phase === 'preparing' ? 'Looking at your frames…' : 'Thinking about the cut…'}</b>
                      <em>
                        {phase === 'preparing'
                          ? 'Downscaling a few stills in this tab. Originals stay here.'
                          : `${provider.name} · ${settings.model} · ${elapsed}s`}
                      </em>
                    </div>
                    {phase === 'working' && <button onClick={() => abortRef.current?.abort()}>Stop</button>}
                  </div>
                </article>
              )}
            </div>

            <div className="dir-composer">
              <div className="dir-composer-top">
                <Segmented<DirectorMode>
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: 'rebuild', label: 'Rebuild' },
                    { value: 'append', label: 'Append' },
                  ]}
                />
                <button
                  className={`dir-vision-chip ${visionOn ? 'on' : ''}`}
                  onClick={() => {
                    if (visionOn) {
                      revokeVision()
                      toast('Director can no longer see your media.')
                    } else {
                      setConsentDraft({ ...vision })
                      setConsentOpen(true)
                    }
                  }}
                  title={visionOn ? 'Stop sharing frames with Director' : 'Ask Director to look at your media'}
                >
                  <Icon name={visionOn ? 'eye' : 'cloudOff'} size={12} />
                  {visionOn ? 'Sees media' : 'See media'}
                </button>
                <span className="dir-composer-context mono">
                  {mediaCount} assets · {state.project.clips.length} clips · {formatShort(currentDuration)}
                </span>
              </div>
              <div className="dir-composer-box">
                <textarea
                  ref={composerRef}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      void runTurn()
                    }
                  }}
                  rows={2}
                  placeholder={
                    keyReady
                      ? visionOn
                        ? 'Ask what is in the footage, or describe the cut you want…'
                        : 'Describe the cut, ask for ideas, or turn on See media…'
                      : provider.id === 'custom' && !settings.baseUrl.trim()
                        ? 'Add the API base URL in Settings to start talking to Director…'
                        : `Add your ${provider.name} key to start talking to Director…`
                  }
                  aria-label="Message Director"
                />
                {busy ? (
                  <button className="dir-send stop" onClick={() => abortRef.current?.abort()} aria-label="Stop Director">
                    <Icon name="stop" size={15} />
                  </button>
                ) : (
                  <button
                    className="dir-send"
                    onClick={() => void runTurn()}
                    disabled={!draft.trim() || !keyReady || !modelReady}
                    aria-label="Send message"
                  >
                    <Icon name="arrowRight" size={17} />
                  </button>
                )}
              </div>
              <div className="dir-composer-foot">
                <span>
                  {mode === 'append'
                    ? appendPlacement === 'cut'
                      ? `New section lands after ${formatShort(currentDuration)} · existing cut stays`
                      : `New material lands at the playhead (${formatShort(state.playhead)})`
                    : 'A plan replaces the timeline only when you click Apply'}
                </span>
                <span>Enter to send · Shift+Enter for a new line</span>
              </div>
            </div>
          </main>
        </div>

        <footer className="dir-foot">
          <span><Icon name="shield" size={11} /> No ReEdit server. No account. No uploads.</span>
          <span>Director v2 · conversation + plans · {DIRECTOR_PROVIDERS.length} providers</span>
        </footer>

        {consentOpen && (
          <div className="dir-consent-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setConsentOpen(false)}>
            <div className="dir-consent" role="dialog" aria-modal="true" aria-labelledby="dir-consent-title">
              <span className="dir-consent-icon"><Icon name="eye" size={22} /></span>
              <span className="eyebrow">Permission · media access</span>
              <h2 id="dir-consent-title">Can Director look at your media?</h2>
              <p>
                To talk about what is actually in your footage, Director needs to see a few small frames. It will send
                them to <b>{provider.name}</b> with the message you write. Nothing is sent until you ask a question.
              </p>
              <div className="dir-consent-list">
                <button
                  className={`dir-consent-row ${consentDraft.images ? 'on' : ''}`}
                  onClick={() => setConsentDraft({ ...consentDraft, images: !consentDraft.images })}
                  aria-pressed={consentDraft.images}
                >
                  <span className="dir-consent-check"><Icon name={consentDraft.images ? 'check' : 'plus'} size={12} /></span>
                  <span>
                    <b>Images</b>
                    <em>{sourceCount.images} still{sourceCount.images === 1 ? '' : 's'} · one 640px frame each</em>
                  </span>
                </button>
                <button
                  className={`dir-consent-row ${consentDraft.videos ? 'on' : ''}`}
                  onClick={() => setConsentDraft({ ...consentDraft, videos: !consentDraft.videos })}
                  aria-pressed={consentDraft.videos}
                >
                  <span className="dir-consent-check"><Icon name={consentDraft.videos ? 'check' : 'plus'} size={12} /></span>
                  <span>
                    <b>Videos</b>
                    <em>{sourceCount.videos} video{sourceCount.videos === 1 ? '' : 's'} · two frames each, never the file</em>
                  </span>
                </button>
              </div>
              <ul className="dir-consent-facts">
                <li><Icon name="cpu" size={12} /> Frames are made here, downscaled and compressed.</li>
                <li><Icon name="film" size={12} /> No full video, no audio, no originals are ever uploaded.</li>
                <li><Icon name="lock" size={12} /> You can revoke access at any time in Director settings.</li>
              </ul>
              <Toggle
                label="Remember this choice"
                hint={consentDraft.remember ? 'Stored in this browser only.' : 'Used for this tab only.'}
                checked={consentDraft.remember}
                onChange={(v) => setConsentDraft({ ...consentDraft, remember: v })}
              />
              <div className="dir-consent-actions">
                <Button variant="ghost" onClick={() => setConsentOpen(false)}>Not now</Button>
                <Button
                  variant="primary"
                  icon="eye"
                  disabled={!consentDraft.images && !consentDraft.videos}
                  onClick={() => {
                    const next = {
                      ...consentDraft,
                      granted: true,
                      remember: consentDraft.remember,
                    }
                    grantVision(next)
                  }}
                >
                  Allow Director to look
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      {previewState && previewMessage?.plan && (
        <PlanPreview
          result={previewState.result}
          base={previewState.base}
          assets={previewState.assets}
          mode={previewMessage.plan.mode}
          summary={previewMessage.plan.summary}
          applied={planIsApplied(previewMessage, state.project.clips)}
          onApply={() => applyPlan(previewMessage)}
          onClose={() => setPreviewState(null)}
        />
      )}
    </div>,
    document.body,
  )
}
