'use client'

import {repTemplates} from '@/lib/rep-templates'
import { WhatsAppHistory } from './WhatsAppHistory'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  CheckCircle2,
  Copy,
  Linkedin,
  LoaderCircle,
  Mail,
  MessageCircle,
  PhoneCall,
  Sparkles,
  X,
} from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { channelBlocked } from '@/lib/channel-preferences'
import { hasTaskContact, hasWorkContact } from '@/lib/work-contact'
import { clearReview, tabReviews, type ReturnTicket } from '@/lib/channel-review'
import { replyDraft } from '@/lib/draft-asks'
import { exampleDraft } from '@/lib/example-draft'
import { chooseCase } from '@/lib/conversation-kit'
import { productReview } from '@/lib/inbound-evidence'
import { canPrepare as eligibleForPrep, reviewTaskNote } from '@/lib/prep-eligibility'
import { safeLinkedInProfileUrl } from '@/lib/linkedin-profile'
import { publicAtsLink } from '@/lib/workspace-ats-fields'
import { maqsamPhone } from '@/lib/maqsam-phone'
import { isNumberOwner } from '@/lib/workspace-numbers'
import {
  channelUrl,
  repLabel,
  templates,
  type Channel,
  type DraftSet,
  type OutreachLanguage,
} from '@/lib/outreach-copy'
import { privateBriefText } from '@/lib/private-brief'
import type { ManagerMode } from '@/lib/rep-view'
import type { WorkspaceTask } from '@/lib/workspace-task-types'
import { ExternalAction, ExternalOutreach, type PendingMessage } from '@/components/ExternalOutreach'
import { OutreachContext } from '@/components/OutreachContext'
import { MaqsamCallButton } from '@/components/MaqsamCallButton'
import { ReturnedMessage } from '@/components/ReturnedMessage'
import { invitationRestriction, WorkspaceScheduler } from '@/components/WorkspaceScheduler'
import type { Task, Person } from './queue'
import LeadStatus from './LeadStatus'
import { WorkspaceGmail } from '@/components/WorkspaceGmail'
import { WorkspaceLog } from '@/components/WorkspaceLog'
import { TrialRecovery } from '@/components/TrialRecovery'
import { isRecoveryReminder, supportsTaskCall } from '@/lib/workspace-call-source'
import { callAttemptLabel, canRecoverContact } from '@/lib/worklist-sequence'
import { summarizeTrials } from '@/lib/trial-sequence'
import type { ReceiptUpdate } from '@/lib/mail-repair'
import { CommentField, SyncedComment, useCallComment } from '@/components/CallComment'
import { FindPhone } from '@/components/FindPhone'
import { HiringEditor } from '@/components/HiringBrief'
import { hiringBrief, firstTouch, hiringDraft } from '@/lib/recruiting-brief'
import { MessageCoach } from '@/components/MessageCoach'
import { defaultOpening, messageOption } from '@/lib/message-options'
import sharedTools from '@/components/WorkspaceTools.module.css'
import type { WorkSession } from './Gate'
import { ContactBrief, readGeneration, type Generation, type Prep } from './ContactPrep'
import { DraftExtras, useDraftExtras } from './DraftExtras'
import s from './Outreach.module.css'

const channels = { Call: 'call', Email: 'email', LinkedIn: 'linkedin', WhatsApp: 'whatsapp' } as const
const icons = { call: PhoneCall, email: Mail, linkedin: Linkedin, whatsapp: MessageCircle }
const channelNames = { call: 'Call', email: 'Email', linkedin: 'LinkedIn', whatsapp: 'WhatsApp' } as const
type Props = {
  session: WorkSession
  companyStatus?: string
  prep?: Prep
  seed?: { lang: OutreachLanguage; draft: Partial<DraftSet> }
  task: WorkspaceTask
  channel: keyof typeof channels
  close: () => void
  onLogged: (complete: boolean, channel: keyof typeof channels, reused?: boolean) => void
  onReceipt?: ReceiptUpdate
  onQueueChange?: () => void
  flow?: {
    row: Task
    person?: Person
    position: number
    total: number
    loadingMore: boolean
    complete?: () => Promise<void>
    status?: (value: string) => Promise<void>
  }
  next?: () => void
  followUp?: () => void
  editingFollowUp?: boolean
  followUpSaved?: string
}
type OpenMessage = ReturnTicket & { active?: PendingMessage }
type Draft = { text: DraftSet; source?: Generation; edited?: boolean; held?: Channel[]; changes?: Channel[] }

function restricted(task: WorkspaceTask, session: WorkSession) {
  if (session.actor === 'demo') return 'This sample has no access to live outreach.'
  if (
    task.owner !== session.owner ||
    !['NOT_STARTED', 'IN_PROGRESS', 'WAITING', 'DEFERRED'].includes(task.status)
  )
    return 'Refresh the worklist and check the task owner and status.'
  if (task.ownershipReason) return task.ownershipReason
  if (task.ownershipConflict)
    return 'Another SDR owns this contact or company. Continue with the next task.'
  if (!hasTaskContact(task) || !task.id)
    return 'Link a contact and company to this task in HubSpot first.'
  if (task.doNotContact !== false || task.workspaceStop)
    return 'Outreach is stopped for this contact. Review their preferences in HubSpot.'
  if (reviewTaskNote(task))
    return 'Check the task note for a contact restriction or wrong number before continuing.'
  if (task.trials?.replied || task.trials?.evidenceUnavailable)
    return 'Outreach is paused. Review the reply in Contact tools on this profile.'
  if (
    task.trials?.wrong ||
    task.trials?.exhausted ||
    isRecoveryReminder(task)
  )
    return 'This sequence has stopped. Check the number and attempts before continuing.'
  if (productReview(task.form, task.owner))
    return 'Check the requested product in Contact tools on this profile first.'
  if (/@(?:[a-z0-9-]+\.)*(?:talentera\.com|evalufy\.com|bayt\.net|bayt\.com)$/i.test(task.email))
    return 'Outreach to an internal work address is unavailable.'
  return ''
}

