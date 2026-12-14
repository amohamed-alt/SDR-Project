import { createHmac } from "node:crypto";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { WorkspaceTask } from "./workspace-task-types.ts";
import { SDR_OWNERS, type SdrKey } from "./sdr-owners.ts";
import { MAQSAM_AGENT_DEFAULTS, MAQSAM_CALLS_API, maqsamAuthorization } from "./maqsam-agent.mjs";
import { maqsamPhone } from "./maqsam-phone.ts";

type Environment = Record<string, string | undefined>;
type CallTask = Pick<WorkspaceTask, "id" | "owner" | "type" | "status" | "contactId" | "phone" | "country" | "doNotContact">;
type Dependencies = {
  actor: () => SdrKey | "manager" | null;
  lookup: (owner: SdrKey, taskId: string) => Promise<CallTask | null>;
  env?: Environment;
  fetchImpl?: typeof fetch;
};
type DialRequest = { owner: string; taskId: string; phone: string };

function agentEmail(owner: SdrKey, env: Environment) {
  const emails: Record<SdrKey, string> = {
    marita: env.MAQSAM_TARGET_AGENT_EMAIL || MAQSAM_AGENT_DEFAULTS.marita,
    daniel: env.MAQSAM_DANIEL_AGENT_EMAIL || MAQSAM_AGENT_DEFAULTS.daniel,
    ursula: env.MAQSAM_URSULA_AGENT_EMAIL || "",
    zein: env.MAQSAM_ZEIN_AGENT_EMAIL || "",
  };
  const email = emails[owner].trim().toLowerCase();
  if (!/^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/.test(email)) return "";
  // A duplicate assignment must never place a call on a teammate's dialer.
  if (Object.values(emails).filter(x => x.trim().toLowerCase() === email).length !== 1) return "";
  if ((owner !== "marita" && email === MAQSAM_AGENT_DEFAULTS.marita) ||
      (owner !== "daniel" && email === MAQSAM_AGENT_DEFAULTS.daniel)) return "";
  return email;
}

function attemptKey(task: CallTask, phone: string, authorization: string) {
  return createHmac("sha256",authorization).update(JSON.stringify([task.owner,task.id,task.contactId,phone])).digest("hex");
}

// Only reconcile the most recent accepted request on this exact task. The
// caller supplies neither an agent, a CRM owner nor a timestamp for matching.
export function acceptedDialTime(task: CallTask, env: Environment = process.env, now = Date.now()) {
  if (!Object.hasOwn(SDR_OWNERS,task.owner)) return null;
  const auth = maqsamAuthorization(env.MAQSAM_BASIC_AUTH?.trim(), env.MAQSAM_ACCESS_KEY?.trim(), env.MAQSAM_ACCESS_SECRET?.trim());
  const phone = maqsamPhone(task.phone,task.country);
  if (!auth || !phone || !task.contactId) return null;
  try {
    const file = path.join(env.SDR_WORKSPACE_DIR || "/app/data/workspace", task.owner + ".dial");
    const prior = JSON.parse(readFileSync(/* turbopackIgnore: true */ file,"utf8"));
    if (prior?.accepted === true && Number.isSafeInteger(prior.time) && prior.time <= now &&
        now-prior.time <= 30*60_000 && prior.attempt === attemptKey(task,phone,auth)) {
      return prior.time as number;
    }
  } catch { /* No verifiable receipt. A dial request alone is not a call. */ }
  return null;
}

