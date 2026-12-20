'use client'

import { useState } from 'react'
import { Copy } from 'lucide-react'
import { hiringBrief } from '@/lib/recruiting-brief'
import {
  corrections,
  evidenceSources,
  type Provenance,
  type Correction,
  type HiringReview,
} from '@/lib/hiring-review-types'
import { coachNotes, publishHiringReview, roleDemo, screeningHours } from '@/lib/rep-coach'
import { publicAtsLink } from '@/lib/workspace-ats-fields'
import { SDR_OWNERS } from '@/lib/sdr-owners'
import type { WorkspaceTask } from '@/lib/workspace-task-types'
import type { WorkSession } from './Gate'
import styles from './RepTools.module.css'

type Props = { task: WorkspaceTask; session: WorkSession }
type Lang = 'ar' | 'en'

function CopySample({ value, label }: { value: string; label: string }) {
  const [message, set] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      set('Copied')
    } catch {
      set('Select text to copy')
    }
  }
  return (
    <span className={styles.row}>
      <button type="button" className={styles.button} onClick={copy}>
        <Copy size={12} />
        {label}
      </button>
      <small role="status">{message}</small>
    </span>
  )
}
function Example({ value, label, lang }: { value: string; label: string; lang: Lang }) {
  return (
    <>
      <p lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} className={styles.text}>
        {value}
      </p>
      <CopySample value={value} key={value} label={label} />
    </>
  )
}

