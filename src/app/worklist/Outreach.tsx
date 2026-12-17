'use client'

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
import { clearReview, tabReviews, type ReturnTicket } from '@/lib/channel-review'
import { replyDraft } from '@/lib/draft-asks'
import { exampleDraft } from '@/lib/example-draft'
import { chooseCase } from '@/lib/conversation-kit'
import { productReview } from '@/lib/inbound-evidence'
import { canPrepare as eligibleForPrep, reviewTaskNote } from '@/lib/prep-eligibility'
import { safeLinkedInProfileUrl } from '@/lib/linkedin-profile'
import { publicAtsLink } from '@/lib/workspace-ats-fields'
import { maqsamPhone } from '@/lib/maqsam-phone'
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
import { WorkspaceGmail } from '@/components/WorkspaceGmail'
import { WorkspaceLog } from '@/components/WorkspaceLog'
import { TrialRecovery } from '@/components/TrialRecovery'
import { callAttemptLabel, canRecoverContact } from '@/lib/worklist-sequence'
import { CommentField, SyncedComment, useCallComment } from '@/components/CallComment'
import { HiringEditor } from '@/components/HiringBrief'
import { hiringBrief, firstTouch, hiringDraft } from '@/lib/recruiting-brief'
import { MessageCoach } from '@/components/MessageCoach'
import { defaultOpening, messageOption } from '@/lib/message-options'
import original from '@/components/OutreachHome.module.css'
import type { WorkSession } from './Gate'
import { ContactBrief, readGeneration, type Generation, type Prep } from './ContactPrep'
import s from './Outreach.module.css'

const channels = { Call: 'call', Email: 'email', LinkedIn: 'linkedin', WhatsApp: 'whatsapp' } as const
const icons = { call: PhoneCall, email: Mail, linkedin: Linkedin, whatsapp: MessageCircle }
const channelNames = { call: 'Call', email: 'Email', linkedin: 'LinkedIn', whatsapp: 'WhatsApp' } as const
type Props = {
  session: WorkSession
  prep?: Prep
  task: WorkspaceTask
  channel: keyof typeof channels
  close: () => void
  onLogged: (complete: boolean, channel: keyof typeof channels, reused?: boolean) => void
  next?: () => void
  followUp?: () => void
}
type OpenMessage = ReturnTicket & { active?: PendingMessage }
type Draft = { text: DraftSet; source?: Generation; edited?: boolean; held?: boolean }

function restricted(task: WorkspaceTask, session: WorkSession) {
  if (session.actor === 'demo') return 'This sample has no access to live outreach.'
  if (
    task.owner !== session.owner ||
    !['NOT_STARTED', 'IN_PROGRESS', 'WAITING', 'DEFERRED'].includes(task.status)
  )
    return 'Refresh the worklist and check the task owner and status.'
  if (!task.companyId || !task.contactId || !task.id)
    return 'Link a contact and company to this task in HubSpot first.'
  if (task.ownershipConflict)
    return 'Another SDR owns this contact or company. Resolve ownership before reaching out.'
  if (task.doNotContact !== false || task.workspaceStop)
    return 'Outreach is stopped for this contact. Review their preferences in HubSpot.'
  if (reviewTaskNote(task))
    return 'Check the task note for a contact restriction or wrong number before continuing.'
  if (task.trials?.replied || task.trials?.evidenceUnavailable)
    return 'Outreach is paused. Review the reply in the original workspace before continuing.'
  if (
    task.trials?.wrong ||
    task.trials?.exhausted ||
    (task.type === 'TODO' && /^Follow-up · (Wrong number|All trials) ·/i.test(task.subject))
  )
    return 'This sequence has stopped. Check the number and attempts before continuing.'
  if (productReview(task.form, task.owner))
    return 'Check which product this contact requested in the original workspace first.'
  if (/@(?:[a-z0-9-]+\.)*(?:talentera\.com|evalufy\.com|bayt\.net|bayt\.com)$/i.test(task.email))
    return 'Outreach to an internal work address is unavailable.'
  return ''
}

function unavailable(task: WorkspaceTask, channel: Channel) {
  if (channelBlocked(task, channel)) return 'This channel is restricted by the contact’s preferences.'
  if (channel === 'call' && task.type !== 'CALL')
    return 'Maqsam requires a call task. Select a call from the queue.'
  if (channel === 'call' && task.trials?.connected)
    return 'A connected call has already been recorded for this task.'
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
    task.insights === true &&
    !restricted(task, session) &&
    !unavailable(task, channels[kind]) &&
    (kind !== 'WhatsApp' || task.whatsappOptIn) &&
    (kind !== 'Email' || task.mailReceipt !== 'logged')
  )
}

