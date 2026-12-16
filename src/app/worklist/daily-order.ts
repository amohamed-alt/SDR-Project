import { type HiringBrief } from '../../lib/recruiting-brief.ts'
import { order, type Task } from './queue.ts'
import { careerChanges, coverageStatus } from '../../lib/career-intel.ts'

export const triggers = [
  'All signals',
  'Open jobs',
  'Posted in 7 days',
  'Graduate / Tamheer',
  'Hiring changes',
  'Possible repost',
  'Careers to verify',
  'HR email',
  'LinkedIn posting',
  'LinkedIn Apply',
  'CV forms',
  'ATS detected',
  'No public ATS',
  'Verify ATS',
] as const
export type Trigger = (typeof triggers)[number]
export function matchesSignal(type: Trigger, t: Task, b?: HiringBrief | null) {
  if (type === 'All signals') return true
  if (!b) return false
  switch (type) {
    case 'Open jobs':
      return !!b.job
    case 'Posted in 7 days':
      return !!b.job && !!t.raw.hiring?.newJobs7d
    case 'Graduate / Tamheer':
      return !!b.job && !!t.raw.hiring?.graduate
    case 'Hiring changes':
      return !!careerChanges(t.raw).length
    case 'Possible repost':
      return careerChanges(t.raw).some(c => c.kind === 'repost')
    case 'Careers to verify':
      return ['review','missing'].includes(coverageStatus(t.raw).status)
    case 'HR email':
      return b.methods.includes('recruitment_email')
    case 'LinkedIn posting':
      return b.posting.includes('linkedin')
    case 'LinkedIn Apply':
      return b.methods.includes('linkedin_apply')
    case 'CV forms':
      return b.methods.some((k) => k.includes('form'))
    case 'ATS detected':
      return b.detected
    case 'No public ATS':
      return b.noPublic
    case 'Verify ATS':
      return !b.trusted
  }
}
export function dailyOrder(briefs: Map<string, HiringBrief | null>, now = Date.now()) {
  function lane(t: Task) {
    if (
      t.raw.doNotContact ||
      t.raw.ownershipConflict ||
      t.raw.trials?.replied ||
      t.raw.trials?.evidenceUnavailable ||
      t.raw.trials?.wrong
    )
      return 6
    if (!t.day || !Number.isFinite(Date.parse(t.raw.due))) return 5
    if (Date.parse(t.raw.due) > now) return 4
    if (t.followup || t.raw.repScheduled) return 0
    if (t.raw.form?.kind === 'demo' || t.raw.recentInbound) return 1
    return t.urgent ? 2 : 3
  }
  return (a: Task, b: Task) => {
    const group = lane(a),
      diff = group - lane(b)
    if (diff) return diff
    if (group === 2 || group === 3) {
      const signal = (briefs.get(b.id)?.priority || 0) - (briefs.get(a.id)?.priority || 0)
      if (signal) return signal
      const graduate = (t:Task) => Number(!!(briefs.get(t.id)?.job && t.raw.hiring?.graduate && t.raw.owner==='daniel'))
      if (graduate(a) !== graduate(b)) return graduate(b)-graduate(a)
    }
    return order(a, b)
  }
}