function MiniDemo({ task, lang }: { task: WorkspaceTask; lang: Lang }) {
  const [url, pick] = useState('')
  const jobs = hiringBrief(task)?.job
    ? (task.hiring?.jobs || []).filter((j) => j.title?.trim() && publicAtsLink(j.url))
    : []
  const job = jobs.find((j) => j.url === url) || jobs.find((j) => j.excerpt) || jobs[0]
  const [pasted, set] = useState('')
  const [focus, select] = useState(0)
  const [product, choose] = useState<'Talentera' | 'Evalufy'>(
    task.owner === 'daniel' ? 'Evalufy' : 'Talentera',
  )
  const supplied = pasted.trim()
  const text = supplied || job?.excerpt || ''
  const demo = roleDemo(text, product, lang, focus)
  return (
    <details className={styles.section}>
      <summary>Job description → mini demo</summary>
      {jobs.length > 1 && (
        <label>
          Verified opening
          <select
            value={job.url}
            onChange={(e) => {
              pick(e.target.value)
              select(0)
            }}
            disabled={!!supplied}
          >
            {jobs.map((j, i) => (
              <option key={j.url + i} value={j.url}>
                {j.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {job && (
        <a dir="auto" target="_blank" rel="noreferrer" href={publicAtsLink(job.url)}>
          {job.title} ↗
        </a>
      )}
      <label>
        Public responsibilities or requirements
        <textarea
          rows={3}
          maxLength={5000}
          value={pasted}
          dir="auto"
          placeholder="Paste a job description, e.g. handle customer complaints and review invoices."
          onChange={(e) => {
            set(e.target.value)
            select(0)
          }}
        />
      </label>
      {text ? (
        <small>
          {supplied ? 'Using pasted description only.' : 'Using a public excerpt from the linked vacancy.'}{' '}
          Review the matched skill before sharing. This is an illustrative exercise.
        </small>
      ) : (
        <small>
          No verified description. Paste public job duties without candidate or contact information.
        </small>
      )}
      {!supplied && job?.excerpt && (
        <details className={styles.excerpt}>
          <summary>Read source excerpt</summary>
          <p dir="auto">{job.excerpt}</p>
        </details>
      )}
      {text && !demo && (
        <p>
          No supported skill found. Try a specific responsibility such as inventory control, SQL, or customer
          support.
        </p>
      )}
      {demo && (
        <>
          <div className={styles.row}>
            {(['Talentera', 'Evalufy'] as const).map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={name === product}
                className={styles.button}
                onClick={() => choose(name)}
              >
                {name}
              </button>
            ))}
          </div>
          <label>
            Matched skill
            <select value={demo.focus} dir="auto" onChange={(e) => select(Number(e.target.value))}>
              {demo.options.map((name, i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <Example value={demo.hook} lang={lang} label="Copy opener" />
          <Example value={demo.sample} lang={lang} label="Copy demo" />
        </>
      )}
    </details>
  )
}

function Estimate() {
  const [count, volume] = useState(''),
    [minutes, time] = useState(''),
    [alternative, compare] = useState('')
  const hours = screeningHours(count, minutes, alternative)
  const format = (value: number) =>
    value > 0 && value < 0.01 ? '<0.01' : value.toLocaleString('en-US', { maximumFractionDigits: 2 })
  return (
    <details className={styles.section}>
      <summary>Screening time calculator</summary>
      <small>
        Use the buyer’s figures for one role or period. Compare a hypothetical time per application.
      </small>
      <label>
        Applications
        <input
          value={count}
          onChange={(e) => volume(e.target.value)}
          inputMode="numeric"
          maxLength={7}
          placeholder="e.g. 300"
        />
      </label>
      <label>
        Minutes per CV
        <input
          value={minutes}
          onChange={(e) => time(e.target.value)}
          inputMode="decimal"
          maxLength={7}
          placeholder="e.g. 5"
        />
      </label>
      <label>
        Alternative minutes per CV · optional
        <input
          value={alternative}
          onChange={(e) => compare(e.target.value)}
          inputMode="decimal"
          maxLength={7}
          placeholder="e.g. 3"
        />
      </label>
      <output className={styles.block} aria-live="polite">
        {hours ? (
          <>
            <strong>{format(hours.current)} staff hours now</strong>
            {hours.projected !== null && hours.delta !== null && (
              <span>
                {format(hours.projected)} h in the alternative ·{' '}
                {hours.delta === 0
                  ? 'no change'
                  : format(Math.abs(hours.delta)) + ' h ' + (hours.delta > 0 ? 'less' : 'more')}
              </span>
            )}
            <small>Applications × minutes ÷ 60. An estimate only, with no assumed product benefit.</small>
          </>
        ) : (
          'Enter a whole number of applications (1–1,000,000) and positive minutes (up to 1,440).'
        )}
      </output>
    </details>
  )
}

function Coaching({ lang, allow }: { lang: Lang; allow: boolean }) {
  const [notes, set] = useState('')
  const [allowed, permit] = useState(false)
  const outcome = coachNotes(notes, lang)
  return (
    <details className={styles.section}>
      <summary>Handoff gaps &amp; call coaching</summary>
      <small>
        Use anonymized notes or an authorized transcript. Nothing here is recorded, sent or scored against a
        rep.
      </small>
      <label className={styles.confirm}>
        <input
          type="checkbox"
          checked={allowed}
          onChange={(e) => {
            permit(e.target.checked)
            set('')
          }}
        />
        I can use this material for coaching.
      </label>
      {allowed && (
        <>
          <label>
            Notes or one speaker per line
            <textarea
              dir="auto"
              rows={5}
              maxLength={10000}
              value={notes}
              onChange={(e) => set(e.target.value)}
              placeholder={'Buyer: CVs arrive by email. Manual review is slow.\nRep: We can show you a demo.'}
            />
          </label>
          <small>
            Use Rep / Buyer or المندوب / العميل. Labelled lines only count toward speaker metrics.
          </small>
          {outcome && (
            <>
              {outcome.found.length > 0 && (
                <p>
                  <strong>Topics to verify</strong> · {outcome.found.join(' · ')}
                </p>
              )}
              <p>
                <strong>Missing from these notes</strong> ·{' '}
                {outcome.missing.join(' · ') || 'No gaps detected. Confirm the details.'}
              </p>
              {outcome.question && allow && (
                <>
                  <strong>Ask before handoff</strong>
                  <Example value={outcome.question} lang={lang} label="Copy question" />
                </>
              )}
              {outcome.share !== null && (
                <p>
                  {outcome.share}% of labelled words from rep · {outcome.probes} rep turns with a question
                  mark.
                </p>
              )}
              <p className={styles.block}>{outcome.cue}</p>
              {outcome.followOn && allow && (
                <Example value={outcome.followOn} lang={lang} label="Copy follow-up question" />
              )}
              <small>Keyword and speaker checks can miss context. Confirm against the original notes.</small>
            </>
          )}
        </>
      )}
    </details>
  )
}
const date = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Riyadh',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})
export function CorrectionForm({ task, session }: Props) {
  const current = task.hiringReview
  const [correction, choose] = useState<Correction | ''>('')
  const [source, select] = useState<Provenance | ''>('')
  const [confirmedRevision, confirm] = useState<number | null>(null)
  const [busy, wait] = useState(false)
  const [status, report] = useState('')
  const held = current?.status === 'held'
  const blocked = current?.status === 'unavailable'
  const preview = session.preview || session.actor === 'demo'
  const canWrite =
    !preview && !blocked && task.owner === session.owner && task.insights && !task.ownershipConflict
  const restoring = correction === 'verified'
  const options = (Object.keys(corrections) as Correction[]).filter(
    (k) => k !== 'verified' || (held && session.actor === 'manager'),
  )
  const revision = current && current.status !== 'unavailable' ? current.revision : 0
  const confirmed = confirmedRevision === revision

  async function save() {
    if (!canWrite || !source || !correction || !confirmed || busy) return
    wait(true)
    report('')
    try {
      const response = await fetch('/api/workspace/worklist/hiring-review', {
        method: 'POST',
        cache: 'no-store',
        redirect: 'error',
        headers: { ...session.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskId: task.id,
          companyId: task.companyId,
          contactId: task.contactId,
          revision,
          correction,
          source,
          confirm: true,
        }),
      })
      const data = (await response.json()) as { review?: HiringReview; error?: string }
      const review = data.review
      if (!response.ok || !review || review.status === 'unavailable' || review.revision !== revision + 1) {
        report(data.error || 'Could not verify the review. Refresh before trying again.')
        return
      }
      publishHiringReview(task.companyId, review)
      choose('')
      select('')
      confirm(null)
      report(
        review.status === 'held' ? 'Correction saved. Hiring hooks paused.' : 'Current evidence restored.',
      )
    } catch {
      report('Save status unknown. Refresh the worklist before retrying.')
    } finally {
      wait(false)
    }
  }
  return (
    <details className={styles.section}>
      <summary>Correct a hiring signal</summary>
      {blocked ? (
        <p>Review unavailable. Hiring hooks are paused until the history can be verified.</p>
      ) : current ? (
        <>
          <p>
            <strong>{corrections[current.correction]}</strong> · {evidenceSources[current.source]}
          </p>
          <small>
            {current.reviewer === 'manager' ? 'Manager' : SDR_OWNERS[current.reviewer].shortName} ·{' '}
            {date.format(new Date(current.at))} KSA
          </small>
        </>
      ) : null}
      <small>
        Company-wide review in this workspace. This correction stays here. Only a manager can restore
        hooks after verification.
      </small>
      {canWrite ? (
        <fieldset disabled={busy} className={styles.fields}>
          <label>
            What did you confirm?
            <select
              value={correction}
              onChange={(e) => {
                choose(e.target.value as Correction)
                confirm(null)
                report('')
              }}
            >
              <option value="">Select correction</option>
              {options.map((k) => (
                <option key={k} value={k}>
                  {corrections[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Evidence
            <select
              value={source}
              onChange={(e) => {
                select(e.target.value as Provenance)
                confirm(null)
                report('')
              }}
            >
              <option value="">Choose source</option>
              {(Object.keys(evidenceSources) as Provenance[]).map((k) => (
                <option key={k} value={k}>
                  {evidenceSources[k]}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.confirm}>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => confirm(e.target.checked ? revision : null)}
            />
            {restoring
              ? 'I verified the current evidence for this company and it is safe to restore.'
              : 'I checked this source. Pause hiring hooks for all tasks at this company.'}
          </label>
          <button
            type="button"
            className={styles.button}
            disabled={!correction || !source || !confirmed}
            onClick={save}
          >
            {busy ? 'Saving…' : restoring ? 'Restore verified hooks' : 'Save & pause hooks'}
          </button>
        </fieldset>
      ) : preview ? (
        <small>Read-only preview. Corrections require a live workspace.</small>
      ) : null}
      <small role="status">{status}</small>
    </details>
  )
}

export function RepTools({ task, session }: Props) {
  const [lang, select] = useState<Lang>('ar')
  if (
    !task.insights ||
    !task.contactId ||
    !task.companyId ||
    task.ownershipConflict ||
    task.owner !== session.owner
  )
    return null
  const held = !!task.hiringReview && task.hiringReview.status !== 'released'
  const allow =
    !held &&
    task.doNotContact === false &&
    ![task.leadStatus, task.companyLeadStatus].includes('UNQUALIFIED') &&
    ['NOT_STARTED', 'IN_PROGRESS', 'WAITING', 'DEFERRED'].includes(task.status) &&
    !task.workspaceStop &&
    !task.trials?.replied &&
    !task.trials?.wrong &&
    !task.trials?.exhausted &&
    !task.trials?.evidenceUnavailable
  return (
    <details className={styles.panel} key={[task.id, task.contactId, task.companyId].join('/')}>
      <summary>
        Rep tools {held ? <span>Hiring hooks paused</span> : <span>Demo · Time · Coaching</span>}
      </summary>
      {held && (
        <p className={styles.warning}>
          {task.hiringReview?.status === 'held'
            ? corrections[task.hiringReview.correction]
            : 'Review history unavailable'}
          . Check company evidence before discussing hiring.
        </p>
      )}
      {allow && (
        <div className={styles.row}>
          <small>Customer wording</small>
          <button type="button" className={styles.button} onClick={() => select(lang === 'ar' ? 'en' : 'ar')}>
            {lang === 'ar' ? 'English' : 'العربية'}
          </button>
        </div>
      )}
      {allow && <MiniDemo task={task} lang={lang} />}
      <Estimate />
      <Coaching allow={allow} lang={lang} />
      <CorrectionForm session={session} task={task} />
    </details>
  )
}
