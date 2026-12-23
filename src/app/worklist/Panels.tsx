'use client'
import { useState, useEffect, type ReactNode } from 'react'
import { CalendarDays, RefreshCw, LogOut, Play } from 'lucide-react'
import { SDR_OWNERS, type SdrKey } from '@/lib/sdr-owners'
import type { MorningStatus } from '@/lib/morning-schedule'
import type { DashboardData } from '@/lib/types'
import type { WorkspaceScope } from '@/lib/workspace-task-types'
import { repLabel, CALL_TARGET } from '@/lib/outreach-copy'
import { GmailReadiness } from '@/components/WorkspaceGmail'
import { RepShortcuts } from '@/components/RepShortcuts'
import { dateFrom } from './queue'
import type { Login } from './Gate'
import styles from '@/components/WorkspaceTools.module.css'
import ui from './Panels.module.css'
import { TeamAccess } from '@/components/TeamAccess'
import { PhoneCredits } from '@/components/PhoneCredits'
import { TaskPlanner } from '@/components/TaskPlanner'
import { InventoryReview } from '@/components/InventoryReview'
import { HookPerformance } from '@/components/HookPerformance'
import { QualityMonitor } from '@/components/QualityMonitor'
import { InventoryComparison } from '@/components/InventoryComparison'
import { WorkspaceAssign } from '@/components/WorkspaceAssign'
import { WorkspaceScheduler } from '@/components/WorkspaceScheduler'
import { WorkspaceReports } from '@/components/WorkspaceReports'
import { TeamView } from '@/components/TeamView'
import { NewsPreview } from '@/components/NewsPreview'
import { AskTalentera } from '@/components/AskTalentera'
import { DailyBrief } from '@/components/DailyBrief'
import { TeamPulse } from '@/components/TeamPulse'
type Meetings = {
  status: string
  performance?: { booked: number; held: number; inbound: number; outbound: number }
  syncedAt: string
}
type RequestState<T> = { data?: T; error?: boolean }
const request = async (url: string, body?: unknown) => {
  const res = await fetch(
    url,
    body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : { cache: 'no-store' },
  )
  if (!res.ok) throw Error(String(res.status))
  return res.json()
}
function useResource<T>(
  url: string,
  revision: number,
): RequestState<T> & { update: (change: (data: T) => T) => void } {
  const [item, set] = useState<{ key: string; state: RequestState<T> }>()
  const key = url + '|' + revision
  useEffect(() => {
    let on = true
    if (url)
      request(url)
        .then((data) => {
          if (on) set({ key, state: { data } })
        })
        .catch(() => {
          if (on) set({ key, state: { error: true } })
        })
    return () => {
      on = false
    }
  }, [url, key])
  return {
    ...(item?.key === key ? item.state : {}),
    update: (change) =>
      set((prev) =>
        prev?.key === key && prev.state.data ? { key, state: { data: change(prev.state.data) } } : prev,
      ),
  }
}
const fmt = (n?: number) => (n === undefined ? '—' : n.toLocaleString('en-US'))
const dateOnly = (value: string) =>
  value ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Riyadh' }).format(new Date(value)) : '—'

const morningReasons = {
  ready: '',
  inventory: 'No more eligible leads',
  limit: 'Scan limit reached',
  verification: 'Queue could not be verified',
  uncertain: 'Check HubSpot before adding tasks',
}

