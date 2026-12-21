import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import {appendJournal} from "./append-journal.ts";
import path from "node:path";
import { z } from "zod";
import type { WorkspaceTask } from "./workspace-task-types.ts";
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
 const src=folder(task,directory),dest=folder({...task,id:nextId},directory);
 const names=await readdir(src).catch(e=>{if(e.code==="ENOENT")return [];throw e});
 for(const name of names.filter(x=>/^[a-f0-9]{64}$/.test(x))){
   const event=eventSchema.parse(JSON.parse(await readFile(path.join(src,name),"utf8")));
   await appendJournal(path.join(dest,name),event);
 }
}
async function eventsIn(dir:string) {
 const names=await readdir(dir).catch(e=>{if(e.code==="ENOENT")return [];throw e;});
 const events=await Promise.all(names.filter(n=>/^[a-f0-9]{64}$/.test(n)).map(async name=>
  eventSchema.parse(JSON.parse(await readFile(path.join(dir,name),"utf8")))));
 return events;
}
// All tasks for a person and company compete for one pause per review.
// A duplicate tab cannot eclipse an existing stop or claim a different send.
export async function openReply(task:Task,directory?:string) {
 if(!hasScope(task))return;
 const dir=pauses(task,directory);
 const [prior,local]=await Promise.all([eventsIn(dir),eventsIn(folder(task,directory))]);
 if(summarizeTrials(prior).replied||summarizeTrials([...local,...prior]).replied)return;
 const latest=(rows:TrialEvent[])=>rows.reduce((n,e)=>e.kind==="resume"?Math.max(e.at,n):n,0);
 const slot=latest(prior);
 const at=Math.max(Date.now(),slot+1,latest(local)+1);
 const file=path.join(dir,digest("reply:after-review:"+slot));
 if(await appendJournal(file,{at,kind:"reply"}))return at;
}

async function currentTrials(task:Task,directory?:string) {
 const [local,shared]=await Promise.all([eventsIn(folder(task,directory)),
  hasScope(task)?eventsIn(pauses(task,directory)):[]]);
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
