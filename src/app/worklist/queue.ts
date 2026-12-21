import type { WorkSession } from './Gate'
import type { WorkspaceTask, WorkspaceTasksResponse } from '../../lib/workspace-task-types'
import type { SdrSummary } from '../../lib/sdr-comparison'
import type { ActivityRow } from '../../lib/types'
import { SDR_OWNERS, type SdrKey } from '../../lib/sdr-owners.ts'
import { priorityReason, queueLane } from '../../lib/workspace-queue.ts'
import { channelBlocked } from '../../lib/channel-preferences.ts'
import { suggestedStep } from '../../lib/trial-sequence.ts'
import { hasTaskContact, hasWorkContact } from '../../lib/work-contact.ts'
import { byTaskDue } from '../../lib/worklist-position.ts'

export const kinds = ['Call', 'Email', 'LinkedIn', 'WhatsApp'] as const
export type Kind = (typeof kinds)[number]
export type SessionActivity = { time: string; t: Task; channel: Kind }
export type Task = {
  id: string
  pid: string
  type: Kind
  day: string
  time: string
  urgent: boolean
  started: boolean
  followup: boolean
  newAccount: boolean
  online: boolean
  reason: string
  leadLabel: string
  raw: WorkspaceTask
  done?: string
  note?: string
  outcome?: string
}
export type Person = {
  id: string
  name: string
  title: string
  company: string
  loc: string
  country: string
  email: string
  phone: string
  linkedin: string
  seq: string
  tip: string
  event: string
}
export type Queue = { tasks: Task[]; people: Person[]; partial: boolean }
export const actionLabel = (type: Kind) =>
  type === 'Call' ? 'Start call' : type === 'Email' ? 'Write email' : 'Draft ' + type

// A calendar selection is a local wall date. HubSpot timestamps, in contrast,
// belong to the same Riyadh business day as WorkspaceReports.
const pad = (n: number) => String(n).padStart(2, '0')
export const dateKey = (date: Date) =>
  [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
const riyadh = { timeZone: 'Asia/Riyadh' } as const
const dayFormat = new Intl.DateTimeFormat('sv-SE', riyadh)
const shortDate = new Intl.DateTimeFormat('en-US', { ...riyadh, month: 'short', day: 'numeric' })
const timeFormat = new Intl.DateTimeFormat('en-GB', {
  ...riyadh,
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
})
// The worklist checks the current day in multiple filters per row. Refresh
// on the minute boundary so a page left open rolls over at Riyadh midnight.
const calendar = new Map<number, string>()
let calendarMinute = -1
export function dateFrom(offset = 0) {
  const now = Date.now()
  const minute = Math.floor(now / 60000)
  if (calendarMinute !== minute) {
    calendarMinute = minute
    calendar.clear()
  }
  const cached = calendar.get(offset)
  if (cached) return cached
  const result = dayFormat.format(now + offset * 86400000)
  calendar.set(offset, result)
  return result
}
export const today = dateFrom()
export const tomorrow = dateFrom(1)
export function niceDate(value: string) {
  if (!value) return 'No date'
  if (value === dateFrom()) return 'Today'
  if (value === dateFrom(1)) return 'Tomorrow'
  if (value === dateFrom(-1)) return 'Yesterday'
  const date = new Date(value + 'T12:00:00Z')
  return Number.isFinite(date.getTime()) ? shortDate.format(date) : 'No date'
}
export function niceTime(value: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return '—'
  const hour = Number(value.slice(0, 2))
  return (hour % 12 || 12) + value.slice(2) + (hour >= 12 ? ' PM' : ' AM')
}
export const order = (a: Task, b: Task) => byTaskDue(a.raw, b.raw)
export const due = (task: Task) => !task.done && Date.parse(task.raw.due) < Date.now()

// A queue label is a proposed next action, never permission to contact.
// Recognize labelled actions only in the title, not channels mentioned in CRM notes.
export function channelFor(task: WorkspaceTask): Kind {
  const title = task.subject
    .trim()
    .toLowerCase()
    .replace(/^\[sdr · [^\]]+\]\s*/i, '')
    .replace(
      /^(?:(?:follow[ -]?up|new account|first touch|متابعة)\s*[·|:–-]?\s*)?(?:send\s+(?:an?\s+)?)?/,
      '',
    )
  if (/^(?:whats[ _-]?app|واتس\s*اب|واتساب)(?=$|[\s·:–-])/.test(title)) return 'WhatsApp'
  if (/^(?:linked[ _-]?in|لينكد\s*إن)(?=$|[\s·:–-])/.test(title)) return 'LinkedIn'
  if (/^(?:e-?mail|إيميل|ايميل)(?=$|[\s·:–-])/.test(title)) return 'Email'
  const type = task.type.toUpperCase().replace(/[ _-]/g, '')
  if (type.startsWith('WHATSAPP')) return 'WhatsApp'
  if (type.startsWith('LINKEDIN')) return 'LinkedIn'
  if (type === 'EMAIL') return 'Email'
  if (type === 'CALL' || /^(?:call|اتصال|مكالمة)(?=$|[\s·:–-])/.test(title)) {
    const trial = task.trials
    if (
      trial?.attempts &&
      hasTaskContact(task) &&
      !(hasWorkContact(task) && trial.attempts === 1)
    ) {
      const step = suggestedStep(trial)
      if (step && !channelBlocked(task, step)) {
        if (step === 'email' && task.email) return 'Email'
        if (step === 'linkedin' && task.linkedin) return 'LinkedIn'
        if (step === 'whatsapp' && task.phone) return 'WhatsApp'
      }
    }
    return 'Call'
  }
  if (task.phone && !channelBlocked(task, 'call')) return 'Call'
  if (task.email && !channelBlocked(task, 'email')) return 'Email'
  if (task.linkedin && !channelBlocked(task, 'linkedin')) return 'LinkedIn'
  if (task.phone && task.whatsappOptIn && !channelBlocked(task, 'whatsapp')) return 'WhatsApp'
  // Untyped tasks default to a call review, subject to the contact checks.
  return 'Call'
}

