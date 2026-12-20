import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rmdir, stat, unlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { OwnershipReport } from "./ownership-report.ts";

type Mode = OwnershipReport["mode"];
type Scanner = (mode: Mode, checkLease: () => Promise<void>) => Promise<OwnershipReport>;
const interval = 30 * 60_000, cooldown = 120_000, leaseTTL = 120_000;
const directory = () => join(process.env.SDR_WORKSPACE_DIR || "/app/data/workspace", "ownership-v1");
const runtime = globalThis as typeof globalThis & { __ownership?: ReturnType<typeof setInterval> };

function configured() {
  return process.env.NODE_ENV === "production" && process.env.NEXT_RUNTIME === "nodejs" &&
    !process.env.NODE_TEST_CONTEXT && process.env.DEMO_MODE !== "true" &&
    !!process.env.HUBSPOT_PRIVATE_APP_TOKEN?.trim();
}
export function ownershipEnabled() {
  return configured() && process.env.SDR_AUTO_OWNERSHIP !== "false";
}

const count = z.number().int().nonnegative();
const counts = z.object({ open:count, affected:count, repaired:count, outstanding:count, linkGaps:count.optional() });
const rep = z.enum(["marita", "daniel"]);
const reportSchema = z.object({
  at:z.iso.datetime(), mode:z.enum(["automatic","scan"]), total:counts, byRep:z.object({ marita:counts, daniel:counts }),
  lastRepair:z.object({ at:z.iso.datetime(), count }).optional(),
  issues:z.array(z.object({
    id:z.string().regex(/^[1-9]\d{0,19}$/), rep, company:z.string(), reason:z.string(), target:rep.optional(),
    result:z.enum(["repaired","review","pending","failed"]),
  })),
}).refine(r => r.issues.length === r.total.affected && new Set(r.issues.map(i => i.id)).size === r.issues.length &&
  [r.total,r.byRep.marita,r.byRep.daniel].every(c => c.affected <= c.open && c.repaired + c.outstanding === c.affected) &&
  (["open","affected","repaired","outstanding"] as const).every(k => r.total[k] === r.byRep.marita[k] + r.byRep.daniel[k]));
const stateSchema = z.object({ automatic:count, scan:count, failed:z.boolean(), report:reportSchema.nullable() });
type State = z.infer<typeof stateSchema>;
const missing = (e:unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";

async function load(dir:string): Promise<State> {
  try {
    const text = await readFile(/* turbopackIgnore: true */ join(dir,"latest.json"),"utf8");
    return stateSchema.parse(JSON.parse(text));
  } catch (error) {
    if (!missing(error)) throw error;
    return { automatic:0, scan:0, failed:false, report:null };
  }
}
async function save(dir:string, state:State, check:() => Promise<void>) {
  const tmp = join(dir, randomUUID()+".tmp");
  try {
    await writeFile(/* turbopackIgnore: true */ tmp, JSON.stringify(state), { flag:"wx", mode:0o600 });
    await check();
    await rename(/* turbopackIgnore: true */ tmp, /* turbopackIgnore: true */ join(dir,"latest.json"));
  } catch (error) {
    await unlink(/* turbopackIgnore: true */ tmp).catch(() => {});
    throw error;
  }
}

// Reuse one generation on normal completion. On crash recovery advance to
// a new generation so the old worker cannot write or remove its successor.
async function generation(dir:string) {
  try {
    const files = await readdir(/* turbopackIgnore: true */ dir);
    return files.reduce((n,f) => /^lease-\d+$/.test(f) ? Math.max(n, Number(f.slice(6))) : n, 0);
  } catch (error) { if (missing(error)) return 0; throw error; }
}
const active = (dir:string, n:number) => join(dir, "lease-"+n, "active");
async function age(path:string) {
  try { return Date.now() - (await stat(/* turbopackIgnore: true */ path)).mtimeMs; }
  catch (error) { if (missing(error)) return null; throw error; }
}
async function claim(dir:string) {
  let n = await generation(dir);
  const elapsed = await age(active(dir,n));
  if (elapsed !== null) {
    if (elapsed < leaseTTL) return;
    n++;
  }
  const mine = active(dir,n);
  await mkdir(/* turbopackIgnore: true */ join(dir,"lease-"+n), { recursive:true, mode:0o700 });
  try { await mkdir(/* turbopackIgnore: true */ mine, {mode:0o700}); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "EEXIST") return; throw error; }
  let lost = false, pulse = Promise.resolve();
  async function check() {
    if (lost || ((await age(mine)) ?? Infinity) >= leaseTTL || await generation(dir) !== n)
      throw Error("Ownership lease lost");
  }
  const heartbeat = setInterval(() => {
    pulse = pulse.then(async () => {
      await check();
      const stamp = new Date();
      await utimes(/* turbopackIgnore: true */ mine,stamp,stamp);
    }).catch(() => { lost = true; });
  }, 20_000);
  heartbeat.unref();
  return { check, async stop() {
    clearInterval(heartbeat);
    await pulse;
    await rmdir(/* turbopackIgnore: true */ mine);
  }};
}

