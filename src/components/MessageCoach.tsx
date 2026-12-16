'use client'

import { useState } from 'react'
import { ChevronDown, SlidersHorizontal, Undo2 } from 'lucide-react'
import type { WorkspaceTask } from '@/lib/workspace-task-types'
import type { OutreachLanguage } from '@/lib/outreach-copy'
import {
  defaultOpening,
  messageOption,
  replaceAsk,
  type Ask,
  type Opening,
  type WrittenChannel,
  type MessageText,
} from '@/lib/message-options'
import { reviewMessage } from '@/lib/message-review'
import s from './MessageCoach.module.css'

type Props = {
  task: WorkspaceTask
  lang: OutreachLanguage
  channel: WrittenChannel
  body: string
  subject: string
  disabled: boolean
  onApply?: (change: MessageText) => void
}

function same(a: MessageText, b: MessageText) {
  return a.body === b.body && a.subject === b.subject
}

// Mount per task, language and channel. No contact text leaves this component
// except through the same controlled editor used for a manual edit.
export function MessageCoach({ task, lang, channel, body, subject, disabled, onApply }: Props) {
  const email = channel === 'email',
    wa = channel === 'whatsapp'
  const [opening, setOpening] = useState<Opening>(() => defaultOpening(task, channel))
  const [goal, setGoal] = useState<Ask>(channel === 'linkedin' ? 'process' : 'example')
  const [second, toggle] = useState(false)
  const [history, remember] = useState<{ before: MessageText; after: MessageText }>()
  const text = { body, subject: email ? subject : '' }
  const undo = history && same(history.after, text)
  const review = reviewMessage(channel, body, subject, lang)
  const preview = body.replace(/\s+/g, ' ').trim()
  const next = messageOption(task, channel, lang, opening, goal, second)
  const askEdit = replaceAsk(body, review.ask, next.ask)
  const dir = lang === 'ar' ? 'rtl' : 'ltr'
  const notice = review.warnings[0]
  function apply(after: MessageText) {
    if (disabled || !onApply) return
    remember({ before: text, after })
    onApply(after)
  }

  return (
    <section className={s.panel} aria-label="Message review">
      <details>
        <summary>
          <SlidersHorizontal size={15} aria-hidden />
          <strong>Hooks &amp; CTA</strong>
          <span>
            {notice
              ? review.warnings.length + ' to review'
              : email
                ? 'Inbox preview'
                : wa
                  ? 'Chat preview'
                  : 'DM preview'}
          </span>
          <ChevronDown size={16} aria-hidden />
        </summary>
        <div className={s.inside}>
          <div className={s.preview}>
            <small>{email ? 'Inbox' : 'Notification'} preview · approximate</small>
            {email && (
              <b dir={dir} lang={lang}>
                {subject.trim() || 'No subject'}
              </b>
            )}
            <div dir={dir} lang={lang}>
              {preview || 'No message yet'}
            </div>
          </div>
          <dl className={s.readback}>
            <dt>Hook</dt>
            <dd dir={dir} lang={lang}>
              {review.opener || '—'}
            </dd>
            <dt>CTA</dt>
            <dd dir={dir} lang={lang}>
              {review.ask || '—'}
            </dd>
          </dl>
          <p className={s.hint}>
            {email
              ? 'Keep the subject true to the first line. Text checks cannot predict inbox placement.'
              : wa
                ? 'Use WhatsApp only with consent. Identify yourself and ask before sharing files.'
                : 'Start with one work situation. Avoid implying a connection or a conversation that never happened.'}
          </p>
          {onApply && (
            <>
              <div className={s.options}>
                <label>
                  Hook style
                  <select
                    aria-label="Hook style"
                    value={opening}
                    disabled={disabled}
                    onChange={(e) => setOpening(e.target.value as Opening)}
                  >
                    <option value="scene">Work scenario</option>
                    <option value="detail">Practical idea</option>
                    <option value="contrast">Contrast</option>
                  </select>
                </label>
                <label>
                  CTA goal
                  <select
                    aria-label="CTA goal"
                    value={goal}
                    disabled={disabled}
                    onChange={(e) => setGoal(e.target.value as Ask)}
                  >
                    <option value="example">Offer an example</option>
                    <option value="process">Ask about process</option>
                    <option value="meeting">Short meeting</option>
                  </select>
                </label>
              </div>
              <div className={s.suggestion}>
                <div className={s.heading}>
                  <strong>Local suggestion</strong>
                  {email && (
                    <div role="group" aria-label="Subject options">
                      {[false, true].map((b) => (
                        <button
                          key={String(b)}
                          type="button"
                          aria-pressed={second === b}
                          disabled={disabled}
                          onClick={() => toggle(b)}
                        >
                          Subject {b ? 'B' : 'A'}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {email && (
                  <b dir={dir} lang={lang}>
                    {next.subject}
                  </b>
                )}
                <div className={s.message} dir={dir} lang={lang}>
                  {next.body}
                </div>
              </div>
              <p className={s.hint}>
                {task.form || task.recentInbound
                  ? 'Check the original enquiry before replacing your draft. '
                  : task.kind === 'followup'
                    ? 'Check the last message and avoid repeating the same point. '
                    : ''}
                Use suggestion replaces this {email ? 'subject and email' : 'message'} only.
              </p>
              <div className={s.actions}>
                <button
                  type="button"
                  className={s.apply}
                  disabled={disabled || same(text, next)}
                  onClick={() => apply({ body: next.body, subject: next.subject })}
                >
                  Use suggestion
                </button>
                {askEdit !== null && askEdit !== body && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => apply({ ...text, body: askEdit })}
                  >
                    Use CTA only
                  </button>
                )}
                {email && next.subject !== subject && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => apply({ ...text, subject: next.subject })}
                  >
                    Use subject only
                  </button>
                )}
                {undo && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      if (!disabled) {
                        onApply(history.before)
                        remember(undefined)
                      }
                    }}
                  >
                    <Undo2 size={14} aria-hidden />
                    Undo suggestion
                  </button>
                )}
              </div>
              <span className={s.change} role="status">
                {undo ? 'Draft updated. Nothing sent.' : ''}
              </span>
            </>
          )}
        </div>
      </details>
      {notice && (
        <ul className={s.warnings}>
          {review.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </section>
  )
}
