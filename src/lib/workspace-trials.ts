import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { WorkspaceTask } from "./workspace-task-types.ts";
import { summarizeTrials } from "./trial-sequence.ts";

type Task = Pick<WorkspaceTask,"owner"|"id"|"contactId"|"companyId"|"phone">;
const eventSchema=z.strictObject({at:z.number().int().positive(),
  kind:z.enum(["no_answer","busy","voicemail","connected","wrong_number","email","whatsapp","linkedin","reply","resume"])});
export type TrialEvent=z.infer<typeof eventSchema>;
const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
const folder=(t:Task,root?:string)=>path.join(root??process.env.SDR_WORKSPACE_DIR??"/app/data/workspace","trials",
 digest([t.owner,t.id,t.contactId,t.companyId,t.phone].join("|")));

// Only verified CRM activity IDs and confirmed Gmail deliveries reach this
// journal. The digest binds the original task and phone without storing PII.
export async function recordTrial(task:Task,event:TrialEvent & {id:string},directory?:string) {
 if(!task.companyId||!task.contactId||!event.id)return;
 const dir=folder(task,directory);
 const {kind,at}=eventSchema.parse({kind:event.kind,at:event.at});
 const channel=["whatsapp","linkedin","email","reply","resume"].includes(kind)?kind:"call";
 const name=digest(channel+":"+event.id);
 await mkdir(dir,{recursive:true,mode:0o700});
 try {await writeFile(path.join(dir,name),JSON.stringify({kind,at}),{flag:"wx",mode:0o600});}
 catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;}
}
export async function getTrials(task:Task,directory?:string) {
 const dir=folder(task,directory);
 const names=await readdir(dir).catch(e=>{if(e.code==="ENOENT")return [];throw e;});
 const events=await Promise.all(names.filter(n=>/^[a-f0-9]{64}$/.test(n)).map(async name=>
  eventSchema.parse(JSON.parse(await readFile(path.join(dir,name),"utf8")))));
 return summarizeTrials(events);
}