const leadLabels = new Map([
  ['NEW', 'New / Non contacted'],
  ['IN_PROGRESS', 'In progress'],
  ['OPEN_DEAL', 'Open deal'],
  ['UNQUALIFIED', 'Unqualified'],
  ['ATTEMPTED_TO_CONTACT', 'Attempted / No reply'],
  ['BAD_TIMING', 'Bad timing'],
  ['EXISTING CLIENT', 'Existing client'],
])
export function isUnqualified(raw: WorkspaceTask) {
  return [raw.leadStatus, raw.companyLeadStatus].some((s) => s?.trim().toUpperCase() === 'UNQUALIFIED')
}
export function leadLabel(raw: WorkspaceTask) {
  const status = raw.leadStatus?.trim()
  return status ? leadLabels.get(status.toUpperCase()) || status.replaceAll('_', ' ') : 'Unknown'
}

function reasonFor(raw: WorkspaceTask, online: boolean, followup: boolean, newAccount: boolean, started: boolean) {
  if (!raw.contactId) return 'Unlinked task'
  if (followup) return 'Follow-up'
  // A missing Last Contacted field is unknown. Only an explicitly empty
  // value means HubSpot has no logged date.
  const untouched = raw.lastContacted === '' && !started
  if (online) return untouched ? 'Online lead · No contact' : 'Online lead'
  if (newAccount) return 'New account'
  if (raw.form?.kind === 'demo') return 'Demo request'
  if (raw.verifiedSignal || /^(?:🔥\s*)?SALES SIGNAL\b/i.test(raw.subject)) return 'Sales signal'
  if (/^(?:🔥\s*)?Meeting Creator\s*\|/i.test(raw.subject)) return 'Meeting Creator'
  if (untouched) return 'No outreach'
  if (raw.leadStatus === 'ATTEMPTED_TO_CONTACT') return 'No reply'
  if (raw.leadStatus === 'IN_PROGRESS') return 'In progress'
  if (raw.priority === 'HIGH' && !started) return 'Type not set'
  return started ? 'Started' : 'Other task'
}

