import type { Task } from '../app/worklist/queue.ts'
import type { HookRow } from './workspace-hooks.ts'
import type { CtaArm } from './cta-test.ts'
import { hasWorkContact } from './work-contact.ts'

type Finding = { task: Task; reason: string; when: number }
export type ReviewGroup = 'next' | 'online' | 'data' | 'roles'
const day = 86_400_000
const stamp = (s?: string) => s && /^\d{13}$/.test(s) ? Number(s) : Date.parse(s || '')
function duration(ms: number) {
  const minutes = Math.ceil(ms / 60000)
  if (minutes < 60) return minutes + 'm'
  if (minutes >= 2880) return Math.floor(minutes / 1440) + 'd'
  return Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm'
}
const sort = (a: Finding, b: Finding) => a.when - b.when || a.task.id.localeCompare(b.task.id)

// The rows represent one signed-in queue, not the full CRM. No cross-company
// inference by email, matching names, job title or the presence of a task.
export function reviewQueue(tasks: readonly Task[], now: number) {
  const result: Record<ReviewGroup, Finding[]> = { next: [], online: [], data: [], roles: [] }
  const accounts = new Map<string, Map<string, Task>>()
  const contacts = new Map<string, Task[]>()
  const activity = new Map<string, Task>()
  const seen = new Set<string>()
  for (const task of tasks) {
    const t = task.raw
    if (task.done || !task.id || seen.has(task.id) || ['COMPLETED','ARCHIVED'].includes(t.status)) continue
    seen.add(task.id)
    const due = stamp(t.due)
    const identified = !!t.contactId && (!!t.companyId || hasWorkContact(t))
    const issue = !identified ? 'Verify contact and company links'
      : t.ownershipConflict ? 'Resolve owner conflict before contact'
      : t.doNotContact || t.workspaceStop || t.trials?.evidenceUnavailable ? 'Review contact restriction'
      : t.trials?.wrong ? 'Check phone number'
      : t.mailReceipt === 'uncertain' || t.mailReceipt === 'retry' || t.mailReceipt === 'review' ? 'Check email receipt before retrying'
      : !Number.isFinite(due) ? 'Check missing due date'
      : !t.title?.trim() ? 'Verify job title'
      : t.leadStatus === '' ? 'Check missing contact status' : ''
    if (issue) result.data.push({ task, reason: issue, when: Number.isFinite(due) ? due : 0 })
    if (!identified || t.ownershipConflict || t.doNotContact || t.workspaceStop ||
        t.trials?.wrong || t.trials?.evidenceUnavailable) continue
    const acct = t.owner + '/' + t.companyId
    const person = acct + '/' + t.contactId
    // Keep person-level follow-ups and receipts, never group unknown employers.
    if (t.companyId) {
      const members = accounts.get(acct) || new Map<string, Task>()
      members.set(t.contactId, task)
      accounts.set(acct, members)
    }
    const related = contacts.get(person) || []
    related.push(task)
    contacts.set(person, related)
    // The SLA is contact-level, not company-level. Only use explicit online source.
    if (task.online && t.onlineSource === true && !activity.has(t.contactId)) activity.set(t.contactId, task)
  }
  for (const related of contacts.values()) {
    const paused = related.find(t => t.raw.trials?.replied)
    if (paused) {
      const label = paused.raw.trials?.evidence?.value
      result.next.push({task: paused, reason: label === 'declined' ? 'Declined · keep outreach paused'
        : label === 'price' ? 'Price request · review the reply'
        : 'Reply waiting for review', when: paused.raw.trials?.replyAt || 0})
      continue
    }
    const follow = related.filter(t => t.followup && Number.isFinite(stamp(t.raw.due)))
    const late = follow.filter(t => stamp(t.raw.due) < now).sort((a,b) => stamp(a.raw.due)-stamp(b.raw.due))
    if (late.length) {
      const task = late[0]
      const when = stamp(task.raw.due)
      const other = follow.some(t => stamp(t.raw.due) >= now)
      result.next.push({ task, reason: 'Follow-up overdue by ' + duration(now-when) +
        (other ? ' · another is scheduled' : ''), when })
    } else if (!follow.length) {
      const current = related.find(t => t.raw.leadStatus === 'IN_PROGRESS' && t.started && stamp(t.raw.due) <= now)
      if (current) result.next.push({task: current, reason: 'In progress · no scheduled follow-up in this queue', when: stamp(current.raw.due)})
    }
  }
  let met = 0, late = 0, unknown = 0
  for (const task of activity.values()) {
    const { inboundCreatedAt, firstEngagementMs: elapsed, form, lastContacted } = task.raw
    const created = stamp(inboundCreatedAt)
    let reason: string
    if (elapsed != null && Number.isFinite(elapsed) && elapsed >= 0) {
      if (elapsed <= day) met++
      else late++
      reason = (elapsed <= day ? 'Within 24h' : 'Over 24h') + ' · first CRM engagement in ' + duration(elapsed)
    } else {
      unknown++
      reason = 'First CRM engagement unknown'
      if (created > 0 && created <= now && lastContacted === '' && !task.started) {
        const left = created + day - now
        reason = left > 0 ? duration(left) + ' left · no contact logged' : '24h elapsed · check missing timing'
      }
    }
    // A form after first engagement is an independent event. Do not credit a historical
    // contact to it or infer that a logged activity was a human reply.
    const at = stamp(form?.at)
    const pendingDemo = form?.kind === 'demo' && at <= now && at > created && (elapsed == null || at > created + elapsed)
        && (lastContacted === '' || stamp(lastContacted) < at)
    if (pendingDemo) {
      reason = 'Later demo request · verify response · ' + duration(now-at) + ' ago'
    }
    // Surface inquiries needing review before completed first engagements.
    const priority = pendingDemo ? at : elapsed == null ? created : Infinity
    result.online.push({task,reason,when: priority > 0 ? priority : Number.MAX_SAFE_INTEGER})
  }
  for (const people of accounts.values()) {
    const rows = [...people.values()]
    if (rows.length === 1) {
      const task = rows[0]
      if (task.raw.trials?.replied || task.raw.trials?.exhausted) continue
      result.roles.push({task,reason: (task.raw.title || 'Unknown role') + ' · verify who approves', when:stamp(task.raw.due)||0})
    }
  }
  for (const group of Object.values(result)) group.sort(sort)
  return { result, sla: {met,late,unknown} }
}

export function reviewOutcomes(rows: readonly HookRow[], owner: string) {
  const signals = { replies: 0, price: 0, declined: 0, need: 0, meeting: 0, unknown: 0 }
  const compare = new Map<string, { lang: string; operator: string; arms: Partial<Record<CtaArm, HookRow>> }>()
  for (const row of rows) {
    if (row.owner !== owner) continue
    signals.replies += row.replies
    for (const key of ['price','declined','need','meeting','unknown'] as const) {
      signals[key] += row.evidence?.[key] ?? (key === 'unknown' ? row.replies : 0)
    }
    if (row.channel !== 'email' || !row.ctaV1 || !row.operator) continue
    const key = row.lang + '/' + row.operator
    const entry = compare.get(key) || { lang: row.lang, operator: row.operator, arms: {} as Partial<Record<CtaArm, HookRow>> }
    entry.arms[row.ctaV1] = row
    compare.set(key, entry)
  }
  return { signals, compare: [...compare.values()] }
}
