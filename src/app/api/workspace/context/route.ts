import type {NextRequest} from "next/server";
import {repApi} from "@/lib/workspace-delegation";
import {crmId,taskJson} from "@/lib/workspace-task-api";
import {weekLoad} from "@/lib/workspace-followups";
import {contactHistory} from "@/lib/workspace-history";
import {hasWorkContact} from "@/lib/work-contact";
import {getWorkspaceTask} from "@/lib/workspace-tasks";
import {riyadhDay} from "@/lib/workspace-task-store";
import * as crm from "@/lib/hubspot";
export const runtime="nodejs";
export function GET(req:NextRequest){
  return repApi(req,"tasks",async({owner})=>{
    if(req.nextUrl.searchParams.get("week")==="1")return taskJson(await weekLoad(crm,owner,riyadhDay()));
    const task=await getWorkspaceTask(owner,crmId.parse(req.nextUrl.searchParams.get("taskId")));
    if(!task||!hasWorkContact(task)||task.contactId!==req.nextUrl.searchParams.get("contactId")||
        task.companyId!==req.nextUrl.searchParams.get("companyId"))return taskJson({error:"Task changed"},409);
    return taskJson(await contactHistory(crm,task,true));
  });
}