function appendRows(rows: readonly WorkspaceTask[], tasks: Task[], seen: Set<string>) {
  for (const raw of rows) {
    if (seen.has(raw.id) || raw.status === 'COMPLETED' || raw.status === 'ARCHIVED' || isUnqualified(raw)) continue
    seen.add(raw.id)
    const pid = raw.contactId || 'task-' + raw.id
    const stamp = Date.parse(raw.due),
      valid = Number.isFinite(stamp)
    const trial = raw.trials
    const started =
      raw.status === 'IN_PROGRESS' ||
      raw.mailReceipt === 'logged' ||
      !!(
        trial &&
        (trial.attempts ||
          trial.email ||
          trial.linkedin ||
          trial.whatsapp ||
          trial.connected ||
          trial.wrong ||
          trial.replied)
      )
    const followup =
      queueLane(raw) === 'followup' ||
      !!raw.repScheduled ||
      !!(trial?.attempts && !trial.exhausted && !trial.replied && !trial.wrong && !trial.connected)
    const online = !!raw.contactId && (raw.onlineSource ?? !!(raw.recentInbound || raw.form))
    const newAccount =
      raw.kind === 'new' &&
      !!raw.contactId &&
      !started &&
      !followup &&
      !raw.ownershipConflict &&
      raw.status === 'NOT_STARTED'
    tasks.push({
      id: raw.id,
      pid,
      type: channelFor(raw),
      urgent: raw.priority === 'HIGH',
      started,
      followup,
      newAccount,
      online,
      leadLabel: leadLabel(raw),
      reason: reasonFor(raw, online, followup, newAccount, started),
      day: valid ? dayFormat.format(stamp) : '',
      time: valid ? timeFormat.format(stamp) : '',
      note: raw.context || raw.subject,
      raw,
    })
  }
}

function snapshot(tasks: Task[]) {
  const contacts = new Map<string, Person>()
  tasks.sort(order)
  for (const { pid, raw, followup, newAccount } of tasks) {
    // IDs are opaque strings. Never merge unlinked tasks by company or phone.
    if (!contacts.has(pid))
      contacts.set(pid, {
        id: pid,
        name:
          [raw.firstName, raw.lastName].filter(Boolean).join(' ') ||
          raw.email ||
          raw.company ||
          raw.subject ||
          'Unlinked task',
        title: raw.title,
        company: raw.company,
        loc: raw.country,
        country: raw.country,
        email: raw.email,
        phone: raw.phone,
        linkedin: raw.linkedin,
        tip: raw.context || raw.subject,
        event: priorityReason(raw),
        seq: followup ? 'Follow-ups' : newAccount ? 'New accounts' : 'Other tasks',
      })
  }
  return { tasks: tasks.slice(), people: [...contacts.values()] }
}

export function mapQueue(rows: readonly WorkspaceTask[]) {
  const tasks: Task[] = []
  appendRows(rows, tasks, new Set())
  return snapshot(tasks)
}

