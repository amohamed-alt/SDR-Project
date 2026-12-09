import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';
import * as core from '../src/lib/rm-journey-core.ts';

async function loadModule(file, dependencies = {}) {
  const source = await readFile(new URL(`../src/lib/${file}.ts`, import.meta.url), 'utf8');
  const sourceJs = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  new Function('require', 'exports', sourceJs)(name => dependencies[name], exports);
  return exports;
}

const hubspot = await loadModule('hubspot');
const outreach = await loadModule('rm-journey-outreach', { './hubspot': hubspot, './rm-journey-core': core });

function mockHubSpot(t, handler) {
  const token = process.env.HUBSPOT_PRIVATE_APP_TOKEN;
  process.env.HUBSPOT_PRIVATE_APP_TOKEN = 'test-token';
  t.after(() => {
    if (token === undefined) delete process.env.HUBSPOT_PRIVATE_APP_TOKEN;
    else process.env.HUBSPOT_PRIVATE_APP_TOKEN = token;
  });
  t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', (url, init) => handler(new URL(url).pathname, JSON.parse(init.body).inputs));
}

const empty = () => Response.json({ status: 'COMPLETE', results: [] });
const associations = (...results) => Response.json({ status: 'COMPLETE', results });
const link = (id, ids, after) => ({ from: { id }, to: ids.map(toObjectId => ({ toObjectId })), ...(after && { paging: { next: { after } } }) });

test('outreach batches modern associations, follows paging and preserves evidence order and ownership', async t => {
  const contacts = Array.from({ length: 230 }, (_, index) => String(index + 1));
  const callRequests = [];
  const at = '2026-12-01T11:00:00Z';
  mockHubSpot(t, (path, inputs) => {
    if (path.endsWith('/contacts/calls/batch/read')) {
      callRequests.push(inputs);
      return inputs[0].after
        ? associations(link('1', ['paged', 'shared']))
        : associations(link('2', ['shared', 'shared']), link('1', ['shared'], 'next'));
    }
    if (path.endsWith('/deals/calls/batch/read')) return associations(link('deal', ['shared']));
    if (path.endsWith('/contacts/emails/batch/read')) return associations(link('1', ['inbound', 'outgoing']));
    if (path.endsWith('/contacts/meetings/batch/read')) return associations(link('2', ['cancelled', 'held']));
    if (path.includes('/objects/')) {
      return Response.json({ results: inputs.map(({ id }) => ({ id, properties: {
        hs_timestamp: at,
        hubspot_owner_id: 'owner',
        hs_email_direction: id === 'inbound' ? 'INCOMING' : 'OUTGOING',
        hs_meeting_outcome: id === 'held' ? 'COMPLETED' : 'CANCELED',
        hs_attendee_owner_ids: '31558980;75863674',
      } })) });
    }
    return empty();
  });

  const result = await outreach.journeyOutreach(contacts, ['deal']);
  assert.deepEqual(callRequests.map(inputs => inputs.length), [230, 1]);
  assert.deepEqual(callRequests[1], [{ id: '1', after: 'next' }]);
  assert.deepEqual(result.events, [
    { id: 'shared', type: 'Call attempt', at, ownerId: 'owner', participantIds: [], contactIds: ['1', '2'], dealIds: ['deal'] },
    { id: 'paged', type: 'Call attempt', at, ownerId: 'owner', participantIds: [], contactIds: ['1'], dealIds: [] },
    { id: 'outgoing', type: 'Email', at, ownerId: 'owner', participantIds: [], contactIds: ['1'], dealIds: [] },
    { id: 'held', type: 'Completed meeting', at, ownerId: 'owner', participantIds: ['31558980', '75863674'], contactIds: ['2'], dealIds: [] },
  ]);
  assert.deepEqual(result.warnings, []);
});

test('unsupported routes fall back once to smaller legacy batches while permission errors remain visible', async t => {
  const contacts = Array.from({ length: 230 }, (_, index) => String(index + 1));
  const communicationRequests = [];
  const emailRequests = [];
  mockHubSpot(t, (path, inputs) => {
    if (path.endsWith('/contacts/communications/batch/read')) {
      communicationRequests.push({ path, count: inputs.length });
      if (path.startsWith('/crm/v4')) return new Response('Unsupported endpoint', { status: 404 });
      if (path.startsWith('/crm/associations/2026-03')) return new Response('Unsupported endpoint', { status: 405 });
      return empty();
    }
    if (path.endsWith('/contacts/emails/batch/read')) {
      emailRequests.push(path);
      return new Response('Missing scope', { status: 403 });
    }
    return empty();
  });

  const result = await outreach.journeyOutreach(contacts, []);
  assert.deepEqual(communicationRequests.map(request => request.count), [230, 230, 100, 100, 30]);
  assert.equal(emailRequests.length, 1);
  assert.deepEqual(result, { events: [], warnings: ['Email history unavailable; absence of follow-up cannot be confirmed.'] });
});

const missingSource = id => ({
  status: 'error', category: 'OBJECT_NOT_FOUND', context: { fromObjectId: [id], fromObjectType: ['0-1'], toObjectType: ['0-48'] },
});
const mixedAssociationRead = { status: 'COMPLETE', numErrors: 1, errors: [missingSource('202')], results: [link('101', ['call1'])] };

test('outreach keeps successful associations from a mixed 207 when missing sources are fully accounted for', async t => {
  mockHubSpot(t, (path, inputs) => {
    if (path.endsWith('/contacts/calls/batch/read')) return Response.json(mixedAssociationRead, { status: 207 });
    if (path.endsWith('/objects/calls/batch/read')) {
      return Response.json({ results: inputs.map(({ id }) => ({ id, properties: { hubspot_owner_id: 'owner' } })) });
    }
    return empty();
  });

  const result = await outreach.journeyOutreach(['101', '202'], []);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.events.map(event => [event.id, event.contactIds]), [['call1', ['101']]]);
  await assert.rejects(hubspot.readAssociations('contacts', 'calls', ['101', '202'], { complete: true }), /Incomplete HubSpot association batch/);
});

test('outreach surfaces missing or mismatched batch error details instead of treating them as no activity', async t => {
  let response;
  mockHubSpot(t, path => path.endsWith('/contacts/calls/batch/read') ? Response.json(response, { status: 207 }) : empty());

  for (const overrides of [
    { errors: undefined }, { numErrors: 2 }, { numErrors: undefined }, { errors: [missingSource('303')] },
    { errors: [{ ...missingSource('202'), category: 'MISSING_SCOPES' }] }, { status: 'PROCESSING' },
  ]) {
    response = { ...mixedAssociationRead, ...overrides };
    const result = await outreach.journeyOutreach(['101', '202'], []);
    assert.deepEqual(result, { events: [], warnings: ['Call attempt history unavailable; absence of follow-up cannot be confirmed.'] });
  }
});
