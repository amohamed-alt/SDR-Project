'use client'

import { useRef } from 'react'
import {
  ArrowUpRight,
  BriefcaseBusiness,
  LoaderCircle,
  Newspaper,
  ScanSearch,
  Sparkles,
  X,
} from 'lucide-react'
import { publicAtsLink } from '@/lib/workspace-ats-fields'
import type { Channel } from '@/lib/outreach-copy'
import type { Generation, Prep } from './ContactPrep'
import s from './ResearchButton.module.css'

function Source({ url, children }: { url?: string; children: string }) {
  const href = url && publicAtsLink(url)
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer">
      <bdi>{children}</bdi>
      <ArrowUpRight aria-hidden size={14} />
    </a>
  ) : (
    <span>{children}</span>
  )
}

const labels = { call: 'Call opener', email: 'Email', whatsapp: 'WhatsApp', linkedin: 'LinkedIn' }
const date = (stamp?: string) => (stamp && /^\d{4}-\d{2}-\d{2}/.test(stamp) ? stamp.slice(0, 10) : '')
const drafts = ['call', 'email', 'whatsapp', 'linkedin'] as const

function Evidence({ result }: { result: Generation }) {
  if (!result.intelligence) return null
  const { ats, jobs, news } = result.intelligence
  const article = news.source
  const verified = jobs.status === 'verified'
  return (
    <div className={s.facts}>
      <section>
        <h3>
          <ScanSearch size={16} aria-hidden />
          ATS &amp; careers
        </h3>
        <strong>{ats.vendor || (ats.status === 'not_found' ? 'Not found publicly' : 'Not confirmed')}</strong>
        {ats.status === 'recorded' && <small>From HubSpot · unconfirmed</small>}
        {ats.reason && <small>{ats.reason}</small>}
        <div className={s.links}>
          {ats.careerUrl && <Source url={ats.careerUrl}>Careers page</Source>}
          {ats.evidenceUrl && ats.evidenceUrl !== ats.careerUrl && (
            <Source url={ats.evidenceUrl}>ATS evidence</Source>
          )}
        </div>
      </section>
      <section>
        <h3>
          <BriefcaseBusiness size={16} aria-hidden />
          Open roles
        </h3>
        <strong>
          {verified
            ? jobs.activeJobs + (jobs.activeJobs === 1 ? ' verified opening' : ' verified openings')
            : jobs.status === 'empty'
              ? 'No listings found'
              : jobs.status === 'pending'
                ? 'Check in progress'
                : 'Not confirmed'}
        </strong>
        {verified &&
          jobs.items.map((job, i) => (
            <div key={job.url + i}>
              <Source url={job.url}>{job.title}</Source>
              <small>{[job.location, date(job.postedAt)].filter(Boolean).join(' · ')}</small>
            </div>
          ))}
        {jobs.reason && <small>{jobs.reason}</small>}
        {jobs.sourceUrl && <Source url={jobs.sourceUrl}>Jobs page</Source>}
        {date(jobs.checkedAt) && <small>Checked {date(jobs.checkedAt)}</small>}
      </section>
      <section>
        <h3>
          <Newspaper size={16} aria-hidden />
          Company news
        </h3>
        {article ? (
          <>
            <Source url={article.url}>{article.title}</Source>
            <small>
              {article.publisher === 'linkedin'
                ? 'LinkedIn'
                : article.publisher === 'company'
                  ? 'Company website'
                  : 'Press'}{' '}
              · {article.date}
            </small>
          </>
        ) : (
          <strong>{news.newsStatus === 'empty' ? 'No recent match' : 'Not confirmed'}</strong>
        )}
        {news.newsReason && <small>{news.newsReason}</small>}
      </section>
    </div>
  )
}

function draftLabel(result: Generation, channel: Channel) {
  if (result.newsChannels?.includes(channel)) return 'Source-based template'
  if (result.local || result.localChannels?.includes(channel)) return 'Template'
  return result.cached ? 'Saved AI draft' : 'AI draft'
}

