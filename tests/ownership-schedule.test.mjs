import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, stat, utimes } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { ownershipEnabled, ownershipSchedule, requestOwnershipScan } from "../src/lib/ownership-schedule.ts";

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(),"ownership-"));
  t.after(() => rm(root,{recursive:true,force:true}));
  const dir = join(root,"ownership-v1");
  let time = Date.parse("2026-12-20T06:00:00Z");
  return {
    root, dir,
    advance: ms => { time += ms; },
    schedule: source => ownershipSchedule(dir,source,() => time),
    report(mode,repaired=0) {
      const marita = {open:4,affected:repaired,repaired,outstanding:0,linkGaps:1};
      const daniel = {open:2,affected:0,repaired:0,outstanding:0};
      const at = new Date(time).toISOString();
      return {mode,at,byRep:{marita,daniel},total:{...marita,open:6},
        ...(repaired ? {lastRepair:{at,count:repaired}} : {}),
        issues:Array.from({length:repaired},(_,i)=>({
          id:String(i+1),company:"Example",rep:"marita",target:"daniel",result:"repaired",reason:"Owner changed",
        }))};
    },
  };
}

async function settled(worker) {
  for (let i=0; i<100; i++) {
    const state = await worker.status();
    if (!state.running) return state;
    await delay(10);
  }
  assert.fail("Scan did not release its lease");
}

test("startup requires production Node and a configured portal outside tests and demo", async t => {
  const saved = process.env;
  t.after(() => { process.env = saved; });
  const env = { NODE_ENV:"production", NEXT_RUNTIME:"nodejs", HUBSPOT_PRIVATE_APP_TOKEN:"mock" };
  process.env = {...env};
  assert.equal(ownershipEnabled(),true);
  process.env.SDR_AUTO_OWNERSHIP = "false";
  assert.equal(ownershipEnabled(),false);
  for (const change of [{NODE_ENV:"development"},{NEXT_RUNTIME:"edge"},{DEMO_MODE:"true"},
    {HUBSPOT_PRIVATE_APP_TOKEN:" "},{NODE_TEST_CONTEXT:"child-v8"}]) {
    process.env = {...env,...change};
    assert.equal(ownershipEnabled(),false);
    await assert.rejects(requestOwnershipScan(),/unavailable/);
  }
});

test("status has no side effects and only one worker can run for both queues", async t => {
  const f = await fixture(t);
  const held = Promise.withResolvers(), entered = Promise.withResolvers();
  const timer = globalThis.setInterval;
  let pulse;
  t.mock.method(globalThis,"setInterval",(callback,ms,...args) => {
    if (ms === 20_000) pulse = callback;
    return timer(callback,ms,...args);
  });
  const calls = [];
  const first = f.schedule(async (mode,check) => {
    calls.push(mode);
    entered.resolve();
    await held.promise;
    await check();
    return f.report(mode,1);
  });
  const other = f.schedule(async mode => { calls.push(mode); return f.report(mode); });
  assert.equal((await first.status()).report,null);
  assert.deepEqual(await readdir(f.root),[]);
  const pending = first.automatic();
  await entered.promise;
  try {
    const marker = join(f.dir,"lease-0","active");
    const old = new Date(Date.now()-90_000);
    await utimes(marker,old,old);
    pulse();
    for (let i=0; i<100 && (await stat(marker)).mtimeMs <= Date.now()-60_000; i++) await delay(10);
    assert.ok((await stat(marker)).mtimeMs > Date.now()-60_000);
    assert.equal((await other.status()).running,true);
    assert.equal((await other.request()).running,true);
    assert.equal((await other.automatic()).running,true);
    assert.deepEqual(calls,["automatic"]);
  } finally { held.resolve(); }
  const done = await pending;
  assert.equal(done.running,false);
  assert.equal(done.report.total.repaired,1);
  assert.equal(done.report.byRep.marita.linkGaps,1);
  assert.deepEqual(await other.status(),done);
  assert.deepEqual((await readdir(f.dir)).sort(),["latest.json","lease-0"]);
  if (process.platform !== "win32") {
    assert.equal((await stat(f.dir)).mode & 0o777,0o700);
    assert.equal((await stat(join(f.dir,"latest.json"))).mode & 0o777,0o600);
  }
});

test("a read-only POST returns immediately, throttles repeats and never moves the automatic deadline", async t => {
  const f = await fixture(t);
  const calls = [];
  const manual = Promise.withResolvers();
  const worker = f.schedule(async mode => {
    calls.push(mode);
    if (mode === "scan") await manual.promise;
    return f.report(mode,calls.length === 1 ? 2 : calls.length === 4 ? 1 : 0);
  });
  const first = await worker.automatic();
  const repair = { at:first.report.at, count:2 };
  assert.deepEqual(first.report.lastRepair,repair);
  f.advance(29*60_000);
  const started = await worker.request();
  assert.equal(started.running,true);
  assert.deepEqual(started.report,first.report);
  manual.resolve();
  const complete = await settled(worker);
  assert.equal(complete.report.mode,"scan");
  assert.equal(complete.report.total.repaired,0);
  assert.deepEqual(complete.report.lastRepair,repair);
  assert.equal((await worker.request()).running,false);
  await worker.automatic();
  assert.deepEqual(calls,["automatic","scan"]);
  f.advance(60_000);
  const again = await worker.automatic();
  assert.deepEqual(again.report.lastRepair,repair);
  f.advance(30*60_000);
  const latest = await worker.automatic();
  assert.deepEqual(latest.report.lastRepair,{at:latest.report.at,count:1});
  assert.deepEqual(calls,["automatic","scan","automatic","automatic"]);
});

test("errors and incomplete reports keep the last complete counts and enforce the retry delay across restarts", async t => {
  const f = await fixture(t);
  let attempts = 0;
  const source = async mode => {
    attempts++;
    if (attempts === 2) throw Error("private provider response");
    if (attempts === 3) return {...f.report(mode,1),issues:[]};
    return {...f.report(mode), privateCredentials:"private provider response"};
  };
  const first = await f.schedule(source).automatic();
  f.advance(30*60_000);
  for (let expected=2; expected<=3; expected++) {
    const failed = await f.schedule(source).automatic();
    assert.ok(failed.error);
    assert.deepEqual(failed.report,first.report);
    assert.doesNotMatch(await readFile(join(f.dir,"latest.json"),"utf8"),/provider response/);
    assert.doesNotMatch(JSON.stringify(failed),/provider response/);
    f.advance(119_999);
    await f.schedule(source).automatic();
    assert.equal(attempts,expected);
    f.advance(1);
  }
  assert.equal((await f.schedule(source).automatic()).error,undefined);
  assert.equal(attempts,4);
});

test("a replacement takes over an expired lease and the stalled worker cannot publish afterwards", async t => {
  const f = await fixture(t);
  const hold = Promise.withResolvers(), started = Promise.withResolvers();
  let checkOld;
  const first = f.schedule(async (mode,check) => {
    checkOld = check;
    started.resolve();
    await hold.promise;
    return f.report(mode,2);
  });
  const old = first.automatic();
  await started.promise;
  const expired = new Date(Date.now()-130_000);
  const other = f.schedule(async mode => f.report(mode,1));
  try {
    await utimes(join(f.dir,"lease-0","active"),expired,expired);
    assert.equal((await other.automatic()).report.total.repaired,1);
    await assert.rejects(checkOld(),/lease lost/);
  } finally { hold.resolve(); }
  await assert.rejects(old,/lease lost/);
  assert.equal((await first.status()).report.total.repaired,1);
  assert.equal((await first.status()).running,false);
});
