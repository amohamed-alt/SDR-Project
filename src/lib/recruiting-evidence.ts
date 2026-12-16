import { publicAtsLink } from './workspace-ats-fields.ts'

// HubSpot COMPANY enum values. Publishing, applying, and operating a system
// are three different observations. Never use one to infer either of the others.
export const RECRUITING_FIELDS = [
  'gtm_job_posting_channels',
  'gtm_job_application_channels',
  'gtm_hiring_channel_evidence',
  'public_application_method',
  'career_portal_type',
  'ats_category',
  'gtm_research_updated_at',
] as const

export const postedOn = {
  linkedin: 'LinkedIn',
  company_careers: 'Careers site',
  bayt: 'Bayt',
  indeed: 'Indeed',
  naukrigulf: 'Naukrigulf',
  gulfjobs: 'GulfJobs',
  gulftalent: 'GulfTalent',
}
export const appliedVia = {
  recruitment_email: 'HR email',
  linkedin_apply: 'LinkedIn Apply',
  direct_cv_form: 'CV form',
  job_board_apply: 'Job board',
  ats_portal: 'ATS portal',
  branded_portal_form: 'Company form',
  external_form: 'External form',
}
export type Posting = keyof typeof postedOn
export type Method = keyof typeof appliedVia
export type EvidenceSource = { channel: Posting | Method | 'careers'; url: string }
export type RecruitingEvidence = {
  posting: Posting[]
  methods: Method[]
  links: EvidenceSource[]
  observed: string
  mailbox?: string
  portal?: string
  confidence?: string
  category?: string
  assessed?: string
  listingsOnly?: boolean
}

function enumList<T extends object>(text: string, dictionary: T) {
  return Array.from(
    new Set(
      text
        .split(';')
        .map((x) => x.trim())
        .filter((k) => Object.hasOwn(dictionary, k)),
    ),
  ) as (keyof T & string)[]
}
function safeDate(text: string) {
  const day = text.slice(0, 10)
  return /^\d{4}-\d\d-\d\d$/.test(day) &&
    Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().startsWith(day)
    ? day
    : ''
}
export function recruitingEvidence(fields: Record<string, unknown>): RecruitingEvidence {
  const get = (name: string) =>
    String(fields[name] ?? '')
      .trim()
      .slice(0, 4500)
  const posting = enumList(get('gtm_job_posting_channels'), postedOn)
  const methods = enumList(get('gtm_job_application_channels'), appliedVia)
  const direct = get('public_application_method')
  const other: Method | undefined =
    direct === 'email_cv'
      ? 'recruitment_email'
      : direct === 'ats_application_form'
        ? 'ats_portal'
        : direct === 'branded_portal_form'
          ? 'branded_portal_form'
          : direct === 'external_form'
            ? 'external_form'
            : undefined
  if (other && !methods.includes(other)) methods.push(other)
  const portal = get('career_portal_type')
  const confidence = get('ats_confidence')
  const category = get('ats_category')
  const raw = get('gtm_hiring_channel_evidence')
  const observed = safeDate(raw)
  const links: EvidenceSource[] = []
  let mailbox: string | undefined
  // Zapier/CRM evidence can also include names, notes and private addresses.
  // Return only typed fields and public links, never the original free text.
  for (const fragment of raw.split(/[|\r\n]/).slice(0, 20)) {
    const url = publicAtsLink(fragment.match(/https:\/\/[^\s|<>"→]+/i)?.[0]?.replace(/[.,;)]+$/, '') || '')
    if (!url) continue
    const label = fragment
      .split(/https:/i)[0]
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
    const key =
      [...methods, ...posting].find((k) => label === k.replaceAll('_', '')) ||
      (label === 'emailcv' && methods.includes('recruitment_email') ? 'recruitment_email' : 'careers')
    if (!links.some((x) => x.url === url && x.channel === key) && links.length < 8)
      links.push({ channel: key, url })
    if (key === 'recruitment_email') {
      const email = fragment.match(
        /(?:^|\s|→)((?:hr|jobs?|careers?|recruitment|recruiting|talents?|hiring|cv|resumes?|apply|people|talentacquisition)@([a-z0-9.-]+\.[a-z]{2,24}))(?=\s|$|[.,;])/i,
      )
      const domain = get('domain')
        .toLowerCase()
        .replace(/^www\./, '')
      if (
        email &&
        domain.includes('.') &&
        (email[2].toLowerCase() === domain || email[2].toLowerCase().endsWith('.' + domain))
      )
        mailbox = email[1].toLowerCase()
    }
  }
  return {
    posting,
    methods,
    links,
    observed,
    mailbox,
    listingsOnly: direct === 'job_listings_only' || undefined,
    assessed: safeDate(get('gtm_research_updated_at')) || undefined,
    portal:
      portal === 'branded_custom_portal'
        ? 'Branded portal'
        : portal === 'basic_jobs_page'
          ? 'Jobs page'
          : portal === 'vendor_hosted_portal'
            ? 'Vendor portal'
            : undefined,
    confidence: ['high', 'medium', 'low'].includes(confidence) ? confidence : undefined,
    category: [
      'enterprise_ats',
      'mid_market_ats',
      'custom_career_portal',
      'job_board_signal',
      'no_visible_ats',
    ].includes(category)
      ? category
      : undefined,
  }
}
