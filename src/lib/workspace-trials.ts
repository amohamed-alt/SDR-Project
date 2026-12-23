import { createHash } from "node:crypto";
import { access, readdir, readFile } from "node:fs/promises";
import {appendJournal} from "./append-journal.ts";
import path from "node:path";
import { z } from "zod";
import type { WorkspaceTask } from "./workspace-task-types.ts";
import { SDR_OWNERS } from "./sdr-owners.ts";
import { evidenceFor, appendLabel, reserveResume } from "./reply-evidence.ts";
import type { ReplyKind } from "./reply-options.ts";
import { summarizeTrials, type Trials } from "./trial-sequence.ts";

type Task = Pick<WorkspaceTask,"owner"|"id"|"contactId"|"companyId"|"phone"|"contactOnly">;
const hasScope = (t:Task) => !!t.contactId && (!!t.companyId || (t.companyId==="" && t.contactOnly===true));
const eventSchema=z.strictObject({at:z.number().int().positive(),
  kind:z.enum(["no_answer","busy","voicemail","connected","wrong_number","email","whatsapp","linkedin","reply","resume"])});
export type TrialEvent=z.infer<typeof eventSchema>;
const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
const folder=(t:Task,root?:string)=>path.join(root??process.env.SDR_WORKSPACE_DIR??"/app/data/workspace","trials",
 digest([t.owner,t.id,t.contactId,t.companyId,t.phone].join("|")));

const pauses=(t:Task,root?:string)=>path.join(root??process.env.SDR_WORKSPACE_DIR??"/app/data/workspace","reply-pauses",
 digest([t.owner,t.contactId,t.companyId].join("|")));

type Transition=Pick<Task,"owner"|"contactId"|"companyId">;
const validTransition=(t:Transition)=>Object.hasOwn(SDR_OWNERS,t.owner)&&
 [t.contactId,t.companyId].every(id=>typeof id==="string"&&/^[1-9]\d{0,19}$/.test(id));
const marker=(t:Omit<Transition,"companyId">,root?:string)=>path.join(root??process.env.SDR_WORKSPACE_DIR??"/app/data/workspace",
 "company-transitions",digest(JSON.stringify([t.owner,t.contactId])));
const destination=(t:Transition)=>digest(JSON.stringify([t.owner,t.contactId,t.companyId]));

// A presence check only avoids an extra HubSpot fetch for ordinary contact
// work. The verified destination must still match before upgrading an editor.
export async function hasTransitionMarker(t:Omit<Transition,"companyId">,directory?:string){
 try { await access(marker(t,directory)); return true; }
 catch(error) {
   if((error as NodeJS.ErrnoException).code==="ENOENT")return false;
   throw error;
 }
}

// Only the auto-linker, after HubSpot acknowledgement, may bridge an unlinked
// person's history. A manual reassignment cannot inherit the same history.
export async function markCompanyTransition(t:Transition,directory?:string):Promise<boolean>{
 if(!validTransition(t))return false;
 if(await appendJournal(marker(t,directory),{destination:destination(t)}))return true;
 return hasCompanyTransition(t,directory);
}

async function transitionState(t:Transition,directory?:string){
 if(!validTransition(t))return "invalid";
 try{
   const raw=JSON.parse(await readFile(marker(t,directory),"utf8"));
   if(typeof raw.destination!=="string"||!/^[a-f0-9]{64}$/.test(raw.destination))throw Error("Invalid company transition");
   return raw.destination===destination(t)?"same":"other";
 }catch(error){
   if((error as NodeJS.ErrnoException).code==="ENOENT")return "new";
   throw error;
 }
}

export async function canMarkCompanyTransition(t:Transition,directory?:string):Promise<boolean>{
 const state=await transitionState(t,directory);
 return state==="new"||state==="same";
}
export async function hasCompanyTransition(t:Transition,directory?:string):Promise<boolean>{
 return await transitionState(t,directory)==="same";
}

// A send or reply already in flight may finish after the association was
// verified. Read both journals on demand, deduplicating by immutable event ID.
async function sources(task:Task,directory?:string):Promise<Task[]>{
 return await hasCompanyTransition(task,directory)?[{...task,companyId:"",contactOnly:true},task]:[task];
}

// Keep receipts scoped to a task and number. Only explicit reply reviews
// cross tasks, and never cross a rep, company or contact boundary.
export async function recordTrial(task:Task,event:TrialEvent & {id:string},directory?:string) {
 if(!hasScope(task)||!event.id)return;
 const dir=event.kind==="reply"||event.kind==="resume"?pauses(task,directory):folder(task,directory);
 const {kind,at}=eventSchema.parse({kind:event.kind,at:event.at});
 const channel=["whatsapp","linkedin","email","reply","resume"].includes(kind)?kind:"call";
 const name=digest(channel+":"+event.id);
 await appendJournal(path.join(dir,name),{kind,at});
}

