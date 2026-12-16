import { scanTaskHiring, hiringState, type HiringSubject, type TaskHiring } from './task-hiring-source.ts'
import { publicAtsLink } from './workspace-ats-fields.ts'
import { readPublicCareerResource } from './workspace-ats-home.ts'
import { graduationSignal } from './career-intel.ts'
import { newsDomain } from './workspace-news.ts'

type Subject = HiringSubject & { vendor?: string }
type Read = (url: URL, type: 'text/html' | 'application/json') => Promise<string>
type Job = TaskHiring['jobs'][number]
const day = 86400000
const cleaned = (s: unknown, limit = 125) => {
  if (typeof s !== 'string') return ''
  const value = s.replace(/&amp;/gi, '&').replace(/\s+/g, ' ').trim()
  return value.length <= limit &&
    !/[<>{}@\u0000-\u001f\u202a-\u202e\u2066-\u2069]|https?:|www\.|\d(?:[ .()-]*\d){6}|ignore.*instruction|تجاهل التعليمات|position closed|job expired|no jobs/i.test(
      value,
    )
    ? value
    : ''
}
function publication(raw: unknown, now: number, end: unknown) {
  if (typeof raw !== 'string' || !raw.trim() || !/20\d\d/.test(raw)) return ''
  const date = Date.parse(raw)
  const expires =
    typeof end === 'string' && end ? Date.parse(end) + (/^\d{4}-\d\d-\d\d$/.test(end) ? day - 1 : 0) : NaN
  if (!Number.isFinite(date) || date > now || (end && !(expires >= now)) || (!end && now - date > 30 * day))
    return ''
  if (/^\d{4}-\d\d-\d\d$/.test(raw) && !new Date(date).toISOString().startsWith(raw)) return ''
  return new Date(date).toISOString()
}
const tag = (html: string, key: string) =>
  html.match(
    new RegExp(
      '<meta\\b[^>]{0,400}itemprop=["\\x27]' + key + '["\\x27][^>]{0,200}content=["\\x27]([^"\\x27]{1,175})',
      'i',
    ),
  )?.[1] || ''
const strip = (s: string) =>
  s.replace(/<!--[\s\S]*?-->|<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
function boardResult(
  sourceUrl: string,
  checkedAt: string,
  jobs: Job[],
  vendor: NonNullable<TaskHiring['portalVendor']>,
): TaskHiring {
  const active = [...new Map(jobs.map((j) => [j.url, j])).values()].sort((a, b) =>
    b.postedAt.localeCompare(a.postedAt),
  )
  if (!active.length) return { ...hiringState('unconfirmed', checkedAt, sourceUrl), issue: 'unverified' }
  return {
    ...hiringState('verified', checkedAt, sourceUrl),
    portalVendor: vendor,
    activeJobs: active.length,
    newJobs7d: active.filter((j) => Date.parse(j.postedAt) >= Date.parse(checkedAt) - 7 * day).length,
    jobs: active.slice(0, 3),
    graduate: graduationSignal(active),
    journey: {
      steps: [
        { kind: 'board', url: sourceUrl },
        { kind: 'job', url: active[0].url },
      ],
      stop: 'external',
    },
  }
}
function brandMatch(label: string, s: Subject) {
  const tokens = (v: string) =>
    v
      .toLowerCase()
      .split(/[^\p{L}0-9]+/u)
      .filter(
        (a) =>
          a.length > 2 &&
          !/^(company|careers?|site|corporation|group|holding|jobs?|recruitment|talent|international|dubai|emirates|saudi|the|and|llc|ltd|arabia|uae|gulf|services|global|hospital|university|bank|national|industries|management|com|org|net)$/.test(
            a,
          ),
      )
  const words = tokens(label)
  const domain = s.domain.split('.')[0].replace(/-/g, '').toLowerCase()
  const matches = tokens(s.company).filter((t) => words.includes(t))
  return (
    words.some((t) => t === domain || (t.length >= 5 && domain.startsWith(t))) ||
    new Set(matches).size >= 2 ||
    matches.some((t) => t.length >= 5 && tokens(s.company)[0] === t)
  )
}
function oraclePortal(raw: string) {
  const link = publicAtsLink(raw)
  if (!link) return
  const u = new URL(link)
  if (!/^[a-z0-9-]+\.fa\.[a-z0-9-]+\.oraclecloud\.com$/i.test(u.hostname)) return
  const m = u.pathname.match(
    /^(\/hcmUI\/CandidateExperience\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?sites\/([a-z0-9_-]{1,52}))(?:\/(?:jobs|job\/[a-z0-9_-]{1,50}))?\/?$/i,
  )
  if (m) return { origin: u.origin, base: u.origin + m[1], key: m[2] }
}
async function oracle(s: Subject, raw: string, linked: boolean, checkedAt: string, read: Read) {
  const portal = oraclePortal(raw)
  if (!portal) return
  const { origin, base, key } = portal
  const home = await read(new URL(base), 'text/html')
  const label = home.match(/<title[^>]*>([^<]{1,120})/i)?.[1] || ''
  if (!linked && !brandMatch(label, s)) return
  const endpoint = new URL(
    origin +
      '/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=findReqs;siteNumber=' +
      key +
      ',limit=25,offset=0,sortBy=POSTING_DATES_DESC',
  )
  const json = JSON.parse(await read(endpoint, 'application/json'))
  const site = json?.items?.[0]
  if (site?.SiteNumber !== key || !Array.isArray(site.requisitionList) || json.items.length !== 1) return
  if (site.TotalJobsCount === 0 && !site.requisitionList.length) return hiringState('empty', checkedAt, base)
  const jobs: Job[] = []
  for (const r of site.requisitionList.slice(0, 25)) {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(String(r?.Id || ''))) continue
    const postedAt = publication(r.PostedDate, Date.parse(checkedAt), r.PostingEndDate)
    const title = cleaned(r.Title)
    if (
      !title ||
      !postedAt ||
      r.IsExpired === true ||
      r.ApplyOnlineFlag === false ||
      (r.ExternalPostedEndDate && !(Date.parse(r.ExternalPostedEndDate) >= Date.parse(checkedAt)))
    )
      continue
    const excerpt = cleaned(
      strip(String(r.ShortDescriptionStr || '').slice(0, 1300))
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .slice(0, 278),
      280,
    )
    jobs.push({
      postedAt,
      title,
      location: cleaned(r.PrimaryLocation, 90),
      url: base + '/job/' + r.Id,
      ...(excerpt ? { excerpt } : {}),
    })
  }
  return boardResult(base, checkedAt, jobs, 'Oracle Recruiting Cloud')
}
const isCareerHost = (url: URL, domain: string) =>
  ['careers.', 'career.', 'jobs.', 'job.', 'recruitment.'].some((p) => url.hostname === p + domain)
