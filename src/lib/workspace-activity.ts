import {z} from "zod";
import type {WorkspaceTask} from "./workspace-task-types.ts";
import {SDR_OWNERS,type SdrKey} from "./sdr-owners.ts";
import {createJournaledTask,FollowupTaskError} from "./rm-task-journal.ts";
import {acceptedDialTime} from "./maqsam-dial.ts";

const id=z.string().regex(/^[1-9]\d{0,19}$/);
const shared={taskId:id,contactId:id,companyId:id,confirm:z.literal(true)};
export const logInput=z.discriminatedUnion("channel",[
  z.strictObject({...shared,channel:z.literal("call"),outcome:z.enum(["connected","busy","no_answer","voicemail","wrong_number"])}),
  z.strictObject({...shared,channel:z.enum(["whatsapp","linkedin"]),body:z.string().trim().min(1).max(5000),
    consent:z.boolean().optional()}),
]);
type Input=z.infer<typeof logInput>;
type Crm=Pick<typeof import("./hubspot.ts"),"activityIds"|"activityLink"|"readActivity"|"batchRead"|"getPropertyDefinitions"|"createActivityOnce">;
type Context={crm:Crm; lookup:(owner:SdrKey,id:string)=>Promise<WorkspaceTask|null>; directory?:string; now?:()=>number;
  receipt?:typeof acceptedDialTime};
const dispositions={
  connected:"f240bbac-87c9-4f6e-bf70-924b57d47db7", busy:"9d9162e7-6cf3-4944-bf63-4dff82258764",
  no_answer:"73a0d17f-1163-4015-bdd5-ec830791da20", voicemail:"b2cf5968-551e-4856-9783-52b3da59a7d0",
  wrong_number:"17b47fee-58de-441e-a44c-c6300d46f273",
};
function assertTask(owner:SdrKey,input:Input,t:WorkspaceTask|null): asserts t is WorkspaceTask {
  if (!t || t.owner!==owner || t.id!==input.taskId || t.contactId!==input.contactId || t.companyId!==input.companyId ||
      !["NOT_STARTED","IN_PROGRESS","WAITING","DEFERRED"].includes(t.status) || t.doNotContact ||
      (input.channel==="linkedin"&&!t.linkedin) ||
      (input.channel==="call"&&(t.type!=="CALL"||!t.phone)) ||
      (input.channel==="whatsapp"&&(!t.phone||t.whatsappDeclined||(!t.whatsappOptIn&&!input.consent)))) {
    throw new FollowupTaskError("Refresh the queue. Verify contact, company and permissions in HubSpot.",403);
  }
}
function dataFor(input:Input,task:WorkspaceTask):Record<string,string> {
  const hubspot_owner_id=SDR_OWNERS[task.owner].ownerId;
  if(input.channel==="call")return {
    hubspot_owner_id,hs_call_direction:"OUTBOUND",hs_call_disposition:dispositions[input.outcome],
    hs_call_status:input.outcome==="busy"?"BUSY":input.outcome==="no_answer"?"NO_ANSWER":"COMPLETED",
    hs_call_title:"Outbound call · SDR workspace",hs_call_to_number:task.phone,
  };
  return {
    hubspot_owner_id,hs_communication_channel_type:input.channel==="whatsapp"?"WHATS_APP":"LINKEDIN_MESSAGE",
    hs_communication_logged_from:"CRM",hs_communication_body:input.body,
  };
}

// Check the portal's live field definitions and association directions without
// creating dummy timeline entries. Read access doesn't establish write access.
export async function activityReadiness(crm:Crm) {
  async function check(kind:"communications"|"calls") {
    const enums:Record<string,string[]>=kind==="communications"
      ?{hs_communication_channel_type:["WHATS_APP","LINKEDIN_MESSAGE"],hs_communication_logged_from:["CRM"]}
      :{hs_call_status:["BUSY","NO_ANSWER","COMPLETED"],hs_call_direction:["OUTBOUND"],hs_call_disposition:Object.values(dispositions)};
    const names=["hubspot_owner_id","hs_timestamp",...Object.keys(enums),
      ...(kind==="calls"?["hs_call_title","hs_call_to_number"]:["hs_communication_body"])];
    const [defs,contact,company]=await Promise.allSettled([crm.getPropertyDefinitions(kind,names),
      crm.activityLink(kind,"contacts"),crm.activityLink(kind,"companies")]);
    const fields=defs.status==="fulfilled"&&names.every(name=>{
      const d=defs.value.find(x=>x.name===name);
      return d&&!d.archived&&!d.modificationMetadata?.readOnlyValue&&(!enums[name]||
        d.type!=="enumeration"||enums[name].every(v=>d.options?.some(o=>o.value===v&&!o.hidden)));
    });
    return {fields,contact:contact.status==="fulfilled",company:company.status==="fulfilled"};
  }
  const [calls,communications]=await Promise.all([check("calls"),check("communications")]);
  return {calls,communications};
}

