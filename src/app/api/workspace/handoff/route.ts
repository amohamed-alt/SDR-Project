import type {NextRequest} from "next/server";
import {beginHandoff,handoffInput} from "@/lib/outreach-handoff";
import {repApi,hasRepHeaders} from "@/lib/workspace-delegation";
import {taskJson} from "@/lib/workspace-task-api";
import {getWorkspaceTask} from "@/lib/workspace-tasks";

export const runtime="nodejs";

export function POST(req:NextRequest){
  return repApi(req,"activity",async({owner})=>{
    const input=handoffInput.parse(await req.json());
    const current=await getWorkspaceTask(owner,input.taskId);
    return taskJson(beginHandoff(owner,hasRepHeaders(req),current,input));
  });
}