// Inherit only the exact confirmed history of the same person and number.
// Preserve event IDs so a retry cannot add an extra call to the count.
export async function copyTrials(task:Task,nextId:string,directory?:string){
 const history=await sources(task,directory),dest=folder({...task,id:nextId},directory);
 for(const [name,event] of await eventsIn(history.map(t=>folder(t,directory)))){
   await appendJournal(path.join(dest,name),event);
 }
}
async function eventsIn(dirs:string[]) {
 const files=await Promise.all(dirs.map(async dir=>{
   const names=await readdir(dir).catch(e=>{if(e.code==="ENOENT")return [];throw e;});
   return Promise.all(names.filter(n=>/^[a-f0-9]{64}$/.test(n)).map(async name=>
     [name,eventSchema.parse(JSON.parse(await readFile(path.join(dir,name),"utf8")))] as const));
 }));
 const events=new Map<string,TrialEvent>();
 for(const [name,event] of files.flat()){
   const prior=events.get(name);
   // In a race, the latest reply must win over an earlier review.
   if(!prior || (event.kind==="reply" && event.at>prior.at))events.set(name,event);
 }
 return events;
}
// Only previously confirmed CRM call IDs for this exact task and number can
// be excluded from the recent-activity check during an intentional callback.
export async function recordedCallMatcher(task:Task,directory?:string){
 const history=await sources(task,directory);
 const events=await eventsIn(history.map(t=>folder(t,directory)));
 return (id:string,at:number)=>events.get(digest("call:"+id))?.at===at;
}
async function historyFor(task:Task,directory?:string){
 const history=await sources(task,directory);
 const [local,shared]=await Promise.all([eventsIn(history.map(t=>folder(t,directory))),
   eventsIn(hasScope(task)?history.map(t=>pauses(t,directory)):[])]);
 return {local:[...local.values()],shared:[...shared.values()]};
}
// All tasks for a person and company compete for one pause per review.
// A duplicate tab cannot eclipse an existing stop or claim a different send.
export async function openReply(task:Task,directory?:string) {
 if(!hasScope(task))return;
 const dir=pauses(task,directory);
 const {shared:prior,local}=await historyFor(task,directory);
 if(summarizeTrials(prior).replied||summarizeTrials([...local,...prior]).replied)return;
 const latest=(rows:TrialEvent[])=>rows.reduce((n,e)=>e.kind==="resume"?Math.max(e.at,n):n,0);
 const slot=latest(prior);
 const at=Math.max(Date.now(),slot+1,latest(local)+1);
 const file=path.join(dir,digest("reply:after-review:"+slot));
 if(await appendJournal(file,{at,kind:"reply"}))return at;
}

async function currentTrials(task:Task,directory?:string) {
 const {local,shared}=await historyFor(task,directory);
 // Existing task-scoped pauses are still honored on their original tasks.
 return summarizeTrials([...local,...shared.filter(e=>e.kind==="reply"||e.kind==="resume")]);
}

export async function getTrials(task:Task,directory?:string):Promise<Trials> {
 const state=await currentTrials(task,directory);
 // Optional reporting data must never suppress the actual pause.
 if(!state.replyAt)return state;
 try{
   const evidence=await evidenceFor(task,state.replyAt,directory);
   return evidence?{...state,evidence}:state;
 }catch{return {...state,evidenceUnavailable:true}}
}

export async function updateReplyEvidence(task:Task,input:{value:ReplyKind;revision:number;reviewedAt:number},actor:"rep"|"manager",directory?:string){
 if(!hasScope(task)||!input.reviewedAt)return false;
 const current=await currentTrials(task,directory);
 if(current.replyAt!==input.reviewedAt)return false;
 return appendLabel(task,input.reviewedAt,input.value,input.revision,actor,directory);
}


export async function reviewedResume(task:Task,input:{reviewedAt:number;revision?:number},actor:"rep"|"manager",directory?:string){
 if(!hasScope(task)||!input.reviewedAt)return false;
 const current=await getTrials(task,directory);
 if(current.replyAt!==input.reviewedAt||current.evidenceUnavailable)return false;
 if(!await reserveResume(task,input.reviewedAt,input.revision,actor,directory))return false;
 // An older decision cannot override a more recent inbound event.
 await recordTrial(task,{id:"resume:"+input.reviewedAt,kind:"resume",at:input.reviewedAt+1},directory);
 return true;
}
