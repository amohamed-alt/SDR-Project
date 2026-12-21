import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { shouldExcludeHiringCompany } from "./hiring-signals-core.ts";
import { publicAtsLink, type WorkspaceAtsInfo } from "./workspace-ats-fields.ts";
import { newsDomain } from "./workspace-news.ts";
import { isContactResearch } from "./prep-eligibility.ts";
import { hiringState, scanTaskHiring, type HiringSubject, type TaskHiring } from "./task-hiring-source.ts";
import { createCareerHistory } from "./task-hiring-history.ts";
import { scanDailySource } from "./daily-source.ts";
export type { TaskHiring } from "./task-hiring-source.ts";

type Task = {
  companyId: string; company: string; domain: string; due?: string; ats?: WorkspaceAtsInfo;
  recruiting?: { links: { url: string }[] };
  doNotContact?: boolean; ownershipConflict?: boolean; status?: string;
  contactId?: string; contactOnly?: true; insights?: boolean; ownershipReason?: string;
};
type Item = { key: string; subject: HiringSubject; due: number; id: string; identity:string };
const filename = "daily-career-signals-v1.json";
const dayAt = (ms: number) => new Date(ms + 3 * 3_600_000).toISOString().slice(0,10); // Riyadh
function companyItem(task: Task): Item | null {
  const contact = isContactResearch(task);
  if ((!contact && (!task.companyId || !task.ats?.linked || task.contactOnly)) ||
      task.ownershipConflict || task.doNotContact || task.status === "COMPLETED") return null;
  const domain = newsDomain(task.domain);
  if (!domain || shouldExcludeHiringCompany({domain, name:task.company})) return null;
  // Unlinked public scans share a domain cache, never an empty CRM ID.
  const id = contact ? "website:" + domain : task.companyId;
  const urls = contact ? [] : task.recruiting?.links?.slice(0,8).map(link => publicAtsLink(link.url)).filter(Boolean) || [];
  const subject = {domain, company:task.company, vendor:task.ats?.vendor||'', career:publicAtsLink(task.ats?.careerUrl||""), evidence:publicAtsLink(task.ats?.evidenceUrl||""), urls};
  const key = createHash("sha256").update(JSON.stringify(['team-v2',id, subject])).digest("hex");
  const identity=createHash("sha256").update(JSON.stringify([id,domain])).digest("hex");
  return {key, subject, identity, due:Date.parse(task.due || "") || Infinity, id};
}

// A pre-send check never queues a scan or changes the saved evidence. Routes
// can run in different server bundles, so consult the shared volume as well.
export async function cachedTaskHiring(task:Task, directory=process.env.SDR_WORKSPACE_DIR??"/app/data/workspace", now=Date.now()):Promise<TaskHiring|undefined> {
  if(process.env.DEMO_MODE==="true"||process.env.SDR_DAILY_CAREERS==="false")return;
  const item=companyItem(task);
  if(!item)return;
  try {
    const saved=JSON.parse(await readFile(/* turbopackIgnore: true */ path.join(directory,filename),"utf8"));
    if(saved.day!==dayAt(now)||!Array.isArray(saved.results))return;
    const h=saved.results.find((entry:unknown[])=>entry[0]===item.key)?.[1] as TaskHiring | undefined;
    if(h&&Array.isArray(h.jobs)&&Date.parse(h.checkedAt)<=now&&dayAt(Date.parse(h.checkedAt))===saved.day)return h;
  } catch { return; }
}

async function snapshot(file:string,value:unknown){
  const temp=file+"."+randomUUID();
  await writeFile(/* turbopackIgnore: true */ temp,JSON.stringify(value),{encoding:"utf8",mode:0o600});
  await rename(/* turbopackIgnore: true */ temp, /* turbopackIgnore: true */ file);
}

