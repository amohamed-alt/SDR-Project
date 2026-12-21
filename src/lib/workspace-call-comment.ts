import { supportsTaskCall } from "./workspace-call-source.ts";
import { hasWorkContact } from "./work-contact.ts";
import { mkdir, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { acceptedDialTime } from "./maqsam-dial.ts";
import { currentTarget } from "./work-target.ts";
import { FollowupTaskError } from "./rm-task-journal.ts";
import type { SdrKey } from "./sdr-owners.ts";
import { callComment, callCommentBody } from "./workspace-call-comment-text.ts";
import { callMatchFields, callStatus, matchesRecordedCall } from "./workspace-call-status.ts";
import type { WorkspaceTask } from "./workspace-task-types.ts";

const id=z.string().regex(/^[1-9]\d{0,19}$/);
const inputSchema=z.strictObject({
  taskId:id, contactId:id, companyId:id.or(z.literal("")), activityId:id, comment:callComment, confirm:z.literal(true),
});
type Context={
  crm:Pick<typeof import("./hubspot.ts"),"activityIds"|"batchRead"|"readActivity"|"getPropertyDefinitions"|"updateCallBodyOnce">;
  lookup:(owner:SdrKey,id:string)=>Promise<WorkspaceTask|null>;
  receipt?:typeof acceptedDialTime;
  directory?:string;
};
const changed=()=>new FollowupTaskError("Could not match this call to the current task. Check the HubSpot timeline.");

// An existing Maqsam log is a different operation from reporting a new call.
// A browser-supplied ID is a constraint, never the authority to edit that call.
export async function saveCallComment(owner:SdrKey, raw:unknown, {
  crm, lookup, receipt=acceptedDialTime, directory="/app/data/workspace-activities/call-comments",
}:Context){
  const {taskId,contactId,companyId,activityId,comment}=await currentTarget(owner,inputSchema.parse(raw),lookup);
  const fields=[...callMatchFields,"hs_call_body"];
  async function currentTask(){
    const task=await lookup(owner,taskId);
    if(!task || !hasWorkContact(task) || task.workspaceStop || task.workspaceChannels?.call ||
       task.contactId!==contactId || task.companyId!==companyId || task.owner!==owner || task.id!==taskId ||
       !supportsTaskCall(task) || task.doNotContact!==false ||
       !["NOT_STARTED","IN_PROGRESS","WAITING","DEFERRED"].includes(task.status))throw changed();
    const start=receipt(task);
    if(!start || start>Date.now() || Date.now()-start>30*60_000)throw changed();
    return {task,start};
  }

  // Serialize appends across workers. Never store the comment in the lock.
  await mkdir(directory,{recursive:true});
  const lock=join(directory,activityId+".lock");
  try{await mkdir(lock);}
  catch(error){
    if((error as NodeJS.ErrnoException).code==="EEXIST")
      throw new FollowupTaskError("This call is being updated. Check HubSpot before retrying.");
    throw error;
  }
  try{
    const {task,start}=await currentTask();
    const status=await callStatus(owner,taskId,{crm,lookup:async()=>task,receipt,includeActivityId:true});
    if(!("activityId" in status) || status.activityId!==activityId)throw changed();

    async function read(){
      const row=await crm.readActivity("calls",activityId,fields);
      const contacts=row.associations?.contacts, companies=row.associations?.companies;
      // A contact-only task may update only a contact-only native call.
      if(row.id!==activityId || !matchesRecordedCall(row,task,start) ||
         !contacts || "paging" in contacts || contacts.results.length!==1 || contacts.results[0].id!==contactId ||
         (companies && ("paging" in companies || companies.results.length>(task.contactOnly ? 0 : 1) ||
           (companies.results.length===1 && companies.results[0].id!==companyId))) ||
         row.properties.hs_call_body===undefined)throw changed();
      return {body:row.properties.hs_call_body??"", updated:row.updatedAt, hasCompany:!!companies?.results.length};
    }
    const [before,defs,companies]=await Promise.all([
      read(), crm.getPropertyDefinitions("calls",["hs_call_body"]),
      companyId ? crm.activityIds("contacts",contactId,"companies") : undefined,
    ]);
    if(companyId && (!companies?.includes(companyId) || (!before.hasCompany && companies.length!==1)))throw changed();
    const field=defs.find(d=>d.name==="hs_call_body");
    if(!field || field.archived || field.modificationMetadata?.readOnlyValue)
      throw new FollowupTaskError("HubSpot cannot accept call comments. Check the call in HubSpot.");

    const fresh=await currentTask();
    if(fresh.start!==start || fresh.task.phone!==task.phone)throw changed();
    // Recheck the full match and shared body after the other CRM reads.
    const checked=await callStatus(owner,taskId,{crm,lookup:async()=>fresh.task,receipt,includeActivityId:true});
    if(!("activityId" in checked) || checked.activityId!==activityId)throw changed();
    const latest=await read();
    if(latest.body!==before.body || latest.updated!==before.updated ||
       latest.hasCompany!==before.hasCompany || receipt(fresh.task)!==start)throw changed();
    const addition=callCommentBody(comment);
    const separator="<br><br>SDR · ";
    if(latest.body.split(separator).includes(addition))
      return {saved:true};
    const next=latest.body ? latest.body+separator+addition : addition;
    if(next.length>65535)throw new FollowupTaskError("This call already has a long note. Review it in HubSpot.");
    try{await crm.updateCallBodyOnce(activityId,next);}
    catch{ /* A timeout can follow a successful update. Resolve only by readback. */ }
    if((await read()).body!==next)
      throw new FollowupTaskError("Could not verify the comment. Check this call in HubSpot before retrying.",502);
    return {saved:true};
  }finally{await rmdir(lock);}
}