export function canPrepare(task: WorkspaceTask, session: WorkSession) {
  if (!session.autoPrep || !session.ai || session.preview || session.guest || session.actor === 'demo' ||
      !eligibleForPrep(task) || !task.insights || restricted(task, session) ||
      task.mailReceipt && task.mailReceipt !== 'logged' ||
      tabReviews(task, session.actor === 'manager' ? 'live' : undefined).length) return false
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

function OutreachDialog({ session, task, channel, close, onLogged, next, followUp, prep }: Props) {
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
  const [lang, setLang] = useState<OutreachLanguage>(prep?.lang ?? 'en')
  const [versions, setVersions] = useState(() => ({
    en: fallback(task, 'en'),
    ar: fallback(task, 'ar'),
  }))
  const [example, setExample] = useState({ en: false, ar: false })
  const [writing, setWriting] = useState(false)
  const [busy, lock] = useState(false)
  const [consent, setConsent] = useState(false)
  const [status, inform] = useState('')
  const [ctaTest, setCtaTest] = useState<import('@/lib/cta-test').CtaReceipt>()
  const [replace, setReplace] = useState<false | 'angle' | 'research' | 'prepared'>(false)
  const [logged, setLogged] = useState<Channel[]>([])
  const [dialedAt, setDialed] = useState(0)
  const comment = useCallComment()
  const [receipt, setReceipt] = useState(task.mailReceipt)
  const notifiedEmail = useRef(task.mailReceipt === 'logged')
  const controller = useRef<AbortController | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const reduced = useReducedMotion()
  const saved = versions[lang]
  const prepared = prep?.lang === lang ? prep.draft : undefined
  const version: Draft = !saved.edited && !saved.held && !saved.source && prepared ? prepared : saved
  const draft = version.text
  const previous = version.source
  const local =
    previous?.local || previous?.localChannels?.includes(step) || previous?.newsChannels?.includes(step)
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
  const paused = demo ? '' : restricted(task, session)
  const recovery = !demo && !session.preview && session.owner === task.owner && canRecoverContact(task)
  const blocked = demo ? '' : unavailable(task, step)
  const email = step === 'email'
  const call = step === 'call'
  const phone = maqsamPhone(task.phone, task.country)
  const details = {
    ...task,
    phone,
    whatsappOptIn: !task.whatsappDeclined && (task.whatsappOptIn || consent),
  }
  const destination =
    (email ? task.email : step === 'linkedin' ? safeLinkedInProfileUrl(task.linkedin) : phone) || fullName
  const href = paused || blocked ? '' : channelUrl(step, details, draft)
  const internal = privateBriefText(draft[step]) || (email && privateBriefText(draft.subject))
  const locked = busy || writing
  const hasReceipt = email && !!(receipt || task.mailReceipt)
  const loggedHere = logged.includes(step)
  const alreadyTouched = loggedHere || (step !== 'call' && task.trials?.[step] && !hasReceipt)
  const waiting = Boolean(dialedAt && !logged.includes('call'))
  const canGenerate = session.ai && !!task.company && !waiting && !hasReceipt
  const canLeave = () => !busy && (!comment.dirty || window.confirm('Discard your unsaved call comment? Cancel to keep editing.'))
  const closeDialog = () => {
    if (canLeave()) close()
  }

  // Native dialog keeps the tab order inside the active review, including
  // the nested Gmail verification and send dialog.
  useEffect(() => {
    const node = dialog.current!
    const old = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    node.showModal()
    return () => {
      controller.current?.abort()
      node.close()
      document.body.style.overflow = old
    }
  }, [])

  function record(c: Channel, reused?: boolean) {
    setLogged((items) => (items.includes(c) ? items : [...items, c]))
    if (!session.preview) onLogged(false, channelNames[c], reused)
  }
  function edit(key: keyof DraftSet, value: string) {
    setVersions((prev) => {
      const base = prev[lang].edited ? prev[lang] : version
      return { ...prev, [lang]: { ...base, edited: true, text: { ...base.text, [key]: value } } }
    })
    setReplace(false)
    inform('')
  }
  // Do not swap the text after an external handoff, Gmail review or call
  // starts. The user should always log the exact text that was reviewed.
  function holdDraft() {
    if (prep && !saved.held && !saved.edited)
      setVersions((prev) => ({ ...prev, [lang]: { ...version, held: true } }))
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

  function completeReview(result: 'logged' | 'cancelled' | 'cleared', reused?: boolean) {
    if (!pending) return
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
  return (
    <dialog
      ref={dialog}
      aria-label={'Outreach for ' + fullName}
      className={s.dialog}
      onCancel={(e) => {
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
          <button
            className={s.close}
            type="button"
            onClick={closeDialog}
            disabled={busy}
            aria-label="Close outreach"
          >
            <X size={18} />
          </button>
        </header>
        <div className={s.content}>
          <div className={s.meta}>
            <span>
              {session.preview ? 'Preview only' : 'Live'} · {repLabel(task.owner, 'en')}
            </span>
            <span>{task.type === 'CALL' && callAttemptLabel(task) + ' · '}{task.subject}</span>
          </div>
          <OutreachContext task={task} />
          {prep && !pending && !paused && !waiting && (
            <ContactBrief task={task} prep={prep} source={previous} compact />
          )}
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
          {external && !pending && (paused || blocked || alreadyTouched) && <ExternalAction channel={step} />}
          {recovery ? (
            <div className={original.app + ' ' + s.operations}>
              <TrialRecovery task={task} wrong={!!task.trials?.wrong} disabled={busy} mode={mode} lock={lock} />
            </div>
          ) : paused ? (
            <p className={s.warning} role="alert">
              {paused}
            </p>
          ) : pending ? (
            <div className={original.app + ' ' + s.operations}>
              <ReturnedMessage
                key={pending.channel}
                task={task}
                mode={mode}
                ticket={pending}
                active={pending.active}
                busy={busy}
                lock={lock}
                done={completeReview}
              />
            </div>
          ) : alreadyTouched ? (
            <p className={s.success} role="status">
              <CheckCircle2 size={18} />
              {loggedHere
                ? channelNames[step] + ' logged in HubSpot. The task stays open.'
                : channelNames[step] + ' already recorded. Check the timeline before contacting again.'}
            </p>
          ) : blocked ? (
            <p className={s.warning} role="alert">
              {blocked}
            </p>
          ) : (
            <>
              {call && (task.trials?.attempts === 1 || task.trials?.attempts === 2) && (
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
              {!hasReceipt && !internal && (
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
              )}
              <div className={s.draft}>
                <div className={s.to}>
                  <span>To</span> <bdi dir="ltr">{destination}</bdi>
                </div>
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
                  rows={email ? 7 : 5}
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
                    <button type="button" disabled={locked || prep?.pending || !task.domain}
                      title={task.domain ? 'Look for dated company news and draft all channels. Uses the shared search allowance when uncached.' : 'A company domain is required for news research.'}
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
              {!prep && previous?.newsStatus && <p className={s.note} role="status">
                {previous.source && publicAtsLink(previous.source.url) && (
                  <><a target="_blank" rel="noreferrer" href={publicAtsLink(previous.source.url)}>{previous.source.title}</a>
                  {' · '}{previous.source.date}{' · '}</>
                )}
                {previous.newsReason}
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
                      <div className={original.app + ' ' + s.operations}>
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
              {prepared && (version.edited || version.held) && !previous && !replace && !waiting && !hasReceipt && (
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
                !external && (
                  <div className={original.app + ' ' + s.operations} onClickCapture={holdDraft}>
                    {call ? (
                      <>
                        <MaqsamCallButton
                          taskId={task.id}
                          owner={task.owner}
                          phone={task.phone}
                          country={task.country}
                          managerMode={mode}
                          className={original.primary}
                          disabled={locked || waiting || internal}
                          onPending={lock}
                          onAccepted={() => setDialed(Date.now())}
                        />
                        <small>
                          One click starts a live call on {repLabel(task.owner, 'en')}’s open Maqsam dialer.
                          Confirm the outcome after the call.
                        </small>
                      </>
                    ) : email && (href || hasReceipt) ? (
                      <WorkspaceGmail
                        ctaTest={ctaTest}
                        task={task}
                        draft={draft}
                        lang={lang}
                        managerMode={mode}
                        onPending={lock}
                        disabled={locked || internal || !href}
                        onReceipt={(_, value) => {
                          setReceipt(value)
                          if (value === 'logged' && !notifiedEmail.current) {
                            notifiedEmail.current = true
                            onLogged(false, 'Email')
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
          {!session.preview &&
            !paused &&
            !pending &&
            !logged.includes('call') &&
            (call || waiting) &&
            !unavailable(task, 'call') && (
              <div hidden={!call} className={original.app + ' ' + s.operations} onClickCapture={holdDraft} onChangeCapture={holdDraft}>
                <WorkspaceLog
                  key={dialedAt}
                  comment={comment}
                  task={task}
                  channel="call"
                  body={draft.call}
                  consent={false}
                  managerMode={mode}
                  disabled={locked}
                  lock={lock}
                  logged={false}
                  dialedAt={dialedAt}
                  mark={(_, reused) => record('call', reused)}
                />
              </div>
            )}
          {call && !session.preview && loggedHere && (
            <div className={original.app + ' ' + s.operations}>
              <SyncedComment task={task} comment={comment} mode={mode} disabled={locked} lock={lock} />
              {followUp && (
                <>
                  <button type="button" className={original.secondary} disabled={locked || comment.dirty} onClick={followUp}>
                    Schedule follow-up
                  </button>
                  <small>Creates a separate task. The current task stays open until you complete it.</small>
                </>
              )}
            </div>
          )}
          {!call && comment.dirty && <p className={s.note} role="status">Unsaved comment. Return to Call to finish logging.</p>}
          <footer className={s.footer}>
            <button type="button" disabled={busy} onClick={closeDialog}>
              Back to queue
            </button>
            {next && (
              <button
                className={s.next}
                type="button"
                disabled={locked || !!pending || waiting}
                onClick={() => { if (canLeave()) next() }}
              >
                Next task <ArrowRight size={15} />
              </button>
            )}
          </footer>
        </div>
      </motion.div>
    </dialog>
  )
}
