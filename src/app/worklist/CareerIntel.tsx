'use client'

import { useEffect, useState } from 'react'
import {
  hiringQualityRows,
  qualityLabels,
  qualityTrend,
  type DailyQuality,
  type QualityKey,
} from '../../lib/recruiting-quality'
import { ArrowUpRight, ChevronDown, History, Route } from 'lucide-react'
import {
  afterCall,
  careerChanges,
  careerCoverage,
  coverageLabels,
  coverageStatus,
  isFresh,
  stops,
  usableCareer,
  type CoverageStatus,
} from '../../lib/career-intel'
import { publicAtsLink } from '../../lib/workspace-ats-fields'
import type { WorkspaceTask } from '../../lib/workspace-task-types'
import type { Task } from './queue'
import s from './CareerIntel.module.css'

const groups = Object.keys(coverageLabels) as CoverageStatus[]
const sourceDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Riyadh',
})
function day(stamp?: string | number) {
  const ts = typeof stamp === 'number' ? stamp : Date.parse(stamp || '')
  return Number.isFinite(ts) ? sourceDate.format(ts) : 'Date unknown'
}

function Proof({ url, label }: { url?: string; label: string }) {
  const href = publicAtsLink(url || '')
  return href ? (
    <a target="_blank" rel="noopener noreferrer" href={href}>
      <bdi>{label}</bdi>
      <ArrowUpRight size={12} aria-hidden />
    </a>
  ) : (
    <bdi>{label}</bdi>
  )
}

