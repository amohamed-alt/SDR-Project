import { hiringBrief, hiringDraft, type HiringBrief } from './recruiting-brief.ts'
import { marketCode, withSender, type Channel } from './outreach-copy.ts'
import { SDR_OWNERS } from './sdr-owners.ts'
import type { WorkspaceTask } from './workspace-task-types.ts'

export const triggerLabels = {
  job: 'Job posting',
  graduate: 'Graduate or Tamheer program',
  routeChange: 'New application method',
  email: 'HR email',
  emailPost: 'Email in LinkedIn ad',
  post: 'LinkedIn post',
  apply: 'LinkedIn Apply',
  form: 'CV form',
  ats: 'Verified ATS',
  checkPost: 'Ask about LinkedIn',
  checkEmail: 'Ask about email',
  multiple: 'Multiple sources',
  checkAts: 'Ask about ATS',
  process: 'Hiring process',
} as const
export type TriggerKey = keyof typeof triggerLabels
export const isTrigger = (v: unknown): v is TriggerKey => typeof v === 'string' && Object.hasOwn(triggerLabels, v)
export const triggerSources = {
  careers: 'Careers check',
  channel: 'CRM hiring evidence',
  ats: 'CRM ATS evidence',
  question: 'Discovery question',
} as const
type Evidence = {
  key: TriggerKey
  source: keyof typeof triggerSources
  checkedAt?: number
  postedAt?: number
}
export type TriggerStamp = {
  version: 1
  product: string
  market: string
  recommended?: Evidence
  used?: Evidence
  proof: 'body' | 'rep' | 'unmatched' | 'missing'
}

function timestamp(value: string | undefined, now: number) {
  const time = Date.parse(value || '')
  return time > 0 && time <= now ? time : undefined
}

function evidence(t: WorkspaceTask, b: HiringBrief, key: TriggerKey, now: number): Evidence {
  if (key === 'job' || key === 'graduate' || key === 'routeChange' ||
      (key === 'email' && b.via === 'recruitment_email') ||
      (key === 'apply' && b.via === 'linkedin_apply') ||
      (key === 'form' && b.via === 'direct_cv_form')) {
    return {key, source:'careers', checkedAt:timestamp(t.hiring?.checkedAt, now),
      ...(key === 'job' ? {postedAt:timestamp(b.job?.postedAt,now)} : {}),
      ...(key === 'graduate' ? {postedAt:timestamp(t.hiring?.graduate?.postedAt,now)} : {})}
  }
  if (key === 'ats') return {key, source:'ats', checkedAt:timestamp(t.recruiting?.assessed, now)}
  if (['email','emailPost','post','apply','form'].includes(key)) {
    return {key, source:'channel', checkedAt:timestamp(t.recruiting?.observed, now)}
  }
  return {key, source:'question'}
}

const normalized = (text: string) => text.trim().replace(/\r\n/g,'\n')

// Match the actual text from the receipt. Never credit an editor selection,
// a CRM fact or a suggested draft alone. A manager can use their own footer.
// Edited or ambiguous text stays unattributed, including two identical scripts.
function matched(t: WorkspaceTask, b: HiringBrief, channel: Exclude<Channel,'call'>, body: string) {
  const actual = normalized(body)
  if (!actual) return
  const found = new Set<TriggerKey>()
  for (const key of b.hooks.filter(isTrigger)) {
    for (const lang of ['en','ar'] as const) {
      const d = hiringDraft(t,b,lang,channel,key)
      if (normalized(d.body) === actual) found.add(key)
      else if (channel === 'email') {
        const manager = withSender({email:d.body, subject:d.subject, linkedin:'', whatsapp:'',call:''},t.owner,lang,'abdullah')
        if (normalized(manager.email) === actual) found.add(key)
      }
    }
  }
  if (found.size === 1) return [...found][0]
}

export function triggerStamp(task: WorkspaceTask, channel: Channel, bodyOrChoice: string, now: number): TriggerStamp {
  const base = {version:1, product:SDR_OWNERS[task.owner].brand, market:marketCode(task.country)} as const
  const b = hiringBrief(task,now)
  if (!b || task.trials?.replied || task.trials?.wrong || task.trials?.evidenceUnavailable) return {...base,proof:'missing'}
  const first = b.hooks[0]
  const used = channel === 'call'
    ? isTrigger(bodyOrChoice) && b.hooks.includes(bodyOrChoice) ? bodyOrChoice : undefined
    : matched(task,b,channel,bodyOrChoice)
  return {...base,
    ...(isTrigger(first) ? {recommended:evidence(task,b,first,now)} : {}),
    ...(used ? {used:evidence(task,b,used,now)} : {}),
    proof:used ? (channel === 'call' ? 'rep' : 'body') : 'unmatched',
  }
}
