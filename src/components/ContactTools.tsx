'use client'

import { useRef, useState } from 'react'
import type { WorkSession } from '@/app/worklist/Gate'
import { readGeneration } from '@/app/worklist/ContactPrep'
import { type WorkspaceTask } from '@/lib/workspace-task-types'
import { hasTaskContact, hasWorkContact } from '@/lib/work-contact'
import {
  type OutreachLanguage,
  type DraftSet,
  greeting,
  marketCode,
  repBrand,
  repLabel,
} from '@/lib/outreach-copy'
import { channelBlocked, type StopKeys, withChannelStops } from '@/lib/channel-preferences'
import { clearReview, tabReviews } from '@/lib/channel-review'
import { caseFor, chooseCase, meetingAgenda, sampleText } from '@/lib/conversation-kit'
import { demoReply, type DemoReview } from '@/lib/demo-reply'
import { replyDraft } from '@/lib/draft-asks'
import { exampleDraft } from '@/lib/example-draft'
import { formSummary, productReview, possibleRepeats } from '@/lib/inbound-evidence'
import { marketTime } from '@/lib/market-time'
import { maqsamPhone } from '@/lib/maqsam-phone'
import { canPrepare, reviewTaskNote } from '@/lib/prep-eligibility'
import { sharedNumber } from '@/lib/queue-capacity'
import { invitationHeld, reviewHold, replyKinds, replyLabels, type ReplyKind } from '@/lib/reply-options'
import { summarizeTrials, type Trials } from '@/lib/trial-sequence'
import { relatedTasks } from '@/lib/workspace-queue'
import { ChannelPreferences } from './ChannelPreferences'
import { ContactStopNotice } from './ContactStopNotice'
import { ConversationGuide } from './ConversationGuide'
import { ContactHistory, useHistory } from './ContactHistory'
import { FindPhone } from './FindPhone'
import { ReplyCoach } from './ReplyCoach'
import { ReplyExample } from './ReplyExample'
import { WorkspaceAts } from './WorkspaceAts'
import { WorkspaceScheduler } from './WorkspaceScheduler'
import styles from './WorkspaceTools.module.css'
import local from './ContactOpening.module.css'

const names = { call: 'Call', email: 'Email', whatsapp: 'WhatsApp', linkedin: 'LinkedIn' } as const
type Props = {
  task: WorkspaceTask
  session: WorkSession
  siblings?: WorkspaceTask[]
  demoReview?: DemoReview
  disabled?: boolean
  lock: (busy: boolean) => void
  apply?: (progress: Trials | null, stop?: string, keys?: StopKeys) => void
  refresh: () => void
  openDraft?: (
    channel: 'Email' | 'WhatsApp' | 'Call' | 'LinkedIn',
    seed: { lang: OutreachLanguage; draft: Partial<DraftSet> }
  ) => void
}

// An open modal belongs to exactly one task and verified session. Never
// expose mutations in preview. Managers can still check ATS evidence.
export function ContactTools(props: Props) {
  const { session, task } = props
  if (session.guest || session.actor === 'demo' || (session.preview && session.actor !== 'manager'))
    return <p>Read-only preview. Switch to live mode to update a contact.</p>
  if (
    session.owner !== task.owner ||
    (session.actor !== 'manager' && session.actor !== task.owner) ||
    !['NOT_STARTED', 'IN_PROGRESS', 'WAITING', 'DEFERRED'].includes(task.status) ||
    !task.id ||
    !hasTaskContact(task)
  )
    return <p>Check this task, owner and linked contact in HubSpot.</p>
  if (session.preview && task.contactOnly)
    return <p>{session.ai && canPrepare(task)
      ? 'Use Research & Personalize on the contact profile. Preview keeps HubSpot unchanged.'
      : 'Contact only · No linked company details.'}</p>
  if (session.preview)
    return <WorkspaceAts task={task} canWork ai={session.ai} managerMode="simulate" onPending={props.lock} />
  return (
    <Tools key={[task.owner, task.id, task.contactId, task.companyId, session.actor].join('/')} {...props} />
  )
}

