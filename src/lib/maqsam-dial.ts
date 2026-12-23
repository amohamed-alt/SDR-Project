import { reviewTaskNote } from "./prep-eligibility.ts";
import { supportsTaskCall } from "./workspace-call-source.ts";
import { hasWorkContact } from "./work-contact.ts";
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { WorkspaceTask } from "./workspace-task-types.ts";
import { SDR_OWNERS, type SdrKey } from "./sdr-owners.ts";
import { MAQSAM_AGENT_DEFAULTS, MAQSAM_CALLS_API, maqsamAuthorization } from "./maqsam-agent.mjs";
import { maqsamPhone } from "./maqsam-phone.ts";

type Environment = Record<string, string | undefined>;
type CallTask = Pick<WorkspaceTask, "id" | "owner" | "type" | "subject" | "context" | "companyId" | "contactOnly" | "insights" | "workspaceStop" | "status" | "contactId" | "phone" | "country" | "doNotContact" | "workspaceChannels" | "trials" | "ownershipConflict" | "ownershipReason">;
type Dependencies = {
  actor: () => SdrKey | "manager" | null;
  lookup: (owner: SdrKey, taskId: string) => Promise<CallTask | null>;
  env?: Environment;
  fetchImpl?: typeof fetch;
};
type DialRequest = { owner: string; taskId: string; contactId: string; companyId: string; phone: string };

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

function attemptKey(task: Pick<CallTask,"owner"|"id"|"contactId"|"contactOnly">, phone: string, authorization: string) {
  // Keep historical company receipts readable, but never move a contact-only
  // receipt onto a company that appeared after this dial was dispatched.
  const scope = [task.owner,task.id,task.contactId,phone];
  if (task.contactOnly) scope.push("contact-only");
  return createHmac("sha256",authorization).update(JSON.stringify(scope)).digest("hex");
}

const cooldown=90_000, lifetime=30*60_000;
type Reservation = {time:number; fingerprint:string; person?:string; attempt?:string; accepted?:boolean; sealed?:string};
type Prior = "accepted" | "same-number" | "same-contact" | "uncertain" | "another-request";
const remaining = (at:number,now=Date.now())=>Math.max(0, Math.min(90,Math.ceil((at+cooldown-now)/1000)));
const journalPath = (owner:SdrKey,env:Environment)=>path.join(env.SDR_WORKSPACE_DIR || "/app/data/workspace",owner+".dial");
const dialAuth = (env:Environment)=>maqsamAuthorization(env.MAQSAM_BASIC_AUTH?.trim(),env.MAQSAM_ACCESS_KEY?.trim(),env.MAQSAM_ACCESS_SECRET?.trim());
const phoneKey = (phone:string,auth:string)=>createHmac("sha256",auth).update(phone).digest("hex");

// Keep the latest record at the top level for rolling upgrades. Retain other
// recent destinations so an intervening B call cannot bypass A's cooldown.
function history(file:string, now:number):Reservation[] {
  try {
    const {previous=[], ...latest}=JSON.parse(readFileSync(/* turbopackIgnore: true */ file,"utf8"));
    if(!Array.isArray(previous))throw Error("Invalid reservation history");
    const rows=[latest,...previous];
    if(rows.some(r=>!Number.isSafeInteger(r?.time)||typeof r.fingerprint!=="string"||
        (r.accepted!==undefined&&typeof r.accepted!=="boolean")))throw Error("Invalid reservation");
    return rows.filter(r=>now-r.time<=lifetime);
  } catch(error) {
    if ((error as NodeJS.ErrnoException).code==="ENOENT")return [];
    throw error;
  }
}

// A pending dial is enough to hold a company back from redistribution,
// even before Maqsam has delivered a final call record to the sync worker.
export function hasRecentDial(phones:string[],env:Environment=process.env,now=Date.now()) {
  const auth=dialAuth(env);
  if(!auth||!phones.length)return false;
  const keys=new Set(phones.map(phone=>phoneKey(phone,auth)));
  return (Object.keys(SDR_OWNERS) as SdrKey[]).some(owner=>
    history(journalPath(owner,env),now).some(row=>keys.has(row.fingerprint)));
}