function reportOwner(session: WorkSession) {
  if (
    session.actor === 'demo' ||
    !Object.hasOwn(SDR_OWNERS, session.owner) ||
    (session.actor !== 'manager' && session.actor !== session.owner)
  )
    throw Error('Select a valid workspace first.')
  return SDR_OWNERS[session.owner as SdrKey].ownerId
}
async function read<T>(url: string, session: WorkSession, signal: AbortSignal, retries = 0) {
  // Only the current GET page may be retried. Never repeat a write or
  // continue a scan after the rep, scope or refresh generation changes.
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    const response = await fetch(url, {
      headers: session.headers,
      cache: 'no-store',
      credentials: 'same-origin',
      signal: AbortSignal.any([signal, AbortSignal.timeout(65000)]),
    }).catch(() => null)
    signal.throwIfAborted()
    if (response?.ok) return response.json() as Promise<T>
    if (response?.status === 401 || response?.status === 403)
      throw Error('Sign in and check your workspace access.')
    if (response?.status === 409) throw Error('The snapshot changed. Refresh your workspace.')
    if (attempt >= retries || (response && response.status !== 429 && response.status < 500)) break
    const after = response?.headers.get('Retry-After') || ''
    const wait = /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now()
    if (wait > 60000) break
    await new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer)
        signal.removeEventListener('abort', finish)
        resolve()
      }
      const timer = setTimeout(finish, Math.max(1000 * 2 ** attempt, wait || 0))
      signal.addEventListener('abort', finish, { once: true })
    })
  }
  throw Error('Could not verify HubSpot data. Refresh to retry.')
}
export async function fetchQueue(
  session: WorkSession,
  signal: AbortSignal,
  onProgress?: (queue: Queue) => void,
): Promise<Queue> {
  reportOwner(session)
  // Map each HubSpot row once, retaining a private array so that a later
  // page never reorders or grows a snapshot already rendered by React.
  const tasks: Task[] = []
  const seen = new Set<string>()
  const params = new URLSearchParams({ owner: session.owner, scope: 'all', paging: 'stable' })
  // Use the CRM object-ID cursor even for pages emptied by the ownership recheck.
  for (;;) {
    const page = await read<WorkspaceTasksResponse>('/api/workspace/tasks?' + params, session, signal, 3)
    signal.throwIfAborted()
    if (
      page.owner !== session.owner ||
      !Array.isArray(page.tasks) ||
      page.tasks.some((row) => row.owner !== session.owner || !/^[1-9]\d{0,19}$/.test(row.id))
    ) {
      throw Error('Could not verify task ownership. Refresh your workspace.')
    }
    appendRows(page.tasks, tasks, seen)
    if (page.after === null) return { ...snapshot(tasks), partial: false }
    if (
      !/^[1-9]\d{0,19}$/.test(page.after) ||
      BigInt(page.after) <= BigInt(params.get('after') || '0')
    ) {
      throw Error('HubSpot returned an inconsistent page. Refresh your workspace.')
    }
    params.set('after', page.after)
    onProgress?.({ ...snapshot(tasks), partial: true })
  }
}

export async function fetchReport(
  session: WorkSession,
  signal: AbortSignal,
  from = dateFrom(-6),
  to = dateFrom(),
): Promise<SdrSummary> {
  const ownerId = reportOwner(session)
  const params = new URLSearchParams({ profile: 'summary', ownerId, from, to })
  const result = await read<SdrSummary>('/api/dashboard?' + params, session, signal)
  if (
    !result.meta ||
    result.meta.ownerId !== ownerId ||
    result.meta.from !== from ||
    result.meta.to !== to ||
    !result.meta.generatedAt ||
    result.meta.isDemo ||
    !Array.isArray(result.dailyActivities) ||
    !Number.isFinite(result.kpis?.completedTasks)
  )
    throw Error('Could not verify the selected report.')
  return result
}

export async function fetchCompleted(
  session: WorkSession,
  signal: AbortSignal,
  report: SdrSummary,
  offset = 0,
) {
  const ownerId = reportOwner(session),
    { from, to, generatedAt, ownerId: reportId, isDemo } = report.meta
  if (reportId !== ownerId || isDemo) throw Error('Refresh the selected report.')
  const params = new URLSearchParams({
    ownerId,
    from,
    to,
    version: generatedAt,
    offset: String(offset),
    limit: '100',
    direction: 'desc',
    sort: 'metricAt',
    selection: JSON.stringify({
      kind: 'activities',
      scope: 'activity-period',
      day: to,
      where: [
        { field: 'type', value: 'Task' },
        { field: 'isOpen', value: false },
      ],
    }),
  })
  const page = await read<{ rows: ActivityRow[]; total: number; version: string }>(
    '/api/dashboard/records?' + params,
    session,
    signal,
  )
  if (
    page.version !== generatedAt ||
    !Array.isArray(page.rows) ||
    page.rows.some((row) => row.type !== 'Task' || row.isOpen !== false) ||
    !Number.isFinite(page.total)
  )
    throw Error('Could not verify completed tasks.')
  return page
}
