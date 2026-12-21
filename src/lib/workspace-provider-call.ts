import { supportsTaskCall } from "./workspace-call-source.ts";
import { hasWorkContact } from "./work-contact.ts";
import { MAQSAM_AGENT_DEFAULTS } from "./maqsam-agent.mjs";
import { acceptedDialReceipt, recentDialTask } from "./maqsam-dial.ts";
import { maqsamPhone } from "./maqsam-phone.ts";
import type { MaqsamCallRecord } from "./maqsam-types.ts";
import type { WorkspaceTask } from "./workspace-task-types.ts";
import type { SdrKey } from "./sdr-owners.ts";
import type { logVerifiedCall } from "./workspace-activity.ts";

type Outcome="busy"|"no_answer"|"connected";
type CallResult={time:number;outcome:Outcome;durationSeconds:number};
type Inputs={
  lookup:(owner:SdrKey,id:string)=>Promise<WorkspaceTask|null>;
  log:(owner:SdrKey,task:WorkspaceTask,result:CallResult)=>ReturnType<typeof logVerifiedCall>;
};
function verifiedOwner(address:string) {
  const identities = {
    daniel:process.env.MAQSAM_DANIEL_AGENT_EMAIL || MAQSAM_AGENT_DEFAULTS.daniel,
    marita:process.env.MAQSAM_TARGET_AGENT_EMAIL || MAQSAM_AGENT_DEFAULTS.marita,
  };
  const owners=(Object.keys(identities) as Array<keyof typeof identities>)
    .filter(owner=>identities[owner].trim().toLowerCase()===address.trim().toLowerCase());
  return owners.length===1 ? owners[0] : null;
}
function parseFinal(r:MaqsamCallRecord,now:number) {
  if (!r.agentEmail || r.direction?.toLowerCase()!=="outbound" || r.matchStatus!=="matched" ||
      !r.hubspotContactId || !r.referenceId || !r.timestamp || !r.phone) return null;
  const owner=verifiedOwner(r.agentEmail), ref=String(r.referenceId).trim();
  const phone=maqsamPhone(/^[1-9]\d{7,14}$/.test(r.phone)?"+"+r.phone:r.phone);
  const state=r.state?.toLowerCase(), durationSeconds=r.durationSeconds, time=r.timestamp*1000;
  if (!owner || !ref || !phone || !Number.isSafeInteger(time) || time>now || now-time>30*60_000 ||
      typeof durationSeconds!=="number" || !Number.isFinite(durationSeconds) || durationSeconds<0 ||
      time+durationSeconds*1000>now+1000) return null;
  let outcome:Outcome;
  if ((state==="busy" || state==="no_answer") && durationSeconds===0) outcome=state;
  else if ((state==="completed" || state==="serviced") && durationSeconds>0) outcome="connected";
  else return null;
  return {owner,ref,phone,contactId:r.hubspotContactId,result:{outcome,time,durationSeconds}};
}

export function matchesDial(r:MaqsamCallRecord,task:WorkspaceTask,now=Date.now()){
  const row=parseFinal(r,now);
  if (!row || task.owner!==row.owner || !supportsTaskCall(task) || task.workspaceChannels?.call || task.workspaceStop || task.ownershipConflict || task.doNotContact!==false ||
      task.contactId!==row.contactId || !hasWorkContact(task) || maqsamPhone(task.phone,task.country)!==row.phone) return null;
  const receipt=acceptedDialReceipt(task,process.env,now);
  if (receipt?.referenceId!==row.ref || row.result.time<receipt.time-1000 || row.result.time>receipt.time+15000) return null;
  return row.result;
}

// Invoked only by authenticated Maqsam ingestion. The dial response and a
// browser status check cannot create CRM activity. A native or manual call
// shares the same contact history and journal guard as the verified fallback.
export async function reconcileProviderCall(record:MaqsamCallRecord,{lookup,log}:Inputs) {
  if (process.env.DEMO_MODE==="true") return false;
  const row=parseFinal(record,Date.now());
  if (!row) return false;
  const taskId=recentDialTask(row.owner,row.phone,row.result.time,row.ref);
  if (!taskId) return false;
  const task=await lookup(row.owner,taskId);
  if (!task || task.id!==taskId) return false;
  const final=matchesDial(record,task);
  if (!final) return false;
  return !!(await log(row.owner,task,final)).logged;
}
