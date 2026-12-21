import { createHmac, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FollowupTaskError } from "./rm-task-journal.ts";
import { canInvite } from "./workspace-scheduler.ts";
import { hasTaskContact, matchesWorkContact } from "./work-contact.ts";
import type { WorkspaceTask } from "./workspace-task-types.ts";
import type { SdrKey } from "./sdr-owners.ts";

type Recipient = {taskId:string; contactId:string; companyId:string; to:string};
type Lookup = (owner:SdrKey,taskId:string)=>Promise<WorkspaceTask|null>;
const hour = 3600_000;
// Only a fresh positive result can release mail. Uncertain results retry sooner.
const lifetime = {ok: 7*24*hour, invalid: 24*hour, disposable: 24*hour, catch_all: 2*hour, unknown: hour/4, error: 60_000};
type Result = keyof typeof lifetime;
type Verdict = {result: Result; checkedAt: number; expiresAt: number};
const checking = new Map<string,Promise<Verdict>>();
const unavailable = () => new FollowupTaskError("MillionVerifier unavailable. No email sent. Check the verification settings and try again.",503);
const normalize = (value:string) => value.trim().toLowerCase();

export async function checkMailRecipient(owner:SdrKey, m:Recipient, lookup:Lookup) {
  const task = await lookup(owner,m.taskId);
  // A blank ID never authorizes a recipient by itself. A verified company may
  // have been linked during drafting, but the contact must remain the same.
  if (m.companyId==="" && (!task || !matchesWorkContact(task,m.contactId,m.companyId)))
    throw new FollowupTaskError("Check the task and recipient. Refresh the worklist.",400);
  if (!task || !hasTaskContact(task) || task.workspaceStop || task.trials?.wrong || task.trials?.exhausted ||
      task.trials?.replied || task.id!==m.taskId || (m.companyId!=="" && task.companyId!==m.companyId) ||
      !canInvite(task,owner,m.contactId,m.to))
    throw new FollowupTaskError("This task or recipient has changed or cannot be emailed. Refresh the worklist.");
  return task;
}

async function requestResult(email:string, key:string):Promise<Result> {
  try {
    const url = new URL("https://api.millionverifier.com/api/v3/");
    url.search = new URLSearchParams({api:key,email,timeout:"10"}).toString();
    const response = await fetch(url,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(13000)});
    if (!response.ok) return "error";
    const body = await response.json();
    if (body?.livemode!==true || body.error || typeof body.email!=="string" ||
        normalize(body.email)!==email || typeof body.result!=="string" ||
        !Object.hasOwn(lifetime,body.result)) return "error";
    if (body.result==="ok" && body.quality!=="good") return "error";
    return body.result;
  } catch {
    // Never propagate an upstream URL, provider error or raw email.
    return "error";
  }
}

async function fresh(file:string,digest:string):Promise<Verdict|null> {
  try {
    const value=JSON.parse(await readFile(/* turbopackIgnore: true */ file,"utf8"));
    const {result,checkedAt}=value as Verdict;
    const now=Date.now();
    if (value.digest!==digest || typeof result!=="string" || !Object.hasOwn(lifetime,result) ||
        !Number.isSafeInteger(checkedAt) || checkedAt>now || checkedAt+lifetime[result]<=now) return null;
    return {result,checkedAt,expiresAt:checkedAt+lifetime[result]};
  } catch(e) {
    if ((e as NodeJS.ErrnoException).code==="ENOENT") return null;
    throw unavailable();
  }
}

async function checkOrReuse(email:string,key:string,dir:string,digest:string) {
  const file = join(dir,digest+".json"), lock = file+".lock";
  const cached=await fresh(file,digest);
  if (cached) return cached;
  await mkdir(/* turbopackIgnore: true */ dir,{recursive:true,mode:0o700});
  try {
    await writeFile(/* turbopackIgnore: true */ lock,"",{flag:"wx",mode:0o600});
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code!=="EEXIST") throw unavailable();
    if (Date.now()-(await stat(/* turbopackIgnore: true */ lock)).mtimeMs>90_000)
      await rm(/* turbopackIgnore: true */ lock,{force:true});
    throw new FollowupTaskError("Email verification is already in progress. Try again shortly.");
  }
  try {
    const reused=await fresh(file,digest);
    if (reused) return reused;
    const result=await requestResult(email,key);
    const checkedAt=Date.now();
    const tmp=file+"."+randomUUID()+".tmp";
    const entry={digest,result,checkedAt};
    await writeFile(/* turbopackIgnore: true */ tmp,JSON.stringify(entry),{flag:"wx",mode:0o600});
    await rename(/* turbopackIgnore: true */ tmp,/* turbopackIgnore: true */ file);
    return {result,checkedAt,expiresAt:checkedAt+lifetime[result]};
  } finally {
    await rm(/* turbopackIgnore: true */ lock,{force:true});
  }
}

export async function verifyMailbox(address:string) {
  const key=process.env.MILLIONVERIFIER_API_KEY?.trim();
  if (!key || /^API_KEY_FOR_/i.test(key) || process.env.DEMO_MODE==="true") throw unavailable();
  const email=normalize(address);
  const digest=createHmac("sha256",key).update("mv-v3|"+email).digest("hex");
  const dir=join(process.env.SDR_WORKSPACE_DIR || "/app/data/workspace","millionverifier");
  const id=join(dir,digest);
  const prior=checking.get(id);
  if (prior) return prior;
  const promise=checkOrReuse(email,key,dir,digest).catch(e=>{
    throw e instanceof FollowupTaskError ? e : unavailable();
  }).finally(()=>checking.delete(id));
  checking.set(id,promise);
  return promise;
}

export async function requireVerifiedMailbox(address:string, onResult?:(value:Verdict)=>Promise<unknown>) {
  const verdict=await verifyMailbox(address);
  await onResult?.(verdict);
  if (verdict.result!=="ok" || verdict.expiresAt<=Date.now())
    throw new FollowupTaskError("MillionVerifier · "+verdict.result.replace("_"," ")+". No email sent. Check the address before trying again.");
  return verdict;
}
