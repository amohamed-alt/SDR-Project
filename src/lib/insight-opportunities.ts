import type { HubSpotRecord } from './types.ts'
import { normalizeCountry } from './country-normalization.ts'
export type Brand = 'Talentera' | 'Evalufy'
export type Profile = {
  id: string
  company: string
  domain: string
  industry: string
  market: string
  size: string
  route: string
  url: string
}
export type Customer = Profile & {
  product: Brand
  owner: string
  evidence: string
  hypothesis: string
  renewal: string
}
export type Portfolio = {
  unverified?: number
  customers: Customer[]
  prospects: Profile[]
  read: number
  partial: boolean
  excluded: number
  asOf: string
}
const read = (r: HubSpotRecord, key: string) => String(r.properties[key] || '').trim()
const standardized = (v: string) =>
  v
    .trim()
    .toLowerCase()
    .replace(/[_\s-]+/g, ' ')
export function corporateDomain(value: string) {
  const v = value
    .toLowerCase()
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/$/, '')
  return /^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/.test(v) &&
    !/(^|\.)(gmail|hotmail|linkedin|outlook|yahoo)\.com$/.test(v)
    ? v
    : ''
}
function firm(r: HubSpotRecord, url: string): Profile {
  const get = (key: string) => read(r, key)
  const n = Number(get('numberofemployees') || get('gtm_employee_count'))
  const size =
    !Number.isFinite(n) || n <= 0
      ? ''
      : n < 50
        ? '1–49'
        : n < 250
          ? '50–249'
          : n < 1000
            ? '250–999'
            : '1,000+'
  const route = get('gtm_job_application_channels')
    .split(';')
    .map((s) => s.trim())
    .filter((x) =>
      ['recruitment_email', 'linkedin_apply', 'ats_portal', 'direct_cv_form', 'branded_portal_form'].includes(
        x,
      ),
    )
    .sort()
    .join(' · ')
  return {
    id: r.id,
    company: get('name'),
    domain: corporateDomain(get('domain')),
    industry: standardized(get('industry') || get('gtm_industry')),
    market: normalizeCountry(get('country') || get('gtm_country')),
    size,
    route,
    url,
  }
}
// These are candidates for a read, never prospects. Only qualifyPortfolio can
// promote them after HubSpot confirms that there is no deal history.
export function orderDealChecks(candidates: HubSpotRecord[], clients: Customer[]) {
  const groups = new Map<string, HubSpotRecord[]>()
  const remaining: HubSpotRecord[] = []
  for (const row of candidates) {
    const p = firm(row, '')
    const seed = clients.find(
      (s) =>
        s.market &&
        s.market === p.market &&
        s.industry &&
        s.industry === p.industry &&
        p.domain &&
        s.domain !== p.domain,
    )
    if (!seed) {
      remaining.push(row)
      continue
    }
    const group = groups.get(seed.id) || []
    if (p.size && p.size === seed.size) group.unshift(row)
    else group.push(row)
    groups.set(seed.id, group)
  }
  const queue: HubSpotRecord[] = []
  for (let i = 0; queue.length + remaining.length < candidates.length; i++) {
    for (const group of groups.values()) if (group[i]) queue.push(group[i])
  }
  return [...queue, ...remaining]
}
export function renewalChecks(customers: Customer[], at: string) {
  const start = Date.parse(at.slice(0, 10))
  return customers
    .filter((c) => {
      const left = Date.parse(c.renewal) - start
      return left >= 0 && left <= 90 * 86400000 && !c.hypothesis
    })
    .sort((a, b) => a.renewal.localeCompare(b.renewal))
}
export function qualifyPortfolio(
  rows: HubSpotRecord[],
  owners: Map<string, string>,
  url: (id: string) => string,
  now: number,
  partial = false,
): Portfolio {
  const customers: Customer[] = [],
    prospects: Profile[] = []
  const unique = new Map<string, HubSpotRecord>()
  for (const r of rows) unique.set(r.id, r)
  const counts = new Map<string, number>()
  for (const r of unique.values()) {
    const d = corporateDomain(read(r, 'domain'))
    counts.set(d, (counts.get(d) || 0) + 1)
  }
  for (const r of unique.values()) {
    const get = (k: string) => read(r, k)
    const profile = firm(r, url(r.id))
    if (
      !profile.company ||
      !profile.domain ||
      counts.get(profile.domain) !== 1 ||
      get('hs_num_open_deals') !== '0' ||
      get('company_type') === 'Job Seeker' ||
      ['OPEN_DEAL', 'UNQUALIFIED'].includes(get('hs_lead_status')) ||
      get('gtm_icp_tier') === 'disqualified'
    )
      continue
    const status = get('account_status'),
      plan = get('talentera_plan'),
      pkg = get('current_package_v2')
    const line = get('talentera_business_line')
    const ats = !!plan && ['Core', 'Professional', 'Enterprise', 'Other'].includes(plan)
    const assessment = /^(AI Interview |Assessment )/.test(pkg)
    if (status === 'Active') {
      const renewal = get('contract_renewal_date'),
        start = get('contract_start_date')
      if (
        !!pkg === !!plan ||
        ats === assessment ||
        get('hs_current_customer') === 'no' ||
        (line && line !== (ats ? 'ATS' : 'Evalufy')) ||
        (renewal && !(Date.parse(renewal.slice(0, 10)) + 86400000 > now)) ||
        (start && !(Date.parse(start.slice(0, 10)) <= now))
      )
        continue
      const owner = owners.get(get('hubspot_owner_id')) || owners.get(get('csm'))
      if (!owner) continue
      const match = get('gtm_recommended_product').split(';')
      const signal = ats
        ? match.includes('evalufy') || match.includes('talentera_evalufy')
          ? 'CRM product fit · confirm assessment needs'
          : ''
        : profile.route.includes('recruitment_email')
          ? 'CVs by email · confirm current routing'
          : match.includes('talentera') || match.includes('talentera_evalufy')
            ? 'CRM product fit · confirm ATS needs'
            : ''
      customers.push({
        ...profile,
        product: ats ? 'Talentera' : 'Evalufy',
        owner,
        renewal: renewal.slice(0, 10),
        evidence: plan || pkg,
        hypothesis: signal,
      })
    } else if (
      (!status || status === 'Never Purchased') &&
      !plan &&
      !pkg &&
      !line &&
      get('hs_current_customer') !== 'yes' &&
      !get('hubspot_owner_id') &&
      !get('sdr_owner') &&
      !get('csm') &&
      get('account_type') !== 'Retention' &&
      get('lifecyclestage') !== 'customer' &&
      get('num_associated_deals') === '0' &&
      !get('notes_last_contacted') &&
      !get('notes_next_activity_date') &&
      (!get('hs_lead_status') || get('hs_lead_status') === 'NEW') &&
      profile.industry &&
      profile.market
    )
      prospects.push(profile)
  }
  return {
    customers,
    prospects,
    partial,
    read: unique.size,
    excluded: unique.size - customers.length - prospects.length,
    asOf: new Date(now).toISOString(),
  }
}
export function similarAccounts(seeds: Customer[], prospects: Profile[]) {
  if (!seeds.length) return []
  return prospects
    .flatMap((p) => {
      if (!p.domain || seeds.some((s) => s.domain === p.domain || s.id === p.id)) return []
      const matching = seeds.filter(
        (s) => s.industry && s.market && s.market === p.market && s.industry === p.industry,
      )
      if (!matching.length) return []
      const size = p.size && matching.some((s) => p.size === s.size),
        route = p.route && matching.some((s) => p.route === s.route)
      return [
        {
          ...p,
          matches: matching.length,
          signals: ['Market', 'Industry', ...(size ? ['Size'] : []), ...(route ? ['Application route'] : [])],
        },
      ]
    })
    .sort(
      (a, b) =>
        b.signals.length - a.signals.length || b.matches - a.matches || a.company.localeCompare(b.company),
    )
}
export type Speaker = { name: string; role: string; company: string; title: string; domain: string }
export function agendaSource(value: string) {
  try {
    const url = new URL(value)
    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      corporateDomain(url.hostname) &&
      !url.search &&
      !url.hash &&
      url.href.length <= 480 &&
      !/(?:logout|signout|remove|delete|unsubscribe|download|\/api\/|cancel|edit|reset|auth|confirm|login|register|%2[ef]|%5c)/i.test(
        url.pathname,
      )
    )
      return url.href
  } catch {}
  return ''
}
export function agendaRows(text: string) {
  const list: Speaker[] = [],
    seen = new Set<string>()
  let rejected = 0
  for (const line of text
    .slice(0, 50000)
    .split(/\r?\n/)
    .filter((x) => x.trim())) {
    const cols = line.split(/\t|\s*\|\s*/).map((x) => x.trim())
    const [name, role, company, title, host = ''] = cols
    if (/^(speaker|name|المتحدث|الاسم)$/i.test(name) && /^(role|title|المسمى)$/i.test(role)) continue
    const domain = corporateDomain(host)
    if (
      cols.length < 4 ||
      cols.length > 5 ||
      cols.some((v) => !v || v.length > 180 || /[<>@\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(v)) ||
      (host && !domain) ||
      /https?:/i.test([name, role, company, title].join(' '))
    ) {
      rejected++
      continue
    }
    const key = standardized(name + ' ' + company + ' ' + title)
    if (!seen.has(key)) {
      seen.add(key)
      list.push({ name, role, company, title, domain })
    }
    if (list.length >= 100) break
  }
  return { list, rejected }
}
export function eventFit(s: Speaker) {
  const hiring =
    /recruit|hiring|human resources|workforce|talent|interview|\bhr\b|people operations|استقطاب|توظيف|الموارد البشرية|مواهب|مقابلات/i
  const assessments = /assess|graduate|skill|اختبار|تقييم|خريج|مهارات/i
  const match = hiring.test(s.title) || assessments.test(s.title)
  const suitable = hiring.test(s.role) || assessments.test(s.role)
  return { brand: assessments.test(s.title) ? 'Evalufy' : 'Talentera', match, suitable }
}
