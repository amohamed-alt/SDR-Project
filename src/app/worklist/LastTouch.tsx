'use client'

import { useEffect, useState } from 'react'
import { ChevronDown, Mail, MessageCircle, MessageSquare, NotebookPen, Phone, RefreshCw } from 'lucide-react'
import type { WorkspaceTask } from '@/lib/workspace-task-types'
import type { HistoryEntry, WorklistHistory } from '@/lib/worklist-history'
import { reviewEvent, tabReviews } from '@/lib/channel-review'
import {
  callAttemptLabel, canRecoverContact, channelStatus, messageSteps, recommendTouch, stepLabels,
} from '@/lib/worklist-sequence'
import type { Kind } from './queue'
import type { WorkSession } from './Gate'
import { NextSteps, type StepContext } from './NextSteps'
import styles from './LastTouch.module.css'
import { CareerCallDelta } from './CareerIntel'

type Props = {
  task: WorkspaceTask
  session: WorkSession
  overview?: boolean
  onReview?: (step: Kind) => void
} & StepContext

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Riyadh',
  day: 'numeric',
  month: 'short',
  year: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const icons = { Email: Mail, WhatsApp: MessageCircle, LinkedIn: MessageSquare, Call: Phone, Note: NotebookPen }
function practice(task: WorkspaceTask): WorklistHistory {
  if (task.lastContacted === '') return {
    partial: false, messages: [],
    coverage: { outboundCalls: 0, email: 'none', whatsapp: 'none', linkedin: 'none' },
  }
  const due = Math.min(Date.now(), Date.parse(task.due) || Date.now())
  return {
    partial: false,
    coverage: { outboundCalls: 1, email: 'received', whatsapp: 'none', linkedin: 'logged' },
    messages: [
      {
        channel: 'Email',
        direction: 'Received',
        at: due - 86400000,
        text: 'Could you walk us through how your team handles candidate shortlists? Thursday morning works for us.',
      },
      {
        channel: 'LinkedIn',
        direction: 'Sent',
        at: due - 172800000,
        text:
          'Hi ' +
          task.firstName +
          ', would a short walkthrough of Talentera help with the hiring plan at ' +
          task.company +
          '?',
      },
    ],
    lastCall: { channel: 'Call', direction: 'Outgoing', at: due - 259200000, title: 'Unanswered', text: '' },
  }
}

function Entry({ entry, compact = false }: { entry: HistoryEntry; compact?: boolean }) {
  const Icon = icons[entry.channel]
  return (
    <div className={styles.entry}>
      <div className={styles.meta}>
        <span>
          <Icon size={13} />
          {entry.channel}
        </span>
        {entry.direction && (
          <span>{entry.direction === 'Unknown' ? 'Direction unknown' : entry.direction}</span>
        )}
        <time title="Riyadh time" dateTime={new Date(entry.at).toISOString()}>
          {clock.format(entry.at)}
        </time>
      </div>
      <div className={compact ? styles.clamp : styles.text} dir="auto">
        {entry.title && <strong>{entry.title}</strong>}
        {entry.text ||
          (entry.channel === 'Call'
            ? ''
            : entry.channel === 'Note'
              ? 'Note unavailable'
              : 'Message body unavailable')}
      </div>
    </div>
  )
}

