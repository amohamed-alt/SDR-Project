import type {NextRequest} from "next/server";
import {taskApi,taskJson} from "@/lib/workspace-task-api";
import {activityReadiness,logActivity,logInput} from "@/lib/workspace-activity";
import {getWorkspaceTask} from "@/lib/workspace-tasks";
import * as crm from "@/lib/hubspot";

export const runtime="nodejs";
export const maxDuration=60;

export function GET(req:NextRequest){
  return taskApi(req,"manager",async()=>taskJson(await activityReadiness(crm)));
}

export function POST(req:NextRequest) {
  return taskApi(req,"sdr",async actor=>{
    if(actor==="manager")return taskJson({error:"The assigned rep logs outreach."},403);
    const input=logInput.parse(await req.json());
    return taskJson(await logActivity(actor,input,{crm,lookup:getWorkspaceTask}));
  });
}
