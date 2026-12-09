import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const { RmWorkspaceCache, rmWorkspaceFile } = await import('../src/lib/rm-workspace-cache.ts');
const from = '2026-07-13';
const to = '2026-12-09';
const initialTime = Date.parse(`${to}T09:00:00Z`);
const snapshot = (time, end = to, warnings = []) => ({
  from, to: end, updatedAt: new Date(time).toISOString(), warnings,
  rows: [], profiles: [], fields: [], contactFields: [], outcomes: [],
});
const settle = () => new Promise(resolve => setImmediate(resolve));

test('first paint can inspect usable snapshots without starting or writing a HubSpot refresh', async () => {
  let now = initialTime + 121_000;
  const diskRead = Promise.withResolvers();
  let reads = 0;
  let builds = 0;
  const cache = new RmWorkspaceCache({ now: () => now, build: async () => { builds++; return snapshot(now); }, storage: {
    read: async () => { reads++; return diskRead.promise; },
    write: async () => assert.fail('A preview cannot persist a snapshot'),
    invalidate: async () => undefined,
  } });

  assert.equal(await cache.peek(from, '2026-12-08'), null);
  const first = cache.peek(from, to);
  const concurrent = cache.peek(from, to);
  diskRead.resolve(snapshot(initialTime));
  assert.deepEqual((await first).cache, { source: 'disk', ageSeconds: 121, stale: true, refreshing: false });
  assert.equal((await concurrent).data.updatedAt, new Date(initialTime).toISOString());
  assert.equal(reads, 1);
  assert.equal(builds, 0);

  now += 6 * 60 * 60_000;
  assert.equal(await cache.peek(from, to), null);
  await cache.invalidate();
  assert.equal(await cache.peek(from, to), null);
  assert.equal(builds, 0);
});

test('expired workspace reads return the same-range snapshot while one live refresh runs', async () => {
  let now = initialTime;
  let calls = 0;
  const refresh = Promise.withResolvers();
  const cache = new RmWorkspaceCache({ now: () => now, build: async () => ++calls === 1 ? snapshot(now) : refresh.promise });
  const initial = await cache.load(from, to);
  assert.equal(initial.cache.source, 'live');
  now += 121_000;

  const stale = await cache.load(from, to);
  assert.equal(stale.data.updatedAt, initial.data.updatedAt);
  assert.deepEqual(stale.cache, { source: 'memory', ageSeconds: 121, stale: true, refreshing: true });
  assert.equal((await cache.load(from, to)).cache.refreshing, true);
  const force = cache.load(from, to, true);
  assert.equal(calls, 2);
  refresh.resolve(snapshot(now));
  assert.equal((await force).data.updatedAt, new Date(now).toISOString());
  assert.equal((await cache.load(from, to)).cache.stale, false);
});

test('failed and partial refreshes preserve last good evidence and back off within the stale window', async () => {
  let now = initialTime;
  let calls = 0;
  const cache = new RmWorkspaceCache({ now: () => now, build: async () => {
    calls++;
    if (calls === 2) return snapshot(now, to, ['Call attempt history unavailable; absence of follow-up cannot be confirmed.']);
    if (calls > 2) throw new Error('HubSpot unavailable');
    return snapshot(now);
  } });
  const first = await cache.load(from, to);
  now += 121_000;
  await cache.load(from, to);
  await settle();
  const stale = await cache.load(from, to);
  assert.equal(stale.data.updatedAt, first.data.updatedAt);
  assert.equal(stale.cache.refreshing, false);
  assert.equal(calls, 2);
  now += 61_000;
  assert.equal((await cache.load(from, to)).cache.refreshing, true);
  await settle();
  assert.equal((await cache.load(from, to)).data.updatedAt, first.data.updatedAt);
  now += 7 * 60 * 60_000;
  await assert.rejects(cache.load(from, to), /HubSpot unavailable/);
});

test('repeated cold failures wait for the retry floor while an explicit retry can recover immediately', async () => {
  let calls = 0;
  const cache = new RmWorkspaceCache({ now: () => initialTime, build: async () => {
    if (++calls === 1) throw new Error('HubSpot unavailable');
    return snapshot(initialTime);
  } });
  await assert.rejects(cache.load(from, to), /HubSpot unavailable/);
  await assert.rejects(cache.load(from, to), /HubSpot unavailable/);
  assert.equal(calls, 1);
  assert.equal((await cache.load(from, to, true)).cache.source, 'live');
  assert.equal(calls, 2);
});

test('restart uses only the exact current default scope and checks the stored schema', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sdr-rm-cache-'));
  try {
    const filename = join(directory, 'rm.json');
    const storage = rmWorkspaceFile(filename, '123');
    await storage.write(snapshot(initialTime));
    assert.equal(await rmWorkspaceFile(filename, '456').read(), null);
    const calls = [];
    const restarted = new RmWorkspaceCache({ storage, now: () => initialTime + 20_000, build: async (_, end) => {
      calls.push(end);
      return snapshot(initialTime + 20_000, end);
    } });
    assert.equal((await restarted.load(from, to)).cache.source, 'disk');
    assert.equal((await restarted.load(from, '2026-12-08')).cache.source, 'live');
    assert.deepEqual(calls, ['2026-12-08']);
    assert.equal((await storage.read()).to, to);

    await writeFile(filename, JSON.stringify({ version: 99, portalId: '123', data: snapshot(initialTime) }));
    assert.equal(await storage.read(), null);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('mutation invalidation serializes deletion after pending writes and prevents an older refresh from publishing', async () => {
  let now = initialTime;
  let calls = 0;
  const pendingWrite = Promise.withResolvers();
  const beforeMutation = Promise.withResolvers();
  const operations = [];
  const storage = {
    read: async () => null,
    write: async data => {
      operations.push(`write ${data.updatedAt}`);
      if (operations.length === 1) await pendingWrite.promise;
    },
    invalidate: async () => { operations.push('invalidate'); },
  };
  const cache = new RmWorkspaceCache({ storage, now: () => now, build: async () => {
    if (++calls === 2) return beforeMutation.promise;
    return snapshot(now);
  } });
  await cache.load(from, to);
  now += 121_000;
  await cache.load(from, to);
  const invalidation = cache.invalidate();
  now += 1_000;
  const current = await cache.load(from, to, true);
  beforeMutation.resolve(snapshot(now - 1_000));
  await settle();
  assert.deepEqual(operations, [`write ${new Date(initialTime).toISOString()}`]);
  pendingWrite.resolve();
  await invalidation;
  await settle();
  assert.deepEqual(operations, [`write ${new Date(initialTime).toISOString()}`, 'invalidate', `write ${current.data.updatedAt}`]);
  assert.equal((await cache.load(from, to)).data.updatedAt, current.data.updatedAt);
});
