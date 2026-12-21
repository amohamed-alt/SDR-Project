import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { calendarOrganizer } from "./calendar-organizers.ts";
import { danielEvalufyEmail, danielTalenteraEmail, pinnedGoogleEmail } from "./workspace-identities.ts";
import { workGoogleClient } from "./work-google-client.ts";
import { schedulerEmail, privateBriefText } from "./workspace-scheduler.ts";
import { checkMailRecipient, requireVerifiedMailbox } from "./workspace-verification.ts";
import { FollowupTaskError } from "./rm-task-journal.ts";
import { openWorkspace, sealWorkspace } from "./workspace-sealed.ts";
import { SDR_OWNERS, type SdrKey } from "./sdr-owners.ts";
import {mailFileName,readReviewTicket,sealReviewTarget,validMailTarget} from "./mail-review-ref.ts";
import type {EmailCheck} from "./workspace-email-log.ts";
import { channelBlocked } from "./channel-preferences.ts";
import { hasWorkContact } from "./work-contact.ts";
import type { WorkspaceTask, WorkspaceTasksResponse } from "./workspace-task-types.ts";

export const gmailCookie = "sdr_gmail_grant";
export const gmailCookieOptions = {
  sameSite:"lax", secure:true, httpOnly:true, path:"/api/google/callback", maxAge:600,
} as const;
export const gmailPrefix = "sdr-gmail-v1.";
const scope = "https://www.googleapis.com/auth/gmail.send";
const dir = () => join(process.env.SDR_WORKSPACE_DIR || "/app/data/workspace","gmail");
type Mailbox = SdrKey | "abdullah";
// true keeps the existing signed Daniel Evalufy flow compatible with open consents.
type Alternate = boolean | "talentera";
type ReturnRep = "marita" | "daniel";
export const hasManagerMailbox = (owner:SdrKey):owner is ReturnRep => owner==="marita" || owner==="daniel";
const file = (owner:Mailbox) => join(dir(),owner+".enc");
const sha = (s:string) => createHash("sha256").update(s).digest("base64url");
const conflict = () => new FollowupTaskError("Check Gmail’s Sent folder. A previous send for this task is pending or already recorded.");

