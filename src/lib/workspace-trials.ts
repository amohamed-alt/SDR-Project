import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { WorkspaceTask } from "./workspace-task-types.ts";
import { evidenceFor, appendLabel } from "./reply-evidence.ts";
import type { ReplyKind } from "./reply-options.ts";
import { summarizeTrials, type Trials } from "./trial-sequence.ts";

type Task = Pick<WorkspaceTask,"owner"|"id"|"contactId"|"companyId"|"phone">;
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
 if(!task.companyId||!task.contactId||!event.id)return;
 const dir=event.kind==="reply"||event.kind==="resume"?pauses(task,directory):folder(task,directory);
 const {kind,at}=eventSchema.parse({kind:event.kind,at:event.at});
 const channel=["whatsapp","linkedin","email","reply","resume"].includes(kind)?kind:"call";
 const name=digest(channel+":"+event.id);
 await mkdir(dir,{recursive:true,mode:0o700});
 try {await writeFile(path.join(dir,name),JSON.stringify({kind,at}),{flag:"wx",mode:0o600});}
 catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;}
}

// Inherit only the exact confirmed history of the same person and number.
// Preserve event IDs so a retry cannot add an extra call to the count.
export async function copyTrials(task:Task,nextId:string,directory?:string){
 const src=folder(task,directory),dest=folder({...task,id:nextId},directory);
 const names=await readdir(src).catch(e=>{if(e.code==="ENOENT")return [];throw e});
 for(const name of names.filter(x=>/^[a-f0-9]{64}$/.test(x))){
   const event=eventSchema.parse(JSON.parse(await readFile(path.join(src,name),"utf8")));
   await mkdir(dest,{recursive:true,mode:0o700});
   try{await writeFile(path.join(dest,name),JSON.stringify(event),{flag:"wx",mode:0o600})}
   catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;}
 }
}
async function eventsIn(dir:string) {
 const names=await readdir(dir).catch(e=>{if(e.code==="ENOENT")return [];throw e;});
 const events=await Promise.all(names.filter(n=>/^[a-f0-9]{64}$/.test(n)).map(async name=>
  eventSchema.parse(JSON.parse(await readFile(path.join(dir,name),"utf8")))));
 return events;
}
async function currentTrials(task:Task,directory?:string) {
 const [local,shared]=await Promise.all([eventsIn(folder(task,directory)),
  task.companyId&&task.contactId?eventsIn(pauses(task,directory)):[]]);
 // Existing task-scoped pauses are still honored on their original tasks.
 return summarizeTrials([...local,...shared.filter(e=>e.kind==="reply"||e.kind==="resume")]);
}

export async function getTrials(task:Task,directory?:string):Promise<Trials> {
 const state=await currentTrials(task,directory);
 // Optional reporting data must never suppress the actual pause.
 if(!state.replyAt)return state;
 const evidence=await evidenceFor(task,state.replyAt,directory).catch(()=>undefined);
 return evidence?{...state,evidence}:state;
}

export async function updateReplyEvidence(task:Task,input:{value:ReplyKind;revision:number;reviewedAt:number},actor:"rep"|"manager",directory?:string){
 if(!task.companyId||!task.contactId||!input.reviewedAt)return false;
 const current=await currentTrials(task,directory);
 if(current.replyAt!==input.reviewedAt)return false;
 return appendLabel(task,input.reviewedAt,input.value,input.revision,actor,directory);
}
