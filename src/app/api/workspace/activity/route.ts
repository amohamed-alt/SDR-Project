import type {NextRequest} from "next/server";
import {taskApi,taskJson} from "@/lib/workspace-task-api";
import {repApi} from "@/lib/workspace-delegation";
import {activityReadiness,logActivity,logInput} from "@/lib/workspace-activity";
import {getWorkspaceTask} from "@/lib/workspace-tasks";
import * as crm from "@/lib/hubspot";

export const runtime="nodejs";
export const maxDuration=60;

export function GET(req:NextRequest){
  return taskApi(req,"manager",async()=>taskJson(await activityReadiness(crm)));
}

export function POST(req:NextRequest) {
  return repApi(req,"activity",async ({owner})=>{
    const input=logInput.parse(await req.json());
    return taskJson(await logActivity(owner,input,{crm,lookup:getWorkspaceTask}));
  });
}
