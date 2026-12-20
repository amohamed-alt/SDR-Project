import { useEffect, useRef, useState, useCallback } from 'react'
import type { SdrSummary } from '@/lib/sdr-comparison'
import { fetchQueue, fetchReport, type Queue, type Task, dateFrom, due } from './queue'
import type { WorkSession } from './Gate'
import { sample } from './sample'

export const segments = [
  'High priority',
  'Overdue',
  'Upcoming',
  'Started',
  'Follow-ups',
  'New accounts',
  'Online leads',
  'Starred',
  'Completed',
] as const
export type Segment = (typeof segments)[number]
export type Page = 'Worklist' | 'Dashboard' | 'Insights' | 'Contacts' | 'Sequences' | 'Activity' | Segment
export type Dialog =
  | 'search'
  | 'help'
  | 'settings'
  | { kind: 'filters'; field: import('./QueueFilters').Facet }
  | { kind: 'status'; task: Task }
  | { kind: 'editor'; task?: Task; source?: Task }
  | { kind: 'complete'; task: Task }
  | { kind: 'profile'; task: Task }
  | { kind: 'tools'; task: Task; review?: import('@/lib/demo-reply').DemoReview }
  | { kind: 'report'; name: 'My day' | 'Goals' | 'Performance' | 'Ask Talentera' }
export function inView(v: Page, t: Task, stars: string[]) {
  switch (v) {
    case 'Worklist':
      return !t.day || t.day <= dateFrom()
    case 'High priority':
      return t.urgent
    case 'Overdue':
      return due(t)
    case 'Upcoming':
      return t.day > dateFrom()
    case 'Online leads':
      return t.online
    case 'Starred':
      return stars.includes(t.pid)
    case 'Started':
      return t.started
    case 'Follow-ups':
      return t.followup
    case 'New accounts':
      return t.newAccount
    case 'Completed':
      return false
    default:
      return true
  }
}
export function useWorkspace(session: WorkSession) {
  const [data, setData] = useState<Queue>({ tasks: [], people: [], partial: true })
  const [report, setReport] = useState<SdrSummary | null>(null)
  const [error, setError] = useState(''),
    [reportError, reportFailed] = useState('')
  const [pending, setPending] = useState(true),
    [loading, setLoading] = useState(true)
  const [serial, change] = useState(0)
  const [stamp, updated] = useState('')
  const [sampleData] = useState(() => (session.actor === 'demo' ? sample() : null))
  const { actor, owner, preview } = session
  const [localDone, setLocalDone] = useState<Task[]>([])
  // A queue scan that was already in flight when a write succeeded may
  // still contain the old row. Retire the guard after a fresh full scan.
  const completed = useRef(new Set<string>())
  const refresh = useCallback(() => change((n) => n + 1), [])
  useEffect(() => {
    const c = new AbortController()
    const active = () => !c.signal.aborted
    const scope = { ...session }
    async function run() {
      setPending(true)
      setLoading(true)
      setError('')
      reportFailed('')
      if (sampleData) {
        setData(sampleData.data)
        setReport(sampleData.report)
        setLoading(false)
        setPending(false)
        return
      }
      const sync = (info: Queue) => {
        if (!active()) return
        const ids = completed.current
        if (ids.size) {
          const tasks = info.tasks.filter(t => !ids.has(t.id))
          if (!info.partial) {
            const open = new Set(info.tasks.map(t => t.id))
            for (const id of ids) if (!open.has(id)) ids.delete(id)
          }
          const people = new Set(tasks.map(t => t.pid))
          info = { ...info, tasks, people: info.people.filter(p => people.has(p.id)) }
        }
        setData((prev) => (info.partial && !prev.partial ? prev : info))
      }
      fetchReport(scope, c.signal)
        .then((r) => {
          if (active()) {
            setReport(r)
            reportFailed('')
          }
        })
        .catch(() => {
          if (active()) {
            reportFailed('The activity report is unavailable. Retry to load verified progress.')
            setReport(null)
          }
        })
        .finally(() => {
          if (active()) setPending(false)
        })
      try {
        const next = await fetchQueue(scope, c.signal, sync)
        if (active()) {
          sync(next)
          updated(new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }))
        }
      } catch {
        if (active()) {
          setError('Could not verify the full HubSpot queue. Refresh or sign in again.')
          setData((old) => ({ ...old, partial: true }))
        }
      } finally {
        if (active()) setLoading(false)
      }
    }
    void run()
    return () => c.abort()
  }, [serial, sampleData, session, actor, owner, preview])
  return {
    data,
    setData,
    report,
    loading,
    pending,
    error,
    reportError,
    refresh,
    stamp,
    localDone,
    setLocalDone,
    completed,
  }
}
export function hubLink(raw: string) {
  try {
    const u = new URL(raw)
    if (u.protocol === 'https:' && u.hostname.endsWith('.hubspot.com')) return u.href
  } catch {}
  return ''
}
export async function write(
  session: WorkSession,
  path: 'tasks' | 'worklist',
  body: Record<string, unknown>,
) {
  if (session.preview || session.actor === 'demo')
    throw Error('Read-only preview. No changes were made.')
  const r = await fetch('/api/workspace/' + path, {
    method: 'POST',
    headers: { ...session.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, confirm: true }),
    signal: AbortSignal.timeout(65000),
  })
  const v = await r.json().catch(() => null)
  if (
    !r.ok ||
    !v ||
    !(path === 'worklist'
      ? v.created && v.taskId
      : v.taskId === body.taskId &&
        (body.action === 'complete' ? v.completed === true : v.rescheduled && v.due === body.due))
  )
    throw Error(
      typeof v?.error === 'string'
        ? v.error
        : 'Could not confirm this change. Check HubSpot before retrying.',
    )
  return v as { taskId: string; reused?: boolean }
}
