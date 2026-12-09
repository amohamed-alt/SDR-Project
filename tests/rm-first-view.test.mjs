import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRmFirstView } from '../src/lib/rm-first-view.ts';

const updatedAt = '2026-12-09T08:00:00.000Z';
const rm = { id: '31558980', short: 'Zein' };
const second = { id: '76369998', short: 'Fadi' };
const deal = { id: '1', ownerId: rm.id, direct: true, properties: { hs_is_closed: 'false', dealstage: 'qualifiedtobuy' } };
function meeting(index, owner = rm) {
  return {
    prospectKey: `company:${index}`, company: { name: `Company ${index}` },
    title: 'Spoke to contact@example.test', end: '2026-11-01T08:00:00.000Z', version: '2026-11-02T08:00:00.000Z',
    people: { rms: [owner] }, responsibleRmIds: [owner.id],
    contacts: [{ email: 'contact@example.test', name: 'Personal Name', properties: {} }],
    deals: owner === rm ? [deal] : [], tasks: [], followups: [], notes: 'Private contact note', summary: '',
  };
}

test('first view is bounded, private fields stay out, and the summary counts the full filtered cohort', () => {
  const rows = [meeting(0, second), ...Array.from({ length: 9 }, (_, index) => meeting(index + 1))];
  rows.splice(2, 0, { ...rows[1], tasks: [{ id: 'task', title: 'Contact-specific task', ownerId: rm.id, due: '2026-11-08T09:00:00Z', status: 'NOT_STARTED', dealIds: ['1'] }] });
  rows[3] = { ...rows[3], company: null }; // The full workspace gets the contact-backed label after loading.
  const preview = buildRmFirstView({ rows, updatedAt, warnings: [] }, rm.id);

  assert.equal(preview.updatedAt, updatedAt);
  assert.equal(preview.totalGroups, 9);
  assert.deepEqual(preview.metrics, { linkedProspects: 9, openDeals: 1, overdueTasks: 1, slaOverdue: 9 });
  assert.deepEqual(preview.accounts.map(account => account.name), ['Company 1', 'Linked account', 'Company 3', 'Company 4', 'Company 5', 'Company 6']);
  assert.equal(preview.accounts[0].meetingCount, 2);
  assert.equal(preview.accounts[0].latestType, 'Meeting record updated');
  assert.doesNotMatch(JSON.stringify(preview), /Personal Name|contact@example\.test|Private contact note|Contact-specific task|company:1/);
});
