import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { shouldExcludeHiringCompany } from "./hiring-signals-core.ts";
import { publicAtsLink, type WorkspaceAtsInfo } from "./workspace-ats-fields.ts";
import { newsDomain } from "./workspace-news.ts";
import { hiringState, scanTaskHiring, type HiringSubject, type TaskHiring } from "./task-hiring-source.ts";
export type { TaskHiring } from "./task-hiring-source.ts";

type Task = {
  companyId: string; company: string; domain: string; due?: string; ats?: WorkspaceAtsInfo;
  recruiting?: { links: { url: string }[] };
  doNotContact?: boolean; ownershipConflict?: boolean; status?: string;
};
type Item = { key: string; subject: HiringSubject; due: number; id: string };
const dayAt = (ms: number) => new Date(ms + 3 * 3_600_000).toISOString().slice(0,10); // Riyadh
function companyItem(task: Task): Item | null {
  if (!task.companyId || !task.ats?.linked || task.ownershipConflict || task.doNotContact || task.status === "COMPLETED") return null;
  const domain = newsDomain(task.domain);
  if (!domain || shouldExcludeHiringCompany({domain, name:task.company})) return null;
  const urls = task.recruiting?.links?.slice(0,8).map(link => publicAtsLink(link.url)).filter(Boolean) || [];
  const subject = {domain, company:task.company, career:publicAtsLink(task.ats.careerUrl), evidence:publicAtsLink(task.ats.evidenceUrl), urls};
  const key = createHash("sha256").update(JSON.stringify([task.companyId, subject])).digest("hex");
  return {key, subject, due:Date.parse(task.due || "") || Infinity, id:task.companyId};
}

// Single-flight jobs for the current Worklist, not a sweep of all CRM companies.
// Only results and hashed keys persist. Nothing writes back to HubSpot. The
// regular queue refresh picks up completed checks without holding up the UI.
export function createTaskHiring(options: {
  directory?: string; now?: () => number; scan?: typeof scanTaskHiring; limit?: number;
} = {}) {
  const now = options.now ?? Date.now;
  const scan = options.scan ?? scanTaskHiring;
  const limit = options.limit ?? 600;
  const dir = options.directory ?? process.env.SDR_WORKSPACE_DIR ?? "/app/data/workspace";
  const file = path.join(dir, "daily-career-signals-v1.json");
  const cache = new Map<string,TaskHiring>(), waiting = new Map<string,Item>();
  const running = new Set<string>();
  let currentDay = "", ready: Promise<void> | undefined, writing = Promise.resolve();
  const listeners = new Set<() => void>();
  function refreshDay() {
    const today = dayAt(now());
    if (currentDay === today) return;
    currentDay = today;
    cache.clear();
    waiting.clear();
  }

  async function restore() {
    refreshDay();
    try {
      const saved = JSON.parse(await readFile(/* turbopackIgnore: true */ file,"utf8"));
      if (saved.day !== currentDay || !Array.isArray(saved.results)) return;
      for (const [key,value] of saved.results.slice(0,limit)) {
        if (/^[a-f0-9]{64}$/.test(key) && Array.isArray(value?.jobs) &&
            dayAt(Date.parse(value.checkedAt)) === currentDay && Date.parse(value.checkedAt) <= now()) cache.set(key,value);
      }
    } catch { /* A missing or unreadable optional snapshot gets rechecked. */ }
  }

  let dirty = false;
  function persist() {
    if (dirty) return;
    dirty = true;
    writing = writing.then(async () => {
      await mkdir(/* turbopackIgnore: true */ dir,{recursive:true,mode:0o700});
      dirty = false;
      const temp = file+"."+randomUUID();
      const payload = JSON.stringify({day:currentDay,results:[...cache]});
      await writeFile(/* turbopackIgnore: true */ temp,payload,{encoding:"utf8",mode:0o600});
      await rename(/* turbopackIgnore: true */ temp, /* turbopackIgnore: true */ file);
    }).catch(() => {
      dirty = false;
      console.warn("Daily career signals are available in memory only.");
    });
  }

  function pump() {
    refreshDay();
    while (waiting.size && running.size < 4 && cache.size + running.size < limit) {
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
    catch { result = hiringState("unavailable", stamp); }
    if (day === currentDay) {
      cache.set(item.key,result);
      persist();
    }
    running.delete(item.key);
    pump();
  }

  async function lookup(tasks: readonly Task[]) {
    await (ready ??= restore());
    refreshDay();
    const byCompany = new Map<string,TaskHiring>();
    const items = tasks.map(companyItem).filter((x): x is Item => x !== null).sort((a,b) => a.due - b.due);
    const todayEnd = Date.parse(currentDay + "T23:59:59.999+03:00");
    for (const item of items) {
      if (byCompany.has(item.id)) continue;
      const saved = cache.get(item.key);
      if (saved) { byCompany.set(item.id,saved); continue; }
      // Reserve the budget for work due today or earlier, including follow-ups.
      if (item.due > todayEnd) continue;
      if (!waiting.has(item.key) && !running.has(item.key)) {
        if (cache.size + waiting.size + running.size >= limit) {
          byCompany.set(item.id,hiringState("unavailable"));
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
  return {lookup, idle};
}

let daily: ReturnType<typeof createTaskHiring> | undefined;
export async function taskHiring(tasks: readonly Task[]) {
  if (!tasks.length || process.env.DEMO_MODE === "true" || process.env.NODE_TEST_CONTEXT ||
      process.env.SDR_DAILY_CAREERS === "false") return new Map<string,TaskHiring>();
  return (daily ??= createTaskHiring()).lookup(tasks);
}
