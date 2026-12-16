'use client'
import { useMemo, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import {
  agendaRows,
  agendaSource,
  corporateDomain,
  eventFit,
  similarAccounts,
  renewalChecks,
  type Portfolio,
  type Brand,
  type Profile,
} from '@/lib/insight-opportunities'
import { extractAgenda } from '@/lib/agenda-extract'
import type { Task } from './queue'
import type { WorkSession } from './Gate'
import { dataFor } from './InsightPlan'
import s from './Insights.module.css'

function sample(): Portfolio {
  const common = {
    industry: 'retail',
    market: 'United Arab Emirates',
    size: '250–999',
    route: 'recruitment_email',
    url: '',
  }
  const customer = {
    ...common,
    owner: 'Sample account owner',
    renewal: '',
    hypothesis: 'CVs by email · verify current process',
  }
  return {
    asOf: new Date().toISOString(),
    partial: false,
    excluded: 0,
    read: 4,
    customers: [
      {
        ...customer,
        product: 'Talentera',
        id: '1',
        company: 'Cedar Retail',
        domain: 'cedar.example',
        evidence: 'Professional',
        hypothesis: 'Product fit on record · confirm assessment needs',
      },
      {
        ...customer,
        product: 'Evalufy',
        id: '2',
        company: 'Palm Studios',
        domain: 'palm.example',
        evidence: 'Assessment Professional Core',
      },
    ],
    prospects: ['Union Retail', 'River Stores'].map((company, i) => ({
      ...common,
      id: String(10 + i),
      company,
      domain: 'store' + i + '.example',
    })),
  }
}
function Company({ record: r }: { record: Profile }) {
  return (
    <div>
      <strong>
        {r.url ? (
          <a href={r.url} rel="noreferrer" target="_blank">
            <bdi>{r.company}</bdi> <ArrowUpRight size={13} />
          </a>
        ) : (
          r.company
        )}
      </strong>
      <p>{[r.market, r.industry, r.size].filter(Boolean).join(' · ') || r.domain}</p>
    </div>
  )
}
function Accounts({ data, tasks }: { data: Portfolio; tasks: Task[] }) {
  const [filter, set] = useState<Brand>('Talentera'),
    [picked, choose] = useState<string[]>([]),
    [query, search] = useState(''),
    [max, limit] = useState(12)
  const active = data.customers.filter((c) => c.product === filter)
  const seeds = active.filter((v) => picked.includes(v.id))
  const conflicts = new Set(
    tasks.flatMap((t) => [t.raw.companyId, corporateDomain(t.raw.domain)]).filter(Boolean),
  )
  const buyers = active.filter((c) => c.hypothesis)
  const reviews = renewalChecks(active, data.asOf)
  const candidates = data.prospects.filter((p) => !conflicts.has(p.domain) && !conflicts.has(p.id))
  const similar = similarAccounts(seeds, candidates)
  const available = new Map(active.map((c) => [c.id, similarAccounts([c], candidates).length]))
  const list = active
    .filter((c) =>
      [c.company, c.industry, c.market, c.owner].join(' ').toLowerCase().includes(query.toLowerCase()),
    )
    .sort((a, b) => (available.get(b.id) || 0) - (available.get(a.id) || 0))
  const target = filter === 'Talentera' ? 'Evalufy' : 'Talentera'
  return (
    <>
      <section className={s.card}>
        <div className={s.row}>
          <h3>Customer expansion</h3>
          <div className={s.row}>
            {(['Talentera', 'Evalufy'] as const).map((brand) => (
              <button
                key={brand}
                className={s.soft}
                aria-pressed={brand === filter}
                onClick={() => {
                  set(brand)
                  search('')
                  limit(12)
                }}
              >
                {brand}
              </button>
            ))}
          </div>
        </div>
        <p>
          Manager review across CRM portfolios · {data.read} records checked · {data.excluded} excluded or
          unverified ·{' '}
          {data.partial ? 'bounded sample, more records exist' : 'within the active and unowned cohorts'} ·{' '}
          {new Date(data.asOf).toLocaleDateString('en-GB')}.
          {!!data.unverified &&
            ' Deal history could not be confirmed for ' +
              data.unverified +
              ' companies. They were excluded. Up to 24 extra checks prioritize clients’ markets and industries.'}
        </p>
        <p className={s.intro}>
          {active.length} active accounts with one recorded {filter} package and no recorded open deal.{' '}
          {buyers.length} have a signal worth checking with their account owner for {target}. A missing second
          package does not prove the customer lacks it.
        </p>
        {buyers.length ? (
          buyers.map((c) => (
            <details className={s.details} key={c.id}>
              <summary>
                <bdi>{c.company}</bdi> · {c.owner} → {target}
              </summary>
              <Company record={c} />
              <p>
                Current package · {c.evidence}
                {c.renewal ? ' · renewal ' + c.renewal : ''}
              </p>
              <p>{c.hypothesis}</p>
              <p className={s.note}>
                For {c.owner} ·{' '}
                {target === 'Evalufy'
                  ? 'Confirm whether the team still compares assessments manually and check current entitlement before proposing an evaluation.'
                  : 'Confirm where applications are consolidated today and check current ATS coverage before suggesting a walkthrough.'}
              </p>
              <p lang="ar" dir="rtl">
                {target === 'Evalufy'
                  ? 'هل عند العميل احتياج موثّق لمقارنة نتائج التقييم قبل المقابلات؟ راجع المنتجات الحالية قبل أي اقتراح.'
                  : 'هل طلبات الإيميل بتتجمع حاليًا في نظام واحد؟ راجع العقد واحتياج العميل مع مسؤول الحساب.'}
              </p>
            </details>
          ))
        ) : (
          <p>
            No matching expansion evidence in this sample. Check the other product or the package and owner
            data.
          </p>
        )}
        {!!reviews.length && (
          <>
            <h3>Renewals in the next 90 days · {reviews.length}</h3>
            <p>Questions for account owners. These renewals have no confirmed cross-sell signal.</p>
            {reviews.map((c) => (
              <details className={s.details} key={c.id}>
                <summary>
                  {c.renewal} · <bdi>{c.company}</bdi> · {c.owner}
                </summary>
                <Company record={c} />
                <p>
                  Current plan · {c.evidence}. Confirm contract and entitlements with {c.owner} first.
                </p>
                <p lang="ar" dir="rtl">
                  {target === 'Evalufy'
                    ? 'قبل التجديد، هل تقييم المتقدمين قبل المقابلات ضمن الباقة الحالية؟ ولو لأ، هل العميل طلب مساعدة في الخطوة دي؟'
                    : 'قبل التجديد، هل عند العميل نظام بيجمع الطلبات ونتائج التقييم؟ وهل طلب ربطهم في مكان واحد؟'}
                </p>
              </details>
            ))}
          </>
        )}
      </section>
      <section className={s.card}>
        <h3>Similar accounts · {filter}</h3>
        <p>
          Pick reference customers you consider successful. Matches must share both market and industry.
          Matching company size and application method improve the ranking.
        </p>
        <label className={s.field}>
          Find a reference account
          <input
            type="search"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              limit(12)
            }}
            placeholder="Name, industry, market or owner"
          />
        </label>
        {list.slice(0, max).map((c) => (
          <label className={s.item} key={c.id}>
            <span>
              <input
                type="checkbox"
                checked={picked.includes(c.id)}
                onChange={(e) =>
                  choose(e.target.checked ? [...picked, c.id] : picked.filter((x) => x !== c.id))
                }
              />{' '}
              <bdi>{c.company}</bdi>
            </span>
            <small>
              {[c.market, c.industry, c.size].filter(Boolean).join(' · ')} · {available.get(c.id)} similar
            </small>
          </label>
        ))}
        {list.length === 0 && <p>No eligible reference customers.</p>}
        {list.length > max && (
          <button className={s.soft} onClick={() => limit(max + 25)}>
            More customers
          </button>
        )}
        <div className={s.row}>
          <strong>
            {seeds.length} selected · {similar.length} matches among {data.prospects.length} screened records
          </strong>
          {!!seeds.length && (
            <button className={s.soft} onClick={() => choose([])}>
              Clear selection
            </button>
          )}
        </div>
        {!!seeds.length && (
          <p className={s.intro}>
            Review-only research list. Checked for recorded owners, customers, sales activity, associated
            deals and duplicates in this sample. Recheck the full CRM for duplicates and contacts before
            assignment.
          </p>
        )}
        {similar.slice(0, 40).map((c) => (
          <div key={c.id} className={s.item}>
            <Company record={c} />
            <small>
              {c.signals.join(' · ')} · {c.matches} reference matches
            </small>
          </div>
        ))}
        {similar.length > 40 && <p>Showing the first 40 matches.</p>}
      </section>
    </>
  )
}
export function AccountReview({ session, tasks }: { session: WorkSession; tasks: Task[] }) {
  const [result, store] = useState<Portfolio>(),
    [stage, status] = useState('')
  async function load() {
    status('pending')
    try {
      store(session.actor === 'demo' ? sample() : await dataFor<Portfolio>(session, 'accounts'))
      status('ready')
    } catch {
      status('failed')
    }
  }
  if (!result)
    return (
      <section className={s.card}>
        <h3>Expansion & similar accounts</h3>
        <p>
          Review active customer plans, account owners and potential gaps across HubSpot. Choose reference
          customers to rank unowned companies. Only the manager can open this cross-portfolio view.
        </p>
        <p>Reads up to 600 active and 600 unowned companies. No messages, owner changes or CRM updates.</p>
        <button className={s.action} onClick={load} disabled={stage === 'pending'}>
          {stage === 'pending'
            ? 'Checking account data…'
            : stage === 'failed'
              ? 'Retry account check'
              : session.actor === 'demo'
                ? 'Explore sample accounts'
                : 'Review HubSpot accounts'}
        </button>
        {stage === 'failed' && (
          <p role="alert">Could not verify account or deal data. No suggestions were generated.</p>
        )}
      </section>
    )
  return <Accounts data={result} tasks={tasks} />
}
function nameKey(name: string) {
  return name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
}
export function Events({
  tasks,
  session,
  onOpen,
}: {
  tasks: Task[]
  session: WorkSession
  onOpen: (task: Task) => void
}) {
  const demo = session.actor === 'demo'
  const [source, link] = useState(demo ? 'https://events.example/agenda' : ''),
    [body, paste] = useState(
      demo
        ? 'Salma Noor | Head of Talent | Arbor | Graduate hiring at scale\nAmir Ali | HR Director | Cedar | Recruiting across branches'
        : '',
    )
  const [error, warn] = useState('')
  const url = agendaSource(source.trim())
  const parsed = useMemo(() => agendaRows(body), [body])
  const rows = parsed.list
    .map((r) => {
      const fit = eventFit(r)
      const matches = tasks.filter((t) =>
        r.domain ? corporateDomain(t.raw.domain) === r.domain : nameKey(t.raw.company) === nameKey(r.company),
      )
      return { r, fit, matches, priority: Number(fit.match) + Number(fit.suitable) }
    })
    .sort((a, b) => b.priority - a.priority)
  async function read(file?: File) {
    if (!file) return
    warn('')
    try {
      if (file.size > 1000000) throw Error()
      const data = await file.text()
      const plain = /\.html?$/i.test(file.name) ? extractAgenda(data) : data
      if (!plain.trim() || plain.length > 50000 || !agendaRows(plain).list.length) throw Error()
      paste(plain)
    } catch {
      warn('No supported rows found. Use a public agenda export under 1 MB, or paste the four fields.')
      paste('')
    }
  }
  return (
    <section className={s.card}>
      <h3>Event opportunities</h3>
      <p>
        Use a published speaker agenda. Enter the official source and paste one row per talk, separated by
        tabs or |. Imports stay in this tab.
      </p>
      <label className={s.field}>
        Public agenda link
        <input
          type="url"
          value={source}
          onChange={(e) => link(e.target.value)}
          maxLength={480}
          placeholder="https://conference.example/agenda"
        />
      </label>
      <label className={s.field}>
        Speaker | Role | Company | Session title | Company domain (optional)
        <textarea
          rows={5}
          dir="auto"
          maxLength={50000}
          value={body}
          onChange={(e) => {
            paste(e.target.value)
            warn('')
          }}
          placeholder="Paste tab-separated rows from a public agenda"
        />
      </label>
      <label className={s.field}>
        Or import an agenda · HTML table, structured events, TSV or text
        <input
          type="file"
          accept=".tsv,.txt,.html,.htm"
          onChange={(e) => {
            void read(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </label>
      {error && (
        <p role="alert" className={s.warning}>
          {error}
        </p>
      )}
      {!url ? (
        <p className={s.intro}>
          Add a public HTTPS agenda link without query strings or fragments to review opportunities.
        </p>
      ) : (
        <>
          <div className={s.row}>
            <a href={url} rel="noreferrer" target="_blank">
              Check agenda <ArrowUpRight size={12} />
            </a>
            <small>
              {rows.length} unique sessions · {parsed.rejected} invalid · first 100 only
            </small>
          </div>
          <p>
            Verify each role and account in HubSpot. This compares with the loaded worklist only. An agenda
            entry does not confirm attendance.
          </p>
          {rows.map(({ r, fit, matches, priority }, i) => (
            <article key={i} className={s.line}>
              <div className={s.row}>
                <strong dir="auto">
                  {r.name} · {r.role} · {r.company}
                </strong>
                <span className={s.tag}>
                  {priority === 2 ? fit.brand + ' · check fit' : 'Review role & topic'}
                </span>
              </div>
              <p dir="auto">{r.title}</p>
              {matches.length ? (
                <button className={s.soft} onClick={() => onOpen(matches[0])}>
                  Review {matches.length} existing task{matches.length === 1 ? '' : 's'} · avoid duplicate
                  outreach
                </button>
              ) : priority === 2 ? (
                <>
                  <p className={s.note} dir="rtl" lang="ar">
                    قرأت عنوان جلستكم «{r.title}».{' '}
                    {fit.brand === 'Evalufy'
                      ? 'إزاي بتقارنوا مهارات المتقدمين قبل أول مقابلة؟'
                      : 'إزاي بتجمعوا ملاحظات مديري التوظيف على كل مرشح؟'}
                  </p>
                  <p>
                    I saw your session title “{r.title}”.{' '}
                    {fit.brand === 'Evalufy'
                      ? 'How does your team compare applicants’ skills before interviews?'
                      : 'How do hiring managers share feedback on each candidate?'}
                  </p>
                </>
              ) : null}
            </article>
          ))}
        </>
      )}
    </section>
  )
}
