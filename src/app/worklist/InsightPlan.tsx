'use client'
import { useMemo, useState } from 'react'
import { ArrowUpRight, Clock3 } from 'lucide-react'
import { dailyOrder } from './daily-order'
import type { WorkSession } from './Gate'
import { kinds, dateFrom, type Task } from './queue'
import { hiringBrief } from '@/lib/recruiting-brief'
import type { WorkspaceTask } from '@/lib/workspace-task-types'
import { retryEligible, schedulePlan, suggestWindow, windows, type Timing } from '@/lib/insight-plan'
import s from './Insights.module.css'

export async function dataFor<T>(session: WorkSession, mode: 'timing' | 'accounts') {
  const res = await fetch(
    '/api/workspace/insights?owner=' + encodeURIComponent(session.owner) + '&mode=' + mode,
    { headers: session.headers, cache: 'no-store', signal: AbortSignal.timeout(55000) },
  )
  if (!res.ok) throw Error()
  const v = await res.json()
  if (v.owner !== session.owner || v.mode !== mode || !v.data) throw Error()
  return v.data as T
}
function useTimes(session: WorkSession) {
  const [result, set] = useState<Timing>(),
    [state, change] = useState('')
  async function load() {
    change('Loading')
    try {
      const timing: Timing =
        session.actor === 'demo'
          ? {
              through: new Date().toISOString(),
              partial: false,
              scanned: 68,
              matched: 66,
              bins: [
                { country: 'United Arab Emirates', group: 'HR', index: 0, hits: 2, total: 15 },
                { country: 'United Arab Emirates', group: 'HR', index: 2, hits: 7, total: 18 },
              ],
            }
          : await dataFor(session, 'timing')
      set(timing)
      change('')
    } catch {
      change('Unavailable')
    }
  }
  return { result, load, state }
}
function Hint({ data, task }: { data: Timing; task: WorkspaceTask }) {
  const info = suggestWindow(task, data.bins)
  if (!info) return <p>Insufficient matching calls or no better window. Keep your normal schedule.</p>
  const { zone, base, better } = info
  return (
    <div>
      <strong>
        {windows[better.index]} · {zone}
      </strong>
      <p>
        {better.group} in {better.country} · {better.hits}/{better.total} connected in this window vs{' '}
        {base.hits}/{base.total} at {windows[base.index]}. Check local working days and existing commitments.
      </p>
    </div>
  )
}
export function CallWindow({ task, session }: { task: WorkspaceTask; session: WorkSession }) {
  const { result, load, state } = useTimes(session)
  if (!retryEligible(task)) return null
  return (
    <div className={s.frame}>
      <div className={s.inline}>
        {result ? (
          <>
            <Hint data={result} task={task} />
            <small>
              {session.actor === 'demo' ? 'Illustration · ' : ''}Second observed outbound calls in the last 60
              days · {result.scanned} calls read{result.partial ? ' · partial sample' : ''}. No schedule
              changes.
            </small>
          </>
        ) : (
          <button className={s.soft} disabled={state === 'Loading'} onClick={load}>
            <Clock3 size={14} />
            {state === 'Loading'
              ? 'Checking call history…'
              : state
                ? 'Call history unavailable · Retry'
                : 'Check second-call timing'}
          </button>
        )}
      </div>
    </div>
  )
}
type Input = { tasks: Task[]; onOpen: (t: Task) => void; session: WorkSession }
const settings = ['Minutes left today', 'Other blocked minutes', ...kinds.map((k) => k + ' · min')]
function Bucket({ tasks, onOpen, title }: { tasks: Task[]; onOpen: Input['onOpen']; title: string }) {
  const [max, show] = useState(12)
  if (!tasks.length) return null
  return (
    <details className={s.details}>
      <summary>
        {title} · {tasks.length}
      </summary>
      {tasks.slice(0, max).map((t) => (
        <button key={t.id} onClick={() => onOpen(t)} className={s.item}>
          <span>
            <bdi>{t.raw.company || 'Check company'}</bdi> ·{' '}
            <bdi>
              {t.raw.firstName} {t.raw.lastName}
            </bdi>
          </span>
          <small>
            {t.type} · {t.day || 'No date'} {t.time} <ArrowUpRight size={13} />
          </small>
        </button>
      ))}
      {max < tasks.length && (
        <button className={s.soft} onClick={() => show(max + 24)}>
          Show more
        </button>
      )}
    </details>
  )
}
export function DayPlan({ tasks, onOpen, session }: Input) {
  const [values, edit] = useState(['240', '60', '6', '5', '4', '3'])
  const { result, state, load } = useTimes(session)
  const ordered = useMemo(
    () => [...tasks].sort(dailyOrder(new Map(tasks.map((t) => [t.id, hiringBrief(t.raw)])))),
    [tasks],
  )
  const [minutes, reserved, Call, Email, LinkedIn, WhatsApp] = values.map((v) => (v.trim() ? Number(v) : NaN))
  const today = dateFrom()
  const plan = schedulePlan(ordered, { minutes, reserved, times: { Call, Email, LinkedIn, WhatsApp } }, today)
  const second = ordered.filter((t) => t.day && t.day <= today && retryEligible(t.raw))
  const possible = second.filter((t) => result && suggestWindow(t.raw, result.bins))
  return (
    <>
      <section className={s.card}>
        <h3>Plan the remaining day</h3>
        <p>
          Adjust these estimates. Block meetings and breaks here. Timed follow-ups in the queue are reserved
          separately. Times are in Riyadh.
        </p>
        <div className={s.fields}>
          {settings.map((label, i) => (
            <label key={label}>
              {label}
              <input
                type="number"
                min={i < 2 ? 0 : 1}
                max={1440}
                value={values[i]}
                onChange={(e) => edit(values.map((v, j) => (j === i ? e.target.value : v)))}
              />
            </label>
          ))}
        </div>
        {plan ? (
          <>
            <div className={s.stats}>
              {[
                [plan.available + ' min', 'After breaks & meetings'],
                [plan.committed + ' min', 'Priority commitments'],
                [plan.fits.length, 'Other tasks that fit'],
                [plan.excess + ' min', 'Over capacity'],
              ].map(([n, label]) => (
                <div key={label}>
                  <strong>{n}</strong>
                  <span>{label}</span>
                </div>
              ))}
            </div>
            <p className={plan.spare < 0 ? s.warning : s.intro}>
              {plan.spare < 0
                ? 'Priority work alone exceeds your budget by ' +
                  -plan.spare +
                  ' min. Review before adding work.'
                : plan.spare + ' minutes left unallocated.'}{' '}
              Estimates only. Review blocked channels and repeated contacts separately.
            </p>
            <Bucket title="Keep commitments & inbound requests" tasks={plan.must} onOpen={onOpen} />
            <Bucket title="Fits today · in daily order" tasks={plan.fits} onOpen={onOpen} />
            <Bucket title="Over budget · review" tasks={plan.over} onOpen={onOpen} />
            <Bucket title="Check route, date or duplicate" tasks={plan.held} onOpen={onOpen} />
          </>
        ) : (
          <p className={s.warning}>
            Use whole minutes from 0 to 1,440. Each task needs at least one minute. Blocked time must fit
            inside the day.
          </p>
        )}
      </section>
      <section className={s.card}>
        <h3>Second-call timing</h3>
        <p>
          {second.length} eligible tasks after a missed call. Compare second observed calls in the same market
          and role group. We need at least 10 people in both windows. Agreed follow-ups stay outside this
          suggestion.
        </p>
        {!result ? (
          <button className={s.soft} onClick={load} disabled={state === 'Loading'}>
            {state === 'Loading'
              ? 'Checking calls…'
              : state
                ? 'Call history unavailable · Retry'
                : 'Compare call windows'}
          </button>
        ) : (
          <>
            <p className={s.intro}>
              {session.actor === 'demo' ? 'Illustrative data · ' : ''}
              {result.scanned} outbound calls read · {result.matched} linked with country and role · last 60
              days{result.partial ? ' · newest 1,200 calls only' : ''}. Times use the contact’s market.
            </p>
            {possible.length ? (
              possible.slice(0, 30).map((t) => (
                <div className={s.line} key={t.id}>
                  <button className={s.soft} onClick={() => onOpen(t)}>
                    {t.raw.company}
                    <ArrowUpRight size={14} />
                  </button>
                  <Hint data={result} task={t.raw} />
                </div>
              ))
            ) : (
              <p>No better window with enough matching evidence yet.</p>
            )}
            {possible.length > 30 && <small>Showing 30 of {possible.length} matches in daily order.</small>}
          </>
        )}
      </section>
    </>
  )
}
