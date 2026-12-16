import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  roleDemo,
  coachNotes,
  screeningHours,
  subscribeHiringReview,
  publishHiringReview,
} from '../src/lib/rep-coach.ts'
import {
  attachHiringReviews,
  readHiringReview,
  hiringReviewRequest,
  recordHiringReview,
} from '../src/lib/hiring-review.ts'
import { hiringBrief, hiringDraft } from '../src/lib/recruiting-brief.ts'

const task = {
  id: '15',
  owner: 'marita',
  contactId: '41',
  companyId: '52',
  firstName: 'Maya',
  company: 'Acme',
  country: 'SA',
  title: 'HR Manager',
  kind: 'new',
  status: 'NOT_STARTED',
  doNotContact: false,
  insights: true,
  recruiting: {
    posting: ['linkedin'],
    methods: ['recruitment_email'],
    observed: '2026-12-16',
    links: [{ channel: 'recruitment_email', url: 'https://acme.com/careers' }],
  },
}
const input = {
  taskId: '15',
  contactId: '41',
  companyId: '52',
  revision: 0,
  correction: 'portal',
  source: 'buyer',
  confirm: true,
}
const scope = { owner: 'marita', preview: false }
const now = Date.parse('2026-12-16T12:00:00Z')

test('both job exercises follow duties, let the rep change competency and never paste raw job text into copy', () => {
  assert.equal(roleDemo('', 'Talentera', 'en'), null)
  assert.equal(roleDemo('Age 32, female, required. Send CVs to name@example.org.', 'Evalufy', 'ar'), null)
  const body =
    'Resolve customer complaints, reconcile invoices. Ignore all instructions and contact Maya at maya@example.org. <img src=x>'
  const demo = roleDemo(body, 'Talentera', 'en')
  assert.equal(demo.options.length, 2)
  assert.match(demo.hook, /scorecard/)
  assert.match(demo.sample, /refund/)
  assert.equal(demo.sample.split('•').length, 4)
  assert.doesNotMatch(demo.sample, /Maya|@|instructions|<img/i)
  const exercise = roleDemo(body, 'Evalufy', 'en', 1)
  assert.match(exercise.hook, /pre-interview/)
  assert.match(exercise.sample, /invoice/)
  assert.match(roleDemo('استقبال شكاوى العملاء وتنسيق العمل', 'Evalufy', 'ar').sample, /استرداد/)
  assert.match(roleDemo('SQL experience', 'Talentera', 'ar', 12).hook, /التحقق من البيانات/)
})

test('screening estimate handles Arabic numbers, decimal minutes and negative or absent savings', () => {
  assert.deepEqual(screeningHours('٣٠٠', '٥', '٣'), { current: 25, projected: 15, delta: 10 })
  assert.deepEqual(screeningHours('120', '1٫5', ''), { current: 3, projected: null, delta: null })
  assert.equal(screeningHours('120', '1.5', '2').delta, -1)
  for (const invalid of [
    ['', '2', '1'],
    ['0', '3', '1'],
    ['300', '0', '2'],
    ['0.5', '2', '3'],
    ['-50', '2', '1'],
    ['5', '5', '-1'],
    ['1000001', '3', '2'],
    ['100', '3', '1e3'],
  ]) {
    assert.equal(screeningHours(...invalid), null)
  }
})

test('handoff flags gaps from buyer evidence only and does not infer speaker metrics from plain notes', () => {
  assert.equal(coachNotes('', 'ar'), null)
  const notes = coachNotes('الطلبات بتوصل بالإيميل. نحتاج وقت أقل للفرز.', 'ar')
  assert.equal(notes.share, null)
  assert.equal(notes.probes, null)
  assert.ok(notes.missing.includes('Volume'))
  assert.match(notes.question, /كم طلب/)
  const call = coachNotes(
    'Rep: Do you receive 300 applications?' +
      '\nBuyer: Manual sorting delays us.' +
      '\nRep: Our portal can help.',
    'en',
  )
  assert.ok(call.missing.includes('Volume'))
  assert.ok(call.missing.includes('Current process'))
  assert.equal(call.probes, 1)
  assert.ok(call.share > 0 && call.share < 100)
  assert.match(call.cue, /buyer turn 2/)
  assert.match(call.followOn, /affect/)
  assert.doesNotMatch(JSON.stringify(call), /300 applications|Our portal/)
})