function Tools({
  task: source,
  session,
  siblings,
  demoReview,
  refresh,
  apply,
  openDraft,
  lock,
  disabled,
}: Props) {
  const managerMode = session.actor === 'manager' ? 'live' : undefined
  const [stopped, stop] = useState<WorkspaceTask['workspaceStop']>()
  const [restrictions, restrict] = useState<StopKeys>({})
  const task = withChannelStops(source, restrictions)
  const [progress, save] = useState<Trials>(() => task.trials ?? summarizeTrials([]))
  const [now] = useState(() => Date.now())
  const [inflight, pending] = useState(false)
  const busy = !!disabled || inflight
  const [uncertain, hold] = useState(false)
  const [message, setMessage] = useState('')
  const [language, setLanguage] = useState<OutreachLanguage>(() =>
    marketCode(task.country) === 'OTHER' ? 'en' : 'ar'
  )
  const [response, setResponse] = useState('unknown')
  const [example, selectExample] = useState(() => chooseCase(task))
  const scheduler = useRef<HTMLButtonElement>(null)
  const stopDialog = useRef<(() => void) | null>(null)
  const history = useHistory(task, managerMode)
  const related = relatedTasks(task, siblings, now)
  const relatedTime = related?.scheduled ? Date.parse(related.scheduled) : NaN
  const timeLabels = [
    ...new Set([marketTime('SA', relatedTime), marketTime(task.country, relatedTime)].filter(Boolean)),
  ]
  const returned = tabReviews(task, managerMode).find(
    (t) => !channelBlocked(task, t.channel) && !progress[t.channel]
  )
  const paused = progress.replied
  const reviewLocked = !!progress.evidenceUnavailable || (paused && reviewHold(progress.evidence?.value))
  const holdInvite = reviewLocked || (paused && invitationHeld(progress.evidence?.value))
  const recovery =
    progress.wrong ||
    progress.exhausted ||
    (task.type === 'TODO' && /^Follow-up · (Wrong number|All trials) ·/i.test(task.subject))
  const checkProduct = productReview(task.form, task.owner)
  const repeatForm = !!task.form && possibleRepeats(siblings ?? []).has(task.contactId)
  const shared = sharedNumber(task, siblings)
  const allow = !uncertain && !reviewLocked && !recovery && !checkProduct && !reviewTaskNote(task)
  const calendar = !task.contactOnly && allow && !holdInvite && !returned && !channelBlocked(task, 'email') && !!task.email
  const draftable = allow && !paused && !returned && openDraft
  const headers = { 'Content-Type': 'application/json', ...session.headers }
  const ids = { taskId: task.id, companyId: task.companyId, contactId: task.contactId }
  function setBusy(value: boolean) {
    pending(value)
    lock(value)
  }
  function updateProgress(value: Trials) {
    save(value)
    apply?.(value)
  }
  function failed(text: string) {
    hold(true)
    setMessage(text)
    // Never resume or infer a successful CRM write from an interrupted reply.
    apply?.({ ...progress, replied: true, evidenceUnavailable: true })
  }
  function saveStop(key: string, keys?: StopKeys) {
    for (const c of ['whatsapp', 'linkedin'] as const) if (!keys || keys[c]) clearReview(task, managerMode, c)
    if (keys) restrict((prev) => ({ ...prev, ...keys }))
    else stop({ key, crmBlocked: task.doNotContact })
    apply?.(null, key, keys)
    setMessage('Team restrictions saved. Close external drafts and record the request in HubSpot.')
  }
  async function request(path: string, body: object) {
    return fetch('/api/workspace/' + path, {
      method: 'POST',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify(body),
    })
  }
  async function stopOutreach() {
    if (busy || uncertain) return
    setBusy(true)
    try {
      const r = await request('contact-stop', { ...ids, action: 'stop', confirm: true })
      if (!r.ok) throw Error()
      const { key } = await r.json()
      if (typeof key !== 'string' || !/^[a-f0-9]{32}$/.test(key)) throw Error()
      saveStop(key)
    } catch {
      failed('Stop not confirmed. Do not contact. Refresh and record the opt-out in HubSpot.')
    } finally {
      setBusy(false)
    }
  }
  async function pause(value: boolean, attribute = true) {
    if (busy || uncertain || (!value && (reviewLocked || !progress.replyAt))) return
    setBusy(true)
    try {
      const r = await request('trials', {
        ...ids,
        action: value ? 'reply' : 'resume',
        ...(!value
          ? { reviewedAt: progress.replyAt, revision: progress.evidence?.revision }
          : attribute
            ? {}
            : { pauseOnly: true }),
        ...(attribute && value && response !== 'unknown'
          ? { channel: response.split('-')[0], outcome: response.split('-')[1] }
          : {}),
      })
      if (r.status === 409) {
        failed('The reply changed or is restricted. Refresh and review it first.')
        return
      }
      if (!r.ok) throw Error()
      const { trials, linked } = await r.json()
      if (
        typeof trials?.replied !== 'boolean' ||
        (trials.replied && !trials.replyAt) ||
        (value && !trials.replied)
      )
        throw Error()
      updateProgress(trials)
      if (trials.replied !== value) {
        setMessage('A new reply needs review. Outreach is still paused.')
        return
      }
      setMessage(
        value
          ? task.contactOnly
            ? 'Outreach paused across your contact-only tasks for this person.'
            : 'Outreach paused for this contact across your tasks for this company.'
          : 'Outreach resumed after review.'
      )
      if (attribute && value && response !== 'unknown')
        setMessage(
          linked
            ? 'Reply recorded against the latest confirmed message.'
            : 'Outreach paused. No recent confirmed send matched this channel.'
        )
      if (!value) setResponse('unknown')
    } catch {
      failed('Could not verify the update. Refresh before continuing.')
    } finally {
      setBusy(false)
    }
  }
  async function labelReply(value: ReplyKind) {
    const info = progress.evidence
    if (busy || uncertain || !paused || !info || !progress.replyAt) return
    setBusy(true)
    try {
      const r = await request('trials', {
        ...ids,
        action: 'label',
        reviewedAt: progress.replyAt,
        revision: info.revision,
        value: info.value === value ? 'unknown' : value,
      })
      if (!r.ok) throw Error()
      const { trials } = await r.json()
      if (
        !trials?.replied ||
        !trials?.evidence ||
        trials.replyAt !== progress.replyAt ||
        trials.evidence.revision !== info.revision + 1 ||
        trials.evidence.value !== (info.value === value ? 'unknown' : value)
      )
        throw Error()
      updateProgress(trials)
      setMessage('Reply label saved. Outreach is still paused.')
    } catch {
      failed('Label not confirmed. Refresh to check the latest reply before continuing.')
    } finally {
      setBusy(false)
    }
  }
  async function prepare(kind: 'sample' | 'local' | 'ai') {
    if (
      busy ||
      !draftable ||
      channelBlocked(task, 'email') ||
      task.mailReceipt ||
      progress.email ||
      !task.email
    )
      return
    if (kind === 'sample') {
      const role = caseFor(example, language, marketCode(task.country)).role
      const email = [
        greeting(task, language, 'email'),
        sampleText(task.owner, example, language, task.country),
        repLabel(task.owner, language) + '\n' + repBrand(task.owner, language),
      ].join('\n\n')
      draftable('Email', {
        lang: language,
        draft: { email, subject: (language === 'ar' ? 'مثال عملي عن ' : 'An example for ') + role },
      })
      return
    }
    if (kind === 'ai' && !session.ai) return
    setBusy(true)
    try {
      const result =
        kind === 'ai'
          ? await readGeneration(
              await request('draft', { taskId: task.id, lang: language, research: false, caseId: example })
            )
          : undefined
      const draft = replyDraft(
        task,
        language,
        result?.draft ?? exampleDraft(task, example, language),
        result?.questions,
        example
      )
      draftable('Email', { lang: language, draft })
    } catch {
      setMessage('Draft unavailable. Try a local example.')
    } finally {
      setBusy(false)
    }
  }
  function replyFor(via: 'email' | 'whatsapp', at: number) {
    if (
      !draftable ||
      !demoReview ||
      repeatForm ||
      related ||
      (hasWorkContact(task) && history?.contact !== 'none') ||
      (via === 'whatsapp' && (!maqsamPhone(task.phone, task.country) || shared)) ||
      task.mailReceipt
    )
      return
    return demoReply({ ...task, trials: progress }, demoReview, at, language, via)
  }
  const canDraftEmail =
    !!draftable && !channelBlocked(task, 'email') && !!task.email && !task.mailReceipt && !progress.email
  if (task.workspaceStop || stopped)
    return (
      <ContactStopNotice
        task={stopped ? { ...task, workspaceStop: stopped } : task}
        mode={managerMode}
        disabled={busy}
        lock={setBusy}
      />
    )
  if (task.doNotContact !== false)
    return <p role="alert">Contact blocked by HubSpot preferences. Review the record.</p>
  return (
    <div className={local.tools}>
      {message && <p role={uncertain ? 'alert' : 'status'}>{message}</p>}
      {uncertain ? (
        <button className={styles.secondary} onClick={refresh}>
          Refresh worklist
        </button>
      ) : (
        <>
          <div className={styles.row}>
            <div className={styles.inline}>
              <ConversationGuide
                restricted={!allow}
                stopRef={stopDialog}
                task={task}
                language={language}
                example={example}
                onSelect={selectExample}
                paused={paused}
                connected={!!progress.connected}
                pending={busy}
                onCalendar={calendar ? () => scheduler.current?.click() : undefined}
                onStop={stopOutreach}
                onPause={!paused ? () => void pause(true, false) : undefined}
                onLocal={canDraftEmail && !progress.connected ? () => void prepare('local') : undefined}
                onDraft={
                  canDraftEmail && session.ai && (!task.contactOnly || canPrepare(task)) && !progress.connected ? () => void prepare('ai') : undefined
                }
                onEmail={canDraftEmail ? () => void prepare('sample') : undefined}
              />
              <ChannelPreferences
                task={task}
                mode={managerMode}
                busy={busy}
                lock={setBusy}
                onSaved={(keys) => saveStop('', keys)}
                onUncertain={() => failed('Preferences unconfirmed. Refresh before continuing.')}
              />
            </div>
            <div className={local.signals} role="group" aria-label="Guide language">
              <div>
                {(['en', 'ar'] as const).map((l) => (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={l === language}
                    disabled={busy}
                    onClick={() => setLanguage(l)}
                  >
                    {l === 'en' ? 'English' : 'Arabic'}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {returned && (
            <p role="status" className={styles.warning}>
              Send unconfirmed. Check {names[returned.channel]} and the HubSpot timeline before resuming.
            </p>
          )}
          {paused ? (
            <div className={local.tools}>
              {progress.evidenceUnavailable && (
                <small role="alert">
                  Reply history unavailable. Keep outreach paused and refresh to check their request.
                </small>
              )}
              {!progress.evidenceUnavailable && progress.evidence && (
                <div className={local.signals} role="group" aria-label="Label this reply">
                  <strong>{names[progress.evidence.channel]} reply · optional</strong>
                  <div>
                    {replyKinds
                      .filter((k) => k !== 'unknown')
                      .map((k) => (
                        <button
                          type="button"
                          disabled={busy}
                          key={k}
                          aria-pressed={progress.evidence?.value === k}
                          onClick={() => labelReply(k)}
                        >
                          {replyLabels[k]}
                        </button>
                      ))}
                  </div>
                  <small>
                    {progress.evidence.value === 'declined'
                      ? 'Keep outreach paused. Record a stop if they asked for no further contact. Select again only to correct this label.'
                      : progress.evidence.value === 'price'
                        ? 'Use the approved price on the requested channel only. No call or meeting. Change the label if their request changes.'
                        : holdInvite
                          ? 'Share only what they asked for. Review their reply before offering a time.'
                          : 'Pick what they said. Select again to clear. A label never sends an invite or resumes outreach.'}
                  </small>
                  {progress.evidence.value === 'meeting' && calendar && (
                    <div>
                      <button type="button" disabled={busy} onClick={() => scheduler.current?.click()}>
                        Check host calendars
                      </button>
                    </div>
                  )}
                  {progress.evidence.value === 'declined' && (
                    <div>
                      <button type="button" disabled={busy} onClick={() => stopDialog.current?.()}>
                        Asked for no further contact…
                      </button>
                    </div>
                  )}
                </div>
              )}
              {!reviewLocked &&
                progress.evidence?.value === 'example' &&
                !channelBlocked(task, progress.evidence.channel) && (
                  <ReplyExample
                    key={progress.replyAt}
                    owner={task.owner}
                    country={task.country}
                    channel={names[progress.evidence.channel]}
                    matched={progress.evidence.pack}
                    suggested={example}
                    language={language}
                    busy={busy}
                  />
                )}
              {!reviewLocked &&
                !returned &&
                progress.evidence &&
                !channelBlocked(task, progress.evidence.channel) &&
                (progress.evidence.value === 'process' || progress.evidence.value === 'need') && (
                  <ReplyCoach
                    key={progress.replyAt + '-' + progress.evidence.revision}
                    owner={task.owner}
                    country={task.country}
                    signal={progress.evidence.value}
                    language={progress.evidence.pack?.language ?? language}
                    example={progress.evidence.pack?.example ?? example}
                    busy={busy}
                    allowCopy
                  />
                )}
              {!reviewLocked && (
                <button
                  className={styles.secondary}
                  disabled={busy || !progress.replyAt}
                  onClick={() => pause(false)}
                >
                  Resume after reviewing reply
                </button>
              )}
            </div>
          ) : (
            <div className={styles.inline}>
              <select
                aria-label="Reply channel and outcome"
                value={response}
                disabled={busy}
                onChange={(e) => {
                  if (e.target.value === 'stop') {
                    setResponse('unknown')
                    stopDialog.current?.()
                    return
                  }
                  setResponse(e.target.value)
                }}
              >
                <option value="unknown">Reply · unknown channel</option>
                <option value="stop">Asked for no further contact…</option>
                {(['email', 'whatsapp', 'linkedin'] as const).map((c) => (
                  <optgroup key={c} label={names[c]}>
                    <option value={c + '-reply'}>{names[c]} · replied</option>
                    <option value={c + '-positive'}>{names[c]} · positive reply</option>
                  </optgroup>
                ))}
              </select>
              <button className={styles.secondary} disabled={busy} onClick={() => pause(true)}>
                Reply received · pause
              </button>
            </div>
          )}
          {hasWorkContact(task) && <ContactHistory history={history} unknown={task.kind === 'unknown'} contactOnly={task.contactOnly} />}
          {shared && (
            <p role="note" aria-label="Shared number" className={local.notice}>
              Another contact shares this number. Verify the recipient before calling or using WhatsApp.
            </p>
          )}
          {related ? (
            <div role="note" aria-label="Related tasks" className={local.notice}>
              {related.count} other open task{related.count === 1 ? '' : 's'} for this contact in the loaded
              list.
              {related.scheduled && (
                <> Next follow-up · {timeLabels.join(' / ')}. Check before reaching out.</>
              )}
            </div>
          ) : (
            <small>Loaded list only · Check All open for other callbacks.</small>
          )}
          {(progress.email || related?.emailed) && !paused && (
            <small>
              Check your inbox before the next touch. Gmail is send-only here. Pause if they replied.
            </small>
          )}
          {task.form && (
            <div role="note" aria-label="Online request" className={local.notice}>
              <strong>{formSummary(task.form)}</strong>
              {checkProduct && <span>Check product and owner before using this seller’s draft.</span>}
              {repeatForm && (
                <span>Possible repeat. Same name and company on another demo form within 15 minutes.</span>
              )}
              {(['email', 'whatsapp'] as const).map(
                (via) =>
                  replyFor(via, now) && (
                    <button
                      key={via}
                      type="button"
                      className={styles.secondary}
                      disabled={busy}
                      onClick={() => {
                        const answer = replyFor(via, Date.now())
                        if (!answer || !openDraft) {
                          setMessage('Recheck the latest demo request in Online leads.')
                          return
                        }
                        openDraft(names[via], {
                          lang: language,
                          draft:
                            via === 'email'
                              ? { email: answer.email, subject: answer.subject }
                              : { whatsapp: answer.whatsapp },
                        })
                      }}
                    >
                      Draft {names[via] === 'Email' ? 'email' : 'WhatsApp'} reply
                    </button>
                  )
              )}
            </div>
          )}
          <div className={styles.inline}>
            {calendar && !busy && (
              <WorkspaceScheduler
                actor={task.owner}
                task={{ ...task, trials: progress }}
                managerMode={managerMode}
                triggerRef={scheduler}
                suggestedAgenda={meetingAgenda(task.owner, example, language, task.country)}
                topic={
                  task.owner === 'daniel' || task.owner === 'marita'
                    ? {
                        owner: task.owner,
                        example,
                        country: task.country,
                        language,
                        evidence: progress.evidence,
                      }
                    : undefined
                }
              />
            )}
            {!returned && !channelBlocked(task, 'call') && !paused && (
              <FindPhone task={task} mode={managerMode} disabled={busy} lock={setBusy} />
            )}
          </div>
          <WorkspaceAts
            task={task}
            canWork
            ai={session.ai}
            onPending={setBusy}
            disabled={busy}
            managerMode={managerMode}
          />
        </>
      )}
    </div>
  )
}
