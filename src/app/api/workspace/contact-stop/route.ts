import type {NextRequest} from "next/server";
import {z} from "zod";
import {repApi,hasRepHeaders} from "@/lib/workspace-delegation";
import {workspaceManagerName} from "@/lib/workspace-auth";
import {taskJson,crmId,contactCompanyId} from "@/lib/workspace-task-api";
import {hasTaskContact} from "@/lib/work-contact";
import {getWorkspaceTask} from "@/lib/workspace-tasks";
import {currentTarget} from "@/lib/work-target";
import {contactChannels} from "@/lib/channel-preferences";
import {addChannelStops,addStop,releaseStop} from "@/lib/workspace-contact-stop";

export const runtime="nodejs";
const fields={taskId:crmId,contactId:crmId,companyId:contactCompanyId,confirm:z.literal(true)};
const input=z.discriminatedUnion("action",[
 z.strictObject({...fields,action:z.literal("stop")}),
 z.strictObject({...fields,action:z.literal("restrict"),channels:z.array(z.enum(contactChannels)).min(1).max(3).refine(v=>new Set(v).size===v.length)}),
 z.strictObject({...fields,action:z.literal("release"),channel:z.enum(contactChannels).optional(),key:z.string().regex(/^[a-f0-9]{32}$/),permissionVerified:z.literal(true)}),
]);
export function POST(req:NextRequest){
 return repApi(req,"activity",async({owner})=>{
  const data=input.parse(await req.json());
  const delegated=hasRepHeaders(req);
  if(data.action==="release"&&(!delegated||workspaceManagerName(req)!=="Abdullah"))return taskJson({error:"Lead review required."},403);
  const task=await getWorkspaceTask(owner,data.taskId);
  if(!task||task.id!==data.taskId||task.owner!==owner||task.contactId!==data.contactId||
     task.companyId!==(await currentTarget(owner,data,async()=>task)).companyId||!hasTaskContact(task)||task.status==="COMPLETED")
    return taskJson({error:"Review the current task and its owner."},403);
  if(data.action==="stop")return taskJson({key:await addStop(task.contactId,delegated?"manager":owner)});
  if(data.action==="restrict")return taskJson({keys:await addChannelStops(task.contactId,delegated?"manager":owner,data.channels)});
  const channel=data.channel;
  if(task.workspaceStop?.crmBlocked||(!task.workspaceStop&&task.doNotContact)||
    (channel&&(task.workspaceStop||task.workspaceChannels?.[channel]?.crmBlocked||
       (!task.workspaceChannels?.[channel]&&(channel==="email"?task.emailOptOut:channel==="whatsapp"&&task.whatsappDeclined)))))
    return taskJson({error:"Review the contact preferences in HubSpot first."},409);
  if(!await releaseStop(task.contactId,data.key,channel))return taskJson({error:"The stop changed. Refresh before reviewing."},409);
  return taskJson({released:true});
 });
}
