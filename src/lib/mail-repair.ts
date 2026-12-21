import { repHeaders, type ManagerMode } from "./rep-view.ts";
import type { WorkspaceTask } from "./workspace-task-types.ts";
import { channelBlocked } from "./channel-preferences.ts";
import { hasTaskContact } from "./work-contact.ts";

export type MailReceipt = NonNullable<WorkspaceTask["mailReceipt"]>;
export type ReceiptUpdate = (task:WorkspaceTask,receipt:MailReceipt)=>void;

export function mailToCheck(tasks:readonly WorkspaceTask[],owner:WorkspaceTask["owner"],mode?:ManagerMode){
 if(mode==="simulate")return [];
 const seen=new Set<string>();
 return tasks.filter(task=>{
  if(task.owner!==owner||!hasTaskContact(task)||!task.id||task.workspaceStop||
     channelBlocked(task,"email")||!["NOT_STARTED","IN_PROGRESS","WAITING","DEFERRED"].includes(task.status)||
     !task.mailReceipt||!["review","retry","uncertain"].includes(task.mailReceipt)||seen.has(task.id))return false;
  seen.add(task.id);
  return true;
 });
}

// A log repair never supplies a recipient address, text or sender. The server
// requires the original sealed receipt and checks the CRM links again.
export async function repairMailLog(task:WorkspaceTask,mode?:ManagerMode){
 if(mode==="simulate"||channelBlocked(task,"email")||task.workspaceStop)throw Error("Unavailable task");
 const res=await fetch("/api/google/gmail?organizer="+task.owner,{
  method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(30000),
  headers:{"Content-Type":"application/json",...repHeaders(task.owner,mode)},
  body:JSON.stringify({action:"retryLog",taskId:task.id,contactId:task.contactId,companyId:task.companyId}),
 });
 const data=res.ok?await res.json():null;
 if(data?.logged!==true||data?.sent!==true||data?.reused!==true)throw Error("Check HubSpot");
}
