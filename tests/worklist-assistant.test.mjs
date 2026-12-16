import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyzeContact, replyIntent, callBrief, suggestedReply } from '../src/lib/worklist-assistant.ts'
import { privateBriefText } from '../src/lib/private-brief.ts'

const now = Date.parse('2026-12-16T12:00:00Z')
const task = {
  id: 'a',
  contactId: 'c',
  companyId: 'b',
  owner: 'marita',
  status: 'NOT_STARTED',
  firstName: 'Maya',
  lastName: 'Ali',
  company: 'Acme',
  title: 'HR director',
  email: 'maya@example.org',
  doNotContact: false,
  kind: 'new',
  subject: 'New account',
  context: '',
  insights: true,
}
const entry = (text, direction = 'Received', hours = 1, channel = 'Email') => ({
  text,
  direction,
  channel,
  at: now - hours * 3600000,
})
const history = (...messages) => ({ messages, partial: false })
const analyze = (timeline, row = task, others = [], partial = false) =>
  analyzeContact(row, timeline, others, partial, now)

test('only a recent, latest, confirmed incoming message can suggest a reply', () => {
  assert.equal(analyze(history(entry('كم السعر؟'))).intent, 'pricing')
  for (const direction of ['Unknown', 'Forwarded', 'Sent']) {
    const result = analyze(history(entry('How much?', direction), entry('Book a meeting', 'Received', 2)))
    assert.equal(result.intent, undefined)
  }
  assert.equal(analyze(history(entry('How much?', 'Received', 5000))).intent, undefined)
  assert.equal(analyze({ ...history(entry('How much?')), partial: true }).intent, undefined)
  assert.equal(
    analyze({ ...history(entry('How much?')), lastCall: entry('', 'Outgoing', 0, 'Call') }).intent,
    undefined,
  )
  assert.equal(
    analyze({ ...history(entry('How much?')), lastNote: entry('Already addressed', undefined, 0, 'Note') })
      .intent,
    undefined,
  )
  assert.equal(analyze(history(entry('How much?', 'Received', -1))).intent, undefined)
  assert.equal(analyze(history(entry('Thanks\nOn Monday John wrote:\nHow much?'))).intent, undefined)
  assert.equal(analyze(history(entry('Could you walk us through your solution?'))).intent, 'interested')
})

test('opt out and refusal override other cues, including Arabic and pasted reply threads', () => {
  for (const text of [
    'Please do not contact us again about pricing',
    'Stop',
    'من فضلكم ما تتواصلوش معايا تاني عشان السعر',
    'لا تتصلوا بي',
    'مش عايز أي رسائل تاني',
  ]) {
    assert.equal(replyIntent(text), 'stop', text)
  }
  assert.equal(replyIntent('We are not interested in a demo'), 'declined')
  assert.equal(replyIntent('مش مهتمين بالسعر'), 'declined')
  assert.equal(replyIntent('لدينا نظام حالي، تواصل معنا قبل التجديد'), 'timing')
  assert.equal(replyIntent('We already use an ATS'), 'incumbent')
  assert.equal(replyIntent('Please send pricing. No demo please.'), 'pricing')
  assert.equal(replyIntent('Please do not schedule a demo.'), 'declined')
  assert.equal(replyIntent('Please send a sample.'), 'information')
  assert.equal(replyIntent('Can it integrate with SAP?'), 'integration')
  assert.equal(replyIntent('Not the right person'), 'referral')
  assert.equal(replyIntent('Thank you for your email'), undefined)
})

test('timing, objections and walkthrough answers keep account details out of customer-facing copy', () => {
  assert.match(suggestedReply(task, 'ar', 'timing', 'قبل التجديد').line, /التجديد/)
  assert.doesNotMatch(suggestedReply(task, 'en', 'interested', 'Acme requested a demo').line, /Acme|Maya/)
  assert.equal(suggestedReply(task, 'ar', 'stop', '').line, '')
  assert.equal(suggestedReply(task, 'en', 'declined', '').line, '')
  assert.match(suggestedReply(task, 'en', 'information', '').line, /example/)
})

test('contact restrictions and missing evidence always take precedence', () => {
  for (const value of [
    { doNotContact: true },
    { workspaceStop: {} },
    { emailOptOut: true },
    { ownershipConflict: true },
    { insights: false },
    { trials: { wrong: true } },
    { trials: { replied: true } },
    { trials: { exhausted: true } },
    { trials: { evidenceUnavailable: true } },
    { status: 'COMPLETED' },
    { workspaceChannels: { email: { key: 'stop' } } },
    { email: 'name@bayt.com' },
    { mailReceipt: 'review' },
    { leadStatus: 'UNQUALIFIED' },
    { companyLeadStatus: 'UNQUALIFIED' },
  ]) {
    const result = analyze(history(entry('Please send pricing')), { ...task, ...value })
    assert.equal(result.canSuggest, false, JSON.stringify(value))
  }
  assert.equal(analyze(history(entry('How much?'), entry('Unsubscribe', 'Received', 2))).canSuggest, false)
  assert.equal(analyze(history(entry('Stop', 'Unknown', 0, 'WhatsApp'))).canSuggest, false)
  assert.equal(analyze(history(entry('How much?')), task, [], true).canPlan, false)
  assert.equal(analyze(history(entry('How much?', 'Received', 1, 'WhatsApp')), task).canSuggest, false)
  assert.equal(
    analyze(history(entry('How much?', 'Received', 1, 'WhatsApp')), { ...task, whatsappOptIn: true })
      .canSuggest,
    true,
  )
})

