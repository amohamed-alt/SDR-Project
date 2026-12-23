import { supportsTaskCall } from "./workspace-call-source.ts";
import { hasWorkContact } from "./work-contact.ts";
import {privateBriefText} from "./private-brief.ts";
import {recordedCallMatcher,recordTrial} from "./workspace-trials.ts";
import {recordedCalls} from "./trial-sequence.ts";
import {z} from "zod";
import type {WorkspaceTask} from "./workspace-task-types.ts";
import {SDR_OWNERS,type SdrKey} from "./sdr-owners.ts";
import {createJournaledTask,FollowupTaskError,taskIntentExists} from "./rm-task-journal.ts";
import {acceptedDialReceipt,acceptedDialTime} from "./maqsam-dial.ts";
import {maqsamPhone} from "./maqsam-phone.ts";
import {trackConfirmation} from "./quality-receipts.ts";
import {callComment,callCommentBody} from "./workspace-call-comment-text.ts";

const id=z.string().regex(/^[1-9]\d{0,19}$/);
const shared={taskId:id,contactId:id,companyId:id.or(z.literal("")),confirm:z.literal(true)};
export const logInput=z.discriminatedUnion("channel",[
  z.strictObject({...shared,channel:z.literal("call"),comment:callComment.optional(),attempt:z.number().int().positive().optional(),outcome:z.enum(["connected","busy","no_answer","voicemail","wrong_number"])}),
  z.strictObject({...shared,channel:z.enum(["whatsapp","linkedin"]),body:z.string().trim().min(1).max(5000).refine(t=>!privateBriefText(t)),
    consent:z.boolean().optional()}),
]);
type Input=z.infer<typeof logInput>;
type Crm=Pick<typeof import("./hubspot.ts"),"activityIds"|"activityLink"|"readActivity"|"batchRead"|"getPropertyDefinitions"|"createActivityOnce"> &
  Partial<Pick<typeof import("./hubspot.ts"),"HubSpotApiError">>;
type Context={crm:Crm; lookup:(owner:SdrKey,id:string)=>Promise<WorkspaceTask|null>; directory?:string; now?:()=>number;
  whatsappConfirmation?:{handoff:string;comment:string};
  receipt?:typeof acceptedDialTime};