const flags = Object.keys(qualityLabels) as QualityKey[]
function previousDays(key: string, today: string): DailyQuality[] {
  if (!key) return []
  try {
    const stored = JSON.parse(localStorage.getItem(key) || '[]')
    if (Array.isArray(stored))
      return stored.filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x?.date) && x.date < today).slice(0, 6)
  } catch {}
  return []
}
export function CareerCoverage({
  tasks,
  onOpen,
  historyKey,
  today,
  partial,
}: {
  tasks: Task[]
  onOpen: (t: Task) => void
  historyKey: string
  today: string
  partial: boolean
}) {
  const [group, setGroup] = useState<CoverageStatus | QualityKey | 'channelHooks' | 'all'>('all')
  const [detail, narrow] = useState('')
  const select = (v: typeof group | ((g: typeof group) => typeof group)) => {
    setGroup(v)
    narrow('')
  }
  const [limit, setLimit] = useState(6)
  const { companies: linked, unlinked } = careerCoverage(tasks)
  const companies = hiringQualityRows(linked)
  const total = companies.filter((c) => c.quality).length
  const complete = companies.filter((c) => c.quality && !c.quality.fields).length
  const [previous] = useState(() => previousDays(historyKey, today))
  useEffect(() => {
    if (!historyKey || partial || !total) return
    try {
      localStorage.setItem(historyKey, JSON.stringify([{ date: today, complete, total }, ...previous]))
    } catch {}
  }, [historyKey, today, partial, total, complete, previous])
  const trend = partial ? '' : qualityTrend({ date: today, complete, total }, previous[0])
  const counts = Object.fromEntries(groups.map((k) => [k, companies.filter((x) => x.status === k).length]))
  const flag = group === 'channelHooks' ? group : flags.find((k) => k === group)
  const matched = companies.filter((x) => (flag ? x.quality?.[flag] : group === 'all' || group === x.status))
  const hookCount = companies.filter((c) => c.quality?.channelHooks).length
  const detailsFor = (c: (typeof companies)[number]) =>
    group === 'review' ? [c.reason] : group === 'fields' ? c.quality?.gaps || [] : []
  const reasons = [...new Set(matched.flatMap(detailsFor))]
  const narrowed = matched.filter(
    (c) => !detail || !reasons.includes(detail) || detailsFor(c).includes(detail),
  )
  const checked = counts.jobs + counts.empty + counts.route
  const [term, query] = useState('')
  const visible = narrowed.filter(({ task }) =>
    [task.raw.company, task.raw.domain].join(' ').toLowerCase().includes(term.toLowerCase().trim()),
  )
  return (
    <section className={s.coverage} aria-label="Careers coverage">
      <div className={s.head}>
        <h3>Careers coverage</h3>
        <strong>
          {checked} of {companies.length} companies with a verified result
        </strong>
      </div>
      <p>
        One row per linked company in loaded tasks. A verified application method alone doesn’t confirm an
        open job.
        {unlinked > 0 ? ' ' + unlinked + ' tasks excluded for missing or unclear company links.' : ''}
      </p>
      {companies.length > 0 && (
        <>
          <div className={s.metrics} role="group" aria-label="Filter companies">
            {groups.map((k) => (
              <button
                type="button"
                key={k}
                aria-pressed={group === k}
                onClick={() => {
                  select((g) => (g === k ? 'all' : k))
                  setLimit(6)
                }}
              >
                <span>{coverageLabels[k]}</span>
                <b>{counts[k]}</b>
              </button>
            ))}
          </div>
          {hookCount > 0 && (
            <div className={s.head}>
              <button
                className={s.clear}
                type="button"
                aria-pressed={group === 'channelHooks'}
                onClick={() => {
                  select((g) => (g === 'channelHooks' ? 'all' : 'channelHooks'))
                  setLimit(6)
                }}
              >
                Documented hiring channels or ATS · {hookCount}
              </button>
              <small>Ask how applications are handled, even without a verified opening.</small>
            </div>
          )}
          {total > 0 && (
            <>
              <div className={s.head}>
                <strong>HubSpot hiring fields</strong>
                <span>
                  {complete} of {total} eligible companies with posting, application and ATS fields
                </span>
              </div>
              <div className={s.metrics} role="group" aria-label="Check CRM data">
                {flags.map((k) => (
                  <button
                    type="button"
                    key={k}
                    aria-pressed={group === k}
                    onClick={() => {
                      select((g) => (g === k ? 'all' : k))
                      setLimit(6)
                    }}
                  >
                    <span>{qualityLabels[k]}</span>
                    <b>{companies.filter((x) => x.quality?.[k]).length}</b>
                  </button>
                ))}
              </div>
              <small>
                Checks recorded values and dates. Different routes may coexist. Counts can overlap.{' '}
                {trend ||
                  (historyKey
                    ? 'Daily comparisons use this browser and need two complete lists with 10+ eligible companies each.'
                    : '')}
              </small>
            </>
          )}
          <div className={s.head}>
            <input
              type="search"
              placeholder="Search company or domain"
              aria-label="Search company or domain"
              value={term}
              onChange={(e) => {
                query(e.target.value)
                setLimit(6)
              }}
            />
            <button
              type="button"
              className={s.clear}
              onClick={() => {
                select('all')
                query('')
                setLimit(6)
              }}
            >
              All companies ({companies.length})
            </button>
          </div>
          {!!reasons.length && (
            <div className={s.metrics} role="group" aria-label="Filter by reason">
              {reasons.map((reason) => (
                <button
                  type="button"
                  key={reason}
                  aria-pressed={reason === detail}
                  onClick={() => {
                    narrow(reason === detail ? '' : reason)
                    setLimit(6)
                  }}
                >
                  <span>{reason}</span>
                  <b>{matched.filter((c) => detailsFor(c).includes(reason)).length}</b>
                </button>
              ))}
            </div>
          )}
          <div className={s.records}>
            {visible.slice(0, limit).map(({ task, status, reason, quality }) => {
              const t = task.raw,
                h = usableCareer(t) ? t.hiring : undefined
              return (
                <div key={t.companyId} className={s.record}>
                  <button type="button" onClick={() => onOpen(task)}>
                    <bdi>{t.company || t.domain || 'Check company'}</bdi>
                    <ArrowUpRight size={14} aria-hidden />
                  </button>
                  <div>
                    <strong>{coverageLabels[status]}</strong>
                    <span dir="auto">{flag ? quality?.[flag] : reason}</span>
                  </div>
                  <div>
                    {h?.checkedAt ? (
                      <Proof label={day(h.checkedAt)} url={h.sourceUrl} />
                    ) : (
                      <span>Not checked</span>
                    )}
                    {usableCareer(t) &&
                      status === 'review' &&
                      t.ats?.careerUrl &&
                      h?.sourceUrl !== t.ats.careerUrl && (
                        <Proof label="Careers link in CRM" url={t.ats.careerUrl} />
                      )}
                  </div>
                </div>
              )
            })}
            {!visible.length && <p>No companies match this filter.</p>}
          </div>
          {visible.length > limit && (
            <button type="button" className={s.more} onClick={() => setLimit((n) => n + 12)}>
              Show more ({visible.length - limit})
            </button>
          )}
        </>
      )}
      <small>
        The daily team scan and worklist share results for due and overdue tasks. Up to 4,000 source checks per Riyadh day. Results cover
        the public sources inspected.
      </small>
    </section>
  )
}