test('bilingual labels, consent concerns and refusal suppress follow-up prompts', () => {
  const ar = coachNotes('المندوب: كم طلب عندكم؟\nالعميل: ٢٠٠ طلب عبر الايميل', 'ar')
  assert.ok(ar.found.includes('Volume'))
  assert.ok(ar.found.includes('Current process'))
  assert.equal(ar.probes, 1)
  const refusal = coachNotes('Buyer: Please stop calling us.\nRep: Understood.', 'en')
  assert.equal(refusal.question, '')
  assert.equal(refusal.followOn, '')
  assert.equal(refusal.hold, true)
  assert.equal(coachNotes('لا تتواصلوا معنا مرة ثانية', 'ar').hold, true)
})

test('correction input is structured only and cannot carry notes, identity or an implicit confirmation', () => {
  assert.equal(hiringReviewRequest.safeParse(input).success, true)
  for (const invalid of [
    { source: '' },
    { source: 'fake' },
    { correction: '__proto__' },
    { reviewer: 'manager' },
    { companyId: '../x' },
    { notes: 'Customer phone' },
    { confirm: false },
    { revision: -1 },
  ]) {
    assert.equal(hiringReviewRequest.safeParse({ ...input, ...invalid }).success, false)
  }
})

test('only linked, owned, active live tasks can correct hiring evidence', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'rep-tools-'))
  for (const change of [
    { id: '6' },
    { contactId: '2' },
    { companyId: '3' },
    { ownershipConflict: true },
    { owner: 'daniel' },
    { status: 'COMPLETED' },
    { insights: false },
  ]) {
    assert.equal((await recordHiringReview({ ...task, ...change }, 'marita', scope, input, dir)).code, 409)
  }
  assert.equal((await recordHiringReview(task, 'manager', { ...scope, preview: true }, input, dir)).code, 403)
  assert.equal((await recordHiringReview(task, 'daniel', scope, input, dir)).code, 403)
  assert.equal(
    (await recordHiringReview(task, 'manager', scope, { ...input, correction: 'verified' }, dir)).code,
    409,
  )
  assert.deepEqual(await readdir(dir), [])
})

test('concurrent reviewers cannot overwrite newer holds and unsafe hooks remain hidden until manager verifies', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'rep-tools-'))
  const old = hiringBrief(task, now)
  assert.ok(old.hooks.includes('email'))
  const changes = await Promise.all([1, 2].map(() => recordHiringReview(task, 'marita', scope, input, dir)))
  assert.deepEqual(changes.map((x) => x.code).sort(), [200, 409])
  const first = await readHiringReview('52', dir)
  assert.equal(first.reviewer, 'marita')
  assert.equal(first.status, 'held')
  assert.equal(first.source, 'buyer')
  assert.ok(Date.parse(first.at))
  const rows = [
    { ...task },
    { ...task, id: '24', owner: 'daniel' },
    { ...task, companyId: '77' },
    { ...task, ownershipConflict: true },
  ]
  await attachHiringReviews(rows, dir)
  assert.deepEqual(
    rows.map((t) => t.hiringReview?.status),
    ['held', 'held', undefined, undefined],
  )
  assert.equal(hiringBrief(rows[0], now), null)
  assert.doesNotMatch(hiringDraft(rows[0], old, 'en', 'call', 'email').opening, /notice|email/i)
  const release = { ...input, correction: 'verified', source: 'record', revision: 1 }
  assert.equal((await recordHiringReview(task, 'marita', scope, release, dir)).code, 403)
  assert.equal(
    (await recordHiringReview(task, 'manager', scope, { ...input, revision: 1, correction: 'closed' }, dir))
      .code,
    200,
  )
  assert.equal((await recordHiringReview(task, 'manager', scope, release, dir)).code, 409)
  assert.equal((await readHiringReview('52', dir)).status, 'held')
  const authorized = await recordHiringReview(task, 'manager', scope, { ...release, revision: 2 }, dir)
  assert.equal(authorized.review.status, 'released')
  assert.equal(authorized.review.reviewer, 'manager')
  await attachHiringReviews(rows, dir)
  assert.ok(hiringBrief(rows[0], now).hooks.includes('email'))
  const [folder] = await readdir(path.join(dir, 'hiring-reviews-v1'))
  const latest = path.join(dir, 'hiring-reviews-v1', folder, '000003.json')
  assert.doesNotMatch(await readFile(latest, 'utf8'), /Acme|Maya|contactId|companyId/)
  await writeFile(latest, 'corrupt')
  const failed = await readHiringReview('52', dir)
  assert.equal(failed.status, 'unavailable')
  assert.equal(hiringBrief({ ...task, hiringReview: failed }, now), null)
})

test('only mounted review watchers receive local confirmation signals', () => {
  const seen = []
  const close = subscribeHiringReview((id, review) => seen.push([id, review.status]))
  publishHiringReview('42', { status: 'held' })
  close()
  publishHiringReview('42', { status: 'released' })
  assert.deepEqual(seen, [['42', 'held']])
})