// Single-flight jobs for the current Worklist, not a sweep of all CRM companies.
// Only results and hashed keys persist. Nothing writes back to HubSpot. The
// regular queue refresh picks up completed checks without holding up the UI.
export function createTaskHiring(options: {
  directory?: string; now?: () => number; scan?: typeof scanTaskHiring; limit?: number;
} = {}) {
  const now = options.now ?? Date.now;
  const scan = options.scan ?? scanDailySource;
  const limit = options.limit ?? 4000;
  const dir = options.directory ?? process.env.SDR_WORKSPACE_DIR ?? "/app/data/workspace";
  const file = path.join(dir, filename);
  const historyFile=path.join(dir,"career-history-v1.json");
  const history=createCareerHistory(), identities=new Map<string,string>();
  const cache = new Map<string,TaskHiring>(), waiting = new Map<string,Item>();
  const running = new Set<string>();
  let currentDay = "", ready: Promise<void> | undefined, writing = Promise.resolve();
  const listeners = new Set<() => void>();
  const selectedListeners = new Map<string, Set<() => void>>();
  function refreshDay() {
    const today = dayAt(now());
    if (currentDay === today) return;
    if(cache.size) {
      for(const [key,h] of cache){
        const identity=identities.get(key);
        if(identity)history.add(identity,h);
      }
      // Rotate once a day, not once per completed request.
      const records=history.entries(now());
      writing=writing.then(async()=>{
        await mkdir(/* turbopackIgnore: true */ dir,{recursive:true,mode:0o700});
        await snapshot(historyFile,records);
      }).catch(()=>console.warn("Career history could not be saved."));
    }
    currentDay = today;
    cache.clear();
    identities.clear();
    waiting.clear();
  }

  async function restore() {
    refreshDay();
    try {
      history.restore(JSON.parse(await readFile(/* turbopackIgnore: true */ historyFile,"utf8")),now());
    } catch { /* No reliable baseline yet. */ }
    try {
      const saved = JSON.parse(await readFile(/* turbopackIgnore: true */ file,"utf8"));
      if (!Array.isArray(saved.results) || !/^\d{4}-\d\d-\d\d$/.test(saved.day)||saved.day>currentDay) return;
      currentDay=saved.day;
      for (const [key,value,identity] of saved.results.slice(0,limit)) {
        if(saved.day===dayAt(now()) && saved.schema!==2)continue;
        if (/^[a-f0-9]{64}$/.test(key) && Array.isArray(value?.jobs) && Date.parse(value.checkedAt) <= now() &&
            dayAt(Date.parse(value.checkedAt)) === currentDay) {
          cache.set(key,value);
          if(/^[a-f0-9]{64}$/.test(identity))identities.set(key,identity);
        }
      }
      refreshDay();
    } catch { /* A missing or unreadable optional snapshot gets rechecked. */ }
  }

  let dirty = false;
  function persist() {
    if (dirty) return;
    dirty = true;
    writing = writing.then(async () => {
      await mkdir(/* turbopackIgnore: true */ dir,{recursive:true,mode:0o700});
      dirty = false;
      await snapshot(file,{schema:2,day:currentDay,results:[...cache].map(([key,h])=>[key,h,identities.get(key)])});
    }).catch(() => {
      dirty = false;
      console.warn("Daily career signals are available in memory only.");
    });
  }

  function pump() {
    refreshDay();
    while (waiting.size && running.size < (options.scan?4:10) && cache.size + running.size < limit) {
      const item = [...waiting.values()].reduce((best,row) => row.due < best.due ? row : best);
      waiting.delete(item.key);
      running.add(item.key);
      void run(item);
    }
    if (!waiting.size && !running.size) {
      for (const finish of listeners) finish();
      listeners.clear();
    }
  }

  async function run(item: Item) {
    const day = currentDay, stamp = new Date(now()).toISOString();
    let result: TaskHiring;
    try { result = await scan(item.subject, stamp); }
    catch { result = {...hiringState("unavailable", stamp),issue:"unreachable"}; }
    if (day === currentDay) {
      identities.set(item.key,item.identity);
      cache.set(item.key,history.attach(item.identity,result));
      persist();
    }
    running.delete(item.key);
    for (const notify of selectedListeners.get(item.key) ?? []) notify();
    pump();
  }

  async function lookup(tasks: readonly Task[],retry=false,selectedKey?:string) {
    await (ready ??= restore());
    refreshDay();
    const byCompany = new Map<string,TaskHiring>();
    const items = tasks.map(companyItem).filter((x): x is Item => x !== null).sort((a,b) => a.due - b.due);
    const todayEnd = Date.parse(currentDay + "T23:59:59.999+03:00");
    for (const item of items) {
      if (byCompany.has(item.id)) continue;
      const prior=cache.get(item.key);
      if(retry&&prior&&(prior.status==='unavailable'||(prior.status==='unconfirmed'&&!prior.applyVia)))cache.delete(item.key);
      const saved = cache.get(item.key);
      if (saved) { byCompany.set(item.id,saved); continue; }
      // Reserve the budget for work due today or earlier, including follow-ups.
      if (item.due > todayEnd && item.key !== selectedKey) continue;
      if (!waiting.has(item.key) && !running.has(item.key)) {
        if (cache.size + waiting.size + running.size >= limit) {
          byCompany.set(item.id,{...hiringState("unavailable"),issue:"quota"});
          continue;
        }
        waiting.set(item.key,item);
      }
      byCompany.set(item.id,hiringState("pending"));
    }
    pump();
    return byCompany;
  }

  async function idle() {
    if (running.size || waiting.size) await new Promise<void>(resolve => listeners.add(resolve));
    await writing;
  }
  // A rep may explicitly open a future task. Keep the same company key,
  // daily quota and worker, but don't wait for the rest of the team's queue.
  async function selected(task: Task, waitMs: number) {
    const item = companyItem(task);
    if (!item) return;
    const initial = (await lookup([task], false, item.key)).get(item.id);
    if (initial?.status !== "pending" || waitMs <= 0) return initial;
    if (cache.has(item.key)) return cache.get(item.key);
    const waiters = selectedListeners.get(item.key) ?? new Set<() => void>();
    selectedListeners.set(item.key, waiters);
    await new Promise<void>(resolve => {
      const done = () => {
        clearTimeout(timer);
        waiters.delete(done);
        if (!waiters.size) selectedListeners.delete(item.key);
        resolve();
      };
      const timer = setTimeout(done, waitMs);
      waiters.add(done);
    });
    return cache.get(item.key) ?? initial;
  }
  return {lookup, idle, selected};
}

const scope=globalThis as typeof globalThis & {__sdrTeamHiringWorker?:ReturnType<typeof createTaskHiring>}
const shared=()=>scope.__sdrTeamHiringWorker??=createTaskHiring()
export async function selectedTaskHiring(task: Task, waitMs: number) {
  if (process.env.DEMO_MODE === "true" || process.env.SDR_DAILY_CAREERS === "false") return;
  return shared().selected(task, waitMs);
}
export async function taskHiring(tasks: readonly Task[]) {
  if (!tasks.length || process.env.DEMO_MODE === "true" || process.env.NODE_TEST_CONTEXT ||
      process.env.SDR_DAILY_CAREERS === "false") return new Map<string,TaskHiring>();
  return shared().lookup(tasks);
}

export async function awaitTaskHiring(tasks:readonly Task[],retry=false){
  if(!tasks.length||process.env.DEMO_MODE==="true"||process.env.SDR_DAILY_CAREERS==="false")return new Map<string,TaskHiring>()
  const worker=shared()
  await worker.lookup(tasks,retry)
  await worker.idle()
  return worker.lookup(tasks)
}