test('recent activity counts distinct confirmed outgoing attempts only', () => {
  const sent = entry('Sent', 'Sent')
  const result = analyze({
    ...history(
      sent,
      sent,
      entry('Unknown', 'Unknown'),
      entry('Old', 'Sent', 30),
      entry('Price?', 'Received', 0.5),
    ),
    lastCall: entry('', 'Outgoing', 2, 'Call'),
  })
  assert.deepEqual(
    result.recent.map((r) => r.channel),
    ['Email', 'Call'],
  )
  assert.equal(result.intent, 'pricing')
  assert.equal(analyze(history(sent), task).canSuggest, false)
  assert.equal(analyze(history(entry('Hello', 'Unknown', 0, 'LinkedIn'))).recent.length, 0)
})

test('commitments keep speakers separate and compare explicit subjects across open follow-ups only', () => {
  const promise = history(entry("I'll send the pricing proposal tomorrow.", 'Sent'))
  const row = {
    ...task,
    id: 't',
    kind: 'followup',
    subject: 'Follow-up · Email',
    context: 'Send the pricing proposal',
  }
  const result = analyze(promise, task, [row])
  assert.equal(result.promise.side, 'team')
  assert.equal(result.promise.match.id, 't')
  assert.equal(result.canPlan, false)
  for (const changed of [
    { contactId: 'z' },
    { companyId: 'x' },
    { owner: 'daniel' },
    { status: 'COMPLETED' },
    { context: 'Review a demo' },
  ]) {
    assert.equal(analyze(promise, task, [{ ...row, ...changed }]).promise.match, undefined)
  }
  assert.equal(analyze(promise, row).promise.match.id, 't')
  assert.equal(analyze(history(entry('هبعت لك الملف بكرة'))).promise.side, 'buyer')
  assert.equal(analyze(history(entry('هبعت لك الملف بكرة', 'Sent'))).promise.side, 'team')
  assert.equal(analyze(history(entry('هبعت لك الملف بكرة', 'Unknown'))).promise, undefined)
  assert.equal(
    analyze({ ...history(), lastNote: { channel: 'Note', text: 'العميل وعد يبعت الملف', at: now } }).promise
      .side,
    'buyer',
  )
  assert.equal(
    analyze({ ...history(), lastCall: entry('I promised to send a sample', 'Incoming', 1, 'Call') }).promise
      .side,
    'team',
  )
  assert.equal(analyze(history(entry('I will not send anything', 'Sent'))).promise, undefined)
  assert.equal(
    analyze(history(entry('I already sent it', 'Sent'), entry("I'll send it", 'Sent', 2))).promise,
    undefined,
  )
})

test('call summary remains an internal draft with unknown details explicit', () => {
  const brief = callBrief(task, 'عندهم نظام حالي. طلب مثال. وعدت أبعته الخميس.', now)
  assert.ok(privateBriefText(brief))
  assert.match(brief, /Acme/)
  assert.match(brief, /عندهم نظام حالي/)
  assert.match(brief, /وعدت أبعته الخميس/)
  assert.doesNotMatch(brief, /maya@/)
  assert.match(callBrief(task, 'Calls not answered', now), /Unconfirmed/)
  assert.match(
    callBrief(task, 'Customer asked for pricing. Do not contact again.', now),
    /Check contact preference first/,
  )
  assert.equal(callBrief(task, '    ', now), '')
})

test('handoff keeps posting and application separate, with no ATS claim from low-confidence data', () => {
  const data = {
    ...task,
    ats: { linked: true, vendor: 'ExampleHR', status: 'detected', evidenceUrl: 'https://company.io/careers' },
    recruiting: {
      posting: ['linkedin'],
      methods: ['recruitment_email'],
      links: [],
      assessed: '2026-12-15',
      confidence: 'low',
    },
  }
  const summary = callBrief(data, 'They asked for a sample.', now)
  assert.match(summary, /Posting channels to verify · LinkedIn/)
  assert.match(summary, /Application methods to verify · HR email/)
  assert.doesNotMatch(summary, /ATS ·|ExampleHR/)
  data.recruiting.confidence = 'high'
  assert.match(callBrief(data, 'They asked for a sample.', now), /ATS · ExampleHR/)
  assert.doesNotMatch(callBrief(data, 'They asked for a sample.', now + 180 * 86400000), /ATS · ExampleHR/)
})
