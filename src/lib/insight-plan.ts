import { normalizeCountry } from './country-normalization.ts'
import { channelBlocked } from './channel-preferences.ts'
import { hasTaskContact } from './work-contact.ts'
import type { WorkspaceTask } from './workspace-task-types.ts'
import type { Task, Kind } from '../app/worklist/queue.ts'

export type Budget = { minutes: number; reserved: number; times: Record<Kind, number> }
export function feasible(t: WorkspaceTask) {
  return (
    t.status !== 'COMPLETED' &&
    !t.ownershipConflict &&
    !t.doNotContact &&
    !t.trials?.wrong &&
    !t.trials?.replied &&
    !t.trials?.evidenceUnavailable &&
    !t.trials?.exhausted &&
    ![t.leadStatus, t.companyLeadStatus].some((x) => x === 'UNQUALIFIED' || x === 'OPEN_DEAL') &&
    !t.mailReceipt
  )
}
function hasRoute(t: Task) {
  const x = t.raw
  if (!feasible(x) || !hasTaskContact(x)) return false
  if (t.type === 'Call') return x.phone && !channelBlocked(x, 'call')
  if (t.type === 'Email') return x.email && !channelBlocked(x, 'email')
  if (t.type === 'LinkedIn') return x.linkedin && !channelBlocked(x, 'linkedin')
  return x.phone && x.whatsappOptIn && !channelBlocked(x, 'whatsapp')
}
// Input is already in daily order. Never change due dates or spend booked time twice.
export function schedulePlan(tasks: Task[], budget: Budget, today: string) {
  const seen = new Set<string>(),
    held: Task[] = [],
    must: Task[] = [],
    rest: Task[] = [],
    fits: Task[] = [],
    over: Task[] = []
  const durations = budget.times
  if (
    ![budget.minutes, budget.reserved, ...Object.values(durations)].every(
      (n) => Number.isInteger(n) && n >= 0 && n <= 1440,
    ) ||
    Object.values(durations).some((n) => n === 0) ||
    budget.reserved > budget.minutes
  )
    return null
  for (const t of tasks) {
    if (t.day > today || t.raw.status === 'COMPLETED' || seen.has(t.id)) continue
    seen.add(t.id)
    if (!t.day || !hasRoute(t)) {
      held.push(t)
      continue
    }
    if (
      t.followup ||
      t.raw.manualDue ||
      t.raw.repScheduled ||
      t.raw.form?.kind === 'demo' ||
      t.raw.recentInbound
    )
      must.push(t)
    else rest.push(t)
  }
  const time = (a: Task[]) => a.reduce((n, t) => n + durations[t.type], 0)
  const available = budget.minutes - budget.reserved,
    committed = time(must)
  let spare = available - committed
  const recipients = new Set(must.map((t) => t.raw.contactId))
  for (const t of rest) {
    if (recipients.has(t.raw.contactId)) {
      held.push(t)
      continue
    }
    recipients.add(t.raw.contactId)
    if (spare >= durations[t.type]) {
      fits.push(t)
      spare -= durations[t.type]
    } else over.push(t)
  }
  return {
    available,
    committed,
    spare,
    excess: Math.max(0, committed + time(fits) + time(over) - available),
    must,
    held,
    fits,
    over,
  }
}
const zones = new Map(
  Object.entries({
    'Saudi Arabia': 'Asia/Riyadh',
    'United Arab Emirates': 'Asia/Dubai',
    Egypt: 'Africa/Cairo',
    Jordan: 'Asia/Amman',
    Kuwait: 'Asia/Kuwait',
    Qatar: 'Asia/Qatar',
    Bahrain: 'Asia/Bahrain',
    Oman: 'Asia/Muscat',
    Lebanon: 'Asia/Beirut',
    Iraq: 'Asia/Baghdad',
    Morocco: 'Africa/Casablanca',
    Tunisia: 'Africa/Tunis',
    Algeria: 'Africa/Algiers',
    Pakistan: 'Asia/Karachi',
    India: 'Asia/Kolkata',
    Turkey: 'Europe/Istanbul',
  }),
)
export function marketZone(country: string) {
  return zones.get(normalizeCountry(country)) || ''
}
const hours = new Map<string, Intl.DateTimeFormat>()
function hour(at: number, zone: string) {
  if (!zone || !Number.isFinite(at)) return -1
  if (!hours.has(zone))
    hours.set(zone, new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }))
  return Number(hours.get(zone)?.format(at))
}
function group(title: string) {
  if (/recruit|talent acquisition|\bTA\b|استقطاب|توظيف/i.test(title)) return 'Recruiting'
  if (/\bHR\b|people|human resour|CHRO|موارد بشرية/i.test(title)) return 'HR'
  if (/CEO|owner|director|founder|executive|مدير عام/i.test(title)) return 'Leadership'
  return ''
}
export const windows = ['09:00–11:00', '11:00–13:00', '13:00–15:00', '15:00–17:00']
const slot = (hour: number) => (hour >= 9 && hour < 17 ? Math.floor((hour - 9) / 2) : -1)
export type Outcome = {
  id: string
  person: string
  country: string
  title: string
  at: number
  result: 'reached' | 'missed' | 'exclude'
}
export type Bin = { country: string; group: string; index: number; hits: number; total: number }
export type Timing = { bins: Bin[]; scanned: number; matched: number; through: string; partial: boolean }
export function callBins(rows: Outcome[]) {
  const people = new Map<string, Outcome[]>(),
    seen = new Set<string>()
  for (const r of rows) {
    if (!r.person || !r.id || seen.has(r.id) || !Number.isFinite(r.at)) continue
    seen.add(r.id)
    const calls = people.get(r.person) || []
    calls.push(r)
    people.set(r.person, calls)
  }
  const bins = new Map<string, Bin>()
  for (const calls of people.values()) {
    const [first, next] = calls.sort((a, b) => a.at - b.at)
    if (
      !next ||
      first.result !== 'missed' ||
      next.result === 'exclude' ||
      calls.some((c) => c.result === 'exclude') ||
      next.at - first.at < 60000
    )
      continue
    const country = normalizeCountry(next.country),
      role = group(next.title)
    const index = slot(hour(next.at, marketZone(country)))
    if (index < 0 || !role) continue
    const key = country + '|' + role + '|' + index
    const b = bins.get(key) || { country, group: role, index, total: 0, hits: 0 }
    b.total++
    if (next.result === 'reached') b.hits++
    bins.set(key, b)
  }
  return [...bins.values()]
}
export function retryEligible(t: WorkspaceTask) {
  return !!(
    feasible(t) &&
    t.trials?.attempts === 1 &&
    t.trials.lastAttempt &&
    !t.trials.connected &&
    !t.manualDue &&
    !t.repScheduled &&
    t.kind !== 'followup' &&
    !t.form &&
    !t.onlineSource &&
    !t.recentInbound &&
    t.phone &&
    !channelBlocked(t, 'call') &&
    t.companyId &&
    t.contactId
  )
}
export function suggestWindow(t: WorkspaceTask, bins: Bin[]) {
  if (!retryEligible(t)) return null
  const country = normalizeCountry(t.country),
    role = group(t.title),
    zone = marketZone(country)
  const previous = slot(hour(t.trials!.lastAttempt, zone))
  if (!role || !zone || previous < 0) return null
  const groupBins = bins.filter((b) => b.group === role && b.country === country && b.total >= 10)
  const base = groupBins.find((b) => b.index === previous)
  if (!base) return null
  const better = groupBins
    .filter((b) => b.index !== previous && b.hits / b.total > base.hits / base.total)
    .sort((a, b) => b.hits / b.total - a.hits / a.total || b.total - a.total)[0]
  return better ? { zone, base, better } : null
}