function unavailable(task: WorkspaceTask, channel: Channel) {
  if (channelBlocked(task, channel)) return 'This channel is restricted by the contact’s preferences.'
  if (channel === 'call' && !supportsTaskCall(task))
    return 'Verify the contact and company for this task in HubSpot before calling.'
  if ((channel === 'whatsapp' || channel === 'call') && !maqsamPhone(task.phone, task.country))
    return 'Add a valid international phone number in HubSpot first.'
  if (
    channel === 'linkedin' &&
    !safeLinkedInProfileUrl(task.linkedin).startsWith('https://www.linkedin.com/in/')
  )
    return 'Add a LinkedIn member profile in HubSpot first.'
  if (channel === 'email' && !task.email) return 'Add a verified email address in HubSpot first.'
  return ''
}

export function readyForFocus(task: WorkspaceTask, session: WorkSession, kind: keyof typeof channels) {
  if (session.actor === 'demo') return true
  return (
    hasWorkContact(task) &&
    !restricted(task, session) &&
    !unavailable(task, channels[kind]) &&
    (kind !== 'WhatsApp' || task.whatsappOptIn) &&
    (kind !== 'Email' || task.mailReceipt !== 'logged')
  )
}

export function canResearch(task: WorkspaceTask, session: WorkSession) {
  if (!session.ai || session.guest || session.actor === 'demo' ||
      !eligibleForPrep(task) || !hasWorkContact(task) || restricted(task, session) ||
      task.mailReceipt && task.mailReceipt !== 'logged' ||
      tabReviews(task, session.actor === 'manager' ? 'live' : undefined).length) return false
  return true
}

export function canPrepare(task: WorkspaceTask, session: WorkSession) {
  if (!session.autoPrep || session.preview || !canResearch(task,session)) return false
  return (Object.keys(channels) as (keyof typeof channels)[]).some((kind) => {
    const c = channels[kind]
    return readyForFocus(task, session, kind) && (c === 'call' || !task.trials?.[c])
  })
}

function fallback(task: WorkspaceTask, lang: OutreachLanguage): Draft {
  const text = replyDraft(task, lang, templates(task, lang))
  // Only start with a new opening on a fresh outbound task. Preserve the
  // existing templates for inbound requests, follow-ups and uncertain history.
  if (
    task.kind === 'new' &&
    task.lastContacted === '' &&
    !task.onlineSource &&
    !task.form &&
    !task.recentInbound &&
    !task.trials?.connected &&
    !task.trials?.attempts &&
    !task.trials?.email &&
    !task.trials?.linkedin &&
    !task.trials?.whatsapp
  ) {
    for (const channel of ['email', 'linkedin', 'whatsapp'] as const) {
      const choice = messageOption(
        task,
        channel,
        lang,
        defaultOpening(task, channel),
        channel === 'linkedin' ? 'process' : 'example',
        channel === 'email',
      )
      text[channel] = choice.body
      if (channel === 'email') text.subject = choice.subject
    }
  }
  const brief = hiringBrief(task)
  if (brief && firstTouch(task) && (brief.job || brief.noted)) {
    for (const c of ['call', 'email', 'whatsapp', 'linkedin'] as const) {
      const d = hiringDraft(task, brief, lang, c)
      text[c] = d.body
      if (c === 'email') text.subject = d.subject
    }
  }
  return { text }
}

export default function Outreach(props: Props) {
  const { task, session } = props
  // A new recipient, changed permissions, or a switch out of preview must
  // never inherit another contact’s draft, consent or outstanding handoff.
  const key = JSON.stringify([
    session.actor,
    session.owner,
    session.preview,
    task.id,
    task.companyId,
    task.contactId,
    task.phone,
    task.linkedin,
    task.email,
    task.whatsappOptIn,
    task.whatsappDeclined,
    task.workspaceChannels,
  ])
  return (
    <OutreachDialog
      key={key}
      {...props}
      session={session.actor === 'demo' ? { ...session, preview: true, ai: false } : session}
    />
  )
}

function PracticeCall({ complete }: { complete: () => void }) {
  const [comment, edit] = useState('')
  const [phase, stage] = useState<'ready' | 'ring' | 'end'>('ready')
  const [elapsed, setElapsed] = useState(0)
  const [outcome, choose] = useState('')
  useEffect(() => {
    if (phase !== 'ring') return
    const start = Date.now()
    const interval = window.setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 500)
    return () => window.clearInterval(interval)
  }, [phase])
  const timer = [Math.floor(elapsed / 60), elapsed % 60].map((n) => String(n).padStart(2, '0')).join(':')
  return (
    <section className={s.practice} aria-label="Practice call">
      {phase === 'ready' && (
        <button type="button" className={s.practiceAction} onClick={() => stage('ring')}>
          <PhoneCall size={16} />
          Start practice call
        </button>
      )}
      {phase === 'ring' && (
        <>
          <div className={s.wave} aria-hidden>
            {Array.from({ length: 16 }, (_, i) => (
              <i
                key={i}
                style={{
                  animationDuration: 0.35 + 0.4 * Math.abs(Math.cos(i * 5)) + 's',
                  animationDelay: -i * 0.12 + 's',
                }}
              />
            ))}
          </div>
          <span role="timer">Simulated call · {timer}</span>
          <button type="button" className={s.end} onClick={() => stage('end')}>
            End call
          </button>
        </>
      )}
      {phase === 'end' && (
        <>
          <strong>Practice outcome · {timer}</strong>
          <div role="group" aria-label="Practice call outcome">
            {['Connected', 'No answer', 'Busy', 'Voicemail', 'Wrong number'].map((item) => (
              <button type="button" key={item} onClick={() => choose(item)} aria-pressed={item === outcome}>
                {item}
              </button>
            ))}
          </div>
          <CommentField value={comment} onChange={edit} disabled={false} practice />
          <button type="button" className={s.practiceAction} disabled={!outcome} onClick={complete}>
            <CheckCircle2 size={16} />
            Complete sample task
          </button>
        </>
      )}
    </section>
  )
}

