import { evidenceDays, hiringBrief } from './recruiting-brief.ts'
import { usableCareer } from './career-intel.ts'
import type { WorkspaceTask } from './workspace-task-types.ts'

export const qualityLabels = {
  fields: 'Missing fields',
  stale: 'Check dates',
  conflict: 'Compare sources',
}
export type QualityKey = keyof typeof qualityLabels
export function recruitingQuality(t: WorkspaceTask, now = Date.now()) {
  if (!usableCareer(t)) return null
  const b = hiringBrief(t, now)
  if (!b) return null
  const e = t.recruiting
  const fields: string[] = [],
    stale: string[] = [],
    conflict: string[] = []
  const age = (date?: string) => now - Date.parse(date || '')
  const dated = (d?: string) => age(d) >= 0 && age(d) <= evidenceDays * 86400000
  if (!e?.methods.length) fields.push('application method')
  if (!e?.posting.length) fields.push('posting channel')
  if (!t.ats?.status && !e?.category) fields.push('ATS status')
  if ((e?.posting.length || e?.methods.length) && !dated(e.observed)) stale.push('hiring channels')
  if ((t.ats?.status || e?.category) && !dated(e?.assessed)) stale.push('ATS research')
  if (b.mismatch) conflict.push('public board and recorded ATS differ')
  if (t.ats?.status === 'detected' && e?.category === 'no_visible_ats')
    conflict.push('conflicting ATS fields')
  if (b.via && e?.methods.length && !e.methods.includes(b.via))
    conflict.push('public application method differs from CRM')
  if (
    e?.methods.includes('recruitment_email') &&
    !e.mailbox &&
    !e.links.some((l) => l.channel === 'recruitment_email')
  )
    conflict.push('HR email lacks a linked source')
  return {
    channelHooks: [
      b.hooks.includes('email') ? 'CVs by email' : '',
      b.hooks.includes('emailPost') ? 'Email in a LinkedIn ad' : '',
      b.hooks.includes('post') ? 'LinkedIn posting' : '',
      b.hooks.includes('apply') ? 'LinkedIn Apply' : '',
      b.hooks.includes('form') ? 'CV form' : '',
      b.trusted ? b.named : '',
    ]
      .filter(Boolean)
      .join(' · '),
    gaps: fields,
    fields: fields.length ? 'Missing ' + fields.join(', ') : '',
    stale: stale.length ? 'Missing, future or over ' + evidenceDays + ' days old · ' + stale.join(', ') : '',
    conflict: conflict.join(' · '),
  }
}

export function hiringQualityRows<T extends { task: { raw: WorkspaceTask } }>(rows: T[]) {
  const now = Date.now()
  return rows.map((c) => ({ ...c, quality: recruitingQuality(c.task.raw, now) }))
}
export type DailyQuality = { date: string; complete: number; total: number }
export function qualityTrend(today: DailyQuality, prev?: DailyQuality) {
  if (
    !prev ||
    ![prev, today].every(
      (v) =>
        Number.isInteger(v.total) &&
        v.total >= 10 &&
        Number.isInteger(v.complete) &&
        v.complete >= 0 &&
        v.complete <= v.total,
    )
  )
    return ''
  const gap = (Date.parse(today.date) - Date.parse(prev.date)) / 86400000
  if (!(gap >= 1 && gap <= 7)) return ''
  const change = Math.round(100 * (today.complete / today.total - prev.complete / prev.total))
  return (
    (change <= -15 ? 'Check the data feed · ' : '') +
    'Field coverage ' +
    (change > 0 ? '+' : '') +
    change +
    ' pp vs ' +
    prev.date +
    ' (' +
    prev.complete +
    '/' +
    prev.total +
    '). The daily company mix may differ.'
  )
}
