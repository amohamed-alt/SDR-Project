import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { historyMatches, worklistHistory } from '../src/lib/worklist-history.ts'

const selected = { owner: 'marita', id: '10', contactId: '33', companyId: '55' }
function row(id, properties = {}) {
  return { id: String(id), properties: { hs_timestamp: String(1700000000000 + Number(id)), ...properties } }
}
function source(data = {}) {
  const ids = (kind) => (data[kind] ?? []).map((r) => r.id)
  return {
    activityIds: async (type, person, kind) => {
      assert.equal(type, 'contacts')
      assert.equal(person, selected.contactId)
      return ids(kind)
    },
    readAssociations: async (type, kind, [person]) => {
      assert.equal(type, 'contacts')
      assert.equal(kind, 'notes')
      assert.equal(person, selected.contactId)
      return new Map([[person, ids(kind)]])
    },
    batchRead: async (kind, requested) => data[kind].filter((r) => requested.includes(r.id)),
  }
}

test('requires the original rep, task and both unambiguous links', () => {
  const live = { ...selected, insights: true }
  assert.ok(historyMatches(live, selected))
  assert.equal(historyMatches(null, selected), false)
  for (const conflict of [
    { insights: false },
    { ownershipConflict: true },
    { id: '11' },
    { owner: 'daniel' },
    { companyId: '77' },
    { contactId: '11' },
  ]) {
    assert.equal(historyMatches({ ...live, ...conflict }, selected), false)
  }
})

test('contact-only history still requires an exact verified task and contact', async () => {
  const selection = { ...selected, companyId: '' }
  const live = { ...selection, contactOnly: true }
  assert.ok(historyMatches(live, selection))
  assert.equal(historyMatches(live, selected), false)
  for (const change of [{ contactOnly: undefined }, { ownershipConflict: true }, { ownershipReason: 'Conflict' }, { contactId: '' }]) {
    assert.equal(historyMatches({ ...live, ...change }, selection), false)
  }
  const result = await worklistHistory(source({ notes: [row(8, { hs_note_body: 'Check in' })] }),selection)
  assert.equal(result.lastNote.text,'Check in')
})

test('merges only logged messages by CRM timestamp and separates contact notes and calls', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'worklist-history-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const file = createHash('sha256').update('marita/10/whatsapp').digest('hex') + '.json'
  await writeFile(
    join(directory, file),
    JSON.stringify({ version: 1, fingerprint: '0'.repeat(64), taskId: '4' }),
  )
  const mail = { hs_email_status: 'SENT', hs_email_direction: 'EMAIL', hs_email_text: 'Hello' }
  const crm = source({
    emails: [
      row(1, mail),
      row(3, {
        hs_email_direction: 'INCOMING_EMAIL',
        hs_email_html: '<style>red</style><b>أهلا</b><br>Thanks &amp; bye',
      }),
      row(6, { ...mail, hs_email_direction: 'DRAFT_EMAIL' }),
      row(7, { ...mail, hs_email_status: 'FAILED' }),
    ],
    communications: [
      row(2, {
        hs_communication_channel_type: 'LINKEDIN_MESSAGE',
        hs_communication_body: 'No direction',
        hs_communication_logged_from: 'CRM',
      }),
      row(4, { hs_communication_channel_type: 'WHATS_APP', hs_communication_body: 'Hi' }),
      row(5, { hs_communication_channel_type: 'SMS' }),
    ],
    calls: [row(10, { hs_call_status: 'NO_ANSWER', hs_call_direction: 'OUTBOUND' })],
    notes: [row(8, { hs_note_body: 'old' }), row(9, { hs_note_body: '<p>Contact note</p>' })],
  })
  const result = await worklistHistory(crm, selected, undefined, directory)
  assert.equal(result.partial, false)
  assert.deepEqual(
    result.messages.map((m) => [m.channel, m.direction, m.text]),
    [
      ['WhatsApp', 'Sent', 'Hi'],
      ['Email', 'Received', 'أهلا\nThanks & bye'],
      ['LinkedIn', 'Unknown', 'No direction'],
      ['Email', 'Sent', 'Hello'],
    ],
  )
  assert.equal(result.lastNote.text, 'Contact note')
  assert.equal(result.lastCall.title, 'Unanswered')
  assert.deepEqual(result.coverage, { outboundCalls: 1, whatsapp: 'logged', linkedin: 'logged', email: 'sent' })
  const other = await worklistHistory(crm, { ...selected, id: '11' }, undefined, directory)
  assert.equal(other.messages[0].direction, 'Unknown')
})

