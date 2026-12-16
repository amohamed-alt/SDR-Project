'use client'
import { useEffect, useState } from 'react'
import type { WorkSession } from './Gate'
import { SDR_OWNERS, type SdrKey } from '@/lib/sdr-owners'
import type { TeamHiringStatus } from '@/lib/team-hiring-schedule'
import s from './Insights.module.css'
type Response = {
  enabled: boolean
  active: boolean
  scheduledAt: string
  refreshAt: string
  status: TeamHiringStatus | null
  day: string
}
export function TeamHiring({ session }: { session: WorkSession }) {
  const [data, set] = useState<Response | null>()
  useEffect(() => {
    const ctrl = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function load() {
      try {
        const res = await fetch('/api/workspace/worklist/team-hiring', {
          headers: session.headers,
          cache: 'no-store',
          signal: ctrl.signal,
        })
        if (!res.ok) throw Error()
        const v: Response = await res.json()
        if (!ctrl.signal.aborted) set(v)
      } catch {
        if (!ctrl.signal.aborted) set(null)
      }
      if (!ctrl.signal.aborted) timer = setTimeout(load, 30000)
    }
    void load()
    return () => {
      ctrl.abort()
      clearTimeout(timer)
    }
  }, [session.headers])
  const job = data?.status
  const totals = Object.values(job?.owners || {})
  const sum = (k: 'updated' | 'fields' | 'errors') => totals.reduce((v, r) => v + r[k], 0)
  return (
    <section className={s.card} aria-label="Team daily scan">
      <div className={s.row}>
        <h3>Team daily scan</h3>
        <span className={s.tag}>
          {data
            ? data.enabled && data.active
              ? 'Scheduled'
              : 'Scheduler unavailable'
            : data === null
              ? 'Status unavailable'
              : 'Loading status…'}
        </span>
      </div>
      {data && (
        <p>
          {data.day} · {data.scheduledAt} &amp; {data.refreshAt} Riyadh · First pass, then new tasks and
          retries. Runs on the server even when the worklist is closed.
        </p>
      )}
      {job && (
        <>
          <p className={s.intro}>
            {job.state} · {job.companies} unique companies · {sum('fields')} HubSpot fields confirmed on{' '}
            {sum('updated')} companies · {sum('errors')} updates to check
          </p>
          <div className={s.dailyTeam}>
            {(Object.keys(job.owners) as SdrKey[]).map((key) => {
              const v = job.owners[key]
              return (
                <div key={key}>
                  <strong>
                    {SDR_OWNERS[key].shortName} · {v.state}
                  </strong>
                  <span>
                    {v.tasks} tasks · {v.companies} companies
                  </span>
                  <b>
                    {v.jobs} with openings · {v.methods} with a method
                  </b>
                  <span>
                    {v.checked + v.unavailable} checked · {v.unavailable} inconclusive
                  </span>
                  <span>
                    {v.updated} updated · {v.fields} fields · {v.errors} errors
                  </span>
                </div>
              )
            })}
          </div>
          <small>
            Due and overdue tasks with verified links. Shared companies count once for writes. Last checkpoint{' '}
            {new Date(job.updatedAt).toLocaleTimeString('en-GB', { timeZone: 'Asia/Riyadh' })} Riyadh.
          </small>
        </>
      )}
    </section>
  )
}
