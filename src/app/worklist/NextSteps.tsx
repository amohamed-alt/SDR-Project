import { useState } from 'react'
import { CalendarPlus, Copy } from 'lucide-react'
import { responses, type BuyerReply } from '@/lib/conversation-kit'
import { analyzeContact, callBrief, replyIntent, suggestedReply } from '@/lib/worklist-assistant'
import type { WorkspaceTask } from '@/lib/workspace-task-types'
import type { WorklistHistory } from '@/lib/worklist-history'
import s from './NextSteps.module.css'

export type StepContext = {
  related?: WorkspaceTask[]
  incomplete?: boolean
  onFollowUp?: () => void
}

type Props = StepContext & {
  task: WorkspaceTask
  history: WorklistHistory
  clock: Intl.DateTimeFormat
}

const labels: Partial<Record<BuyerReply, string>> = {
  incumbent: 'Existing system',
  timing: 'Timing',
  interested: 'Meeting request',
  information: 'Example request',
  referral: 'Different contact',
}

function CopyText({ value, label }: { value: string; label: string }) {
  const [result, setResult] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setResult('Copied')
    } catch {
      setResult('Select the text above to copy.')
    }
  }
  return (
    <div className={s.row}>
      <button type="button" className={s.action} onClick={copy}>
        <Copy size={13} />
        {label}
      </button>
      <small role="status">{result}</small>
    </div>
  )
}

export function NextSteps({ task, history, related = [], incomplete = false, onFollowUp, clock }: Props) {
  const [now] = useState(() => Date.now())
  const { recent, intent, optOut, restricted, canSuggest, latest, promise, canPlan, existing } =
    analyzeContact(task, history, related, incomplete, now)
  const [lang, setLang] = useState<'ar' | 'en'>(() =>
    /[\u0600-\u06ff]/.test(history.messages[0]?.text || '') ? 'ar' : 'en',
  )
  const [notes, setNotes] = useState('')
  const [chosen, choose] = useState<BuyerReply | ''>('')
  const kind = chosen || intent
  const reply = kind && canSuggest && latest ? suggestedReply(task, lang, kind, latest.text) : null
  const label = kind && (labels[kind] || responses.find(([v]) => v === kind)?.[1])
  const brief = callBrief(task, notes, now)
  const pause = optOut || restricted || intent === 'declined'
  const noteIntent = replyIntent(notes)
  const noteHold = noteIntent === 'stop' || noteIntent === 'declined'
  const savedNote = history.lastCall?.text || history.lastNote?.text
  const match = promise?.match
  const needReview = incomplete || history.partial

  return (
    <div className={s.panel}>
      {optOut ? (
        <div className={s.alert}>
          Possible stop request. Pause outreach and check the original wording and channel preferences.
        </div>
      ) : intent === 'declined' ? (
        <div className={s.alert}>Possible decline. Verify the reply and pause further pitches.</div>
      ) : restricted ? (
        <div className={s.alert}>
          Review the existing contact restrictions and task status before proceeding.
        </div>
      ) : latest?.direction === 'Unknown' ? (
        <div className={s.alert}>Direction unknown. Check the original thread before responding.</div>
      ) : null}
      {recent.length > 0 && (
        <details className={s.section}>
          <summary className={s.warning}>
            Check before repeating · {recent.length} outbound{' '}
            {recent.length === 1 ? 'activity' : 'activities'} in 24h
          </summary>
          {recent.map((e) => (
            <div key={e.channel + e.at} className={s.row}>
              <b>
                {e.channel} · {e.direction}
              </b>
              <time dateTime={new Date(e.at).toISOString()}>{clock.format(e.at)} KSA</time>
            </div>
          ))}
          <small>
            Recent records for this contact only. Coordinate before switching channels. Check for an agreed
            callback.
          </small>
        </details>
      )}
      {promise && !pause && (
        <details className={s.section}>
          <summary>
            {promise.side === 'buyer' ? 'Waiting on buyer?' : 'Check our commitment'}
            {match
              ? ' · possible task match'
              : needReview
                ? ' · partial history'
                : existing
                  ? ' · review open tasks'
                  : promise.side === 'team'
                    ? ' · no visible follow-up'
                    : ''}
          </summary>
          <small>
            {promise.item.channel} · {clock.format(promise.item.at)} KSA
          </small>
          <div className={s.quote} dir="auto">
            {promise.part}
          </div>
          {match ? (
            <>
              <small>
                {match.id === task.id ? 'Current task' : 'Other open follow-up'} · Check the terms and date
                before creating another.
              </small>
              <div className={s.quote} dir="auto">
                {match.context || match.subject}
              </div>
            </>
          ) : (
            <small>
              {promise.side === 'buyer'
                ? 'Check what they offered and when. An offer from the buyer is not a task for the rep.'
                : 'Verify who promised what, the due date and any later fulfillment in HubSpot.'}
            </small>
          )}
        </details>
      )}
      {!pause && intent && (
        <details className={s.section}>
          <summary>
            {chosen ? 'Selected response' : 'Possible reply'} · {label}
          </summary>
          {!reply ? (
            <small>Check channel preferences and the original reply before continuing.</small>
          ) : (
            <>
              <div className={s.row}>
                <select
                  aria-label="Review buyer intent"
                  value={kind}
                  onChange={(e) => choose(e.target.value as BuyerReply)}
                >
                  {responses.map(([value, name]) => (
                    <option key={value} value={value}>
                      {labels[value] || name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className={s.action}
                  onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
                >
                  {lang === 'ar' ? 'English' : 'عربي'}
                </button>
              </div>
              <small>{reply.next}</small>
              {reply.line && !noteHold && (
                <>
                  <div className={s.quote} dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang}>
                    {reply.line}
                  </div>
                  <CopyText key={reply.line} value={reply.line} label="Copy draft" />
                </>
              )}
            </>
          )}
        </details>
      )}
      <details className={s.section}>
        <summary>Call notes &amp; handoff</summary>
        <small>
          Local draft only. Copy before changing tasks, tabs or refreshing. Exclude candidate data.
        </small>
        <textarea
          aria-label="Call notes for internal handoff"
          rows={3}
          dir="auto"
          maxLength={1600}
          placeholder="What did they ask for? Who promised what, and by when?"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        {savedNote && !notes && (
          <button type="button" className={s.action} onClick={() => setNotes(savedNote)}>
            Use {history.lastCall?.text ? 'last call notes' : 'last CRM note'}
          </button>
        )}
        {brief && (
          <>
            {noteHold && (
              <div className={s.alert}>
                Check the decline or stop request in these notes before any further outreach.
              </div>
            )}
            <div className={s.quote}>{brief}</div>
            <CopyText key={brief} value={brief} label="Copy internal brief" />
          </>
        )}
      </details>
      {(promise || brief || intent) &&
        !pause &&
        !noteHold &&
        kind !== 'stop' &&
        kind !== 'declined' &&
        (canPlan && onFollowUp ? (
          <button type="button" className={s.action} onClick={onFollowUp}>
            <CalendarPlus size={14} />
            Review a new follow-up
          </button>
        ) : needReview ? (
          <small>Check the full history and open tasks before scheduling.</small>
        ) : existing > 0 ? (
          <small>
            Check {existing} open follow-up{existing > 1 ? 's' : ''} in Overview before adding another.
          </small>
        ) : null)}
    </div>
  )
}