// Keep one short-lived reservation per agent in the persistent workspace.
// A timeout may mean a real call was already initiated. Never auto-retry it
// or log a CRM outcome. A signed fingerprint avoids storing the phone number.
function reserve(directory: string, actor: SdrKey, phone: string, authorization: string) {
  const file = path.join(directory, actor + ".dial");
  const fingerprint = createHmac("sha256", authorization).update(phone).digest("hex");
  mkdirSync(/* turbopackIgnore: true */ directory, { recursive: true, mode: 0o700 });
  try {
    const prior = JSON.parse(readFileSync(/* turbopackIgnore: true */ file, "utf8"));
    if (!Number.isFinite(prior.time) || typeof prior.fingerprint !== "string") throw Error("Invalid reservation");
    const elapsed = Date.now() - prior.time;
    if (elapsed < 90_000 && (!prior.accepted || prior.fingerprint === fingerprint)) return null;
    unlinkSync(/* turbopackIgnore: true */ file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const entry = { time: Date.now(), fingerprint };
  writeFileSync(/* turbopackIgnore: true */ file, JSON.stringify(entry), { mode: 0o600, flag: "wx" });
  return {
    accepted(task: CallTask) {
      writeFileSync(/* turbopackIgnore: true */ file, JSON.stringify({ ...entry, accepted: true, attempt: attemptKey(task,phone,authorization) }), { mode: 0o600 });
    },
    rejected() { unlinkSync(/* turbopackIgnore: true */ file); },
  };
}

function rejection(status: number, message: unknown) {
  if (status === 401 || status === 403) return "configuration";
  if (status === 429) return "throttled";
  if (typeof message !== "string") return "rejected";
  if (/Agent is not online/i.test(message)) return "offline";
  if (/Agent is busy|Agent is in ACW/i.test(message)) return "busy";
  if (/Agent not found|Agent is inactive|Agent outgoing calls/i.test(message)) return "configuration";
  if (/Phone number is invalid/i.test(message)) return "phone";
  if (/DNCR|do not call|restricted|unallowed country|destination is disabled|premium-rate/i.test(message)) return "restricted";
  if (/need to wait/i.test(message)) return "throttled";
  return "rejected";
}

// https://portal.maqsam.com/docs/v3/calls — Create requires an open, logged-in dialer.
export async function dialWorkspaceTask(
  input: DialRequest, { actor, lookup, env = process.env, fetchImpl = fetch }: Dependencies,
) {
  const owner = actor();
  if (!owner || owner === "manager" || owner !== input.owner || !Object.hasOwn(SDR_OWNERS, owner)) return "forbidden";
  if (env.DEMO_MODE === "true") return "demo";
  if (!/^\d{1,32}$/.test(input.taskId)) return "task";
  const email = agentEmail(owner, env);
  const authorization = maqsamAuthorization(
    env.MAQSAM_BASIC_AUTH?.trim(), env.MAQSAM_ACCESS_KEY?.trim(), env.MAQSAM_ACCESS_SECRET?.trim(),
  );
  if (!email || !authorization) return "configuration";

  const task = await lookup(owner, input.taskId);
  if (actor() !== owner) return "forbidden";
  if (!task || task.id !== input.taskId || task.owner !== owner || task.type !== "CALL" ||
      !["NOT_STARTED", "IN_PROGRESS", "WAITING", "DEFERRED"].includes(task.status) ||
      !task.contactId || task.doNotContact !== false) return "task";
  const phone = maqsamPhone(task.phone, task.country);
  if (!phone || phone !== input.phone) return "phone";

  const intent = reserve(env.SDR_WORKSPACE_DIR || "/app/data/workspace", owner, phone, authorization);
  if (!intent) return "recent";
  try {
    const response = await fetchImpl(MAQSAM_CALLS_API, {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12_000),
      headers: { Authorization: authorization, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      // The destination and agent are both taken from server-owned records.
      // Omit caller so the agent uses the line configured in Maqsam.
      body: new URLSearchParams({ email, phone: phone.slice(1) }).toString(),
    });
    const payload = await response.json().catch(() => null);
    if ([400, 401, 403, 429].includes(response.status)) {
      intent.rejected();
      return rejection(response.status, payload?.message);
    }
    const reference = payload?.call?.referenceId;
    if (response.status !== 200 || payload?.error || payload?.message !== "success" ||
        !((typeof reference === "string" && reference.trim()) || (Number.isSafeInteger(reference) && reference > 0))) return "uncertain";
    intent.accepted(task);
    return "accepted";
  } catch {
    return "uncertain";
  }
}

export type MaqsamDialResult = Awaited<ReturnType<typeof dialWorkspaceTask>>;
