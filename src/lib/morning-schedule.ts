import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

const directory = () => join(process.env.SDR_WORKSPACE_DIR || "/app/data/workspace", "morning");
const ownerSummary = z.object({
  callable: z.int().nonnegative().nullable(),
  added: z.int().nonnegative(),
  reason: z.enum(["ready", "inventory", "limit", "verification", "uncertain"]),
});
const results = z.object({ marita: ownerSummary, daniel: ownerSummary });
const status = z.object({
  day: z.iso.date(),
  state: z.enum(["running", "finished", "failed"]),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().optional(),
  results: results.optional(),
}).refine(s => (s.state === "finished") === !!s.results && (s.state === "running") === !s.finishedAt);
export type MorningStatus = z.infer<typeof status>;

// The rollout day already has a manually prepared queue.
export const firstMorning = "2026-12-15";
export function morningActive() {
  return Boolean((globalThis as typeof globalThis & { __sdrMorning?: unknown }).__sdrMorning);
}

export function morningEnabled() {
  return process.env.NODE_ENV === "production" && process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.SDR_MORNING_QUEUE === "1" && process.env.DEMO_MODE !== "true" &&
    !!process.env.HUBSPOT_PRIVATE_APP_TOKEN?.trim();
}

export async function readMorningStatus(day: string, dir = directory()): Promise<MorningStatus | null> {
  if (!z.iso.date().safeParse(day).success) return null;
  try {
    const json = await readFile(/* turbopackIgnore: true */ join(dir, day + ".json"), "utf8");
    const saved = status.parse(JSON.parse(json));
    return saved.day === day ? saved : null;
  } catch {
    // Missing or unreadable coverage is unknown. Never infer zero from it.
    return null;
  }
}

async function publish(dir: string, summary: MorningStatus) {
  const file = join(dir, summary.day + ".json");
  const pending = file + "." + randomUUID() + ".tmp";
  await writeFile(/* turbopackIgnore: true */ pending, JSON.stringify(summary), {flag:"wx",mode:0o600});
  await rename(/* turbopackIgnore: true */ pending, /* turbopackIgnore: true */ file);
}

const localTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Riyadh", year:"numeric", month:"2-digit", day:"2-digit",
  hourCycle:"h23", hour:"2-digit", minute:"2-digit",
});

// The injected job is the only path to CRM. A test tick cannot default to live writes.
export async function ensureMorningQueue(run: (day: string) => Promise<unknown>, dir = directory(), clock = () => new Date()) {
  const start = clock();
  const parts = Object.fromEntries(localTime.formatToParts(start).map(p => [p.type, p.value]));
  const day = [parts.year, parts.month, parts.day].join("-");
  const minute = Number(parts.hour) * 60 + Number(parts.minute);
  if (new Date(day).getUTCDay() > 4 || minute < 6 * 60 + 10 || minute > 7 * 60 + 15) return;

  await mkdir(/* turbopackIgnore: true */ dir, {recursive:true,mode:0o700});
  try {
    // Keep the claim even on failure or restart. A write may have reached HubSpot.
    await mkdir(/* turbopackIgnore: true */ join(dir, day + ".lock"), {mode:0o700});
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return;
    throw error;
  }

  const base = {day, startedAt:start.toISOString()};
  await publish(dir, {...base, state:"running"});
  try {
    const summary = results.parse(await run(day));
    await publish(dir, {...base, state:"finished", finishedAt:clock().toISOString(), results:summary});
  } catch {
    await publish(dir, {...base, state:"failed", finishedAt:clock().toISOString()});
    console.warn("Morning queue could not verify coverage for", day);
  }
}

export function startMorningSchedule() {
  const runtime = globalThis as typeof globalThis & { __sdrMorning?: ReturnType<typeof setInterval> };
  if (!morningEnabled() || runtime.__sdrMorning) return;
  const tick = () => {
    if (localTime.format(new Date()).slice(0,10) < firstMorning) return;
    void ensureMorningQueue(async day => {
      const { runMorning } = await import("./morning-fill.ts");
      const { workspaceTasks } = await import("./workspace-tasks.ts");
      return runMorning(workspaceTasks, day);
    }).catch(() => console.warn("Morning queue storage unavailable"));
  };
  runtime.__sdrMorning = setInterval(tick, 60_000);
  runtime.__sdrMorning.unref();
  tick();
}