const verifiedResult=z.strictObject({
  time:z.number().int().positive(),outcome:z.enum(["no_answer","busy","connected"]),
  durationSeconds:z.number().nonnegative().max(30*60),
});
type VerifiedResult=z.infer<typeof verifiedResult>;
type Evidence=VerifiedResult & {phone:string;started:number};
const dispositions={
  connected:"f240bbac-87c9-4f6e-bf70-924b57d47db7", busy:"9d9162e7-6cf3-4944-bf63-4dff82258764",
  no_answer:"73a0d17f-1163-4015-bdd5-ec830791da20", voicemail:"b2cf5968-551e-4856-9783-52b3da59a7d0",
  wrong_number:"17b47fee-58de-441e-a44c-c6300d46f273",
};
function assertTask(owner:SdrKey,input:Input,t:WorkspaceTask|null): asserts t is WorkspaceTask {
  if (!t || t.owner!==owner || t.id!==input.taskId || t.contactId!==input.contactId || t.companyId!==input.companyId ||
      !["NOT_STARTED","IN_PROGRESS","WAITING","DEFERRED"].includes(t.status) || t.doNotContact || t.ownershipConflict || t.ownershipReason ||
      ((!input.companyId || t.contactOnly) && (!hasWorkContact(t) || t.doNotContact!==false || t.workspaceStop)) ||
      (input.channel!=="call"&&t.workspaceChannels?.[input.channel]) ||
      (input.channel==="linkedin"&&!t.linkedin) ||
      (input.channel==="call"&&(!supportsTaskCall(t)||!t.phone||t.workspaceChannels?.call||t.workspaceStop)) ||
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
    ...(input.comment?{hs_call_body:callCommentBody(input.comment)}:{}),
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

function timestamp(value:unknown) {
  const stamp=String(value??"");
  return /^\d{13}$/.test(stamp)?Number(stamp):Date.parse(stamp);
}

function assertEvidence(task:WorkspaceTask,verified:Evidence,receipt:typeof acceptedDialTime,now:number) {
  const {started,time,phone,durationSeconds}=verified;
  if (!phone || task.doNotContact!==false || task.ownershipConflict || maqsamPhone(task.phone,task.country)!==phone ||
      !Number.isSafeInteger(started) || started<=0 || started>now || now-started>30*60_000 ||
      time<started-1_000 || time>started+15_000 || time>now || now-time>30*60_000 ||
      time+Math.round(durationSeconds*1000)>now+1_000 || receipt(task)!==started) {
    throw new FollowupTaskError("The verified call no longer matches this task or dial request. Check the contact timeline.");
  }
}

// Only the provider reconciliation path may supply a timestamp. Its task
// snapshot carries the destination that matched the final provider record.
export async function logVerifiedCall(owner:SdrKey,task:WorkspaceTask,result:VerifiedResult,ctx:Context) {
  if (!Object.hasOwn(SDR_OWNERS,owner)) throw new FollowupTaskError("Invalid workspace owner.",403);
  const final=verifiedResult.parse(result);
  const input=logInput.parse({taskId:task.id,contactId:task.contactId,companyId:task.companyId,
    channel:"call",outcome:final.outcome,confirm:true});
  assertTask(owner,input,task);
  // Legacy reservations have no provider reference and can only help
  // deduplicate a manual report. Keep the same sealed receipt through lookup.
  const proof=ctx.receipt?null:acceptedDialReceipt(task);
  const receipt:typeof acceptedDialTime=ctx.receipt??(candidate=>{
    const current=acceptedDialReceipt(candidate);
    return current?.referenceId && current.referenceId===proof?.referenceId ? current.time : null;
  });
  const verified={...final,phone:maqsamPhone(task.phone,task.country),started:proof?.time??receipt(task)??0};
  assertEvidence(task,verified,receipt,(ctx.now??Date.now)());
  return writeActivity(owner,input,{...ctx,receipt},verified);
}

export async function logActivity(owner:SdrKey,input:Input,ctx:Context) {
  return writeActivity(owner,input,ctx);
}

// Manual reports and verified calls share the same per-task journal and
// contact lock. An accepted dial by itself never establishes a call outcome.
async function writeActivity(owner:SdrKey,input:Input,{crm,lookup,directory,now=Date.now,receipt=acceptedDialTime,whatsappConfirmation}:Context,verified?:Evidence) {
  const task=await lookup(owner,input.taskId);
  assertTask(owner,input,task);
  if(!verified && (task.trials?.replied||task.trials?.wrong||task.trials?.exhausted) &&
     !(input.channel==="call" && input.attempt===task.trials.attempts && task.trials.exhausted))
    throw new FollowupTaskError("This sequence has stopped. Review the task first.",409);
  const type=input.channel==="call"?"calls":"communications";
  const values=dataFor(input,task);
  if (verified) {
    assertEvidence(task,verified,receipt,now());
    values.hs_call_duration=String(Math.round(verified.durationSeconds*1000));
    values.hs_call_to_number=verified.phone;
  }
  const fields=["hs_timestamp",...Object.keys(values)];
  // Preserve the original idempotency key for call one. Retries use a
  // separate slot only after a confirmed earlier attempt. The latest receipt
  // maps a re-delivery to the original slot, even after the page was closed.
  const last=task.trials?.lastCallAt??task.trials?.lastAttempt??0, count=recordedCalls(task.trials);
  const callback=input.channel==="call"&&task.trials?.connected===true;
  const dial=input.channel==="call"?receipt(task):null;
  const newDial=!!dial&&dial>last+15_000&&dial<=now()&&now()-dial<=30*60_000;
  const attempt=input.channel!=="call"?1:verified&&count
    ? count+Number(newDial) : input.attempt??1;
  if(callback&&newDial&&attempt<=count)
    throw new FollowupTaskError("Call history changed. Refresh before logging this follow-up.",409);
  if(input.channel==="call"&&attempt>1&&((!callback&&attempt>3)||attempt>count+1||!task.trials||
      (attempt>count&&(task.trials.replied||task.trials.wrong||task.trials.exhausted||!newDial)))) {
    throw new FollowupTaskError("Start a new call in Maqsam before logging another attempt.",409);
  }
  if(!callback&&attempt===3&&input.channel==="call"&&["busy","no_answer","voicemail"].includes(input.outcome)){
    values.hs_call_title="Outbound call · SDR workspace · All trials done";
  }
  const key=[owner,input.taskId,input.channel].join("/")+(attempt>1?"/"+attempt:"");
  const journalDir=directory||"/app/data/workspace-activities";
  const confirmation=input.channel==="whatsapp"?whatsappConfirmation:undefined;
  if(confirmation&&(!hasWorkContact(task)||task.trials?.whatsapp&&!await taskIntentExists(journalDir,key)))
    throw new FollowupTaskError("This WhatsApp activity cannot be verified. Review the contact timeline.",409);
  // Only a validated, explicit send confirmation gets a marker. Opening a link
  // is not evidence of a send. The normal CRM journal remains authoritative.
  if(input.channel!=="call")await trackConfirmation(key,owner,input.channel,now(),directory)
    .catch(()=>console.warn("Message confirmation monitor unavailable"));
  let links:{id:string;typeId:number}[]=[];
  let recovered:string|undefined;
  const journal=await createJournaledTask({
    key, lockKey:[owner,input.contactId,input.channel].join("/"),
    directory:journalDir,
    // The journal persists a fingerprint only. Bind comment retries to this
    // exact confirmation, never a different message or a second handoff.
    payload:{values,company:input.companyId,contact:input.contactId,...(verified && {time:verified.time}),
      ...(confirmation&&{confirmation})},
    recoverAfterCheck:confirmation?()=>recovered:undefined,
    releaseOnRejectedPost:confirmation?crm.HubSpotApiError:undefined,
    async check(){
      // An existing slot can only be replayed through its original journal.
      // A copied follow-up or a native call has no local create to replay.
      if(callback&&attempt<=count)
        throw new FollowupTaskError("This call is already in the timeline. Start a new call for a follow-up.",409);
      const contactOnly=task.contactOnly===true;
      const [defs,contactLink,companyLink,companyIds,contactCompanies,history,taskContacts]=await Promise.all([
        crm.getPropertyDefinitions(type,fields),crm.activityLink(type,"contacts"),
        contactOnly ? undefined : crm.activityLink(type,"companies"),
        crm.activityIds("tasks",input.taskId,"companies"),
        contactOnly ? undefined : crm.activityIds("contacts",input.contactId,"companies"),
        crm.activityIds("contacts",input.contactId,type),
        verified || contactOnly ? crm.activityIds("tasks",input.taskId,"contacts") : undefined,
      ]);
      // A secondary account must never be used as the target for an unlinked
      // task. The fresh store read below checks primary links again.
      const badCompany=contactOnly ? companyIds.length!==0 :
        companyIds.length>1 || (companyIds.length===1&&companyIds[0]!==input.companyId) ||
        !contactCompanies?.includes(input.companyId) || (verified && !companyIds.length && contactCompanies.length!==1);
      if (badCompany || ((verified || contactOnly) && (taskContacts?.length!==1 || taskContacts[0]!==input.contactId))) {
        throw new FollowupTaskError("Verify the task and company associations in HubSpot.");
      }
      for(const name of fields) {
        const def=defs.find(d=>d.name===name);
        if (!def || def.archived || def.modificationMetadata?.readOnlyValue ||
          (def.type==="enumeration" && name!=="hubspot_owner_id" && !def.options?.some(o=>!o.hidden&&o.value===values[name]))) {
          throw new FollowupTaskError("HubSpot cannot accept this activity type or outcome. Review the CRM settings.",409);
        }
      }
      links=[{id:input.contactId,typeId:contactLink}];
      if (companyLink!==undefined) links.push({id:input.companyId,typeId:companyLink});
      const recent=await crm.batchRead(type,history,fields);
      const active=new Set(recent.filter(r=>!r.archived).map(r=>r.id));
      if (active.size!==new Set(history).size || history.some(id=>!active.has(id)) ||
          (verified && recent.length!==active.size)) throw new FollowupTaskError("Activity history is incomplete. Check HubSpot.");
      // A lost POST response can only be reconciled from a unique CRM match
      // after the signed handoff. An unconfirmed intent never permits a new POST.
      if(confirmation&&await taskIntentExists(journalDir,key)){
        const opened=Number(confirmation.handoff.split(".")[0]);
        const candidates=recent.filter(row=>!row.archived&&timestamp(row.properties.hs_timestamp)>=opened&&
          timestamp(row.properties.hs_timestamp)<=now()+1000&&
          Object.entries(values).every(([name,value])=>row.properties[name]===value));
        if(candidates.length===1)recovered=candidates[0].id;
        return;
      }
      if(confirmation&&task.trials?.whatsapp)
        throw new FollowupTaskError("WhatsApp already logged. Check the contact timeline.",409);
      // For longer calls the native log may carry the start time, well before
      // the rep confirms an outcome. Include the entire accepted dial window.
      const start=verified?Math.min(verified.started,verified.time):input.channel==="call"?receipt(task):null;
      const earlier=callback&&newDial?await recordedCallMatcher(task,directory):undefined;
      for (const {id,properties:p} of recent) {
        const at=timestamp(p.hs_timestamp);
        const length=verified ? Number(p.hs_call_duration??0) : 0;
        if (verified && p.hs_call_direction!=="INBOUND" && (!Number.isFinite(at)||!Number.isFinite(length)||length<0)) {
          throw new FollowupTaskError("Activity history is incomplete. Check HubSpot.");
        }
        const duringDial=start!==null&&at+length>=start-1_000&&at<=now()+1_000;
        if(earlier && dial && !duringDial && at+length<dial-1_000 && earlier(id,at))continue;
        if (!Number.isFinite(at)||(!duringDial&&Math.abs(now()-at)>15*60_000)) continue;
        if (input.channel==="call"?p.hs_call_direction!=="INBOUND":
            p.hs_communication_channel_type===values.hs_communication_channel_type) {
          throw new FollowupTaskError("A recent activity on this channel is already in HubSpot. Check the contact timeline before logging again.");
        }
      }
      const fresh=await lookup(owner,input.taskId);
      assertTask(owner,input,fresh);
      if(confirmation&&(!hasWorkContact(fresh)||fresh.trials?.whatsapp))
        throw new FollowupTaskError("WhatsApp history changed. Refresh before logging.",409);
      if(input.channel==="call"&&(callback||fresh.trials?.connected)&&(
          recordedCalls(fresh.trials)!==count||fresh.trials?.lastCallAt!==task.trials?.lastCallAt||
          fresh.trials?.wrong||fresh.trials?.replied||fresh.trials?.exhausted||fresh.trials?.evidenceUnavailable||
          receipt(fresh)!==dial))
        throw new FollowupTaskError("Call history changed. Check the contact timeline before logging.",409);
      if(fresh.phone!==task.phone||fresh.linkedin!==task.linkedin)throw new FollowupTaskError("Contact details changed. Refresh first.");
      if (verified) {
        const latest=await crm.activityIds("contacts",input.contactId,"calls");
        if(latest.length!==history.length || latest.some(id=>!active.has(id))) {
          throw new FollowupTaskError("Call history changed. Check the contact timeline before logging.");
        }
        assertEvidence(fresh,verified,receipt,now());
      }
    },
    create:()=>crm.createActivityOnce(type,{...values,hs_timestamp:new Date(verified?.time??now()).toISOString()},links),
    async verify(id) {
      const record=await crm.readActivity(type,id,fields);
      const contacts=record.associations?.contacts,companies=record.associations?.companies;
      if(record.id!==id || record.archived || !record.properties.hs_timestamp ||
        (verified && timestamp(record.properties.hs_timestamp)!==verified.time) ||
        Object.entries(values).some(([k,v])=>record.properties[k]!==v) ||
        !contacts?.results.some(r=>r.id===input.contactId) ||
        (task.contactOnly ? "paging" in contacts || contacts.results.length!==1 ||
          (companies && ("paging" in companies || companies.results.length!==0)) :
          !companies?.results.some(r=>r.id===input.companyId))) {
        throw new FollowupTaskError("Could not verify the activity and its links. Check the HubSpot timeline.",502);
      }
      return record;
    },
  }).catch(error=>{
    if(error instanceof FollowupTaskError&&/task creation|task create|meeting|task ID/i.test(error.message))
      throw new FollowupTaskError("This activity was already attempted. Check the HubSpot timeline before continuing.");
    throw error;
  });
  if(task.type==="CALL" || input.channel==="call"){
    await recordTrial(task,{id:journal.task.id,kind:input.channel==="call"?input.outcome:input.channel,
      at:timestamp(journal.task.properties.hs_timestamp)},directory).catch(()=>{
        throw new FollowupTaskError("Logged in HubSpot. Refresh and verify progress before continuing.",502);
      });
  }
  return {logged:true,activityId:journal.task.id,reused:journal.reused};
}