function config(owner:Mailbox,alternate:Alternate=false) {
  if ((owner!=="abdullah" && !Object.hasOwn(SDR_OWNERS,owner)) || process.env.DEMO_MODE==="true") return null;
  if (alternate && owner!=="daniel") return null;
  const identity = calendarOrganizer(owner);
  const email = alternate==="talentera" ? danielTalenteraEmail() : alternate ? danielEvalufyEmail() :
    (owner==="zein" || owner==="ursula" ? pinnedGoogleEmail(owner) :
    process.env[identity.emailEnvironmentVariable]?.trim() || identity.email).toLowerCase();
  const oauth = workGoogleClient(email);
  if (!oauth) return null;
  const { client, secret } = oauth;
  const redirect = process.env.GOOGLE_REDIRECT_URI?.trim();
  const raw = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY?.trim() || "";
  const master = Buffer.from(raw,/^[a-f0-9]{64}$/i.test(raw)?"hex":"base64");
  if (!schedulerEmail(email) || !redirect || master.length!==32 || !URL.canParse(redirect)) return null;
  const url = new URL(redirect);
  if (url.protocol!=="https:" || url.pathname!==gmailCookieOptions.path || url.search || url.hash || url.password || url.username) return null;
  const key = createHmac("sha256",master).update([gmailPrefix,owner,email,client,redirect].join("|")).digest();
  return { owner,email,client,secret,redirect,key,alternate };
}
type Settings = NonNullable<ReturnType<typeof config>>;
function signedState(c:Settings, verifier:string, delegate:boolean, expires:string, worklist?:ReturnRep) {
  const id = worklist ? "abdullah-"+worklist :
    c.alternate==="talentera" ? "daniel-talentera" : c.alternate ? "daniel-evalufy" : c.owner;
  const data = gmailPrefix+[id,delegate?"1":"0",expires].join(".");
  return data+"."+createHmac("sha256",c.key).update(data+"|"+verifier).digest("base64url");
}
export function startGmail(owner:Mailbox, delegate:boolean, alternate:Alternate=false, worklist?:ReturnRep) {
  if (owner==="abdullah" && (delegate || alternate)) return null;
  if (worklist && (owner!=="abdullah" || !hasManagerMailbox(worklist))) return null;
  const c = config(owner,alternate);
  if (!c) return null;
  const verifier = randomBytes(32).toString("base64url");
  const state = signedState(c,verifier,delegate,String(Date.now()+gmailCookieOptions.maxAge*1000),worklist);
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id:c.client, redirect_uri:c.redirect, response_type:"code", state, scope:"openid email "+scope,
    login_hint:c.email, access_type:"offline", prompt:"consent select_account",
    code_challenge:sha(verifier), code_challenge_method:"S256",
  }).toString();
  return { url, verifier };
}
export function gmailGrant(state:string, verifier:string) {
  const [,id,flag,exp] = state.split(".");
  const evalufy=id==="daniel-evalufy";
  const talentera=id==="daniel-talentera";
  const worklist:ReturnRep|undefined=id==="abdullah-daniel"?"daniel":id==="abdullah-marita"?"marita":undefined;
  const owner:Mailbox|undefined = id==="abdullah" || worklist ? "abdullah" :
    evalufy || talentera ? "daniel" : (Object.keys(SDR_OWNERS) as SdrKey[]).find(key=>key===id);
  if (owner==="abdullah" && flag!=="0") return null;
  if (!owner || !/^\d{13}$/.test(exp) || Number(exp)<=Date.now() || !/^[\w-]{43}$/.test(verifier)) return null;
  const c = config(owner,talentera?"talentera":evalufy);
  if (!c) return null;
  const expected = Buffer.from(signedState(c,verifier,flag==="1",exp,worklist)), given=Buffer.from(state);
  return given.length===expected.length && timingSafeEqual(given,expected)
    ? {owner,delegate:flag==="1",...(evalufy && {evalufy:true}),...(talentera && {talentera:true}),...(worklist && {worklist})} : null;
}
async function safeJson(url:string, init:RequestInit) {
  const response = await fetch(url,{...init,signal:AbortSignal.timeout(12000),cache:"no-store",redirect:"error"});
  if (!response.ok) throw Error("Google request unsuccessful");
  return await response.json() as Record<string,unknown>;
}
async function token(c:Settings, fields:Record<string,string>) {
  const data = await safeJson("https://oauth2.googleapis.com/token", {
    method:"POST", body:new URLSearchParams({client_id:c.client,client_secret:c.secret,...fields}),
  });
  if (typeof data.access_token!=="string" || !data.access_token ||
      typeof data.scope!=="string" || !data.scope.split(/\s+/).includes(scope)) throw Error("Gmail consent required");
  return { access:data.access_token, refresh:data.refresh_token };
}
async function atomicWrite(path:string, value:string) {
  const tmp = path+"."+randomBytes(12).toString("hex");
  await writeFile(/* turbopackIgnore: true */ tmp,value,{flag:"wx",mode:0o600});
  await rename(/* turbopackIgnore: true */ tmp,/* turbopackIgnore: true */ path);
}
export async function connectGmail(state:string, verifier:string, code:string) {
  const grant = gmailGrant(state,verifier);
  const c = grant && config(grant.owner,grant.talentera?"talentera":grant.evalufy);
  if (!grant || !c || !code || code.length>4096) throw Error("Invalid Gmail authorization");
  const {access,refresh} = await token(c,{
    grant_type:"authorization_code",code,redirect_uri:c.redirect,code_verifier:verifier,
  });
  const user = await safeJson("https://www.googleapis.com/oauth2/v2/userinfo",{headers:{Authorization:"Bearer "+access}});
  if (user.verified_email!==true || typeof user.email!=="string" || user.email.toLowerCase()!==c.email ||
      typeof refresh!=="string" || !refresh || !gmailGrant(state,verifier)) throw Error("Account verification failed");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm",c.key,iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify({refresh,delegated:grant.delegate})),cipher.final()]);
  await mkdir(/* turbopackIgnore: true */ dir(),{recursive:true,mode:0o700});
  await atomicWrite(file(c.owner),[iv,cipher.getAuthTag(),encrypted].map(x=>x.toString("base64url")).join("."));
}
async function readGrant(c:Settings) {
  try {
    const raw = await readFile(/* turbopackIgnore: true */ file(c.owner),"utf8");
    const [iv,tag,data] = raw.split(".").map(x=>Buffer.from(x,"base64url"));
    if (tag.length!==16 || iv.length!==12) return null;
    const cipher = createDecipheriv("aes-256-gcm",c.key,iv);
    cipher.setAuthTag(tag);
    const {refresh,delegated} = JSON.parse(Buffer.concat([cipher.update(data),cipher.final()]).toString());
    if (typeof refresh!=="string" || !refresh || typeof delegated!=="boolean") return null;
    return {refresh,delegated,version:sha(raw)};
  } catch { return null; }
}
export async function gmailStatus(owner:Mailbox, manager:boolean) {
  const primary=config(owner), evalufy=owner==="daniel" ? config(owner,true) : null;
  const talentera=owner==="daniel" ? config(owner,"talentera") : null;
  let c=primary??talentera??evalufy;
  let grant=null;
  for(const candidate of [primary,talentera,evalufy]){
    if(!candidate)continue;
    grant=await readGrant(candidate);
    if(grant){c=candidate;break;}
  }
  return {configured:!!c,email:c?.email || "",connected:!!grant,delegated:!!grant?.delegated,
    ...(!manager && (evalufy||talentera) && {primaryEmail:primary?.email}),
    ...(!manager && evalufy && {evalufyEmail:evalufy.email}),
    ...(!manager && talentera && {talenteraEmail:talentera.email}),
    canSend:!!grant && (!manager || grant.delegated)};
}
export async function disconnectGmail(owner:Mailbox) {
  await rm(/* turbopackIgnore: true */ file(owner),{force:true});
}

