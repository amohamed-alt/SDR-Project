import { test } from 'node:test'
import assert from 'node:assert/strict'
import { schedulePlan, callBins, suggestWindow } from '../src/lib/insight-plan.ts'
import {
  agendaSource,
  agendaRows,
  eventFit,
  qualifyPortfolio,
  similarAccounts,
  orderDealChecks,
  renewalChecks,
} from '../src/lib/insight-opportunities.ts'
import { hiringBrief, hiringDraft } from '../src/lib/recruiting-brief.ts'
import { recruitingQuality, qualityTrend } from '../src/lib/recruiting-quality.ts'

const today = '2026-10-10',
  now = Date.parse(today + 'T10:00:00Z')
const base = {
  status: 'NOT_STARTED',
  contactId: '1',
  companyId: '7',
  phone: '100',
  insights: true,
  title: 'HR Director',
  owner: 'marita',
  firstName: 'Maya',
  lastName: '',
  country: 'Saudi Arabia',
}
const budget = { minutes: 60, reserved: 15, times: { Call: 10, LinkedIn: 5, WhatsApp: 5, Email: 5 } }
const task = (id, props = {}) => ({ id, day: today, type: 'Call', raw: { ...base, contactId: id, ...props } })
const ids = (a) => a.map((t) => t.id)
test('reserves commitments and counts each routable person once for ordinary tasks', () => {
  const tasks = [
    task('1'),
    task('2'),
    task('3'),
    task('4'),
    task('5', { manualDue: true }),
    task('6', { contactId: '5' }),
    task('2'),
    { ...task('7'), day: '2026-10-11' },
  ]
  const plan = schedulePlan(tasks, budget, today)
  assert.deepEqual(ids(plan.must), ['5'])
  assert.deepEqual(ids(plan.fits), ['1', '2', '3'])
  assert.deepEqual(ids(plan.held), ['6'])
  assert.deepEqual(ids(plan.over), ['4'])
  assert.equal(plan.spare, 5)
  assert.equal(plan.excess, 5)
  assert.equal(schedulePlan(tasks, { ...budget, reserved: 61 }, today), null)
  assert.equal(schedulePlan(tasks, { ...budget, times: { ...budget.times, Email: 0 } }, today), null)
})
test('a verified contact-only email can be planned while unverified or opted-out rows stay held', () => {
  const contact = { companyId: '', contactOnly: true, insights: undefined, email: 'sample@example.org' }
  const plan = schedulePlan([
    { ...task('1', contact), type: 'Email' },
    { ...task('2', { ...contact, contactOnly: undefined }), type: 'Email' },
    { ...task('3', { ...contact, emailOptOut: true }), type: 'Email' },
  ], budget, today)
  assert.deepEqual(ids(plan.fits), ['1'])
  assert.deepEqual(ids(plan.held), ['2','3'])
})
test('cannot increase capacity by skipping a fixed commitment or a blocked channel', () => {
  const plan = schedulePlan(
    [
      task('a', { manualDue: true }),
      task('b', { doNotContact: true }),
      { ...task('c', { emailOptOut: true, email: 'x@example.org' }), type: 'Email' },
      { ...task('d'), type: 'WhatsApp' },
      task('e', { trials: { replied: true } }),
      task('f', { status: 'COMPLETED' }),
    ],
    { ...budget, reserved: 55 },
    today,
  )
  assert.equal(plan.excess, 5)
  assert.deepEqual(ids(plan.held), ['b', 'c', 'd', 'e'])
  assert.deepEqual(ids(plan.must), ['a'])
})
test('second attempt suggestions use local time and two sufficiently large windows in one cohort', () => {
  const calls = []
  for (let i = 0; i < 20; i++) {
    const c = {
      country: base.country,
      title: base.title,
      person: 'p' + i,
      id: 'f' + i,
      at: now - 86400000,
      result: 'missed',
    }
    calls.push(c, {
      ...c,
      id: 's' + i,
      at: i < 10 ? now - 4 * 3600000 : now,
      result: i < 12 ? 'missed' : 'reached',
    })
  }
  const bins = callBins([...calls, ...calls].reverse())
  const person = { ...base, trials: { attempts: 1, lastAttempt: now - 4 * 3600000 } }
  const tip = suggestWindow(person, bins)
  assert.equal(tip.zone, 'Asia/Riyadh')
  assert.equal(tip.base.total, 10)
  assert.equal(tip.better.index, 2)
  assert.equal(tip.better.hits, 8)
  assert.equal(suggestWindow(person, callBins(calls.slice(0, -2))), null)
  for (const overrides of [
    { manualDue: true },
    { country: 'Egypt' },
    { title: 'Recruiter' },
    { doNotContact: true },
    { form: { kind: 'demo' } },
  ])
    assert.equal(suggestWindow({ ...person, ...overrides }, bins), null)
})
test('portfolio requires a single active product, owner, no open deals and a unique corporate domain', () => {
  const firm = (id, attrs = {}) => ({
    id,
    properties: {
      name: 'Org ' + id,
      domain: id + '.org',
      country: base.country,
      industry: 'IT',
      hs_num_open_deals: '0',
      ...attrs,
    },
  })
  const a = {
    account_status: 'Active',
    talentera_plan: 'Professional',
    hubspot_owner_id: '1',
    gtm_recommended_product: 'evalufy',
  }
  const p = { num_associated_deals: '0' }
  const result = qualifyPortfolio(
    [
      firm('a', a),
      firm('b', { ...a, hs_num_open_deals: '1' }),
      firm('c', { ...a, current_package_v2: 'Assessment Pro' }),
      firm('d', p),
      firm('e', { ...p, domain: 'double.org' }),
      firm('f', { ...p, domain: 'www.double.org' }),
      firm('g'),
      firm('h', { ...p, country: 'Egypt' }),
      firm('i', { ...p, sdr_owner: '2' }),
      firm('j', { ...a, contract_renewal_date: '2025-01-01' }),
    ],
    new Map([['1', 'Owner']]),
    (x) => x,
    now,
  )
  assert.deepEqual(ids(result.customers), ['a'])
  assert.match(result.customers[0].hypothesis, /assessment/)
  assert.deepEqual(ids(result.prospects), ['d', 'h'])
  assert.deepEqual(ids(similarAccounts(result.customers, result.prospects)), ['d'])
  assert.deepEqual(similarAccounts([], result.prospects), [])
})
test('bounded checks prioritize diverse matching markets and do not approve unknown deals', () => {
  const make = (id, industry) => ({
    id,
    properties: { name: id, country: 'Egypt', industry, domain: id + '.org', hs_num_open_deals: '0' },
  })
  const records = [make('other', 'banking'), make('local', 'it'), make('one', 'it'), make('two', 'retail')]
  const customers = ['it', 'retail'].map((industry) => ({
    industry,
    market: 'Egypt',
    id: industry,
    domain: industry + '.org',
  }))
  const ranked = orderDealChecks(records, customers)
  assert.deepEqual(ids(ranked), ['local', 'two', 'one', 'other'])
  assert.deepEqual(qualifyPortfolio(ranked, new Map(), () => '', now).prospects, [])
  assert.deepEqual(orderDealChecks(records, []), records)
})
test('renewals are internal prompts only, apart from accounts with expansion signals', () => {
  const records = ['2026-11-02', '2026-10-09', '2026-10-10', '2027-02-01', '', '2026-10-23'].map(
    (renewal, id) => ({ renewal, id, hypothesis: id === 5 ? 'fit' : '' }),
  )
  assert.deepEqual(ids(renewalChecks(records, today)), [2, 0])
})
test('documented channel filters show evidence during job-source outages and respect holds', () => {
  const row = {
    ...base,
    recruiting: {
      posting: ['linkedin'],
      methods: [],
      links: [{ channel: 'linkedin', url: 'https://www.linkedin.com/company/sample/jobs/' }],
      observed: today,
    },
    hiring: { status: 'unavailable' },
  }
  assert.equal(recruitingQuality(row, now).channelHooks, 'LinkedIn posting')
  assert.equal(recruitingQuality(row, now + 31 * 86400000).channelHooks, '')
  assert.equal(recruitingQuality({ ...row, hiringReview: { status: 'open' } }, now), null)
})
test('events deduplicate bilingual agendas and route assessment topics to Evalufy', () => {
  const line = 'منى | مديرة الموارد البشرية | الشركة | تقييم مهارات الخريجين | company.org'
  const { list, rejected } = agendaRows([line, line, 'A|Director|B|<script>'].join('\n'))
  assert.equal(list.length, 1)
  assert.equal(rejected, 1)
  assert.deepEqual(eventFit(list[0]), { match: true, suitable: true, brand: 'Evalufy' })
  assert.equal(agendaSource('https://example.org/agenda'), 'https://example.org/agenda')
  for (const u of [
    'http://example.org',
    'https://example.org/login',
    'https://example.org/api/run',
    'https://example.org/agenda?token=x',
  ])
    assert.equal(agendaSource(u), '')
})
const url = 'https://jobs.example.org/job'
const hiring = {
  checkedAt: new Date(now - 1000).toISOString(),
  status: 'verified',
  activeJobs: 1,
  jobs: [{ url, title: 'Tamheer' }],
  graduate: { kind: 'tamheer', title: 'Tamheer', url },
  changes: [
    {
      kind: 'application',
      before: 'HR email',
      after: 'CV form',
      previousAt: '2026-10-08',
      url,
      previousUrl: url,
    },
  ],
  applyVia: 'form',
  applyUrl: url,
}
test('verified graduate openings and changes produce specific bilingual hooks, suppressed on review', () => {
  const row = { ...base, hiring }
  const b = hiringBrief(row, now)
  assert.deepEqual(b.hooks.slice(0, 2), ['graduate', 'routeChange'])
  assert.match(hiringDraft(row, b, 'ar', 'call').opening, /تمهير/)
  assert.match(hiringDraft(row, b, 'en', 'call', 'routeChange').opening, /previously listed email/)
  const held = { ...row, hiringReview: { status: 'open' } }
  assert.equal(hiringBrief(held, now), null)
  assert.doesNotMatch(hiringDraft(held, b, 'ar', 'call').opening, /تمهير/)
  assert.ok(
    !hiringBrief({ ...base, hiring: { ...hiring, status: 'unavailable' } }, now).hooks.includes('graduate'),
  )
  assert.ok(!hiringBrief(row, now + 86400000).hooks.includes('routeChange'))
})
test('coverage separates missing, expired and conflicting evidence without interpreting email as no ATS', () => {
  const e = {
    posting: ['linkedin'],
    methods: ['recruitment_email'],
    observed: '2026-01-01',
    links: [],
    assessed: today,
  }
  const row = { ...base, recruiting: e, ats: { status: 'detected', vendor: 'Example', linked: true }, hiring }
  const q = recruitingQuality(row, now)
  assert.equal(q.fields, '')
  assert.match(q.stale, /hiring channels/)
  assert.match(q.conflict, /public application method differs/)
  assert.match(q.conflict, /HR email lacks/)
  assert.equal(recruitingQuality({ ...row, doNotContact: true }, now), null)
  assert.match(recruitingQuality(base, now).fields, /ATS status/)
  const prev = { date: '2026-10-09', complete: 9, total: 10 }
  assert.match(qualityTrend({ date: today, complete: 6, total: 10 }, prev), /Check the data feed.*-30 pp/)
  assert.equal(qualityTrend({ date: today, complete: 5, total: 9 }, prev), '')
  assert.equal(qualityTrend({ date: today, complete: 1, total: 10 }, { ...prev, date: today }), '')
})