// Lock only for the synchronous read/modify/rename, never across network I/O.
function update(file:string, edit:(rows:Reservation[])=>boolean) {
  mkdirSync(/* turbopackIgnore: true */ path.dirname(file),{recursive:true,mode:0o700});
  const next=file+".next";
  const lock=()=>writeFileSync(/* turbopackIgnore: true */ next,"",{flag:"wx",mode:0o600});
  try { lock(); } catch(error) {
    if((error as NodeJS.ErrnoException).code!=="EEXIST" ||
       Date.now()-statSync(/* turbopackIgnore: true */ next).mtimeMs<cooldown)throw error;
    unlinkSync(/* turbopackIgnore: true */ next);
    lock();
  }
  let renamed=false;
  try {
    const rows=history(file,Date.now());
    if(!edit(rows))return;
    if(!rows.length){unlinkSync(/* turbopackIgnore: true */ file);return;}
    const [latest,...previous]=rows;
    writeFileSync(/* turbopackIgnore: true */ next,JSON.stringify({...latest,previous}));
    renameSync(/* turbopackIgnore: true */ next,/* turbopackIgnore: true */ file);
    renamed=true;
  }finally{
    if(!renamed)unlinkSync(/* turbopackIgnore: true */ next);
  }
}

// Bind the encrypted receipt to the owner, attempt, destination and start time.
function receiptKey(auth:string, owner:SdrKey, row:Reservation) {
  return createHmac("sha256",auth).update(JSON.stringify(["dial-v1",owner,row.time,row.fingerprint,row.attempt])).digest();
}
function seal(auth:string,task:CallTask,row:Reservation,referenceId:string) {
  const nonce=randomBytes(12);
  const cipher=createCipheriv("aes-256-gcm",receiptKey(auth,task.owner,row),nonce);
  const data=cipher.update(JSON.stringify([task.id,task.contactId,referenceId,task.contactOnly]),"utf8");
  return Buffer.concat([nonce,data,cipher.final(),cipher.getAuthTag()]).toString("base64url");
}
function unseal(auth:string,owner:SdrKey,row:Reservation,phone:string) {
  if(!row.sealed||!row.accepted||!row.attempt)return null;
  const bytes=Buffer.from(row.sealed,"base64url");
  const decipher=createDecipheriv("aes-256-gcm",receiptKey(auth,owner,row),bytes.subarray(0,12));
  decipher.setAuthTag(bytes.subarray(-16));
  const [id,contactId,referenceId,contactOnly]=JSON.parse(Buffer.concat([decipher.update(bytes.subarray(12,-16)),decipher.final()]).toString("utf8"));
  if(!/^\d{1,32}$/.test(id)||!contactId||typeof referenceId!=="string"||!referenceId||
     row.attempt!==attemptKey({owner,id,contactId,contactOnly},phone,auth))return null;
  return {taskId:String(id),referenceId};
}

export function acceptedDialReceipt(task:CallTask,env:Environment=process.env,now=Date.now()):{time:number;referenceId?:string}|null {
  if(!Object.hasOwn(SDR_OWNERS,task.owner))return null;
  const auth=dialAuth(env),phone=maqsamPhone(task.phone,task.country);
  if(!auth||!phone||!task.contactId)return null;
  try {
    const attempt=attemptKey(task,phone,auth);
    const row=history(journalPath(task.owner,env),now).find(r=>r.attempt===attempt);
    if(!row?.accepted||row.time>now||row.fingerprint!==phoneKey(phone,auth))return null;
    if(!row.sealed)return {time:row.time}; // Legacy, usable only for checking an existing CRM entry.
    const receipt=unseal(auth,task.owner,row,phone);
    return receipt?{time:row.time,referenceId:receipt.referenceId}:null;
  } catch { return null; }
}

export function acceptedDialTime(task:CallTask,env:Environment=process.env,now=Date.now()) {
  return acceptedDialReceipt(task,env,now)?.time??null;
}

export function recentDialTask(owner:SdrKey,phone:string,timestampMs:number,referenceId:string,
  env:Environment=process.env,now=Date.now()):string|null {
  if(!Object.hasOwn(SDR_OWNERS,owner)||!Number.isSafeInteger(timestampMs)||timestampMs<now-lifetime||!referenceId)return null;
  const auth=dialAuth(env),normalized=maqsamPhone(/^\d{8,15}$/.test(phone)?"+"+phone:phone);
  if(!auth||!normalized)return null;
  try {
    const fingerprint=phoneKey(normalized,auth);
    const matches=history(journalPath(owner,env),now)
      .filter(r=>r.accepted&&r.time<=now&&Math.abs(timestampMs-r.time)<=15_000&&r.fingerprint===fingerprint)
      .map(r=>unseal(auth,owner,r,normalized)).filter(receipt=>receipt?.referenceId===referenceId);
    return matches.length===1?matches[0]!.taskId:null;
  } catch { return null; }
}

