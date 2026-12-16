import { HUBSPOT_PORTAL_ID } from './config.ts'
import type { batchRead, fillHiringCompanyOnce } from './hubspot.ts'
import { readHiringReview } from './hiring-review.ts'
import { newsDomain } from './workspace-news.ts'
import { publicAtsLink, ATS_FIELDS } from './workspace-ats-fields.ts'
import { RECRUITING_FIELDS } from './recruiting-evidence.ts'
import { isFresh, usableCareer } from './career-intel.ts'
import type { WorkspaceTask } from './workspace-task-types.ts'
import type { TaskHiring } from './task-hiring-source.ts'
import { SDR_OWNERS } from './sdr-owners.ts'

type Props = Record<string, string | null | undefined>
const fields = [
  ...ATS_FIELDS,
  ...RECRUITING_FIELDS,
  'domain',
  'name',
  'hs_lead_status',
  'sdr_owner',
  'do_not_contact',
]
const supported = new Set([
  'Oracle Recruiting Cloud',
  'SAP SuccessFactors',
  'Greenhouse',
  'SmartRecruiters',
  'Ashby',
  'Recruitee',
  'Lever',
  'Workable',
])
function owned(url: string, domain: string) {
  if (!url) return false
  const host = new URL(url).hostname
  return host === domain || host.replace(/^(?:www|careers?|jobs?|recruitment|talent|apply)\./, '') === domain
}
function provider(h: TaskHiring, source: string, domain: string) {
  if (h.status !== 'verified' || !source || !h.jobs.length) return ''
  const { hostname: host, pathname } = new URL(source)
  if (h.portalVendor === 'SAP SuccessFactors' && owned(source, domain) && pathname === '/search/')
    return h.portalVendor
  if (
    h.portalVendor === 'Oracle Recruiting Cloud' &&
    /^[a-z0-9-]+\.fa\.[a-z0-9-]+\.oraclecloud\.com$/.test(host) &&
    pathname.startsWith('/hcmUI/CandidateExperience/')
  )
    return h.portalVendor
  if (/^(?:job-)?boards\.greenhouse\.io$/.test(host)) return 'Greenhouse'
  if (/^jobs(?:\.eu)?\.lever\.co$/.test(host)) return 'Lever'
  if (/^(?:jobs|careers)\.smartrecruiters\.com$/.test(host)) return 'SmartRecruiters'
  if (host === 'jobs.ashbyhq.com') return 'Ashby'
  if (host.endsWith('.recruitee.com')) return 'Recruitee'
  if (host === 'apply.workable.com') return 'Workable'
  return ''
}
const normalize = (s: string) => s.replace(/[^a-z0-9]/gi, '').toLowerCase()
export function hiringFillPlan(t: WorkspaceTask, h: TaskHiring, p: Props, now: number) {
  const patch: Record<string, string> = {}
  const domain = newsDomain(t.domain)
  if (
    !domain ||
    domain !== newsDomain(p.domain || '') ||
    !usableCareer(t) ||
    !t.ats?.linked ||
    t.workspaceStop ||
    !Object.hasOwn(SDR_OWNERS, t.owner) ||
    p.do_not_contact === 'true' ||
    p.hs_lead_status === 'UNQUALIFIED' ||
    (p.sdr_owner && p.sdr_owner !== SDR_OWNERS[t.owner].ownerId) ||
    !isFresh(h, now) ||
    h.status === 'pending' ||
    h.status === 'unavailable'
  )
    return patch
  const put = (key: string, value: string) => {
    if (value && !String(p[key] || '').trim()) patch[key] = value
  }
  const source = publicAtsLink(h.sourceUrl)
  const viaUrl = publicAtsLink(h.applyUrl || '')
  const board = provider(h, source, domain)
  const job =
    h.status === 'verified' &&
    h.activeJobs > 0 &&
    h.jobs.some((j) => j.title && publicAtsLink(j.url)) &&
    (owned(source, domain) || supported.has(board))
  const via = viaUrl && owned(viaUrl, domain) ? h.applyVia : undefined
  const method =
    via === 'email'
      ? 'recruitment_email'
      : via === 'form'
        ? 'direct_cv_form'
        : via === 'linkedin'
          ? 'linkedin_apply'
          : job && board
            ? 'ats_portal'
            : ''
  const proof = via ? viaUrl : source
  if (!job && !method) return patch
  const oldSource = publicAtsLink(p.career_page_url || '')
  if (
    !p.career_page_status &&
    source &&
    (job || owned(source, domain)) &&
    !/\/(?:job|position|apply)\/[^/]/i.test(new URL(source).pathname)
  )
    put('career_page_url', source)
  const evidence: string[] = []
  if (job) {
    put('gtm_job_posting_channels', 'company_careers')
    evidence.push('company_careers ' + source)
  }
  const ambiguous =
    !!board &&
    ((!!p.detected_ats && normalize(p.detected_ats) !== normalize(board)) ||
      (!!p.ats_status && p.ats_status !== 'detected') ||
      p.ats_category === 'no_visible_ats' ||
      (!!p.ats_evidence_url && publicAtsLink(p.ats_evidence_url) !== source) ||
      (!!oldSource &&
        oldSource !== source &&
        !owned(oldSource, domain) &&
        new URL(oldSource).hostname !== new URL(source).hostname))
  if (method && proof) {
    put('gtm_job_application_channels', method)
    evidence.push(method + ' ' + proof)
    if (via === 'email') put('public_application_method', 'email_cv')
  }
  if (job && board && !ambiguous) {
    put('detected_ats', board)
    put('ats_status', 'detected')
    put('ats_evidence_url', source)
    put(
      'ats_evidence_reason',
      'Public recruiting portal · ' + board + ' · live vacancy verified ' + h.checkedAt.slice(0, 10),
    )
    put('ats_confidence', 'high')
    put('career_portal_type', 'vendor_hosted_portal')
  }
  // Do not advance the company's general research timestamp or re-date older evidence.
  if (evidence.length)
    put('gtm_hiring_channel_evidence', h.checkedAt.slice(0, 10) + ' | ' + evidence.join(' | '))
  return patch
}
type Api = { read: typeof batchRead; write: typeof fillHiringCompanyOnce; review: typeof readHiringReview }
export async function applyDailyHiring(
  t: WorkspaceTask,
  h: TaskHiring,
  api: Api = {
    read: async (...args) => (await import('./hubspot.ts')).batchRead(...args),
    write: async (...args) => (await import('./hubspot.ts')).fillHiringCompanyOnce(...args),
    review: readHiringReview,
  },
): Promise<number> {
  if (
    HUBSPOT_PORTAL_ID !== '145742477' ||
    process.env.DEMO_MODE === 'true' ||
    process.env.SDR_DAILY_CAREERS === 'false' ||
    process.env.SDR_HIRING_FILL === 'false' ||
    !usableCareer(t) ||
    !t.ats?.linked ||
    !isFresh(h) ||
    !/^[1-9]\d{0,19}$/.test(t.companyId) ||
    !t.contactId ||
    !(h.status === 'verified' || h.applyVia) ||
    h.status === 'unavailable'
  )
    return 0
  const [company] = await api.read('companies', [t.companyId], fields)
  if (!company || company.id !== t.companyId) throw Error('Missing company readback')
  const patch = hiringFillPlan(t, h, company.properties, Date.now())
  const keys = Object.keys(patch)
  if (!keys.length) return 0
  const review = await api.review(t.companyId)
  if (review && review.status !== 'released') return 0
  // Never resend a PATCH on timeout. Confirm from CRM independently.
  try {
    await api.write(t.companyId, patch)
  } catch {}
  for (const wait of [0, 800, 2200]) {
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
    const [confirmed] = await api.read('companies', [t.companyId], keys)
    if (confirmed?.id === t.companyId && keys.every((k) => confirmed.properties[k] === patch[k]))
      return keys.length
  }
  throw Error('Company hiring fields not confirmed')
}