test('ignores unlinked, archived, invalid and future records, reports incomplete reads', async () => {
  const mail = { hs_email_direction: 'INCOMING_EMAIL', hs_email_text: 'private' }
  const crm = source({ emails: [row(1), row(2), row(3), row(4)] })
  crm.batchRead = async () => [
    row(5, mail),
    { ...row(1, mail), archived: true },
    row(2, { ...mail, hs_timestamp: 'invalid' }),
    row(3, { ...mail, hs_timestamp: '2099-12-13T12:30:00Z' }),
  ]
  const result = await worklistHistory(crm, selected)
  assert.equal(result.partial, true)
  assert.deepEqual(result.messages, [])
  assert.ok(!JSON.stringify(result).includes('private'))
})

test('handles missing scopes independently and bounds response size', async () => {
  const crm = source({
    emails: Array.from({ length: 16 }, (_, i) =>
      row(i + 1, { hs_email_direction: 'INCOMING_EMAIL', hs_email_text: 'x'.repeat(3000) }),
    ),
  })
  crm.readAssociations = async () => {
    throw Error('Missing scope')
  }
  const reads = []
  const batch = crm.batchRead
  crm.batchRead = async (kind, ids, fields) => {
    if (fields.includes('hs_email_html')) reads.push(ids.length)
    return batch(kind, ids)
  }
  const result = await worklistHistory(crm, selected)
  assert.deepEqual(reads, [6])
  assert.equal(result.partial, true)
  assert.equal(result.messages.length, 6)
  assert.equal(result.messages[0].at, 1700000000016)
  assert.equal(result.messages[0].text.length, 2001)
})

test('empty history and cancelled requests make no text reads', async () => {
  const crm = source()
  let reads = 0
  crm.batchRead = async () => {
    reads++
    return []
  }
  assert.equal((await worklistHistory(crm, selected)).partial, false)
  await assert.rejects(() => worklistHistory(crm, selected, AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(reads, 0)
})

test('coverage includes older metadata without loading extra message bodies or counting inbound calls', async () => {
  const social = (id, channel) => row(id, { hs_communication_channel_type: channel })
  const call = (id, direction) => row(id, { hs_call_direction: direction, hs_call_status: 'NO_ANSWER' })
  const history = await worklistHistory(source({
    emails: [row(1, { hs_email_direction: 'INCOMING_EMAIL' })],
    communications: [social(2, 'WHATS_APP'), ...Array.from({length: 14}, (_, i) => social(i + 3, 'LINKEDIN_MESSAGE'))],
    calls: [call(1, 'OUTBOUND'), call(2, 'OUTBOUND'), ...Array.from({length: 12}, (_, i) => call(i + 3, 'INBOUND'))],
  }), selected)
  assert.equal(history.messages.length, 6)
  assert.ok(history.messages.every(m => m.channel === 'LinkedIn' && m.direction === 'Unknown'))
  assert.deepEqual(history.coverage, { outboundCalls: 2, whatsapp: 'logged', linkedin: 'logged', email: 'received' })
})

test('missing associations or direction are unknown and never proof of an untouched channel', async () => {
  const crm = source({ communications: [row(1)], calls: [row(3, { hs_call_status: 'COMPLETED' })] })
  const history = await worklistHistory(crm, selected)
  assert.deepEqual(history.coverage, { outboundCalls: null, whatsapp: null, linkedin: null, email: 'none' })
  assert.equal(history.partial, true)
  const missing = await worklistHistory({ ...crm, activityIds: async () => undefined }, selected)
  assert.deepEqual(missing.coverage, { outboundCalls: null, whatsapp: null, linkedin: null, email: null })
})
