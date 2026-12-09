import test from 'node:test';
import assert from 'node:assert/strict';
import { isOpenDeal, latestAccountUpdate, followupHealth, projectRmWorkspace } from '../src/lib/rm-workspace-summary.ts';
import { journeyStatus } from '../src/lib/rm-journey-status.ts';
const row = { contacts: [], tasks: [], followups: [], deals: [], notes: '', summary: '', version: '' };
test('workspace responses bound long note previews and leave the full snapshot intact', () => {
  const notes = 'Discovery notes. '.repeat(300) + 'Full notes end.';
  const snapshot = { rows: [{ ...row, notes, version: '2026-11-06T08:00:00Z' }, { ...row, notes: 'Short note' }, row] };
  const projected = projectRmWorkspace(snapshot);
  assert.equal(projected.rows[0].notesTruncated, true);
  assert.ok(projected.rows[0].notes.length <= 500);
  assert.match(projected.rows[0].notes, /^Discovery notes/);
  assert.ok(!projected.rows[0].notes.includes('Full notes end.'));
  assert.equal(projected.rows[1].notes, 'Short note');
  assert.equal(projected.rows[2].notes, '');
  assert.equal(snapshot.rows[0].notes, notes);
  assert.equal(latestAccountUpdate(projected.rows, '', '2026-11-07T08:00:00Z').title, 'Meeting record updated');
});

test('workspace payload omits history and duplicate CRM values while preserving follow-up and edit data', () => {
  const now = '2026-11-20T10:00:00Z';
  const unusedBody = 'Full meeting body for external attendees. '.repeat(100);
  const contact = {
    id: 'contact', name: 'Test contact', email: 'contact@example.test', title: 'Director',
    createdAt: '2026-10-01T10:00:00Z', source: 'REFERRAL', url: 'https://example.test/contact', version: 'contact-version',
    properties: { firstname: 'Test', email: 'contact@example.test', rm_feedback: unusedBody, rm_validation_reason: 'No need' },
  };
  const deal = {
    id: 'deal', ownerId: 'rm', owner: 'RM', name: 'Test deal', stage: 'Proposal', direct: true,
    url: 'https://example.test/deal',
    properties: {
      dealstage: 'contractsent', hs_is_closed: 'false', hs_lastmodifieddate: '2026-11-19T09:00:00Z',
      deal_next_step: 'Send proposal', next_steps_planned_by_rm: 'Confirm attendees', next_step_due_date: '2026-11-25',
      deal_update_rm_notes: 'Proposal ready to send', current_deal_blocker: 'Legal review', pipeline: 'default',
    },
  };
  const overdue = { id: 'overdue', ownerId: 'rm', status: 'NOT_STARTED', due: '2026-11-18T09:00:00Z', dealIds: ['deal'], title: 'Call buyer' };
  const completed = { ...overdue, id: 'complete', status: 'COMPLETED', title: unusedBody };
  const outreach = { id: 'activity', ownerId: 'another-rm', participantIds: ['rm'], at: '2026-11-08T10:00:00Z', type: 'Completed meeting', contactIds: ['contact'], dealIds: ['deal'] };
  const fullRow = { ...row, end: '2026-11-07T10:00:00Z', outcome: 'COMPLETED', contacts: [contact], deals: [deal], tasks: [overdue, completed], followups: [outreach], description: unusedBody };
  const projected = projectRmWorkspace({ rows: [fullRow] }).rows[0];

  assert.ok(JSON.stringify(projected).length < JSON.stringify(fullRow).length / 3);
  assert.equal(projected.description, '');
  assert.deepEqual(projected.tasks.map(task => task.id), ['overdue']);
  assert.deepEqual(projected.followups[0].contactIds, []);
  assert.deepEqual(projected.followups[0].dealIds, []);
  assert.equal(projected.contacts[0].email, 'contact@example.test');
  assert.equal(projected.contacts[0].version, 'contact-version');
  assert.equal(projected.contacts[0].properties.rm_feedback, undefined);
  assert.deepEqual(projected.deals[0].properties, {
    dealstage: 'contractsent', hs_is_closed: 'false', hs_lastmodifieddate: '2026-11-19T09:00:00Z',
    deal_next_step: 'Send proposal', next_steps_planned_by_rm: 'Confirm attendees', next_step_due_date: '2026-11-25',
    deal_update_rm_notes: 'Proposal ready to send', current_deal_blocker: 'Legal review',
  });
  const status = journeyStatus(projected, 'rm', now);
  assert.equal(status.stopReason, 'No need');
  assert.equal(status.lastFollowupAt, '2026-11-08T10:00:00Z');
  assert.equal(status.overdue[0].title, 'Call buyer');
  assert.equal(isOpenDeal(status.deal), true);
  assert.equal(latestAccountUpdate([projected], 'rm', now).text, 'Proposal ready to send');
  assert.equal(fullRow.contacts[0].properties.rm_feedback, unusedBody);
  assert.equal(fullRow.tasks.length, 2);
});
test('open deal totals require a confirmed open flag and exclude closed stages', () => {
  assert.equal(isOpenDeal({properties:{hs_is_closed:'false',dealstage:'qualifiedtobuy'}}),true);
  for(const properties of [{}, {hs_is_closed:'true'}, {hs_is_closed:'false',dealstage:'closedlost'}, {hs_is_closed:'false',dealstage:'closedwon'}]) assert.equal(isOpenDeal({properties}),false);
});
test('latest update uses all meetings in account group and excludes future or unrelated RM activity', () => {
 const older={...row,followups:[{ownerId:'rm',type:'Email',at:'2026-11-05T08:00:00Z'},{ownerId:'other',type:'Call attempt',at:'2026-11-06T08:00:00Z'},{ownerId:'rm',type:'Communication',at:'2026-11-07T08:00:00Z'}]};
 const latest=latestAccountUpdate([row,older],'rm','2026-11-06T09:00:00Z');assert.equal(latest.title,'Email');assert.equal(latestAccountUpdate([older],'','2026-11-06T09:00:00Z').title,'Call attempt');
 const deal={...row,deals:[{ownerId:'rm',name:'Deal',stage:'Proposal',properties:{deal_update_rm_notes:'<p>Proposal sent</p>',hs_lastmodifieddate:'2026-11-06T08:00:00Z'}}]};
 assert.deepEqual(latestAccountUpdate([older,deal],'rm','2026-11-06T09:00:00Z'),{title:'Deal record updated',text:'Proposal sent',at:'2026-11-06T08:00:00Z'});
});
test('healthy follow-up requires outreach, scheduled task and no exceptions',()=>{
 const state={followupRequired:true,responsible:true,overdue:[],slaBreached:false,future:[{}],lastFollowupAt:'2026-11-05T08:00:00Z'};
 assert.equal(followupHealth(state),'On track');assert.equal(followupHealth(state,true),'History incomplete');
 assert.equal(followupHealth({...state,overdue:[{}]}),'Overdue task');assert.equal(followupHealth({...state,slaBreached:true}),'Follow-up overdue');
 assert.equal(followupHealth({...state,future:[]}), 'Next action needed');assert.equal(followupHealth({...state,lastFollowupAt:''}), 'Scheduled · outreach unverified');
 assert.equal(followupHealth({...state,followupRequired:false}), 'No follow-up required');
});
