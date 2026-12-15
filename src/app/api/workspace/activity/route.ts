import type {NextRequest} from "next/server";
import {taskApi,taskJson} from "@/lib/workspace-task-api";
import {hasRepHeaders,repApi} from "@/lib/workspace-delegation";
import {checkHandoff} from "@/lib/outreach-handoff";
import {trackTouch} from "@/lib/workspace-hooks";
import {logActivity,logInput} from "@/lib/workspace-activity";
import {workspaceCrmReadiness} from "@/lib/workspace-crm-readiness";
import {getWorkspaceTask} from "@/lib/workspace-tasks";
import * as crm from "@/lib/hubspot";

export const runtime="nodejs";
export const maxDuration=60;

export function GET(req:NextRequest){
  return taskApi(req,"manager",async()=>taskJson(await workspaceCrmReadiness(crm)));
}

export function POST(req:NextRequest) {
  return repApi(req,"activity",async ({owner})=>{
    const raw=await req.json();
    const {handoff,...fields}=raw??{};
    const input=logInput.parse(fields);
    if(input.channel==="call")return taskJson(await logActivity(owner,input,{crm,lookup:getWorkspaceTask}));
    const receipt=await logActivity(owner,input,{crm,lookup:async(rep,id)=>{
      const current=await getWorkspaceTask(rep,id);
      checkHandoff(rep,hasRepHeaders(req),current,input,handoff);
      return current;
    }});
    if(receipt.logged&&!receipt.reused)await trackTouch(owner,input,undefined,hasRepHeaders(req)).catch(()=>{});
    return taskJson(receipt);
  });
}