function MorningNotice({ clock, revision }: { clock: number; revision: number }) {
  const { data, error } = useResource<{
    day: string
    firstDay?: string
    enabled: boolean
    report: MorningStatus | null
  }>('/api/workspace/morning', revision + Math.floor(clock / 300_000))
  if (!clock || (!error && (!data?.enabled || (data.firstDay && data.day < data.firstDay)))) return null
  const day = dateOnly(new Date(clock).toISOString())
  const deadline = new Date(day + 'T07:30:00+03:00')
  const overdue = deadline.getUTCDay() <= 4 && clock >= deadline.getTime()
  const report = data?.day === day && data.report?.day === day ? data.report : null
  const reps = ['marita', 'daniel'] as const
  const results = report?.results
  if (!overdue && (!report || report.state === 'running')) return null
  if (
    report?.state === 'finished' &&
    reps.every((rep) => (results?.[rep]?.callable ?? 0) >= CALL_TARGET && results?.[rep]?.reason === 'ready')
  )
    return (
      <div className={styles.inline} aria-label="Morning target met">
        <b>Morning queue · {CALL_TARGET} unique numbers each</b>
        {reps.map((rep) => (
          <small key={rep}>
            {repLabel(rep, 'en')} · {results?.[rep]?.added} added
          </small>
        ))}
        <small>Today shows remaining open tasks. The morning run fills once.</small>
      </div>
    )
  const heading = error
    ? 'Morning queue report unavailable. Refresh to check again.'
    : !report
      ? 'Morning queue report missing after 7:30 AM Riyadh time.'
      : report.state === 'running'
        ? 'Morning queues are still being prepared.'
        : report.state === 'failed'
          ? 'Morning queue update failed. Check HubSpot before adding tasks.'
          : 'Morning queues need review'
  return (
    <div className={styles.warning + ' ' + styles.inline} role="status" aria-label="Morning queues">
      <strong>{heading}</strong>
      {results &&
        reps.map((rep) => {
          const row = results[rep],
            count = row?.callable
          const gap = count == null ? 0 : Math.max(0, CALL_TARGET - count)
          const reason = row && morningReasons[row.reason]
          return (
            <span key={rep}>
              <b>{repLabel(rep, 'en')}</b> ·{' '}
              {count == null ? 'Unverified' : count + '/' + CALL_TARGET + ' callable'}
              {gap > 0 && ' · ' + gap + ' short'}
              {row && ' · ' + row.added + ' added'}
              {reason && ' · ' + reason}
            </span>
          )
        })}
    </div>
  )
}

export type Area = 'Worklist' | 'My day' | 'Team View' | 'Performance' | 'Goals' | 'Assign' | 'Ask Talentera'

function period(today: string) {
  const params = new URLSearchParams(location.search)
  const day = (k: string, fallback: string) => {
    const val = params.get(k)
    return val && /^\d{4}-\d{2}-\d{2}$/.test(val) && Number.isFinite(Date.parse(val)) ? val : fallback
  }
  const from = day('from', today.slice(0, 7) + '-01'),
    to = day('to', today)
  return from <= to ? { from, to } : { from: today.slice(0, 7) + '-01', to: today }
}

export function Reports({
  owner,
  area,
  revision,
  enabled,
  enter,
  plan,
  reload,
  readOnly = false,
}: {
  owner: SdrKey
  area: Area
  revision: number
  enabled: boolean
  enter: (scope?: WorkspaceScope) => void
  plan: () => void
  reload: () => void
  readOnly?: boolean
}) {
  const today = dateFrom()
  const { from, to } = period(today)
  const oid = SDR_OWNERS[owner].ownerId,
    month = today.slice(0, 7) + '-01'
  const range = 'ownerId=' + oid + '&from=' + month + '&to=' + today
  const end = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7), 0)).toISOString().slice(0, 10)
  const summary = useResource<DashboardData>(
    area === 'My day' ? '/api/dashboard?profile=summary&' + range : '',
    revision,
  )
  const meetings = useResource<Meetings>(
    area === 'My day' && (owner === 'marita' || owner === 'daniel')
      ? '/api/dashboard/meeting-sheet?ownerId=' + oid + '&from=' + month + '&to=' + end
      : '',
    revision,
  )
  const performance = meetings.data?.status === 'unavailable' ? undefined : meetings.data?.performance
  if (area === 'Ask Talentera')
    return (
      <section className={styles.card}>
        <h2>Ask Talentera</h2>
        <AskTalentera key={owner} owner={owner} enabled={enabled} />
      </section>
    )
  if (area === 'My day')
    return (
      <DailyBrief
        key={owner + ':' + revision}
        today={today}
        owner={owner}
        summary={summary.data}
        tracker={performance}
        trackerUnavailable={!!meetings.error || (!!meetings.data && !performance)}
        logged
        signIn={() => enter()}
        worklist={enter}
        plan={plan}
        reload={reload}
        start={() => enter()}
      />
    )
  return (
    <WorkspaceReports
      key={area}
      readOnly={readOnly}
      tab={area === 'Team View' ? 'team' : area === 'Goals' ? 'goals' : 'performance'}
      owner={owner}
      today={today}
      from={from}
      to={to}
      revision={revision}
    />
  )
}