function OutreachDialog({ session, task: original, channel, close, onLogged, onReceipt, onQueueChange, flow, next, followUp, editingFollowUp, followUpSaved, prep, seed, companyStatus }: Props) {
  const [verifiedPhone, setVerifiedPhone] = useState('')
  const [assignmentChanged, setAssignmentChanged] = useState(false)
  const opened = verifiedPhone ? { ...original, phone: verifiedPhone } : original
  // The queue refresh is asynchronous. Stop on this contact immediately when
  // the confirmed outcome closes the sequence, even if another channel is open.
  const [callStop, setCallStop] = useState<'wrong' | 'exhausted' | 'review'>()
  const task = callStop === 'wrong' || callStop === 'exhausted'
    ? { ...opened, trials: { ...(opened.trials ?? summarizeTrials([])), [callStop]: true } }
    : opened
  const demo = session.actor === 'demo'
  const mode: ManagerMode | undefined = session.preview
    ? 'simulate'
    : session.actor === 'manager'
      ? 'live'
      : undefined
  const [reviews, setReviews] = useState<OpenMessage[]>(() => tabReviews(task, mode))
  const pending = reviews.at(0)
  const [current, setCurrent] = useState<Channel>(channels[channel])
  const step = pending?.channel ?? current
  const external = step === 'whatsapp' || step === 'linkedin'
  const [lang, setLang] = useState<OutreachLanguage>(seed?.lang ?? prep?.lang ?? 'en')
  const [versions, setVersions] = useState(() => {
    const initial = { en: fallback(task, 'en'), ar: fallback(task, 'ar') }
    if (seed) initial[seed.lang] = { edited: true, text: { ...initial[seed.lang].text, ...seed.draft } }
    return initial
  })
  const [example, setExample] = useState({ en: false, ar: false })
  const [writing, setWriting] = useState(false)
  const [busy, lock] = useState(false)
  const [consent, setConsent] = useState(false)
  const [status, inform] = useState('')
  const [ctaTest, setCtaTest] = useState<import('@/lib/cta-test').CtaReceipt>()
  const [replace, setReplace] = useState<false | 'angle' | 'research' | 'prepared'>(false)
  const [logged, setLogged] = useState<Channel[]>([])
  const [replayed, setReplayed] = useState<Channel[]>([])
  const [whatsAppDirty, setWhatsAppDirty] = useState(false)
  const [whatsAppNote, setWhatsAppNote] = useState(false)
  const [dialedAt, setDialed] = useState(0)
  const comment = useCallComment()
  const editor = useRef<HTMLDivElement>(null)
  const [savingCall, setSavingCall] = useState(false)
  function lockCall(value: boolean) {
    setSavingCall(value)
    lock(value)
  }
  const [receipt, setReceipt] = useState(task.mailReceipt)
  const notifiedEmail = useRef(task.mailReceipt === 'logged')
  const sentHere = useRef(false)
  const controller = useRef<AbortController | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const reduced = useReducedMotion()
  const saved = versions[lang]
  const prepared = prep?.lang === lang ? prep.draft : undefined
  const version: Draft = !saved.edited && !saved.held?.includes(step) && !saved.source && prepared ? prepared : saved
  const extras = useDraftExtras(version.text, lang)
  const draft = extras.draft
  const previous = version.source
  const local =
    previous?.local || previous?.localChannels?.includes(step) || previous?.newsChannels?.includes(step)
  const evidence = local && previous && !previous.newsChannels?.includes(step) && previous.source
    ? { ...previous, source: null, newsReason: 'This channel uses a local draft without the news source.' }
    : previous
  const source = version.edited
    ? 'Edited draft'
    : !previous
      ? 'Template'
      : local
        ? 'Local draft'
        : previous.cached
          ? 'Saved AI draft'
          : 'AI draft'
  const failure = previous?.fallbackReason
  const fullName = [task.firstName, task.lastName].filter(Boolean).join(' ') || task.company || 'Contact'
  const initial = fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
  const assignmentBlocked = assignmentChanged || !!task.ownershipConflict || !!task.ownershipReason
  const paused = demo ? '' : assignmentChanged
    ? 'Assignment could not be verified. No call was placed. Continue with another task or reopen from the refreshed queue.'
    : callStop === 'review'
    ? 'Call already logged. Reopen this task from the refreshed queue to check the outcome.'
    : restricted(task, session)
  // A meeting request stops prospecting, but it is exactly when the rep
  // needs the scheduler. The scheduler still verifies invitation eligibility.
  const requestedMeeting = task.trials?.replied && task.trials.evidence?.value === 'meeting' &&
    !assignmentBlocked && !callStop && !pending && !invitationRestriction(task, task.owner)
  const recovery = !assignmentBlocked && !demo && !session.preview && session.owner === task.owner && canRecoverContact(task)
  const blocked = demo ? '' : unavailable(task, step)
  const email = step === 'email'
  const call = step === 'call'
  const phone = maqsamPhone(task.phone, task.country)
  const lookupPhone = call && !phone && !session.preview && !demo && task.insights && task.ats?.linked &&
    isNumberOwner(task.owner) && !task.trials?.connected && !channelBlocked(task, 'call')
  const details = {
    ...task,
    phone,
    whatsappOptIn: !task.whatsappDeclined && (task.whatsappOptIn || consent),
  }
  const destination =
    (email ? task.email : step === 'linkedin' ? safeLinkedInProfileUrl(task.linkedin) : phone) || fullName
  const href = paused || blocked ? '' : channelUrl(step, details, draft)
  const internal = privateBriefText(draft[step]) || (email && privateBriefText(draft.subject))
  const [statusOpen, showStatus] = useState(false)
  const [statusError, setStatusError] = useState('')
  const [completionError, setCompletionError] = useState('')
  const [submitting, setSubmitting] = useState<'status' | 'complete'>()
  const submittingRef = useRef(false)
  const locked = busy || writing || !!submitting
  const hasReceipt = email && !!(receipt || task.mailReceipt)
  const loggedHere = logged.includes(step)
  const alreadyTouched = loggedHere || (step !== 'call' && task.trials?.[step] && !hasReceipt)
  const waiting = Boolean(dialedAt && !logged.includes('call'))
  const editableCall = call && !session.preview && !demo && !pending && (
    assignmentChanged ? comment.dirty :
      loggedHere ? !comment.saved && (Boolean(comment.activityId) || comment.dirty) : !paused && !blocked && !recovery
  )
  const contactPrep = task.contactOnly && eligibleForPrep(task)
  const canGenerate = session.ai && !session.guest && (task.contactOnly ? contactPrep : !!task.company) && !waiting && !hasReceipt
  const canLeave = () => {
    if (busy || submittingRef.current) return false
    if (whatsAppDirty && !window.confirm('Leave without saving this WhatsApp comment? Cancel to keep editing.')) return false
    if (comment.dirty) return window.confirm('Discard your unsaved call comment? Cancel to keep editing.')
    if (waiting) return window.confirm('The call is not confirmed in HubSpot yet. Stop checking and close?')
    const unsaved = (!pending && !logged.length && !receipt && extras.personalized) ||
      Object.values(versions).some(v => v.changes?.some(c =>
      !logged.includes(c) && c !== pending?.channel && !(c === 'email' && receipt)))
    return !unsaved || window.confirm('Discard your unsaved draft edits? Cancel to keep editing.')
  }
  const unresolved = pending ? 'Confirm whether the message was sent before completing.'
    : waiting ? 'Log the call or wait for HubSpot to confirm it.'
    : comment.dirty ? 'Save the call comment before completing.'
    : receipt && receipt !== 'logged' ? 'Check the send status in Email before completing.'
    : flow?.loadingMore ? 'Loading the next tasks…' : ''
  async function finish() {
    if (assignmentBlocked || submittingRef.current || !flow?.complete || locked || unresolved || !canLeave()) return
    submittingRef.current = true
    setSubmitting('complete')
    setCompletionError('')
    try {
      await flow.complete()
    } catch (e) {
      setCompletionError(e instanceof Error && e.name === 'Error' ? e.message : 'Completion unconfirmed. Refresh the queue to verify.')
    } finally {
      submittingRef.current = false
      setSubmitting(undefined)
    }
  }
  async function saveStatus(value: string) {
    if (assignmentBlocked || submittingRef.current || !flow?.status || locked) return
    if (value === 'UNQUALIFIED' && (unresolved || !canLeave())) {
      if (unresolved) setStatusError(unresolved)
      return
    }
    submittingRef.current = true
    setSubmitting('status')
    setStatusError('')
    try {
      await flow.status(value)
      showStatus(false)
    } catch (e) {
      setStatusError(e instanceof Error ? e.message : 'Could not confirm this status change.')
    } finally {
      submittingRef.current = false
      setSubmitting(undefined)
    }
  }
  const closeDialog = () => {
    if (canLeave()) close()
  }

  // Native dialog keeps the tab order inside the active review, including
  // the nested Gmail verification and send dialog.
  useEffect(() => {
    if (editingFollowUp) return
    const node = dialog.current!
    const old = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    node.showModal()
    return () => {
      node.close()
      document.body.style.overflow = old
    }
  }, [editingFollowUp])
  useEffect(() => () => controller.current?.abort(), [])

  useEffect(() => {
    if (call) editor.current?.querySelector('textarea')?.focus({ preventScroll: true })
  }, [call, phone])

  function record(c: Channel, reused?: boolean) {
    setLogged((items) => (items.includes(c) ? items : [...items, c]))
    if (reused) setReplayed((items) => [...items, c])
    if (!session.preview) onLogged(false, channelNames[c], reused)
  }
  function recordCall(outcome?: string, reused?: boolean) {
    if (reused || !outcome) setCallStop('review')
    else if (outcome === 'wrong_number') setCallStop('wrong')
    else if (!task.trials?.connected && ['busy', 'voicemail', 'no_answer'].includes(outcome) && (task.trials?.attempts ?? 0) >= 2)
      setCallStop('exhausted')
    record('call', reused)
  }
  function edit(key: keyof DraftSet, value: string) {
    const raw = key === 'subject' ? value : extras.unformat(key, value)
    setVersions((prev) => {
      const base = prev[lang].edited ? prev[lang] : version
      const c = key === 'subject' ? 'email' : key
      const changes = base.changes?.includes(c) ? base.changes : [...(base.changes ?? []), c]
      return { ...prev, [lang]: { ...base, changes, edited: true, text: { ...base.text, [key]: raw } } }
    })
    setReplace(false)
    inform('')
  }
  // Do not swap the text after an external handoff, Gmail review or call
  // starts. The user should always log the exact text that was reviewed.
  function holdDraft() {
    if (prep && !saved.held?.includes(step) && !saved.edited && !prepared)
      setVersions((prev) => ({ ...prev, [lang]: { ...version, held: [...(version.held ?? []), step] } }))
  }
  async function generate(research = false, confirmed = false) {
    if (
      controller.current ||
      prep?.pending ||
      locked ||
      (!canGenerate && !demo) ||
      pending ||
      paused ||
      blocked ||
      alreadyTouched
    )
      return
    if (version.edited && !confirmed) {
      setReplace(research ? 'research' : 'angle')
      return
    }
    setReplace(false)
    if (demo) {
      const selected = chooseCase(task)
      const alt = exampleDraft(task, selected, lang)
      setVersions((prev) => ({
        ...prev,
        [lang]: example[lang]
          ? fallback(task, lang)
          : { text: replyDraft(task, lang, alt, undefined, selected) },
      }))
      setExample((prev) => ({ ...prev, [lang]: !prev[lang] }))
      inform('Local template · AI is available only in a connected workspace.')
      return
    }
    const request = new AbortController()
    controller.current = request
    setWriting(true)
    inform('')
    try {
      const angle = research ? {angle: previous?.angle ?? 0} : previous?.angleCount
        ? { angle: ((previous.angle ?? 0) + 1) % previous.angleCount }
        : previous
          ? { alternate: true }
          : {}
      const res = await fetch('/api/workspace/draft', {
        method: 'POST',
        cache: 'no-store',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json', ...session.headers },
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(45000)]),
        body: JSON.stringify({ taskId: task.id, lang, research, ...angle }),
      })
      const result = await readGeneration(res)
      if (request.signal.aborted) return
      const text = replyDraft(task, lang, result.draft, result.questions)
      setVersions((prev) => ({ ...prev, [lang]: { text, source: result } }))
    } catch (e) {
      if (!request.signal.aborted)
        inform(
          e instanceof Error && e.message === 'limit'
            ? 'The team AI limit has been reached. Your draft is unchanged.'
            : 'AI unavailable. Your draft is unchanged. Check your session and task permissions.',
        )
    } finally {
      controller.current = null
      setWriting(false)
    }
  }

  function completeReview(result: 'logged' | 'cancelled' | 'cleared', reused?: boolean, commentSaved?: boolean) {
    if (!pending) return
    setWhatsAppDirty(false)
    if (pending.channel === 'whatsapp' && result === 'logged') setWhatsAppNote(!!commentSaved)
    clearReview(task, mode, pending.channel)
    setCurrent(pending.channel)
    setReviews((list) => list.slice(1))
    if (result === 'logged') record(pending.channel, reused)
    else inform('Review closed without logging an activity.')
  }
  function change(step: Channel) {
    if (locked || pending) return
    setCurrent(step)
    inform('')
    setReplace(false)
  }
  const activeCall = editableCall && !assignmentBlocked && !loggedHere
  const contextPanel = (
    <>
      <OutreachContext task={task} />
      {companyStatus && <p className={s.note} role="status">{companyStatus}</p>}
      {prep && !pending && !paused && !waiting && (
        <ContactBrief task={task} prep={prep} source={evidence} compact />
      )}
    </>
  )
  const draftTools = !hasReceipt && !internal && (
    <>
      <DraftExtras task={task} lang={lang} step={step} extras={extras} disabled={locked} edit={edit} />
      <HiringEditor
        key={'hiring-' + lang + step}
        task={task}
        lang={lang}
        channel={step}
        body={draft[step]}
        subject={draft.subject}
        disabled={locked}
        change={({ body, subject }) => {
          if (locked || hasReceipt) return
          edit(step, body)
          if (email && subject !== draft.subject) edit('subject', subject)
        }}
      />
    </>
  )
  return (
    <dialog
      ref={dialog}
      aria-label={'Outreach for ' + fullName}
      className={s.dialog}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        closeDialog()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending && !waiting) closeDialog()
      }}
    >
      <motion.div
        className={s.surface}
        initial={reduced ? false : { opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 400, damping: 30 }}
      >
        <header className={s.header}>
          <span aria-hidden className={s.monogram}>
            {initial}
          </span>
          <div>
            <h2 dir="auto">{fullName}</h2>
            <p dir="auto">{[task.title, task.company].filter(Boolean).join(' · ')}</p>
          </div>
          {flow && <small className={s.counter} aria-live="polite">Task {flow.position} of {flow.total}</small>}
          <button
            className={s.close}
            type="button"
            onClick={closeDialog}
            disabled={busy || !!submitting}
            aria-label="Close outreach"
          >
            <X size={18} />
          </button>
        </header>
        {flow && !demo && !session.preview && !session.guest && (
          <div className={s.runTools}>
            <button className={s.lead} type="button" disabled={assignmentBlocked || !flow.status || locked || !!pending}
              aria-haspopup="dialog" onClick={() => { setStatusError(''); showStatus(true) }}>
              Lead status <strong>{flow.row.leadLabel === 'Unknown' ? 'Not set' : flow.row.leadLabel}</strong>
            </button>
            <div className={sharedTools.app + ' ' + s.schedule}>
              <WorkspaceScheduler actor={task.owner} managerMode={mode} task={task} compact
                disabled={locked || !!pending || (!!paused && !requestedMeeting) || recovery} />
            </div>
          </div>
        )}
        <div className={s.content}>
          <div className={s.meta}>
            <span>
              {session.preview ? 'Preview only' : 'Live'} · {repLabel(task.owner, 'en')}
            </span>
            <span>{(call || task.type === 'CALL' || !!task.trials?.attempts) && callAttemptLabel(task) + ' · '}{task.subject}</span>
          </div>
          <div className={s.channels} role="group" aria-label="Outreach channel">
            {(Object.keys(channels) as (keyof typeof channels)[]).map((label) => {
              const c = channels[label],
                Icon = icons[c]
              return (
                <button
                  type="button"
                  key={c}
                  aria-pressed={step === c}
                  disabled={locked || !!pending}
                  onClick={() => change(c)}
                >
                  {step === c && (
                    <motion.i
                      layoutId="outreach-channel"
                      transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                    />
                  )}
                  <Icon size={16} />
                  {label}
                </button>
              )
            })}
          </div>
          {step === 'whatsapp' && !demo && !session.preview && !assignmentBlocked &&
            session.owner === task.owner && hasWorkContact(task) && (
              <WhatsAppHistory task={task} session={session} logged={loggedHere} />
            )}
          {/* Keep the same field mounted while the dial receipt and HubSpot status change. */}
          {editableCall && (
            <div className={s.callEditor} ref={editor}>
              <CommentField
                value={comment.text}
                onChange={comment.edit}
                disabled={savingCall || !!submitting}
                synced={loggedHere}
              />
            </div>
          )}
          {activeCall && (
            <div className={sharedTools.app + ' ' + s.operations} onClickCapture={holdDraft}>
              <MaqsamCallButton
                taskId={task.id}
                contactId={task.contactId}
                companyId={task.companyId}
                owner={task.owner}
                phone={task.phone}
                country={task.country}
                managerMode={mode}
                className={sharedTools.primary + ' ' + s.dial}
                disabled={locked || waiting || internal}
                onPending={(pending) => { if (pending) prep?.dialing(); lock(pending) }}
                onAccepted={(restoredAt) => {
                  // Restoring a cooldown must not reopen an already logged call.
                  if (restoredAt !== undefined && restoredAt <= (task.trials?.lastCallAt ?? 0) + 15_000) return
                  setDialed(Date.now())
                }}
                onOwnershipChange={() => {
                  setAssignmentChanged(true)
                  onQueueChange?.()
                }}
              />
              <small>
                One click starts a live call on {repLabel(task.owner, 'en')}’s open Maqsam dialer.
                Confirm the outcome after the call.
              </small>
            </div>
          )}
          {!session.preview &&
            !paused &&
            !pending &&
            !logged.includes('call') &&
            (call || waiting) &&
            !unavailable(task, 'call') && (
              <div hidden={!call} className={sharedTools.app + ' ' + s.operations + ' ' + s.callLog} onClickCapture={holdDraft} onChangeCapture={holdDraft}>
                <WorkspaceLog
                  key={dialedAt}
                  comment={comment}
                  task={task}
                  channel="call"
                  body={draft.call}
                  consent={false}
                  managerMode={mode}
                  disabled={locked}
                  lock={lockCall}
                  logged={false}
                  dialedAt={dialedAt}
                  mark={recordCall}
                />
              </div>
            )}
          {call && !session.preview && loggedHere && (
            <div className={sharedTools.app + ' ' + s.operations}>
              <SyncedComment task={task} comment={comment} mode={mode} disabled={locked} lock={lockCall} />
              {followUpSaved && <p className={s.success} role="status">{followUpSaved}</p>}
              {followUp && !followUpSaved && !paused && (
                <>
                  <button type="button" className={sharedTools.secondary} disabled={locked || comment.dirty} onClick={followUp}>
                    Schedule follow-up
                  </button>
                  <small>Creates a separate task. The current task stays open until you complete it.</small>
                </>
              )}
            </div>
          )}
          {!activeCall && contextPanel}
          {external && !pending && (paused || blocked || alreadyTouched) && <ExternalAction channel={step} />}
          {recovery ? (
            <div className={sharedTools.app + ' ' + s.operations}>
              {logged.includes('call') && <p role="status" className={s.success}>Call logged in HubSpot. The task stays open.</p>}
              <TrialRecovery task={task} wrong={!!task.trials?.wrong} disabled={locked} mode={mode} lock={lock} />
            </div>
          ) : paused ? (
            <p className={s.warning} role="alert">
              {requestedMeeting && !session.preview
                ? 'Meeting requested. Use Schedule meeting to check availability and review guests.'
                : paused}
            </p>
          ) : pending ? (
            <div className={sharedTools.app + ' ' + s.operations}>
              <ReturnedMessage
                key={pending.channel}
                task={task}
                mode={mode}
                ticket={pending}
                active={pending.active}
                busy={busy}
                lock={lock}
                done={completeReview}
                onCommentDirty={setWhatsAppDirty}
              />
            </div>
          ) : alreadyTouched ? (
            <p className={s.success} role="status">
              <CheckCircle2 size={18} />
              {step === 'whatsapp' && whatsAppNote
                ? 'WhatsApp and internal comment saved in HubSpot. The task stays open.'
                : loggedHere && !replayed.includes(step)
                ? channelNames[step] + ' logged in HubSpot. The task stays open.'
                : channelNames[step] + ' already recorded. Check the timeline before contacting again.'}
            </p>
          ) : blocked ? (
            lookupPhone ? (
              <div className={sharedTools.app + ' ' + s.operations}>
                <p className={s.note} role="status">No verified number yet. Look it up here or choose another channel.</p>
                <FindPhone task={task} mode={mode} disabled={locked} lock={lock}
                  onVerifiedPhone={raw => {
                    const number = maqsamPhone(raw, original.country)
                    if (!number) return
                    setVerifiedPhone(number)
                    onQueueChange?.()
                  }}
                />
              </div>
            ) : (
              <p className={s.warning} role="alert">{blocked}</p>
            )
          ) : (
            <>
              {call && task.trials?.connected && (
                <p className={s.note}>Follow-up · Previously connected. Check the last call note before dialing.</p>
              )}
              {call && !task.trials?.connected && (task.trials?.attempts === 1 || task.trials?.attempts === 2) && (
                <p className={s.note}>
                  {task.trials.attempts === 1
                    ? '2nd call · Check previous messages first. Try one short question about their hiring priorities.'
                    : '3rd call · Check who owns hiring. If there is no answer, log the outcome and review another contact.'}
                </p>
              )}
              <div className={s.toolbar}>
                <strong>{call ? 'Call opener' : email ? 'Email draft' : 'Message draft'}</strong>
                <div role="group" aria-label="Draft language">
                  {(['en', 'ar'] as const).map((l) => (
                    <button
                      key={l}
                      lang={l}
                      type="button"
                      aria-pressed={l === lang}
                      disabled={locked}
                      onClick={() => {
                        setLang(l)
                        prep?.setLang(l)
                        inform('')
                        setReplace(false)
                      }}
                    >
                      {l === 'ar' ? 'العربية' : 'English'}
                    </button>
                  ))}
                </div>
              </div>
              {prep && prep.result && prep.reply && !call && version === prepared && !hasReceipt && !alreadyTouched &&
                prep.reply[step] !== prep.result.draft[step] && (
                <div className={s.toolbar}>
                  <small>Closing question</small>
                  <div role="group" aria-label="Closing question">
                    <button type="button" disabled={locked} aria-pressed={prep.meeting}
                      onClick={() => {prep.setMeeting(true);setCtaTest(undefined)}}>Meet · 10 min</button>
                    <button type="button" disabled={locked} aria-pressed={!prep.meeting}
                      onClick={() => {prep.setMeeting(false);setCtaTest(undefined)}}>Reply</button>
                  </div>
                </div>
              )}
              <div className={s.draft}>
                {!activeCall && (
                  <div className={s.to}>
                    <span>To</span> <bdi dir="ltr">{destination}</bdi>
                  </div>
                )}
                {email && task.owner==='marita' && <label className={s.to}>Email templates
                  <select value="" disabled={locked||hasReceipt} onChange={e=>{
                    const item=repTemplates(task.firstName||'',task.company||'',lang==='ar').find(t=>t.label===e.target.value)
                    if(!item)return
                    let body=item.body
                    if(item.label==='Share profile'){
                      const link=window.prompt('Paste the public HTTPS profile link')
                      if(!link||!/^https:\/\/[^\s]+$/i.test(link))return
                      body+=link
                    }
                    if(!window.confirm('Replace the subject and email draft?'))return
                    edit('subject',item.subject)
                    edit('email',body)
                  }}>
                    <option value="">Choose a draft</option>
                    {repTemplates('','',false).map(t=><option key={t.label}>{t.label}</option>)}
                  </select>
                </label>}
                {email && (
                  <label className={s.to}>
                    <span>Subject</span>
                    <input
                      aria-label="Subject"
                      dir="auto"
                      disabled={locked || hasReceipt}
                      value={draft.subject}
                      onChange={(e) => edit('subject', e.target.value)}
                    />
                  </label>
                )}
                <textarea
                  value={draft[step]}
                  disabled={locked || hasReceipt}
                  onChange={(e) => edit(step, e.target.value)}
                  aria-label="Draft"
                  lang={lang}
                  dir={lang === 'ar' ? 'rtl' : 'ltr'}
                  rows={email ? 7 : activeCall ? 4 : 5}
                  maxLength={5000}
                />
                <div className={s.draftActions}>
                  <span>{!session.ai && !demo ? source + ' · AI offline' : source}</span>
                  {(demo || canGenerate) && (
                    <button className={s.generate} type="button" disabled={locked || prep?.pending} onClick={() => generate()}>
                      {writing ? <LoaderCircle className={s.spin} size={15} /> : <Sparkles size={15} />}
                      {demo ? 'New template' : writing ? 'Writing…' : previous ? 'New angle' : 'AI draft'}
                    </button>
                  )}
                  {!demo && canGenerate && (
                    <button type="button" disabled={locked || prep?.pending || (!task.domain && !contactPrep)}
                      title={contactPrep ? 'Check the work email domain or company name for news. Uncached searches use the shared allowance.' : task.domain ? 'Look for dated company news and draft all channels. Uses the shared search allowance when uncached.' : 'A company domain is required for news research.'}
                      onClick={() => generate(true)}>Find news &amp; draft</button>
                  )}
                  {!session.preview && !hasReceipt && (
                    <button
                      type="button"
                      aria-label="Copy draft"
                      title="Copy draft"
                      disabled={internal || !draft[step].trim() || locked}
                      onClick={async () => {
                        holdDraft()
                        try {
                          await navigator.clipboard.writeText(draft[step])
                          inform('Draft copied.')
                        } catch {
                          inform('Select the text and copy it manually.')
                        }
                      }}
                    >
                      <Copy size={15} />
                    </button>
                  )}
                </div>
              </div>
              {activeCall && contextPanel}
              {draftTools}
              {!prep && evidence?.companyResolution?.researchDomain && <p className={s.note} role="status">
                Possible site · <bdi>{evidence.companyResolution.researchDomain}</bdi> · Verify before use
              </p>}
              {!prep && evidence?.newsStatus && <p className={s.note} role="status">
                {evidence.source && publicAtsLink(evidence.source.url) && (
                  <><a target="_blank" rel="noreferrer" href={publicAtsLink(evidence.source.url)}>{evidence.source.title}</a>
                  {' · '}{evidence.source.date}{' · '}</>
                )}
                {evidence.newsReason}
              </p>}
              {external && (
                <div className={s.external} onClickCapture={holdDraft}>
                  {session.preview ? (
                    <ExternalAction channel={step} />
                  ) : (
                    <>
                      {step === 'whatsapp' && !task.whatsappOptIn && (
                        <label className={s.consent}>
                          <input
                            type="checkbox"
                            checked={consent}
                            disabled={locked}
                            onChange={(e) => setConsent(e.target.checked)}
                          />
                          This contact has already consented to WhatsApp messages.
                        </label>
                      )}
                      <div className={sharedTools.app + ' ' + s.operations}>
                        <ExternalOutreach
                          key={step}
                          task={details}
                          channel={step}
                          href={href}
                          body={draft[step]}
                          managerMode={mode}
                          disabled={locked}
                          lock={lock}
                          logged={false}
                          remember={(value) =>
                            setReviews([
                              { channel: step, expiresAt: value.expiresAt, receipt: '', active: value },
                            ])
                          }
                          mark={(reused) => record(step, reused)}
                        />
                      </div>
                    </>
                  )}
                </div>
              )}
              {step !== 'call' && !hasReceipt && !internal && (
                <MessageCoach
                  onCtaTest={setCtaTest}
                  key={lang + step}
                  task={task}
                  channel={step}
                  lang={lang}
                  subject={draft.subject}
                  body={draft[step]}
                  disabled={locked}
                  onApply={({ body, subject }) => {
                    if (locked || hasReceipt) return
                    edit(step, body)
                    if (step === 'email' && subject !== draft.subject) edit('subject', subject)
                  }}
                />
              )}
              {prepared && (version.edited || version.held?.includes(step)) && !previous && !replace && !waiting && !hasReceipt && (
                <div className={s.replace}>
                  Kept your current draft.
                  <button type="button" disabled={locked} onClick={() => setReplace('prepared')}>Review prepared drafts</button>
                </div>
              )}
              {replace && (
                <div className={s.replace}>
                  {replace === 'prepared' && prepared && <p dir="auto">{prepared.text[step]}</p>}
                  Replace your edits for all four {lang === 'ar' ? 'Arabic' : 'English'} drafts?
                  <button type="button" onClick={() => setReplace(false)}>
                    Keep edits
                  </button>
                  <button type="button" disabled={locked || (replace === 'prepared' && !prepared)} onClick={() => {
                    if (replace !== 'prepared') return generate(replace === 'research', true)
                    if (prepared) setVersions((prev) => ({...prev, [lang]: prepared}))
                    setReplace(false)
                    inform('')
                  }}>
                    Replace drafts
                  </button>
                </div>
              )}
              {failure && (
                <p className={s.note}>
                  {failure === 'budget' ? 'Monthly AI budget reached.' : failure === 'limit'
                    ? 'AI limit reached.'
                    : failure === 'validation'
                      ? 'AI text did not pass review.'
                      : 'AI unavailable.'}{' '}
                  Check the template before using it.
                </p>
              )}
              {status && (
                <p role="status" className={s.note}>
                  {status}
                </p>
              )}
              {internal && (
                <p className={s.warning} role="alert">
                  Remove the private sales brief before sharing this draft.
                </p>
              )}
              {demo ? (
                <>
                  <p className={s.note}>
                    Practice only · Local templates replace AI. No calls, messages or HubSpot updates.
                  </p>
                  {call ? (
                    <PracticeCall complete={() => onLogged(true, 'Call')} />
                  ) : (
                    <div className={s.practice}>
                      <button
                        type="button"
                        className={s.practiceAction}
                        disabled={!draft[step].trim() || internal || (email && !draft.subject.trim())}
                        onClick={() => onLogged(true, channelNames[step])}
                      >
                        <CheckCircle2 size={16} />
                        Complete sample task
                      </button>
                    </div>
                  )}
                </>
              ) : session.preview ? (
                <>
                  <p className={s.note}>
                    Preview only. Calls, messages and HubSpot updates are disabled.
                    {canGenerate ? ' AI drafts use team credit.' : ''}
                  </p>
                  {call && <CommentField value="" onChange={() => {}} disabled practice />}
                </>
              ) : (
                email && (
                  <div className={sharedTools.app + ' ' + s.operations} onClickCapture={holdDraft}>
                    {(href || hasReceipt) ? (
                      <WorkspaceGmail
                        ctaTest={ctaTest}
                        task={receipt ? { ...task, mailReceipt: receipt } : task}
                        draft={draft}
                        lang={lang}
                        managerMode={mode}
                        onPending={lock}
                        disabled={locked || internal || !href}
                        onSent={(reused) => { sentHere.current = !reused }}
                        onReceipt={(_, value) => {
                          setReceipt(value)
                          onReceipt?.(task, value)
                          if (value === 'logged' && !notifiedEmail.current) {
                            notifiedEmail.current = true
                            // Reading an existing receipt should refresh the
                            // queue without creating a second session activity.
                            onLogged(false, 'Email', !sentHere.current)
                          }
                        }}
                      />
                    ) : (
                      <small>Check the destination and enter a valid draft.</small>
                    )}
                  </div>
                )
              )}
            </>
          )}
          {!call && comment.dirty && <p className={s.note} role="status">
            {assignmentChanged ? 'Return to Call to copy your unsaved comment.' : 'Unsaved comment. Return to Call to finish logging.'}
          </p>}
        </div>
        {flow?.complete && !assignmentBlocked && (completionError || unresolved) && (
          <p className={s.runNotice} role={completionError ? 'alert' : 'status'}>{completionError || unresolved}</p>
        )}
        <footer className={s.footer}>
          <button type="button" aria-label="Back to queue" disabled={busy || !!submitting} onClick={closeDialog}>
            <span className={s.back}>Back to queue</span><span className={s.short}>Back</span>
          </button>
          {next && (
            <button type="button" disabled={locked || !!pending || waiting}
              onClick={() => { if (canLeave()) next() }}>
              Next task <ArrowRight size={15} />
            </button>
          )}
          {flow?.complete && (
            <button className={s.next} type="button" disabled={assignmentBlocked || locked || !!unresolved} onClick={finish}>
              {submitting === 'complete' ? <LoaderCircle size={16} /> : <CheckCircle2 size={16} />}
              {submitting === 'complete' ? 'Saving…' : next ? 'Complete & next' : 'Complete task'}
            </button>
          )}
        </footer>
      </motion.div>
      {statusOpen && flow?.status && (
        <LeadStatus nested task={flow.row} person={flow.person} session={session}
          busy={submitting === 'status'} error={statusError} save={saveStatus}
          close={() => { if (!submittingRef.current) showStatus(false) }} />
      )}
    </dialog>
  )
}