// One confirmed event per task and channel. Only this explicit action writes
// anything. The dialer and external compose links never establish an outcome.
export async function logActivity(owner:SdrKey,input:Input,{crm,lookup,directory,now=Date.now,receipt=acceptedDialTime}:Context) {
  const task=await lookup(owner,input.taskId);
  assertTask(owner,input,task);
  const type=input.channel==="call"?"calls":"communications";
  const values=dataFor(input,task);
  const fields=["hs_timestamp",...Object.keys(values)];
  const key=[owner,input.taskId,input.channel].join("/");
  let links:{id:string;typeId:number}[]=[];
  const journal=await createJournaledTask({
    key, lockKey:[owner,input.contactId,input.channel].join("/"),
    directory:directory||"/app/data/workspace-activities",
    payload:{values,company:input.companyId,contact:input.contactId},
    async check(){
      const [defs,contactLink,companyLink,companyIds,contactCompanies,history]=await Promise.all([
        crm.getPropertyDefinitions(type,fields),crm.activityLink(type,"contacts"),crm.activityLink(type,"companies"),
        crm.activityIds("tasks",input.taskId,"companies"),crm.activityIds("contacts",input.contactId,"companies"),
        crm.activityIds("contacts",input.contactId,type),
      ]);
      if (companyIds.length>1 || (companyIds.length===1&&companyIds[0]!==input.companyId) || !contactCompanies.includes(input.companyId)) {
        throw new FollowupTaskError("Verify the task and company associations in HubSpot.");
      }
      for(const name of fields) {
        const def=defs.find(d=>d.name===name);
        if (!def || def.archived || def.modificationMetadata?.readOnlyValue ||
          (def.type==="enumeration" && name!=="hubspot_owner_id" && !def.options?.some(o=>!o.hidden&&o.value===values[name]))) {
          throw new FollowupTaskError("HubSpot cannot accept this activity type or outcome. Review the CRM settings.",409);
        }
      }
      links=[{id:input.contactId,typeId:contactLink},{id:input.companyId,typeId:companyLink}];
      const recent=await crm.batchRead(type,history,fields);
      if (new Set(recent.filter(r=>!r.archived).map(r=>r.id)).size!==new Set(history).size) throw new FollowupTaskError("Activity history is incomplete. Check HubSpot.");
      // For longer calls the native log may carry the start time, well before
      // the rep confirms an outcome. Include the entire accepted dial window.
      const start=input.channel==="call"?receipt(task):null;
      for (const {properties:p} of recent) {
        const stamp=String(p.hs_timestamp||"");
        const at=/^\d{13}$/.test(stamp)?Number(stamp):Date.parse(stamp);
        const duringDial=start!==null&&at>=start-1_000&&at<=now()+1_000;
        if (!Number.isFinite(at)||(!duringDial&&Math.abs(now()-at)>15*60_000)) continue;
        if (input.channel==="call"?p.hs_call_direction!=="INBOUND":
            p.hs_communication_channel_type===values.hs_communication_channel_type) {
          throw new FollowupTaskError("A recent activity on this channel is already in HubSpot. Check the contact timeline before logging again.");
        }
      }
      const fresh=await lookup(owner,input.taskId);
      assertTask(owner,input,fresh);
      if(fresh.phone!==task.phone||fresh.linkedin!==task.linkedin)throw new FollowupTaskError("Contact details changed. Refresh first.");
    },
    create:()=>crm.createActivityOnce(type,{...values,hs_timestamp:new Date(now()).toISOString()},links),
    async verify(id) {
      const record=await crm.readActivity(type,id,fields);
      if(record.id!==id || record.archived || !record.properties.hs_timestamp ||
        Object.entries(values).some(([k,v])=>record.properties[k]!==v) ||
        !record.associations?.contacts?.results.some(r=>r.id===input.contactId) ||
        !record.associations?.companies?.results.some(r=>r.id===input.companyId)) {
        throw new FollowupTaskError("Could not verify the activity and both links. Check the HubSpot timeline.",502);
      }
      return record;
    },
  }).catch(error=>{
    if(error instanceof FollowupTaskError&&/task creation|task create|meeting|task ID/i.test(error.message))
      throw new FollowupTaskError("This activity was already attempted. Check the HubSpot timeline before continuing.");
    throw error;
  });
  return {logged:true,activityId:journal.task.id,reused:journal.reused};
}
