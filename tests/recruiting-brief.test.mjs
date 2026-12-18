import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recruitingEvidence as evidence } from '../src/lib/recruiting-evidence.ts'
import { hiringBrief, hiringDraft, firstTouch } from '../src/lib/recruiting-brief.ts'
import { dailyOrder, matchesSignal } from '../src/app/worklist/daily-order.ts'
import { mapQueue } from '../src/app/worklist/queue.ts'
const now = Date.parse('2026-12-16T08:00:00Z')
const task = {
  insights: true,
  companyId: '11',
  contactId: '7',
  id: '1',
  domain: 'employer.org',
  country: 'Saudi Arabia',
  owner: 'marita',
  kind: 'new',
  status: 'NOT_STARTED',
  title: 'Senior Recruiter',
  firstName: 'Ahmed',
  company: 'Employer',
  lastContacted: '',
  subject: 'Call',
  type: 'CALL',
  due: '2026-12-16T06:30:00Z',
  ats: { vendor: 'No Visible ATS', status: 'not_detected', linked: true },
}
const fields = {
  domain: 'employer.org',
  gtm_job_posting_channels: 'linkedin;bayt;other;linkedin',
  gtm_job_application_channels: 'recruitment_email;direct_cv_form',
  gtm_hiring_channel_evidence:
    '2026-12-02 | Public recruiting evidence | Recruitment Email — https://employer.org/careers?secret=abc → hr@employer.org | linkedin — https://www.linkedin.com/company/employer/jobs/ | secret text',
}
const t = { ...task, recruiting: evidence(fields) }
const job = {
  title: 'Engineer',
  url: 'https://employer.org/careers/engineer',
  postedAt: '2026-12-12',
  location: 'Riyadh',
}
const active = {
  ...t,
  id: '2',
  hiring: { status: 'verified', checkedAt: '2026-12-16T04:00:00Z', jobs: [job], activeJobs: 1, newJobs7d: 1 },
}
test('mapped multi-selects separate job ads, CV routing and technology', () => {
  const b = hiringBrief(t, now)
  assert.deepEqual(b.posting, ['linkedin', 'bayt'])
  assert.deepEqual(b.methods, ['recruitment_email', 'direct_cv_form'])
  assert.equal(b.atsLabel, 'No public ATS found')
  assert.equal(b.priority, 3)
  assert.deepEqual(b.hooks, ['email', 'post', 'multiple'])
  assert.equal(t.recruiting.mailbox, 'hr@employer.org')
  assert(!JSON.stringify(t.recruiting).includes('secret'))
  for (const address of ['person@employer.org', 'hr@someone-else.org'])
    assert.equal(
      evidence({
        ...fields,
        gtm_hiring_channel_evidence: fields.gtm_hiring_channel_evidence.replace('hr@employer.org', address),
      }).mailbox,
      undefined,
    )
  assert.equal(matchesSignal('LinkedIn Apply', { raw: t }, b), false)
  assert.equal(matchesSignal('LinkedIn posting', { raw: t }, b), true)
  assert.equal(evidence({ public_application_method: 'email_cv' }).methods[0], 'recruitment_email')
})
test('stale, missing and unrelated URLs cannot create factual openers', () => {
  for (const raw of [
    '2026-09-01 | recruitment email — https://employer.org/jobs',
    '2026-12-17 | recruitment email — https://employer.org/jobs',
    '2026-12-16 | linkedin — https://www.linkedin.com/company/employer',
    '2026-12-16 | recruitment email — javascript:alert(1)',
  ]) {
    const b = hiringBrief(
      { ...t, recruiting: evidence({ ...fields, gtm_hiring_channel_evidence: raw }) },
      now,
    )
    assert(!b.noted)
    assert(!b.hooks.includes('post'))
    assert(!b.hooks.includes('email'))
    assert.doesNotMatch(hiringDraft(t, b, 'ar', 'call').body, /لاحظت|شفت/)
  }
  const stale = hiringBrief(active, now + 86400000)
  assert.equal(stale.job, undefined)
  assert(!stale.hooks.includes('job'))
})
test('verified job opens a role-relevant question, suppressed or ambiguous tasks get no brief', () => {
  const b = hiringBrief(active, now)
  assert.equal(b.job.title, 'Engineer')
  assert.equal(matchesSignal('Posted in 7 days', { raw: active }, b), true)
  assert.equal(firstTouch(active), true)
  for (const extra of [
    { kind: 'followup' },
    { form: {} },
    { lastContacted: undefined },
    { onlineSource: true },
    { trials: { replied: true } },
  ])
    assert.equal(firstTouch({ ...active, ...extra }), false)
  for (const extra of [
    { companyId: '' },
    { doNotContact: true },
    { ats: { linked: false } },
    { ownershipConflict: true },
    { insights: false },
  ])
    assert.equal(hiringBrief({ ...active, ...extra }, now), null)
  for (const channel of ['email', 'call', 'whatsapp', 'linkedin']) {
    const draft = hiringDraft(active, b, 'ar', channel).body
    assert.match(draft, /Engineer/)
    assert.doesNotMatch(draft, /hr@|no visible|secret/i)
    assert.match(hiringDraft({ ...active, owner: 'daniel' }, b, 'en', channel).body, /skills/)
  }
  assert.match(hiringDraft(t, b, 'ar', 'email', 'email').body, /الإيميل/)
  assert.match(hiringDraft(t, b, 'ar', 'email', 'post').body, /LinkedIn/)
  assert.doesNotMatch(hiringDraft(t, b, 'ar', 'email', 'post').body, /التقديم عندكم متاح/)
})
test('system claims require a named vendor with dated, high-confidence CRM evidence', () => {
  const record = {
    ...task,
    ats: { linked: true, vendor: 'Workday', status: 'detected', evidenceUrl: job.url },
    recruiting: evidence({ gtm_research_updated_at: '2026-12-02', ats_confidence: 'high' }),
  }
  assert(hiringBrief(record, now).trusted)
  for (const vendor of ['Custom', 'LinkedIn', 'No Visible ATS', 'unknown', '', undefined, null, 42])
    assert(!hiringBrief({ ...record, ats: { ...record.ats, vendor } }, now).trusted)
  assert(!hiringBrief({ ...record, ats: { ...record.ats, status: 'unclear' } }, now).trusted)
  assert(!hiringBrief({ ...record, recruiting: evidence({ ats_confidence: 'low' }) }, now).trusted)
})
test('a recently researched LinkedIn post documents a past route, not the current application policy', () => {
  for (const path of [
    'posts/employer-hiring-activity-123',
    'feed/update/urn:li:activity:123',
    'jobs/view/123',
  ]) {
    const url = 'https://www.linkedin.com/' + path
    const record = {
      ...task,
      country: 'Egypt',
      recruiting: evidence({
        gtm_job_posting_channels: 'linkedin',
        gtm_job_application_channels: 'recruitment_email;linkedin_apply',
        gtm_hiring_channel_evidence: `2026-12-02 | Recruitment Email — ${url} | linkedin — ${url} | linkedin apply — ${url}`,
      }),
    }
    const b = hiringBrief(record, now)
    assert.equal(b.hooks[0], 'emailPost')
    assert(!b.hooks.includes('email') && !b.hooks.includes('apply'))
    assert.equal(b.job, undefined)
    assert.equal(matchesSignal('HR email', { raw: record }, b), true)
    assert.match(hiringDraft(record, b, 'ar', 'call').opening, /LinkedIn.*بالإيميل.*لسه/)
    assert.match(hiringDraft(record, b, 'en', 'email').opening, /LinkedIn.*email.*still/)
    const unknown = { ...record, title: 'Operations' }
    assert.match(
      hiringDraft(unknown, hiringBrief(unknown, now), 'ar', 'call').opening,
      /LinkedIn.*بالإيميل.*مين أنسب/,
    )
    const current = hiringBrief(
      { ...record, hiring: { ...active.hiring, applyVia: 'email', applyUrl: job.url } },
      now,
    )
    assert(current.hooks.includes('email') && !current.hooks.includes('emailPost'))
    const outdated = hiringBrief(record, now + 31 * 86400000)
    assert(!outdated.hooks.includes('emailPost'))
    assert(outdated.hooks.includes('checkEmail'))
  }
})
test('daily order protects timed followups and inbound leads ahead of verified hiring, does not rewrite CRM dates', () => {
  const rows = [
    t,
    active,
    { ...task, id: '3', kind: 'followup' },
    { ...task, id: '4', recentInbound: true },
    { ...active, id: '5', due: '2026-12-16T12:00:00Z', priority: 'HIGH' },
  ]
  const before = JSON.stringify(rows),
    tasks = mapQueue(rows).tasks
  const results = tasks.sort(dailyOrder(new Map(rows.map((r) => [r.id, hiringBrief(r, now)])), now))
  assert.deepEqual(
    results.map((t) => t.id),
    ['3', '4', '2', '1', '5'],
  )
  assert.equal(before, JSON.stringify(rows))
})
