import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scanDailySource } from '../src/lib/daily-source.ts'
import { hiringFillPlan, applyDailyHiring } from '../src/lib/daily-hiring-update.ts'
import { careerRedirect } from '../src/lib/workspace-ats-home.ts'
import { recruitingEvidence } from '../src/lib/recruiting-evidence.ts'
const origin = 'https://sample.fa.ocs.oraclecloud.com'
const base = origin + '/hcmUI/CandidateExperience/en/sites/CX_123'
const now = Date.parse('2026-12-17T02:00Z'),
  stamp = new Date(now).toISOString()
const subject = { domain: 'examplesa.org', company: 'ExampleSA', career: base, evidence: '' }
const task = {
  ...subject,
  owner: 'marita',
  companyId: '112',
  contactId: '27',
  insights: true,
  status: 'NOT_STARTED',
  ats: { linked: true, vendor: '' },
}
const job = { Id: '1111', Title: 'Graduate Trainee', PostedDate: '2026-12-16', PrimaryLocation: 'Dubai' }
const fake = async (label = 'ExampleSA Careers', site = 'CX_123', jobs = [job]) =>
  scanDailySource(subject, stamp, async (url, type) => {
    if (url.href === base) return '<title>' + label + '</title>'
    if (type === 'application/json' && url.origin === origin && url.search.includes('siteNumber=CX_123,'))
      return JSON.stringify({
        items: [{ SiteNumber: site, TotalJobsCount: jobs.length, requisitionList: jobs }],
      })
    throw Error('unavailable')
  })
test('Oracle list requires identity, exact tenant and an unexpired dated posting', async () => {
  const h = await fake(undefined, undefined, [
    job,
    job,
    { ...job, Id: 2, PostingEndDate: '2026-12-15' },
    { ...job, Id: 3, PostedDate: '2026-12-19' },
    { ...job, Id: 4, PostedDate: '2025-01-01' },
    { ...job, Id: 5, PostedDate: 'bad' },
  ])
  assert.equal(h.status, 'verified')
  assert.equal(h.activeJobs, 1)
  assert.equal(h.graduate.kind, 'graduate')
  assert.equal(h.jobs[0].url, base + '/job/1111')
  assert.equal((await fake(undefined, undefined, [])).status, 'empty')
  assert.notEqual((await fake('Different company')).status, 'verified')
  assert.notEqual((await fake(undefined, 'Other')).status, 'verified')
})
test('SAP list requires employer host, public apply action with matching job ID and a live detail', async () => {
  const home = 'https://careers.examplesa.org/'
  const html =
    '<link href="https://rmkcdn.successfactors.com/"><a href="/Acme/job/Title/122234/" class="jobTitle-link">Accountant</a>'
  const read = async (url) =>
    url.pathname === '/search/'
      ? html
      : url.pathname.includes('/job/')
        ? '<meta itemprop="datePosted" content="Wed Dec 09 02:00:00 UTC 2026"><meta itemprop="validThrough" content="Thu Dec 31 20:00:00 UTC 2026"><a href="/talentcommunity/apply/122234/">Apply now</a>'
        : '<p>Jobs</p>'
  const s = { ...subject, career: home, vendor: 'SAP SuccessFactors' }
  const h = await scanDailySource(s, stamp, read)
  assert.equal(h.status, 'verified')
  assert.equal(h.jobs[0].title, 'Accountant')
  assert.notEqual(
    (await scanDailySource(s, stamp, async (u) => (await read(u)).replace('apply/122234', 'apply/222233')))
      .status,
    'verified',
  )
  assert.notEqual(
    (await scanDailySource({ ...s, career: 'https://careers.other.org/' }, stamp, read)).status,
    'verified',
  )
})
test('redirects are bounded by public page identity, never third-party, session or form paths', () => {
  const page = new URL('https://examplesa.org/careers')
  assert.equal(careerRedirect(page, 'https://www.examplesa.org/en/careers/').pathname, '/en/careers/')
  for (const target of [
    'http://examplesa.org/careers',
    '//evil.org/careers/',
    '/login',
    '/api/send',
    '/careers?token=hidden',
    '/apply',
    'https://127.0.0.1/',
  ])
    assert.equal(careerRedirect(page, target), undefined)
})
test('only missing fields, no invented ATS, no personal addresses or general research dates', async () => {
  const h = await fake()
  const current = {
    domain: subject.domain,
    gtm_hiring_channel_evidence: 'old notes',
    detected_ats: 'Different',
  }
  const p = hiringFillPlan(task, h, current, now)
  assert.equal(p.gtm_hiring_channel_evidence, undefined)
  assert.equal(p.ats_status, undefined)
  assert.equal(p.gtm_research_updated_at, undefined)
  assert.equal(p.gtm_job_application_channels, 'ats_portal')
  const clean = hiringFillPlan(task, h, { domain: subject.domain }, now)
  assert.equal(clean.detected_ats, 'Oracle Recruiting Cloud')
  assert.equal(clean.gtm_job_posting_channels, 'company_careers')
  assert.deepEqual(hiringFillPlan(task, h, { domain: subject.domain, ...clean }, now), {})
  for (const attrs of [
    { domain: 'other.org' },
    { do_not_contact: 'true' },
    { sdr_owner: '375' },
    { hs_lead_status: 'UNQUALIFIED' },
  ])
    assert.deepEqual(hiringFillPlan(task, h, { domain: subject.domain, ...attrs }, now), {})
  assert.deepEqual(hiringFillPlan(task, h, current, now + 86500000), {})
  const route = {
    checkedAt: stamp,
    sourceUrl: 'https://examplesa.org/careers',
    applyUrl: 'https://examplesa.org/careers',
    applyVia: 'email',
    status: 'unconfirmed',
    jobs: [],
  }
  const email = hiringFillPlan(task, route, { domain: subject.domain }, now)
  assert.equal(email.public_application_method, 'email_cv')
  assert.equal(email.ats_status, undefined)
  assert.equal(email.gtm_job_posting_channels, undefined)
  assert.equal(recruitingEvidence(email).links[0].channel, 'recruitment_email')
})
test('confirmed CRM fill reads back after ambiguous timeout, skips on repeat, holds and changed owners', async () => {
  const h = { ...(await fake()), checkedAt: new Date().toISOString() }
  const p = { domain: subject.domain }
  const writes = []
  const api = {
    read: async () => [{ id: task.companyId, properties: p }],
    write: async (id, changes) => {
      writes.push(id)
      Object.assign(p, changes)
      throw Error('lost response')
    },
    review: async () => undefined,
  }
  assert.equal(await applyDailyHiring(task, h, { ...api, review: async () => ({ status: 'held' }) }), 0)
  assert.ok((await applyDailyHiring(task, h, api)) > 0)
  assert.equal(await applyDailyHiring(task, h, api), 0)
  assert.deepEqual(writes, [task.companyId])
})
