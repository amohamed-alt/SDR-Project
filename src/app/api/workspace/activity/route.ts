import type {NextRequest} from "next/server";
import {taskApi,taskJson} from "@/lib/workspace-task-api";
import {hasRepHeaders,repApi} from "@/lib/workspace-delegation";
import {checkHandoff} from "@/lib/outreach-handoff";
import {trackTouch} from "@/lib/workspace-hooks";
import {logActivity,logInput} from "@/lib/workspace-activity";
import {workspaceCrmReadiness} from "@/lib/workspace-crm-readiness";
import {getWorkspaceTask} from "@/lib/workspace-tasks";
import {currentTarget,handoffContact} from "@/lib/work-target";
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
    const original=logInput.parse(fields);
    const input=await currentTarget(owner,original,getWorkspaceTask);
    const matched:{task?:Awaited<ReturnType<typeof getWorkspaceTask>>}={};
    const receipt=await logActivity(owner,input,{crm,lookup:async(rep,id)=>{
      const current=await getWorkspaceTask(rep,id);
      if(original.channel!=="call")checkHandoff(rep,hasRepHeaders(req),await handoffContact(rep,original,current),original,handoff);
      matched.task=current;
      return current;
    }});
    if(receipt.logged&&!receipt.reused&&matched.task){
      const message=input.channel!=="call"?input:input.outcome==="connected"?
        {...input,body:req.headers.get("x-workspace-call-trigger")||"",activityId:receipt.activityId,at:Date.now()}:null;
      if(message)await trackTouch(owner,message,undefined,hasRepHeaders(req),matched.task)
        .catch(()=>console.warn("Activity attribution unavailable."));
    }
    return taskJson(receipt);
  });
}
