import { supportsTaskCall } from "./workspace-call-source.ts";
import { hasWorkContact } from "./work-contact.ts";
import { recordTrial } from "./workspace-trials.ts";
import type { SdrKey } from "./sdr-owners.ts";
import { SDR_OWNERS } from "./sdr-owners.ts";
import type { WorkspaceTask } from "./workspace-task-types.ts";
import { FollowupTaskError } from "./rm-task-journal.ts";
import { acceptedDialTime } from "./maqsam-dial.ts";
import { maqsamPhone } from "./maqsam-phone.ts";
import { matchesDial } from "./workspace-provider-call.ts";
import type { MaqsamCallRecord } from "./maqsam-types.ts";
import type { HubSpotRecord } from "./types.ts";

type Dependencies = {
  crm: Pick<typeof import("./hubspot.ts"),"activityIds"|"batchRead">;
  lookup: (owner: SdrKey,id: string) => Promise<WorkspaceTask|null>;
  receipt?: typeof acceptedDialTime;
  providerCalls?: ()=>Promise<MaqsamCallRecord[]>;
  includeActivityId?: boolean;
  confirmedConnection?: (task:WorkspaceTask,id:string,at:number)=>Promise<void>;
};

export const callMatchFields = ["hs_timestamp","hs_call_direction","hs_call_to_number","hs_call_status","hubspot_owner_id","hs_call_disposition"];

export function matchesRecordedCall(row:HubSpotRecord, task:WorkspaceTask, start:number) {
  const p=row.properties, stamp=String(p.hs_timestamp||"");
  const at=/^\d{13}$/.test(stamp)?Number(stamp):Date.parse(stamp);
  const phone=maqsamPhone(task.phone,task.country);
  return !!phone && !row.archived && at>=start-1_000 && at<=Math.min(start+30*60_000,Date.now()+1_000) &&
    p.hubspot_owner_id===SDR_OWNERS[task.owner].ownerId && p.hs_call_direction==="OUTBOUND" &&
    ["COMPLETED","BUSY","NO_ANSWER"].includes(String(p.hs_call_status)) &&
    maqsamPhone(String(p.hs_call_to_number||""),task.country)===phone;
}

// A matching native HubSpot entry is evidence of an attempt. Never synthesize
// an outcome or write a second activity from the dial request.
export async function callStatus(owner:SdrKey,taskId:string,{crm,lookup,receipt=acceptedDialTime,providerCalls,includeActivityId,confirmedConnection}:Dependencies) {
  const task=await lookup(owner,taskId);
  if(!task || task.id!==taskId || task.owner!==owner || !supportsTaskCall(task) || task.ownershipConflict || task.ownershipReason || task.workspaceStop || task.workspaceChannels?.call ||
      !task.contactId || task.doNotContact!==false || !["NOT_STARTED","IN_PROGRESS","WAITING","DEFERRED"].includes(task.status)) {
    throw new FollowupTaskError("Refresh the queue and check this task.",403);
  }
  const start=receipt(task);
  const phone=maqsamPhone(task.phone,task.country);
  if(!start || !phone)return {status:"unknown"};
  const events=providerCalls ? (await providerCalls().catch(()=>[]))
    .filter(r=>r.timestamp && Math.abs(r.timestamp*1000-start)<=15000)
    .map(r=>matchesDial(r,task)).filter(Boolean):[];
  const evidence=events.length===1 && events[0]?{outcome:events[0].outcome}:{};
  const ids=await crm.activityIds("contacts",task.contactId,"calls");
  if(!ids.length)return {status:"pending",...evidence};
  const calls=await crm.batchRead("calls",ids,callMatchFields);
  const matching=calls.filter(row=>ids.includes(row.id) && matchesRecordedCall(row,task,start));
  const complete=new Set(calls.filter(row=>!row.archived).map(row=>row.id));
  if(matching.length===1) {
    const row=matching[0], p=row.properties;
    // A partial match is insufficient for a later edit. Keep the legacy
    // read-only status intact, but withhold the target for a comment.
    const target=includeActivityId && hasWorkContact(task) &&
      complete.size===calls.length && complete.size===ids.length && ids.every(id=>complete.has(id))
      ? {activityId:row.id} : {};
    const verified={"73a0d17f-1163-4015-bdd5-ec830791da20":"no_answer","9d9162e7-6cf3-4944-bf63-4dff82258764":"busy",
      "b2cf5968-551e-4856-9783-52b3da59a7d0":"voicemail","17b47fee-58de-441e-a44c-c6300d46f273":"wrong_number",
      "f240bbac-87c9-4f6e-bf70-924b57d47db7":"connected"} as const;
    const disposition=String(p.hs_call_disposition);
    const kind=(Object.hasOwn(verified,disposition)?verified[disposition as keyof typeof verified]:undefined)??
      (p.hs_call_status==="NO_ANSWER"?"no_answer":p.hs_call_status==="BUSY"?"busy":evidence.outcome);
    if(providerCalls&&(task.companyId||hasWorkContact(task))&&kind){
      const ts=String(p.hs_timestamp);
      await recordTrial(task,{id:row.id,kind,at:/^\d{13}$/.test(ts)?Number(ts):Date.parse(ts)});
      if(kind==="connected" && !task.ownershipConflict && complete.size===ids.length && ids.every(id=>complete.has(id)))
        await confirmedConnection?.(task,row.id,/^\d{13}$/.test(ts)?Number(ts):Date.parse(ts))
        .catch(()=>console.warn("Connected call attribution unavailable."));
      return {status:"logged",outcome:kind,...target};
    }
    return {status:"logged",...evidence,...target};
  }
  if(matching.length>1)return {status:"unknown"};
  return {status:ids.every(id=>complete.has(id))?"pending":"unknown",...evidence};
}
