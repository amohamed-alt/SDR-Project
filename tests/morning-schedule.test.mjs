import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ensureMorningQueue, morningEnabled, readMorningStatus } from "../src/lib/morning-schedule.ts";

const now = () => new Date("2026-12-14T03:10:00Z");
const day = "2026-12-14";
const results = {
  marita: {callable:75, added:10, reason:"ready"},
  daniel: {callable:62, added:0, reason:"inventory"},
};
async function temp(t) {
  const dir = await mkdtemp(join(tmpdir(), "morning-schedule-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}

test("the scheduler requires explicit production Node opt-in with a configured live portal", t => {
  const env = {NODE_ENV:"production", NEXT_RUNTIME:"nodejs", SDR_MORNING_QUEUE:"1",
    DEMO_MODE:"false", HUBSPOT_PRIVATE_APP_TOKEN:"test-only"};
  const previous = process.env;
  t.after(()=>{process.env=previous;});
  process.env = {...env};
  assert.equal(morningEnabled(),true);
  for (const invalid of [{NODE_ENV:"development"},{NEXT_RUNTIME:"edge"},{SDR_MORNING_QUEUE:""},
    {DEMO_MODE:"true"},{HUBSPOT_PRIVATE_APP_TOKEN:" "}]) {
    process.env = {...env,...invalid};
    assert.equal(morningEnabled(),false);
  }
});

test("06:10 to 07:15 Riyadh catch-up includes Sunday and Thursday and skips the weekend", async t => {
  const dir = await temp(t);
  const dates = [];
  for (const instant of ["2026-12-11T03:20Z", "2026-12-12T03:20Z", "2026-12-13T03:10Z",
    "2026-12-14T03:09:59Z", "2026-12-15T04:16Z", "2026-12-16T04:00Z", "2026-12-17T04:15:59Z"]) {
    await ensureMorningQueue(async date => { dates.push(date); return results; }, dir, ()=>new Date(instant));
  }
  assert.deepEqual(dates, ["2026-12-13","2026-12-16","2026-12-17"]);
});

test("concurrent ticks and a restart share one persistent claim with only aggregate status", async t => {
  const dir = await temp(t);
  let calls = 0;
  let running;
  const tick = () => ensureMorningQueue(async date => {
    calls++;
    running = await readMorningStatus(date,dir);
    return {...results, marita:{...results.marita,phone:"private"}, details:"private"};
  },dir,now);
  await Promise.all(Array.from({length:10},tick));
  await tick();
  assert.equal(calls,1);
  assert.deepEqual(running,{day,state:"running",startedAt:now().toISOString()});
  assert.deepEqual(await readMorningStatus(day,dir),{
    ...running,state:"finished",finishedAt:now().toISOString(),results,
  });
  assert.deepEqual((await readdir(dir)).sort(),[day+".json",day+".lock"]);
});

test("a crash or ambiguous failure never retries a day's potential writes", async t => {
  const dir = await temp(t);
  let calls = 0;
  const run = async () => {calls++; throw Error("private failure");};
  await ensureMorningQueue(run,dir,now);
  await ensureMorningQueue(run,dir,now);
  assert.deepEqual(await readMorningStatus(day,dir),{
    day,state:"failed",startedAt:now().toISOString(),finishedAt:now().toISOString(),
  });
  await mkdir(join(dir,"2026-12-15.lock"));
  await ensureMorningQueue(run,dir,()=>new Date("2026-12-15T03:11Z"));
  assert.equal(await readMorningStatus("2026-12-15",dir),null);
  assert.equal(calls,1);
});

test("unknown or malformed coverage never becomes an apparent success", async t => {
  const dir = await temp(t);
  await ensureMorningQueue(async()=>({...results,daniel:{...results.daniel,reason:"private input"}}),dir,now);
  assert.equal((await readMorningStatus(day,dir)).state,"failed");
  await writeFile(join(dir,day+".json"),"{}");
  assert.equal(await readMorningStatus(day,dir),null);
  assert.equal(await readMorningStatus("../"+day,dir),null);
});