function reserve(file:string,task:CallTask,phone:string,auth:string) {
  // One rep and their manager may have different tasks open for the same
  // contact. Protect both numbers without moving receipts across tasks.
  const person=createHmac("sha256",auth).update(JSON.stringify(["person",task.owner,task.contactId])).digest("hex");
  const entry={time:Date.now(),person,fingerprint:phoneKey(phone,auth),attempt:attemptKey(task,phone,auth)};
  const blocked:{prior?:Prior;retryAfterSeconds:number}={retryAfterSeconds:0};
  update(file,rows=>{
    const active=rows.filter(r=>remaining(r.time,entry.time)>0);
    const same=active.find(r=>r.fingerprint===entry.fingerprint);
    const alternate=active.find(r=>r.accepted&&r.person===person&&r.fingerprint!==entry.fingerprint);
    const pending=active.find(r=>!r.accepted);
    if(same||pending||alternate){
      blocked.prior=!same?(pending?"another-request":"same-contact"):!same.accepted?"uncertain":same.attempt===entry.attempt?"accepted":"same-number";
      blocked.retryAfterSeconds=Math.max(same?remaining(same.time,entry.time):0,pending?remaining(pending.time,entry.time):0,
        alternate?remaining(alternate.time,entry.time):0);
      return false;
    }
    rows.unshift(entry);
    return true;
  });
  return {
    blocked:blocked.prior?blocked:null,
    retryAfterSeconds:()=>remaining(entry.time),
    finish(referenceId?:string){
      update(file,rows=>{
        const index=rows.findIndex(r=>r.time===entry.time&&r.attempt===entry.attempt);
        if(index===-1||rows[index].accepted)throw Error("Reservation changed");
        if(referenceId)rows[index]={...entry,accepted:true,sealed:seal(auth,task,entry,referenceId)};
        else rows.splice(index,1);
        return true;
      });
    },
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

export type MaqsamDialResult = "forbidden" | "demo" | "task" | "ownership" | "phone" | "recent" | "uncertain" | "accepted" | ReturnType<typeof rejection>;
type DialResponse = {code:MaqsamDialResult;retryAfterSeconds?:number;prior?:Prior};

export async function dialWorkspaceTask(input:DialRequest,deps:Dependencies) {
  return (await dialWorkspaceTaskDetailed(input,deps)).code;
}

// https://portal.maqsam.com/docs/v3/calls — Create requires an open, logged-in dialer.
export async function dialWorkspaceTaskDetailed(
  input: DialRequest, { actor, lookup, env = process.env, fetchImpl = fetch }: Dependencies,
):Promise<DialResponse> {
  const owner = actor();
  if (!owner || owner === "manager" || owner !== input.owner || !Object.hasOwn(SDR_OWNERS, owner)) return {code:"forbidden"};
  if (env.DEMO_MODE === "true") return {code:"demo"};
  if (!/^\d{1,32}$/.test(input.taskId)) return {code:"task"};
  const email = agentEmail(owner, env);
  const authorization = dialAuth(env);
  if (!email || !authorization) return {code:"configuration"};

  const task = await lookup(owner, input.taskId);
  if (actor() !== owner) return {code:"forbidden"};
  // A shared switchboard can keep the same number after a relink. Match the
  // displayed identities to the fresh CRM read before reserving any dial.
  if (!task || task.id !== input.taskId || task.owner !== owner || !hasWorkContact(task) ||
      task.contactId !== input.contactId || task.companyId !== input.companyId) return {code:"ownership"};
  // Follow-ups can inherit a connected call. A deliberate new dial still
  // needs an open, unrestricted task and a fresh reservation below.
  if (!supportsTaskCall(task) || reviewTaskNote(task) || task.workspaceStop ||
      !["NOT_STARTED", "IN_PROGRESS", "WAITING", "DEFERRED"].includes(task.status) ||
      task.doNotContact !== false || task.workspaceChannels?.call ||
      task.trials?.wrong || task.trials?.replied || task.trials?.exhausted || task.trials?.evidenceUnavailable) return {code:"task"};
  const phone = maqsamPhone(task.phone, task.country);
  if (!phone || phone !== input.phone) return {code:"phone"};

  const intent = reserve(journalPath(owner,env),task,phone,authorization);
  if (intent.blocked) return {code:"recent",...intent.blocked};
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
      intent.finish();
      return {code:rejection(response.status, payload?.message)};
    }
    const reference = payload?.call?.referenceId;
    if (response.status !== 200 || payload?.error || payload?.message !== "success" ||
        !((typeof reference === "string" && reference.trim()) || (Number.isSafeInteger(reference) && reference > 0)))
      return {code:"uncertain",retryAfterSeconds:intent.retryAfterSeconds()};
    intent.finish(String(reference).trim());
    return {code:"accepted",retryAfterSeconds:intent.retryAfterSeconds()};
  } catch {
    return {code:"uncertain",retryAfterSeconds:intent.retryAfterSeconds()};
  }
}
