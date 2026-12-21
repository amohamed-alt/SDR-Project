import test from 'node:test'
import assert from 'node:assert/strict'
import { callAttemptLabel, canRecoverContact, channelStatus, recommendTouch } from '../src/lib/worklist-sequence.ts'
import { summarizeTrials, reflectTrials } from '../src/lib/trial-sequence.ts'
import { relatedTasks } from '../src/lib/workspace-queue.ts'

const now = Date.parse('2026-12-17T09:00:00Z')
const trials = (n) => summarizeTrials(Array.from({ length: n }, (_, i) => ({ kind: 'no_answer', at: now - 1000 + i })))
const task = {
  id: '51', type: 'CALL', owner: 'daniel', status: 'NOT_STARTED', insights: true, kind: 'new',
  doNotContact: false, companyId: '101', contactId: '57', phone: '+201000001123', country: 'Egypt',
  email: 'alex@example.invalid', linkedin: 'https://www.linkedin.com/in/alex-sample', whatsappOptIn: true,
  subject: 'Call Alex', context: '', due: new Date(now - 3000).toISOString(),
}
const history = {
  partial: false, messages: [],
  coverage: { outboundCalls: 1, whatsapp: 'none', linkedin: 'none', email: 'none' },
}
const row = { ...task, trials: trials(1) }

test('companyless tasks share reply holds and follow-up warnings only for the same verified person', () => {
  const active = { ...row, companyId: '', contactOnly: true, insights: undefined }
  const sibling = { ...active, id: '52', kind: 'followup', due: new Date(now + 60000).toISOString() }
  const rows = [active, sibling, { ...sibling, id: '53', contactId: '59' },
    { ...sibling, id: '54', contactOnly: undefined }, { ...sibling, id: '55', owner: 'marita' },
    { ...sibling, id: '56', companyId: '101', insights: true, contactOnly: undefined }]
  assert.deepEqual(relatedTasks(active, rows, now), { count: 1, emailed: false, scheduled: sibling.due })
  const result = reflectTrials(rows, active, summarizeTrials([{ kind: 'reply', at: now }]))
  assert.deepEqual(result.map(t => t.trials.replied), [true, true, false, false, false, false])
  assert.equal(recommendTouch(active, history, [], false, now).step, 'email')
  assert.equal(recommendTouch({ ...active, emailOptOut: true }, history, [], false, now).step, 'whatsapp')
  assert.equal(recommendTouch({ ...active, mailReceipt: 'retry' }, history, [], false, now).step, undefined)
  assert.equal(recommendTouch({ ...active, contactOnly: undefined }, history, [], false, now).step, undefined)
})

test('only confirmed trials for this number advance a task and unknown imports do not claim first call', () => {
  assert.equal(callAttemptLabel(task), 'Check history')
  assert.equal(callAttemptLabel({ ...task, lastContacted: '' }), '1st call')
  assert.equal(callAttemptLabel({ ...task, lastContacted: '', kind: 'followup' }), 'Check history')
  assert.equal(callAttemptLabel(row), '2nd call')
  assert.equal(callAttemptLabel({ ...task, trials: trials(2) }), '3rd call')
  assert.equal(callAttemptLabel({ ...task, trials: trials(3) }), '3 calls done')
  assert.equal(callAttemptLabel({ ...task, trials: { ...trials(2), connected: true } }), 'Connected')
})

test('contact activity never asserts that an opened or received message was sent by this rep', () => {
  assert.equal(channelStatus(row, history, 'whatsapp'), 'No log')
  assert.equal(channelStatus(row, { messages: [], partial: true }, 'linkedin'), 'Unknown')
  assert.equal(channelStatus(row, { ...history, coverage: { whatsapp: 'logged' } }, 'whatsapp'), 'Logged')
  assert.equal(channelStatus(row, { ...history, coverage: { email: 'received' } }, 'email'), 'Received')
  assert.equal(channelStatus({ ...row, mailReceipt: 'retry' }, history, 'email'), 'Check receipt')
  assert.equal(channelStatus({ ...task, trials: {whatsapp:true} }, history, 'whatsapp'), 'Logged here')
})

test('a Gmail delivery trial does not override an unconfirmed HubSpot receipt', () => {
  const sent = { ...row, trials: { ...row.trials, email: true } }
  assert.equal(channelStatus(sent, history, 'email'), 'Sent')
  for (const mailReceipt of ['retry', 'review', 'uncertain']) {
    assert.equal(channelStatus({ ...sent, mailReceipt }, history, 'email'), 'Check receipt')
  }
  assert.equal(channelStatus({ ...sent, mailReceipt: 'logged' }, history, 'email'), 'Logged here')
})

test('a missing log is a review suggestion only after checking consent, timing, replies and completeness', () => {
  const next = (t = {}, h = {}, related = []) => recommendTouch({ ...row, ...t }, { ...history, ...h }, related, false, now).step
  assert.equal(next(), 'email')
  assert.equal(next({ emailOptOut: true }), 'whatsapp')
  assert.equal(next({ emailOptOut: true, whatsappOptIn: false }), undefined)
  assert.equal(next({ trials: trials(2) }), 'linkedin')
  assert.equal(next({ trials: trials(2), workspaceChannels: {linkedin:{}} }), undefined)
  assert.equal(next({ trials: trials(2) }, { coverage: { outboundCalls: 2, linkedin:'logged' } }), undefined)
  assert.equal(next({ trials: trials(3) }), undefined)
  assert.equal(next({ doNotContact: true }), undefined)
  assert.equal(next({ ownershipConflict: true }), undefined)
  assert.equal(next({ mailReceipt: 'uncertain' }), undefined)
  assert.equal(next({}, { partial: true }), undefined)
  assert.equal(next({}, { messages:[{channel:'Email', direction:'Received', text:'Please stop', at:now-10}] }), undefined)
  assert.equal(next({}, { messages:[{channel:'WhatsApp', direction:'Unknown', text:'Hi', at:now-5}] }), undefined)
  assert.equal(next({}, {}, [{ ...row, id:'53', kind:'followup', due:new Date(now+30000).toISOString() }]), undefined)
})

test('recovery requires confirmed exhaustion or wrong number and respects stops, ownership and holds', () => {
  const exhausted = { ...task, trials: trials(3) }
  assert.equal(canRecoverContact(row), false)
  assert.equal(canRecoverContact(exhausted), true)
  assert.equal(canRecoverContact({ ...exhausted, type:'TODO' }), true)
  assert.equal(canRecoverContact({ ...exhausted, type:'EMAIL', insights:false }), false)
  assert.equal(canRecoverContact({ ...task, trials: { wrong:true } }), true)
  for (const change of [{ ownershipConflict:true }, { doNotContact:true }, { workspaceChannels:{ call:{} } },
    { type:'TODO', subject:'Follow-up · Wrong number · Check number' }, { status:'COMPLETED' }, { trials:{ ...trials(3), replied:true } }]) {
    assert.equal(canRecoverContact({ ...exhausted, ...change }), false)
  }
})
