import type { SdrKey } from "./sdr-owners.ts";
import { SDR_OWNERS } from "./sdr-owners.ts";
import type { WorkspaceTask } from "./workspace-task-types.ts";
import { FollowupTaskError } from "./rm-task-journal.ts";
import { acceptedDialTime } from "./maqsam-dial.ts";
import { maqsamPhone } from "./maqsam-phone.ts";
import { matchesDial } from "./workspace-provider-call.ts";
import type { MaqsamCallRecord } from "./maqsam-types.ts";

type Dependencies = {
  crm: Pick<typeof import("./hubspot.ts"),"activityIds"|"batchRead">;
  lookup: (owner: SdrKey,id: string) => Promise<WorkspaceTask|null>;
  receipt?: typeof acceptedDialTime;
  providerCalls?: ()=>Promise<MaqsamCallRecord[]>;
};

// A matching native HubSpot entry is evidence of an attempt. Never synthesize
// an outcome or write a second activity from the dial request.
export async function callStatus(owner:SdrKey,taskId:string,{crm,lookup,receipt=acceptedDialTime,providerCalls}:Dependencies) {
  const task=await lookup(owner,taskId);
  if(!task || task.id!==taskId || task.owner!==owner || task.type!=="CALL" ||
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
  const calls=await crm.batchRead("calls",ids,["hs_timestamp","hs_call_direction","hs_call_to_number","hs_call_status","hubspot_owner_id"]);
  const matching=calls.some(row=>{
    const p=row.properties;
    const stamp=String(p.hs_timestamp||"");
    const at=/^\d{13}$/.test(stamp)?Number(stamp):Date.parse(stamp);
    return !row.archived && ids.includes(row.id) && at>=start-1_000 && at<=Math.min(start+30*60_000,Date.now()+1_000) &&
      p.hubspot_owner_id===SDR_OWNERS[owner].ownerId && p.hs_call_direction==="OUTBOUND" &&
      ["COMPLETED","BUSY","NO_ANSWER"].includes(String(p.hs_call_status)) &&
      maqsamPhone(String(p.hs_call_to_number||""),task.country)===phone;
  });
  if(matching)return {status:"logged",...evidence};
  const complete=new Set(calls.filter(row=>!row.archived).map(row=>row.id));
  return {status:ids.every(id=>complete.has(id))?"pending":"unknown",...evidence};
}
