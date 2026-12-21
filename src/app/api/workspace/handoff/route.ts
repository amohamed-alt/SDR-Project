import type {NextRequest} from "next/server";
import {issueForReview,recoverForReview,startHandoffInput,recoverInput} from "@/lib/outreach-handoff";
import {repApi,hasRepHeaders} from "@/lib/workspace-delegation";
import {taskJson} from "@/lib/workspace-task-api";
import {getWorkspaceTask} from "@/lib/workspace-tasks";
import {handoffContact} from "@/lib/work-target";

export const runtime="nodejs";

export function POST(req:NextRequest){
  return repApi(req,"activity",async({owner})=>{
    const data=await req.json();
    if(data?.action==="recover"){
      const input=recoverInput.parse(data);
      const current=await getWorkspaceTask(owner,input.taskId);
      return taskJson(recoverForReview(owner,hasRepHeaders(req),await handoffContact(owner,input,current),input));
    }
    const input=startHandoffInput.parse(data);
    const current=await getWorkspaceTask(owner,input.taskId);
    return taskJson(issueForReview(owner,hasRepHeaders(req),await handoffContact(owner,input,current),input));
  });
}