export function Management({
  login,
  logout,
  trySdr,
  initialOwner,
  initialArea,
  open,
  children,
}: {
  login: Login
  logout: () => void
  trySdr?: () => void
  initialOwner?: SdrKey
  initialArea?: Area
  open: (rep: SdrKey, scope?: WorkspaceScope) => void
  children: ReactNode
}) {
  const viewer = !!login.performanceOnly || login.managerName === 'Bassam'
  const [area, show] = useState<Area>(
    () =>
      initialArea ||
      (new URLSearchParams(location.search).get('team') === 'usage' ? 'Team View' : 'Worklist'),
  )
  const [rep, choose] = useState<SdrKey>(initialOwner || 'marita')
  const [quality, inspect] = useState(false)
  const [revision, refresh] = useState(0)
  const reload = () => refresh((v) => v + 1)
  const [clock, tick] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 60000)
    return () => clearInterval(timer)
  }, [])
  const enter = (owner: SdrKey, scope?: WorkspaceScope) => {
    choose(owner)
    open(owner, scope)
    show('Worklist')
  }
  const pages: Area[] = ['Worklist', 'Team View', 'Assign', 'Performance', 'Goals', 'My day', 'Ask Talentera']
  const active = viewer ? 'Performance' : area
  return (
    <main className={styles.app + ' ' + ui.management}>
      {login.teamPulse && (
        <TeamPulse
          area={
            viewer
              ? 'Performance'
              : active === 'Team View'
                ? 'Team'
                : active === 'Assign'
                  ? 'Assign'
                  : 'Command Center'
          }
        />
      )}
      <header className={ui.head}>
        <strong>{viewer ? 'Bassam · Performance only' : 'Abdullah · Manager'}</strong>
        {!viewer && (
          <nav aria-label="Workspace">
            {pages.map((name) => (
              <button
                key={name}
                aria-current={name === active ? 'page' : undefined}
                onClick={() => {
                  inspect(false)
                  show(name)
                }}
              >
                {name}
              </button>
            ))}
          </nav>
        )}
        <div className={styles.inline}>
          {viewer && trySdr && (
            <button type="button" className={styles.primary} onClick={trySdr}
              title="20 minutes of sample tasks. No real calls, messages or CRM updates.">
              <Play size={15} aria-hidden />
              Try SDR mode
            </button>
          )}
          {!viewer && <WorkspaceScheduler actor="manager" managerName="Abdullah" />}
          <button className={styles.light} onClick={reload}>
            <RefreshCw size={15} />
            Refresh
          </button>
          <button className={styles.secondary} onClick={logout}>
            <LogOut size={15} />
            Sign out
          </button>
        </div>
      </header>
      <div className={ui.body}>
        {!viewer && <MorningNotice clock={clock} revision={revision} />}
        {active === 'Worklist' ? (
          children
        ) : (
          <>
            <div className={styles.row}>
              <label className={ui.owner}>
                Report for
                <select
                  aria-label="SDR"
                  value={rep}
                  onChange={(event) => choose(event.target.value as SdrKey)}
                >
                  {Object.values(SDR_OWNERS).map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.shortName} · {r.brand}
                    </option>
                  ))}
                </select>
              </label>
              <span className={styles.inline}>
                <CalendarDays size={16} />
                {dateFrom()}
              </span>
            </div>
            {(active === 'Team View' || active === 'Assign') && <RepShortcuts onOpen={enter} />}
            {active === 'Team View' && (
              <TeamView
                quality={() => {
                  inspect(true)
                  show('Assign')
                }}
                changed={reload}
              />
            )}
            {active === 'Assign' ? (
              <Assignments login={login} owner={rep} revision={revision} reload={reload} quality={quality} />
            ) : (
              <Reports
                owner={rep}
                area={active}
                revision={revision}
                enabled={login.ai}
                enter={(scope) => enter(rep, scope)}
                plan={() => show('Goals')}
                reload={reload}
                readOnly={viewer}
              />
            )}
          </>
        )}
      </div>
    </main>
  )
}

