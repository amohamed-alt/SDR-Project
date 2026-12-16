'use client'
import { useState } from 'react'
import { ArrowUpRight, BriefcaseBusiness, ChevronDown, Undo2 } from 'lucide-react'
import { hiringBrief, hiringDraft, type HiringBrief } from '@/lib/recruiting-brief'
import { postedOn, appliedVia } from '@/lib/recruiting-evidence'
import { publicAtsLink } from '@/lib/workspace-ats-fields'
import type { WorkspaceTask } from '@/lib/workspace-task-types'
import type { Channel, OutreachLanguage } from '@/lib/outreach-copy'
import s from './HiringBrief.module.css'

const angle: Record<string, string> = {
  graduate: 'Graduate / Tamheer',
  routeChange: 'Application change',
  job: 'Job posting',
  email: 'HR email',
  emailPost: 'Email in LinkedIn ad',
  post: 'LinkedIn post',
  apply: 'LinkedIn Apply',
  form: 'CV form',
  ats: 'ATS',
  checkPost: 'Ask about LinkedIn',
  checkEmail: 'Ask about email',
  multiple: 'Multiple sources',
  checkAts: 'Ask about ATS',
  process: 'Hiring process',
}
function day(date?: string) {
  if (!date || !Number.isFinite(Date.parse(date))) return ''
  return new Date(date).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Riyadh',
  })
}
function Source({ label, url }: { label: string; url?: string }) {
  const href = publicAtsLink(url || '')
  return href ? (
    <a href={href} target="_blank" rel="noreferrer noopener">
      {label}
      <ArrowUpRight size={12} aria-hidden />
    </a>
  ) : null
}
function Facts({ task: t, b }: { task: WorkspaceTask; b: HiringBrief }) {
  const e = t.recruiting,
    h = t.hiring
  const posted = b.posting.map((k) => postedOn[k])
  const apply = b.methods.map((k) => appliedVia[k])
  const label =
    h?.status === 'pending'
      ? 'Checking careers page · refresh shortly'
      : h?.status === 'unavailable'
        ? 'Careers check unavailable'
        : !h
          ? 'No daily check yet'
          : !b.fresh
            ? 'Careers check expired'
            : h.status === 'empty'
              ? 'No open jobs on checked board'
              : 'No verified opening'
  return (
    <>
      <dl className={s.facts}>
        <div>
          <dt>Current ATS</dt>
          <dd>
            <bdi>{b.atsLabel}</bdi>
            {!!e?.confidence && <small> · {e.confidence} confidence</small>}
          </dd>
        </div>
        {b.board && (
          <div>
            <dt>Live portal</dt>
            <dd>
              {b.board}
              {b.mismatch ? ' · differs from CRM, verify' : ''}
            </dd>
          </div>
        )}
        <div>
          <dt>Jobs posted on</dt>
          <dd>{posted.join(' · ') || (b.job ? 'Careers site' : 'Unknown')}</dd>
        </div>
        <div>
          <dt>Apply via</dt>
          <dd>{apply.join(' · ') || (e?.listingsOnly ? 'Listings only · verify' : 'Unknown')}</dd>
        </div>
        {e?.mailbox && (
          <div>
            <dt>CV inbox</dt>
            <dd>
              <bdi>{e.mailbox}</bdi> · applications only
            </dd>
          </div>
        )}
      </dl>
      {h?.status === 'pending' && (
        <small className={s.pending}>Checking careers page · refresh shortly</small>
      )}
      {!!e?.observed && !b.recentChannels && (
        <small className={s.pending}>Recheck CRM channels · {day(e.observed)}</small>
      )}
      {b.emailPost && (
        <small className={s.pending}>
          Email was listed in a LinkedIn ad. Confirm how candidates apply today.
        </small>
      )}
      <details className={s.sources}>
        <summary>
          Evidence & dates <ChevronDown size={13} aria-hidden />
        </summary>
        <div className={s.links}>
          <strong>Daily check · {day(h?.checkedAt) || 'No result yet'}</strong>
          {b.job && h ? (
            <>
              <span>
                {h.activeJobs} verified open · {h.newJobs7d} posted in 7 days
              </span>
              {h.jobs.slice(0, 3).map((job, i) => (
                <Source
                  key={i}
                  url={job.url}
                  label={[job.title, job.location, day(job.postedAt) || 'Post date unknown']
                    .filter(Boolean)
                    .join(' · ')}
                />
              ))}
            </>
          ) : (
            <span>{label}</span>
          )}
          <Source url={h?.sourceUrl || t.ats?.careerUrl} label="Careers page" />
          {!!b.via && <Source url={h?.applyUrl} label={'Application evidence · ' + appliedVia[b.via]} />}
          <strong>HubSpot company · hiring channels</strong>
          <span>
            {e?.observed
              ? 'Channel research ' + day(e.observed) + (b.recentChannels ? '' : ' · recheck before use')
              : 'Check date unknown'}
          </span>
          {e?.links.map((l, i) => (
            <Source
              key={i}
              label={
                l.channel === 'careers'
                  ? 'Recruiting source'
                  : postedOn[l.channel as keyof typeof postedOn] ||
                    appliedVia[l.channel as keyof typeof appliedVia]
              }
              url={l.url}
            />
          ))}
          <strong>HubSpot · Detected ATS</strong>
          <span>
            {[e?.portal, e?.assessed ? 'Company research ' + day(e.assessed) : 'Research date unknown']
              .filter(Boolean)
              .join(' · ')}
          </span>
          <Source url={t.ats?.evidenceUrl} label="ATS evidence" />
          <span>
            {b.noPublic
              ? 'No public system found does not rule out an internal ATS.'
              : 'A job board or application channel alone cannot identify the ATS. Confirm the current setup.'}
          </span>
          {!!t.ats?.careerNotFound && !b.job && <span>CRM research did not locate a careers page.</span>}
        </div>
      </details>
    </>
  )
}
export function TaskHiringBrief({ task }: { task: WorkspaceTask }) {
  const b = hiringBrief(task)
  const [lang, language] = useState<OutreachLanguage>('ar')
  if (!b) return null
  const showCopy = !task.trials?.replied && !task.trials?.wrong && !task.trials?.evidenceUnavailable
  return (
    <section className={s.panel} aria-label="Hiring brief">
      <div className={s.header}>
        <BriefcaseBusiness size={14} /> Hiring brief
        {b.job && <span className={s.tag}>Open job</span>}
      </div>
      <div className={s.trigger}>
        <bdi>{b.reason}</bdi>
        {b.job?.postedAt && ' · ' + day(b.job.postedAt)}
      </div>
      <div className={s.person}>
        <bdi>{[task.firstName, task.lastName].filter(Boolean).join(' ') || 'Contact'}</bdi> ·{' '}
        <bdi>{task.title || 'Role unknown'}</bdi>
      </div>
      <Facts task={task} b={b} />
      {showCopy && (
        <>
          <div className={s.bar}>
            <strong>
              {b.role === 'confirm'
                ? 'Confirm the right contact'
                : task.kind === 'followup'
                  ? 'After the agreed follow-up'
                  : 'Opening question'}
            </strong>
            <button type="button" className={s.small} onClick={() => language(lang === 'ar' ? 'en' : 'ar')}>
              {lang === 'ar' ? 'English' : 'العربية'}
            </button>
          </div>
          <p lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} className={s.copy}>
            {hiringDraft(task, b, lang, 'call').opening}
          </p>
        </>
      )}
    </section>
  )
}
type Text = { body: string; subject: string }
type EditorProps = Text & {
  task: WorkspaceTask
  lang: OutreachLanguage
  channel: Channel
  disabled: boolean
  change: (d: Text) => void
}
export function HiringEditor({ task, channel, body, subject, lang, disabled, change }: EditorProps) {
  const [key, choose] = useState('')
  const [history, save] = useState<{ before: Text; after: Text }>()
  const b = hiringBrief(task)
  if (!b || task.trials?.replied || task.trials?.wrong || task.trials?.evidenceUnavailable) return null
  const current = b.hooks.includes(key) ? key : b.hooks[0]
  const next = hiringDraft(task, b, lang, channel, current)
  const matches = body === next.body && (channel !== 'email' || subject === next.subject)
  const undo =
    history && history.after.body === body && (channel !== 'email' || history.after.subject === subject)
  return (
    <details className={s.editor} aria-label="Hiring hooks">
      <summary>
        <BriefcaseBusiness size={15} /> Hiring hooks{' '}
        <span>
          {b.badge || 'Ask first'} · {b.atsLabel}
        </span>
        <ChevronDown size={14} />
      </summary>
      <div className={s.content}>
        <Facts task={task} b={b} />
        {b.job && <Source url={b.job.url} label={b.job.title} />}
        <div className={s.buttons}>
          {b.hooks.map((k) => (
            <button type="button" key={k} aria-pressed={current === k} onClick={() => choose(k)}>
              {angle[k]}
            </button>
          ))}
        </div>
        <p dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang} className={s.copy}>
          {next.body}
        </p>
        {(task.kind === 'followup' || task.form || task.onlineSource || task.recentInbound) && (
          <small>
            Answer the original request first. Replacing this draft changes its opening and question.
          </small>
        )}
        <div className={s.buttons}>
          <button
            type="button"
            className={s.active}
            disabled={disabled || matches}
            onClick={() => {
              save({ before: { body, subject }, after: next })
              change(next)
            }}
          >
            {matches ? 'In draft' : 'Use this draft'}
          </button>
          {undo && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                change(history.before)
                save(undefined)
              }}
            >
              <Undo2 size={13} /> Undo
            </button>
          )}
        </div>
      </div>
    </details>
  )
}