const labels = { careers: 'Careers page', board: 'Public board', job: 'Job detail', apply: 'Apply page' }
const changes = {
  posting: 'New posting',
  repost: 'Possible repost',
  application: 'Application method',
  board: 'Public board',
}
const openings = {
  tamheer: 'في برنامج تمهير، كيف تقارنون مهارات المتقدمين قبل اختيار المرشحين للمقابلات؟',
  graduate: 'لما تستقبلون دفعة خريجين، كيف توحّدون تقييم المهارات قبل المقابلات؟',
  repost: 'هل الإعلان لنفس الاحتياج السابق، أو فيه دفعة توظيف جديدة؟',
  application: 'كيف يتابع الفريق الطلبات لو وصلت من أكثر من قناة؟',
  board: 'كيف تنتقل طلبات التوظيف من البوابة إلى مدير القسم؟',
  posting: 'كيف يختار الفريق المرشحين لأول مقابلة في الوظيفة دي؟',
  account: 'هل تقدرون تقيسون عدد المرشحين اللي يتوقفون عند خطوة تسجيل الدخول؟',
  form: 'بعد إرسال النموذج، مين يراجع الطلب ويشارك التقييم مع مدير القسم؟',
  email: 'كيف يتابع الفريق السير الذاتية بعد وصولها إلى البريد؟',
  unknown: 'ما الخطوة الأولى اللي يمر بها المرشح بعد ما يفتح إعلان الوظيفة؟',
}
function canAsk(t: WorkspaceTask) {
  return (
    usableCareer(t) &&
    !(t.trials?.replied || t.trials?.wrong || t.trials?.evidenceUnavailable || t.mailReceipt)
  )
}

export function CareerJourney({ task: t }: { task: WorkspaceTask }) {
  if (!usableCareer(t)) return null
  const h = t.hiring
  const current = isFresh(h)
  const program = current && h?.status === 'verified' ? h.graduate : undefined
  const journey = current ? h?.journey : undefined
  const delta = careerChanges(t)
  const stop = journey?.stop
  const question =
    program?.kind ||
    delta[0]?.kind ||
    (stop === 'account' || stop === 'form' || stop === 'email' ? stop : 'unknown')
  const status = coverageStatus(t)
  return (
    <details className={s.journey}>
      <summary>
        <Route size={15} aria-hidden />
        <span>
          Candidate journey
          <small>
            {program
              ? (program.kind === 'tamheer' ? 'Tamheer' : 'Graduate intake') + ' · Evalufy'
              : journey
                ? stops[journey.stop]
                : status.reason}
            {delta.length > 0 ? ' · ' + delta.length + ' change' + (delta.length === 1 ? '' : 's') : ''}
          </small>
        </span>
        <ChevronDown size={15} aria-hidden />
      </summary>
      <div className={s.body}>
        {current && h && <small>Checked {day(h.checkedAt)} · public information only</small>}
        {!!journey?.steps.length && (
          <ol>
            {journey.steps.map((step) => (
              <li key={step.url}>
                <Proof url={step.url} label={labels[step.kind]} />
              </li>
            ))}
          </ol>
        )}
        {journey && (
          <>
            <strong>{stops[journey.stop]}</strong>
            {journey.stop === 'form' && journey.fields != null && (
              <span>
                {journey.fields} visible form controls · {journey.required || 0} marked required
              </span>
            )}
            <small>
              Checks stop at the first public form, sign-in or external handoff. Nothing submitted.
            </small>
          </>
        )}
        {!journey && h?.sourceUrl && <Proof url={h.sourceUrl} label="Review source" />}
        {program && (
          <div className={s.highlight}>
            <strong>{program.kind === 'tamheer' ? 'Tamheer' : 'Graduate intake'} · Evalufy</strong>
            <Proof url={program.url} label={program.title} />
            <small>
              {program.postedAt ? 'Posted ' + day(program.postedAt) : 'Posting date unknown'} · Ask the early
              careers or talent acquisition lead.
            </small>
          </div>
        )}
        <strong>Changes between checks</strong>
        {delta.map((x, i) => (
          <div className={s.change} key={i}>
            <b>{changes[x.kind]}</b>
            <span>
              {day(x.previousAt)} · <Proof url={x.previousUrl} label={x.before} />
            </span>
            <span>
              {day(h?.checkedAt)} · <Proof url={x.url} label={x.after} />
            </span>
            {x.kind === 'repost' && (
              <small>
                Same title and location, new link and publication date. Confirm whether this is a new vacancy.
              </small>
            )}
            {x.kind === 'board' && (
              <small>A different public board alone doesn’t establish an internal ATS change.</small>
            )}
          </div>
        ))}
        {!delta.length && (
          <small>
            {!current || !h?.previousAt
              ? 'Two comparable checks are needed. No change inferred.'
              : 'No proven change since ' + day(h.previousAt) + ' in the postings and routes inspected.'}
          </small>
        )}
        {canAsk(t) && (
          <div className={s.ask}>
            <small>Question for the next conversation</small>
            <p dir="rtl" lang="ar">
              {openings[question]}
            </p>
          </div>
        )}
      </div>
    </details>
  )
}

export function CareerCallDelta({ task, lastCall }: { task: WorkspaceTask; lastCall: number }) {
  const entries = afterCall(task, lastCall)
  if (!entries.length) return null
  return (
    <div className={s.since}>
      <strong>
        <History size={13} aria-hidden /> Since the last logged call · {day(lastCall)}
      </strong>
      {entries.slice(0, 3).map((e, i) => (
        <span key={i}>
          {changes[e.kind]} · {day(e.at)} · <Proof label={e.text} url={e.url} />
        </span>
      ))}
    </div>
  )
}