function Review({ result }: { result: Generation }) {
  return (
    <>
      <Evidence result={result} />
      {result.opportunity && (
        <div className={s.hook}>
          <small>Opportunity to explore · Based on job title</small>
          <p dir="auto">{result.opportunity}</p>
        </div>
      )}
      {result.brief && (
        <div className={s.hook}>
          <small>Suggested angle · {result.brief.basis}</small>
          <p dir="auto">{result.brief.hook}</p>
        </div>
      )}
      {result.local && (
        <p className={s.notice} role="status">
          {result.fallbackReason === 'budget'
            ? 'Monthly AI budget reached.'
            : result.fallbackReason === 'limit'
              ? 'Daily AI allowance reached.'
              : result.fallbackReason === 'validation'
                ? 'AI copy did not pass review.'
                : 'AI generation unavailable.'}{' '}
          Review the suggested wording before use.
        </p>
      )}
      <div className={s.drafts}>
        {drafts.map((channel) => (
          <section key={channel}>
            <h3>
              {labels[channel]}
              <small>{draftLabel(result, channel)}</small>
            </h3>
            {channel === 'email' && <strong dir="auto">{result.draft.subject}</strong>}
            <p dir="auto">{result.draft[channel]}</p>
          </section>
        ))}
      </div>
    </>
  )
}

export function ResearchButton({ prep, company, name, select, companyStatus }: {
  prep: Prep; company: string; name: string; select?: () => void; companyStatus?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const result = prep.result?.intelligence ? prep.result : undefined
  const identity = result?.companyResolution
  return (
    <>
      <button
        type="button"
        className={s.launch}
        onClick={() => {
          select?.()
          dialog.current?.showModal()
          if (!result) prep.research()
        }}
      >
        <Sparkles aria-hidden size={15} />
        {result ? 'View research' : 'Research & Personalize'}
      </button>
      <dialog className={s.dialog} ref={dialog} aria-label="Research & Personalize">
        <header>
          <div>
            <h2>Research &amp; Personalize</h2>
            <p>
              {company && <><bdi>{company}</bdi> · </>}<bdi>{name}</bdi>
            </p>
          </div>
          <button type="button" aria-label="Close research" onClick={() => dialog.current?.close()}>
            <X size={19} />
          </button>
        </header>
        <div className={s.bar}>
          <span>Drafts only · No messages sent</span>
          <div>
            {(['en', 'ar'] as const).map((lang) => (
              <button
                key={lang}
                type="button"
                disabled={prep.pending}
                aria-pressed={lang === prep.lang}
                onClick={() => {
                  if (lang !== prep.lang) prep.research(lang)
                }}
              >
                {lang === 'en' ? 'English' : 'Arabic'}
              </button>
            ))}
          </div>
        </div>
        <div className={s.body}>
          {(companyStatus || identity) && <p className={s.scope} role="status">
            {companyStatus && <span>{companyStatus}</span>}
            {identity?.researchDomain
              ? <span>Possible company site · <bdi>{identity.researchDomain}</bdi> · Verify before use</span>
              : identity && <span>{identity.domain
                ? <>Research domain · <bdi>{identity.domain}</bdi></>
                : identity.name ? <>Company name only · <bdi>{identity.name}</bdi></> : 'Using contact details only'}</span>}
          </p>}
          {prep.pending ? (
            <p className={s.loading} role="status">
              <LoaderCircle aria-hidden size={18} className="turning" />
              Checking the careers page, vacancies and news, then preparing your drafts…
            </p>
          ) : result ? (
            <>
              <Review result={result} />
              {(result.intelligence?.jobs.status === 'pending' ||
                result.intelligence?.news.newsStatus === 'unavailable' ||
                result.intelligence?.ats.status === 'unavailable') && (
                <button type="button" onClick={() => prep.research(prep.lang, true)}>
                  Check again · may use search credits
                </button>
              )}
            </>
          ) : (
            <div className={s.notice} role="alert">
              {prep.error || 'The task changed. Check the company before trying again.'}
              <button type="button" onClick={() => prep.research()}>
                Retry research
              </button>
            </div>
          )}
        </div>
      </dialog>
    </>
  )
}