type Message = {taskId:string;contactId:string;companyId:string;from:string;to:string;subject:string;body:string;confirm:true};
function rawMail(m:Message) {
  // Fold long Unicode subjects on code point boundaries, keeping encoded words under 75 bytes.
  const chunks:string[]=[];
  let current="";
  for (const character of m.subject) {
    if (Buffer.byteLength(current+character)>42) {chunks.push(current);current="";}
    current+=character;
  }
  chunks.push(current);
  const subject=chunks.map(part=>"=?UTF-8?B?"+Buffer.from(part).toString("base64")+"?=").join("\r\n ");
  const body=Buffer.from(m.body.replace(/\r\n?|\n/g,"\r\n")).toString("base64").match(/.{1,76}/g)?.join("\r\n");
  return Buffer.from(["From: "+m.from,"To: "+m.to,"Subject: "+subject,"MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',"Content-Transfer-Encoding: base64","",body,""].join("\r\n")).toString("base64url");
}
type Delivery = {fingerprint:string; contact?:string; trial?:string; messageId?:string; sentAt?:string; logged?:boolean; pendingLog?:string;
  owner?:SdrKey; reviewPointer?:string; startedAt?:string};
type Target=Pick<Message,"taskId"|"contactId"|"companyId">;
const logContext=(owner:SdrKey,taskId:string,r:Delivery)=>JSON.stringify(["gmail-log",owner,taskId,r.contact,r.fingerprint,r.messageId,r.sentAt]);
const trialKey=(t:WorkspaceTask)=>sha([t.owner,t.id,t.contactId,t.companyId,t.phone].join("|"));
const receiptPath=(owner:SdrKey,taskId:string)=>join(dir(),mailFileName(owner,taskId));
// A contact-only send remains visible after research links the company.
// Never transfer a company-bound receipt to another company or contact.
function matchesReceipt(row:Delivery,owner:SdrKey,target:Target){
  return (row.owner===undefined||row.owner===owner) && validMailTarget(target) &&
    (row.contact===sha([target.contactId,target.companyId].join("/")) ||
     (target.companyId!=="" && row.contact===sha([target.contactId,""].join("/"))));
}
export async function gmailSentAt(owner:SdrKey,taskId:string,contactId:string,companyId:string):Promise<string|null> {
  try {
    const receipt:Delivery=JSON.parse(await readFile(/* turbopackIgnore: true */ receiptPath(owner,taskId),"utf8"));
    return matchesReceipt(receipt,owner,{taskId,contactId,companyId}) && receipt.messageId &&
      receipt.sentAt && Number.isFinite(Date.parse(receipt.sentAt)) ? receipt.sentAt : null;
  } catch(e) {
    if ((e as NodeJS.ErrnoException).code==="ENOENT") return null;
    throw new FollowupTaskError("Could not confirm the Gmail receipt. Check Gmail before retrying.");
  }
}
type MailDeps = {
  onVerification?:(task:WorkspaceTask,verdict:Awaited<ReturnType<typeof requireVerifiedMailbox>>)=>Promise<unknown>;
  lookup:(owner:SdrKey,taskId:string)=>Promise<WorkspaceTask|null>;
  recordTrial?:(task:WorkspaceTask,event:{id:string;kind:"email";at:number})=>Promise<void>;
  log:(email:Omit<Message,"confirm">&{owner:SdrKey;messageId:string;sentAt:string})=>Promise<boolean>;
};
async function receiptFor(owner:SdrKey,target:Target){
  try{
    const row:Delivery=JSON.parse(await readFile(/* turbopackIgnore: true */ receiptPath(owner,target.taskId),"utf8"));
    if(!matchesReceipt(row,owner,target))return null;
    return row;
  }catch(error){
    if((error as NodeJS.ErrnoException).code==="ENOENT")return null;
    throw conflict();
  }
}
type ReceiptState = NonNullable<WorkspaceTask["mailReceipt"]>;
function receiptState(row:Delivery):ReceiptState{
  if(typeof row.messageId!=="string"||!row.messageId.trim()||typeof row.sentAt!=="string"||
    !Number.isFinite(Date.parse(row.sentAt)))return "uncertain";
  if(row.logged===true)return "logged";
  if(row.logged!==undefined&&row.logged!==false)return "review";
  return typeof row.pendingLog==="string"&&row.pendingLog.length<180000&&
    /^[\w-]{16}\.[\w-]{22}\.[\w-]+$/.test(row.pendingLog)?"retry":"review";
}
export async function deliveryStatus(owner:SdrKey,target:Target){
  const row=await receiptFor(owner,target);
  return row?receiptState(row):null;
}

// Only the already-authorised task page is checked. Use local receipts, never
// read a mailbox or expose a message, message ID, sender, grant or sealed log.
export async function withMailReceipts(page:WorkspaceTasksResponse):Promise<WorkspaceTasksResponse>{
  const tasks=await Promise.all(page.tasks.map(async(task):Promise<WorkspaceTask>=>{
    if(task.owner!==page.owner||!hasWorkContact(task)||
       task.workspaceStop||channelBlocked(task,"email")||
       !["NOT_STARTED","IN_PROGRESS","WAITING","DEFERRED"].includes(task.status))return task;
    const receipt=await deliveryStatus(task.owner,{
      taskId:task.id,contactId:task.contactId,companyId:task.companyId
    }).catch(()=>"uncertain" as const);
    return receipt?{...task,mailReceipt:receipt}:task;
  }));
  return {...page,tasks};
}

type CheckedMail=Parameters<MailDeps["log"]>[0];

function openPending(owner:SdrKey,target:Target,row:Delivery):CheckedMail{
  if(!row.messageId||!row.sentAt||receiptState(row)!=="retry"||!row.pendingLog)throw conflict();
  const m=openWorkspace(logContext(owner,target.taskId,row),row.pendingLog) as Message;
  if(m.taskId!==target.taskId||m.contactId!==target.contactId||(m.companyId!==""&&m.companyId!==target.companyId)||
    row.contact!==sha([m.contactId,m.companyId].join("/"))||
    sha([m.contactId,m.companyId,rawMail(m)].join("|"))!==row.fingerprint)throw conflict();
  return {...m,owner,messageId:row.messageId,sentAt:row.sentAt};
}

const acknowledged=(result:Delivery)=>JSON.stringify({...result,logged:true,pendingLog:undefined,reviewPointer:undefined});

export async function inspectGmailReceipt(ticket:string,inspect:(email:CheckedMail)=>Promise<EmailCheck>,now=Date.now()){
  const {name,target}=readReviewTicket(ticket,now);
  const path=join(dir(),name);
  const raw=await readFile(/* turbopackIgnore: true */ path,"utf8");
  const row:Delivery=JSON.parse(raw);
  if(!row.owner)throw conflict();
  const status=await inspect(openPending(row.owner,target(row),row));
  if(status==="verified"){
    // Never clobber another repair or acknowledge a changed file.
    if(await readFile(/* turbopackIgnore: true */ path,"utf8")!==raw)throw conflict();
    await atomicWrite(path,acknowledged(row));
  }
  return status;
}

// A log retry has no user-supplied content, access token or Gmail send path.
// logSentEmail rechecks the original task, contact, company and owner in HubSpot.
export async function retryGmailLog(owner:SdrKey,target:Target,log:MailDeps["log"]){
  const row=await receiptFor(owner,target);
  if(!row?.messageId||!row.sentAt)throw conflict();
  if(receiptState(row)==="logged")return {sent:true,logged:true,reused:true};
  const logged=await log(openPending(owner,target,row)).catch(()=>false);
  if(logged)await atomicWrite(receiptPath(owner,target.taskId),acknowledged(row));
  return {sent:true,logged,reused:true};
}
export async function sendGmail(owner:SdrKey, manager:boolean, m:Message, deps:MailDeps) {
  if (!Object.hasOwn(SDR_OWNERS,owner)) throw new FollowupTaskError("Check the task owner.",403);
  // Only a verified live manager can select the manager's own grant.
  // The task and receipt retain their original owner across both sender choices.
  const own=manager && hasManagerMailbox(owner) ? config("abdullah") : null;
  const c=own && m.from===own.email ? own : config(owner,
    owner==="daniel" && m.from===danielTalenteraEmail() ? "talentera" : owner==="daniel" && m.from===danielEvalufyEmail());
  const grant=c && await readGrant(c);
  if (!c || !grant || (manager && c.owner!=="abdullah" && !grant.delegated) || m.from!==c.email || m.confirm!==true)
    throw new FollowupTaskError("Connect the correct Gmail account and check sender permissions.",403);
  if (!validMailTarget(m) ||
      !m.body.trim() || !m.subject.trim() || /[\r\n\0]/.test(m.subject+m.to+m.from))
    throw new FollowupTaskError("Check the recipient and message.",400);
  if (privateBriefText(m.subject) || privateBriefText(m.body))
    throw new FollowupTaskError("Remove the private sales brief before sending.",400);
  let current=await checkMailRecipient(owner,m,deps.lookup);
  const path=receiptPath(owner,m.taskId);
  const raw=rawMail(m);
  const fingerprint=sha([m.contactId,m.companyId,raw].join("|"));
  let prior:Delivery|undefined;
  try { prior=JSON.parse(await readFile(/* turbopackIgnore: true */ path,"utf8")); }
  catch(e) { if ((e as NodeJS.ErrnoException).code!=="ENOENT") throw conflict(); }
  if (prior && (!matchesReceipt(prior,owner,m) || !prior.messageId || !prior.sentAt)) throw conflict();
  if (prior && prior.fingerprint!==fingerprint) {
    // A linked worklist may resubmit an already sent contact-only email.
    // Recover the original sealed payload, never rewrite its associations.
    if (!m.companyId || prior.contact!==sha([m.contactId,""].join("/")) ||
        prior.fingerprint!==sha([m.contactId,"",raw].join("|"))) throw conflict();
    return retryGmailLog(owner,m,deps.log);
  }
  const result:Delivery=prior||{fingerprint,owner,startedAt:new Date().toISOString(),contact:sha([m.contactId,m.companyId].join("/"))};
  if (!prior) {
    const verdict=await requireVerifiedMailbox(m.to,v=>deps.onVerification?.(current,v)??Promise.resolve());
    const access=await token(c,{grant_type:"refresh_token",refresh_token:grant.refresh}).catch(()=>null);
    // Verification may take seconds. Recheck the current CRM address and
    // opt-out flags after any provider round trips, before reserving delivery.
    current=await checkMailRecipient(owner,m,deps.lookup);
    result.trial=trialKey(current);
    if (verdict.expiresAt<=Date.now()) throw new FollowupTaskError("Email verification expired. Review the address again.");
    if (!access || (await readGrant(c))?.version!==grant.version || config(c.owner,c.alternate)?.email!==m.from)
      throw new FollowupTaskError("Gmail authorization changed. Reconnect this mailbox before sending.",409);
    // Persist a single intent before the only non-idempotent network operation.
    try { await writeFile(/* turbopackIgnore: true */ path,JSON.stringify(result),{flag:"wx",mode:0o600}); }
    catch { throw conflict(); }
    try {
      const data=await safeJson("https://gmail.googleapis.com/gmail/v1/users/me/messages/send",{
        method:"POST",headers:{Authorization:"Bearer "+access.access,"Content-Type":"application/json"},body:JSON.stringify({raw}),
      });
      if (typeof data.id!=="string" || !data.id) throw conflict();
      result.messageId=data.id;
      result.sentAt=new Date().toISOString();
      result.pendingLog=sealWorkspace(logContext(owner,m.taskId,result),m);
      result.reviewPointer=sealReviewTarget(owner,m,result);
      await atomicWrite(path,JSON.stringify(result));
    } catch { throw conflict(); }
  }
  // Record only a confirmed Gmail receipt. Event IDs make log retries safe.
  if (result.messageId && result.sentAt && result.trial===trialKey(current)) {
    await deps.recordTrial?.(current,{id:"gmail:"+result.messageId,kind:"email",at:Date.parse(result.sentAt)}).catch(()=>undefined);
  }
  if (prior?.logged) return {sent:true,logged:true,reused:true};
  const {taskId,companyId,contactId,from,to,subject,body}=m;
  result.logged=await deps.log({owner,taskId,companyId,contactId,from,to,subject,body,
    messageId:result.messageId!,sentAt:result.sentAt!}).catch(()=>false);
  if (result.logged) await atomicWrite(path,acknowledged(result)).catch(()=>undefined);
  return {sent:true,logged:result.logged,reused:!!prior};
}