function snapshot(state:State, running:boolean) {
  return { enabled:ownershipEnabled(), running, report:state.report,
    ...(state.failed ? {error:"The last ownership scan was incomplete."} : {}) };
}

// Inject the scanner and clock for isolated tests. Only the production
// entry points below can load the HubSpot client.
export function ownershipSchedule(dir:string, scan:Scanner, now = Date.now) {
  async function status() {
    const elapsed = await age(active(dir, await generation(dir)));
    const state = await load(dir);
    if (elapsed !== null && elapsed >= leaseTTL) state.failed = true;
    return snapshot(state, elapsed !== null && elapsed < leaseTTL);
  }
  async function work(mode:Mode, previous:State, lock:NonNullable<Awaited<ReturnType<typeof claim>>>) {
    try {
      let next:State;
      try {
        await lock.check();
        const report = reportSchema.parse(await scan(mode,lock.check));
        if (report.mode !== mode) throw Error("Ownership scan mode mismatch");
        // A company that was split across queues may have more repaired
        // rows than actual owner changes. Keep the scanner's verified count.
        const repair = mode === "automatic" && report.lastRepair?.count ? report.lastRepair : previous.report?.lastRepair;
        if (repair) report.lastRepair = repair;
        else delete report.lastRepair;
        next = { ...previous, [mode]:now()+(mode==="automatic" ? interval : cooldown), failed:false, report };
      } catch {
        next = { ...previous, [mode]:now()+cooldown, failed:true };
      }
      await save(dir,next,lock.check);
      return snapshot(next,false);
    } finally { await lock.stop(); }
  }
  async function run(mode:Mode) {
    if ((await load(dir))[mode] > now()) return status();
    const lock = await claim(dir);
    if (!lock) return status();
    // Another server may have finished after our first read.
    const previous = await load(dir).catch(async error => { await lock.stop(); throw error; });
    if (previous[mode] > now()) {
      await lock.stop();
      return snapshot(previous,false);
    }
    const job = work(mode,previous,lock);
    if (mode === "automatic") return job;
    void job.catch(() => console.warn("Could not publish ownership report."));
    return snapshot(previous,true);
  }
  return { status, automatic:() => run("automatic"), request:() => run("scan") };
}

function production() {
  return ownershipSchedule(directory(), async (mode,check) => {
    const { scanOwnership } = await import("./ownership-scan.ts");
    return scanOwnership(await import("./hubspot.ts"), mode, check);
  });
}
export async function ownershipStatus() {
  return production().status();
}
export async function requestOwnershipScan() {
  if (!configured()) throw Error("Ownership scan unavailable");
  return production().request();
}
export function startOwnershipSchedule() {
  if (!ownershipEnabled() || runtime.__ownership) return;
  let busy = false, notBefore = 0;
  const tick = () => {
    if (busy || Date.now() < notBefore || !ownershipEnabled()) return;
    busy = true;
    void production().automatic().catch(() => {
      notBefore = Date.now()+cooldown;
      console.warn("Could not refresh ownership report.");
    })
      .finally(() => { busy = false; });
  };
  runtime.__ownership = setInterval(tick, 60_000);
  runtime.__ownership.unref();
  tick();
}