function Assignments({
  login,
  owner,
  revision,
  reload,
  quality,
}: {
  login: Login
  owner: SdrKey
  revision: number
  reload: () => void
  quality: boolean
}) {
  const [session, setSession] = useState(login)
  const lang = 'en',
    today = dateFrom(),
    loading = 'Loading…'
  const planner = <TaskPlanner key={owner} owner={owner} today={today} onChanged={reload} />
  const [check, setCheck] = useState<'idle' | 'waiting' | 'ok' | 'cached' | 'error'>('idle')
  const [panel, showPanel] = useState(quality ? 'Quality & sync' : 'Assignments')
  const [usageRevision, refreshUsage] = useState(0)
  const [validateCrm, checkCrm] = useState(0)
  const logCheck = useResource<
    Record<'calls' | 'communications' | 'emails' | 'verification' | 'phones', Record<string, boolean>>
  >(validateCrm ? '/api/workspace/activity' : '', validateCrm)
  const aiUsage = useResource<{
    verifierConfigured?: boolean
    configured: boolean
    model: string
    workspace?: number
    workspaceDailyLimit?: number | null
    draft: number
    dailyLimit: number
    news: number
    newsLimit: number
    research: boolean
  }>('/api/workspace/ai-check', revision + usageRevision)
  async function verifyAI() {
    setCheck('waiting')
    try {
      const result = await request('/api/workspace/ai-check', { action: 'verify' })
      setCheck(result.verified ? (result.cached ? 'cached' : 'ok') : 'error')
    } catch {
      setCheck('error')
    }
  }
  async function pauseCodes(paused: boolean) {
    const data: Login = await request('/api/workspace/session', {
      action: 'pause-pins',
      actor: 'manager',
      paused,
      confirm: true,
    })
    if (data.actor !== 'manager' || data.pinsPaused !== paused) throw Error('Session changed')
    setSession((previous) => (previous.actor === 'manager' ? data : previous))
  }
  const goal = (title: string, value: number | undefined, limit: number) => (
    <div className={styles.goal}>
      <div className={styles.row}>
        <strong>{title}</strong>
        <bdi dir="ltr">
          {fmt(value)} / {fmt(limit)}
        </bdi>
      </div>
      <progress max={limit} value={Math.min(limit, value ?? 0)} />
    </div>
  )
  return (
    <>
      <div className={styles.row}>
        <h1>Assign tasks</h1>
        {planner}
      </div>
      <div className={styles.categories} role="group" aria-label="Manager tools">
        {['Assignments', 'Inventory review', 'Quality & sync', 'Hook performance'].map((label) => (
          <button key={label} aria-pressed={panel === label} onClick={() => showPanel(label)}>
            {label}
          </button>
        ))}
      </div>
      {panel === 'Inventory review' && <InventoryReview />}
      {panel === 'Quality & sync' && <QualityMonitor />}
      {panel === 'Hook performance' && <HookPerformance />}
      <div
        hidden={panel !== 'Assignments'}
        style={panel === 'Assignments' ? { display: 'contents' } : undefined}
      >
        <InventoryComparison key={revision} onChanged={reload} />
        <WorkspaceAssign
          key={owner}
          owner={owner}
          manager={true}
          today={today}
          lang="en"
          onChanged={reload}
        />
        <PhoneCredits />
        <TeamAccess
          access={session.access}
          onChange={(access) => setSession((s) => ({ ...s, access }))}
          pinsPaused={session.pinsPaused}
          googleReady={session.googleReady}
          onPause={pauseCodes}
        />
        <section className={styles.card}>
          <div className={styles.row}>
            <h2>HubSpot activity logging</h2>
            <button className={styles.secondary} onClick={() => checkCrm((n) => n + 1)}>
              Check CRM fields
            </button>
          </div>
          <small>
            Read-only checks for contact fields, activity links and Gmail connections. No messages, paid
            lookups or CRM writes.
          </small>
          {validateCrm > 0 && (
            <div role="status">
              {logCheck.error
                ? 'CRM check unavailable.'
                : logCheck.data
                  ? (['calls', 'communications', 'emails', 'verification', 'phones'] as const).map((k) => {
                      const failures = Object.entries(logCheck.data?.[k] || { status: false })
                        .filter(([, ok]) => !ok)
                        .map(([name]) => name)
                      const label = {
                        calls: 'Calls',
                        communications: 'WhatsApp & LinkedIn',
                        emails: 'Email',
                        verification: 'MillionVerifier Status',
                        phones: 'Contact creation',
                      }
                      return (
                        <p key={k}>
                          {label[k]} ·{' '}
                          {failures.length
                            ? 'Review ' + failures.join(', ')
                            : k === 'verification'
                              ? 'Mapping verified'
                              : 'Fields and links verified'}
                        </p>
                      )
                    })
                  : 'Checking HubSpot…'}
            </div>
          )}
          {validateCrm > 0 && <GmailReadiness key={validateCrm} />}
        </section>
        <section className={styles.card}>
          <div className={styles.row}>
            <h2>{'Team usage today'} · OpenAI</h2>
            <button
              className={styles.secondary}
              disabled={!aiUsage.data?.configured || check === 'waiting'}
              onClick={verifyAI}
            >
              {check === 'waiting' ? loading : 'Test connection'}
            </button>
          </div>
          {aiUsage.data ? (
            <>
              <p>
                <bdi>{aiUsage.data.model}</bdi> ·{' '}
                {aiUsage.data.configured ? 'Key configured' : 'Not configured'}
              </p>
              <p>
                MillionVerifier ·{' '}
                {aiUsage.data.verifierConfigured
                  ? 'Key configured · safe addresses only'
                  : 'Unavailable · email sending blocked'}
              </p>
              {aiUsage.data.workspace !== undefined && (
                <p>
                  <b>Workspace drafts · {aiUsage.data.workspace}</b>{' '}
                  {aiUsage.data.workspaceDailyLimit == null
                    ? 'requests today · no daily cap'
                    : 'of ' + aiUsage.data.workspaceDailyLimit + ' today'}{' '}
                  · 30-day reuse for matching inputs
                </p>
              )}
              {goal('Other AI requests', aiUsage.data.draft, aiUsage.data.dailyLimit)}
              {aiUsage.data.research ? (
                goal('News searches', aiUsage.data.news, aiUsage.data.newsLimit)
              ) : (
                <p>{'News lookup is disabled'}</p>
              )}
            </>
          ) : aiUsage.error ? (
            <div className={styles.inline}>
              <p role="alert">Could not load usage.</p>
              <button type="button" className={styles.secondary} onClick={() => refreshUsage((n) => n + 1)}>
                Retry usage
              </button>
            </div>
          ) : (
            <p>{loading}</p>
          )}
          <small role="status">
            {check === 'ok'
              ? 'Live OpenAI request passed.'
              : check === 'cached'
                ? 'Verified today using the cached check.'
                : check === 'error'
                  ? 'Check failed. Review key access and credit.'
                  : 'A brief test uses no customer data. Counts include failed attempts.'}
          </small>
          <NewsPreview lang={lang} onChecked={() => refreshUsage((n) => n + 1)} />
        </section>
      </div>
    </>
  )
}