function History({ task, session, reload, overview, onReview, ...steps }: Props & { reload: () => void }) {
  const demo = session.actor === 'demo'
  const mode = session.actor === 'manager' ? 'live' : undefined
  const active = !demo && !session.preview && !!onReview
  const [pending, setPending] = useState(() => active ? tabReviews(task, mode)[0]?.channel : undefined)
  useEffect(() => {
    if (!active) return
    const check = () => setPending(tabReviews(task, mode)[0]?.channel)
    window.addEventListener(reviewEvent, check)
    return () => window.removeEventListener(reviewEvent, check)
  }, [active, task, mode])
  const [now] = useState(() => Date.now())
  const { id, contactId, companyId } = task
  const [result, save] = useState<WorklistHistory | 'failed' | 'changed' | null>(() =>
    demo ? practice(task) : null,
  )
  const [expanded, toggle] = useState(false)
  useEffect(() => {
    if (demo) return
    const abort = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const query = new URLSearchParams({ taskId: id, contactId, companyId })
        const response = await fetch('/api/workspace/worklist/history?' + query, {
          headers: session.headers,
          cache: 'no-store',
          signal: abort.signal,
        })
        const value = response.ok ? await response.json() : response.status === 409 ? 'changed' : 'failed'
        if (!abort.signal.aborted) save(value === 'changed' || Array.isArray(value?.messages) ? value : 'failed')
      } catch {
        if (!abort.signal.aborted) save('failed')
      }
    }, 300)
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [id, contactId, companyId, demo, session.headers])
  const history = result && typeof result === 'object' ? result : null
  const first = history?.messages[0]
  const extras = history
    ? [...history.messages.slice(1), history.lastCall, history.lastNote]
        .filter((item): item is HistoryEntry => !!item)
        .sort((a, b) => b.at - a.at)
    : []
  const entries = first || extras.length > 0
  const calls = history?.coverage?.outboundCalls
  const note = [history?.lastCall, history?.lastNote].filter((e): e is HistoryEntry => !!e?.text)
    .sort((a, b) => b.at - a.at)[0]
  const next = history && recommendTouch(task, history, steps.related ?? [], !!steps.incomplete, now)
  const recovery = active && canRecoverContact(task)
  const label = callAttemptLabel(task)
  const messages = history && (
    <>
      {first && <Entry entry={first} compact={!expanded} />}
      {expanded && extras.map((item, i) => <Entry key={i} entry={item} />)}
      {entries && (
        <button type="button" className={styles.toggle} onClick={() => toggle(!expanded)} aria-expanded={expanded}>
          {expanded ? 'Show less' : extras.length ? 'Recent activity (' + (extras.length + Number(!!first)) + ')' : 'Read message'}
          <ChevronDown size={14} />
        </button>
      )}
      {!history.partial && history.lastCall && <CareerCallDelta task={task} lastCall={history.lastCall.at} />}
      <NextSteps task={task} history={history} clock={clock} {...steps} />
    </>
  )
  return (
    <section className={styles.card} aria-label="Contact timeline" aria-busy={!result}>
      <div className={styles.head}>
        <strong title="Attempt in this task’s confirmed call sequence">
          {task.type === 'CALL' ? label : 'Contact history'}
        </strong>
        {demo ? (
          <span className={styles.practice}>Practice example</span>
        ) : (
          <button
            type="button"
            className={styles.refresh}
            aria-label="Refresh message history"
            onClick={reload}
            disabled={!result}
          >
            <RefreshCw size={13} />
          </button>
        )}
      </div>
      {active && pending && (
        <button className={styles.review} type="button" onClick={() => onReview(stepLabels[pending])}>
          Check {stepLabels[pending]} · send unconfirmed
        </button>
      )}
      {recovery && (
        <button className={styles.review} type="button" onClick={() => onReview('Call')}>
          {task.trials?.wrong ? 'Find a better number' : 'Get another contact'}
        </button>
      )}
      {!result ? (
        <div role="status" className={styles.hint}>
          Checking HubSpot…
        </div>
      ) : !history ? (
        <div role="status" className={styles.hint}>
          {result === 'changed'
            ? 'Refresh the queue to verify this contact.'
            : 'History unavailable. Try refreshing.'}
        </div>
      ) : (
        <>
          <div className={styles.hint}>
            {calls == null ? 'Outbound count unavailable' : calls + ' outbound ' + (calls === 1 ? 'call' : 'calls') + ' on this contact'}
            {history.lastCall?.title && ' · Last call · ' + history.lastCall.title}
          </div>
          <div className={styles.coverage} role="group" aria-label="HubSpot contact logs">
            {messageSteps.map((key) => (
              <div key={key}>
                <strong>{stepLabels[key]}</strong>
                <span>{channelStatus(task, history, key)}</span>
              </div>
            ))}
          </div>
          {overview && note && (
            <div className={styles.clamp} dir="auto">
              <strong>{note.channel === 'Call' ? 'Call comment' : 'Last note'} · {clock.format(note.at)} KSA</strong>
              {note.text}
            </div>
          )}
          {!recovery && !pending && next && <div className={styles.hint}>{next.hint}</div>}
          {active && !pending && next?.step && (
            <button className={styles.review} type="button" onClick={() => onReview(stepLabels[next.step!])}>
              Review {stepLabels[next.step]} draft
            </button>
          )}
          {history.partial && <div className={styles.hint}>Some HubSpot activity could not be verified.</div>}
          {overview ? (
            <details className={styles.history}>
              <summary>Messages &amp; next steps</summary>
              {messages}
            </details>
          ) : messages}
        </>
      )}
    </section>
  )
}

export default function LastTouch({ task, session, ...steps }: Props) {
  const [revision, bump] = useState(0)
  if (
    session.actor !== 'demo' &&
    (task.owner !== session.owner ||
      task.ownershipConflict ||
      !task.insights ||
      !task.contactId ||
      !task.companyId)
  )
    return null
  const key = [
    session.actor,
    session.owner,
    session.preview,
    task.id,
    task.contactId,
    task.companyId,
    task.mailReceipt,
    task.trials?.lastAttempt,
    task.trials?.wrong,
    task.trials?.connected,
    task.trials?.replied,
    task.trials?.email,
    task.trials?.whatsapp,
    task.trials?.linkedin,
    task.lastContacted,
    revision,
  ].join('/')
  return <History key={key} session={session} task={task} reload={() => bump((v) => v + 1)} {...steps} />
}