async function sap(s: Subject, raw: string, checkedAt: string, read: Read) {
  const link = publicAtsLink(raw)
  if (!link) return
  const site = new URL(link)
  if (!isCareerHost(site, s.domain)) return
  const index = new URL('/search/', site)
  const list = strip(await read(index, 'text/html'))
  if (!/successfactors\.(?:com|eu)|jobs2web\.com|data-careersite-/i.test(list)) return
  const candidates = new Map<string, { title: string; id: string }>()
  for (const m of list.matchAll(/<a\b([^>]{0,800})>([^<>]{2,180})<\/a\s*>/gi)) {
    if (!/jobTitle-link/i.test(m[1])) continue
    const href = m[1].match(/href=["']([^"']+)["']/i)?.[1]
    if (
      !href ||
      !/^\/(?:[\w-]+\/){0,2}job\/[\w+.%~-]+\/\d{4,20}\/?$/i.test(href) ||
      /%(?:2f|5c|2e)|\.\./i.test(href)
    )
      continue
    const title = cleaned(m[2]),
      id = href.match(/(\d+)\/?$/)?.[1]
    if (title && id) candidates.set(new URL(href, site).href, { title, id })
    if (candidates.size >= 4) break
  }
  const jobs: Job[] = []
  for (const [url, { title, id }] of candidates) {
    const detail = strip(await read(new URL(url), 'text/html').catch(() => ''))
    if (
      !detail ||
      !detail.includes('/talentcommunity/apply/' + id + '/') ||
      /position (?:is |has been )?(?:filled|closed)|no longer accepting|job is no longer available|job has expired|job is closed/i.test(
        detail,
      )
    )
      continue
    const postedAt = publication(
      tag(detail, 'datePosted'),
      Date.parse(checkedAt),
      tag(detail, 'validThrough'),
    )
    if (!postedAt) continue
    const location = cleaned(detail.match(/class=["']jobGeoLocation["'][^>]*>([^<]{1,90})/i)?.[1], 90)
    jobs.push({ title, url, postedAt, location })
  }
  return boardResult(index.href, checkedAt, jobs, 'SAP SuccessFactors')
}
export async function scanDailySource(
  s: Subject,
  checkedAt: string,
  reader: Read = (url, type) => readPublicCareerResource(url, type, 1800000, true),
): Promise<TaskHiring> {
  if (!s.domain || newsDomain(s.domain) !== s.domain)
    return { ...hiringState('unavailable', checkedAt), issue: 'ownership' }
  const saved = new Map<string, Promise<string>>()
  const read: Read = (url, type) => {
    const key = type + url.href
    if (!saved.has(key)) saved.set(key, reader(url, type))
    return saved.get(key)!
  }
  const stored = [s.career, s.evidence, ...(s.urls || [])].map(publicAtsLink).filter(Boolean)
  const fallback = () => ({ ...hiringState('unavailable', checkedAt), issue: 'unreachable' as const })
  const found = await scanTaskHiring(s, checkedAt, read, async (domain, host) => {
    if (domain !== s.domain || (host !== domain && host !== 'www.' + domain)) throw Error()
    return read(new URL('https://' + host + '/'), 'text/html')
  }).catch(fallback)
  const { discoveredPortals = [], ...base } = found as TaskHiring
  if (base.status === 'verified' || base.status === 'empty') return base
  const linked = discoveredPortals.map(publicAtsLink).filter(Boolean)
  const all = [...new Set([...linked, ...stored, base.sourceUrl].filter(Boolean))]
  const oracleLinks = all.filter((u) => oraclePortal(u))
  const sapLink = all.find(
    (u) =>
      isCareerHost(new URL(u), s.domain) &&
      (/successfactors/i.test(s.vendor || '') || [...saved.keys()].some((k) => k === 'text/html' + u)),
  )
  let failed = false
  for (const u of [...oracleLinks.slice(0, 1), ...(sapLink ? [sapLink] : [])]) {
    try {
      if (u === sapLink && !/successfactors/i.test(s.vendor || '')) {
        const body = await read(new URL(u), 'text/html')
        if (!/successfactors\.(?:com|eu)|jobs2web\.com/i.test(body)) continue
      }
      const h =
        u === sapLink
          ? await sap(s, u, checkedAt, read)
          : await oracle(s, u, linked.includes(u), checkedAt, read)
      if (h?.status === 'verified' || h?.status === 'empty') return h
    } catch {
      failed = true
    }
  }
  return failed && base.status === 'unavailable' ? { ...base, issue: 'board' } : base
}
