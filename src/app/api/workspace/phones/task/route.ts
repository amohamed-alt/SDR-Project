import type {NextRequest} from "next/server";
import * as crm from "@/lib/hubspot";
import {phoneTask,phoneTaskInput} from "@/lib/phone-task";
import {repApi} from "@/lib/workspace-delegation";
import {taskJson} from "@/lib/workspace-task-api";
import {getWorkspaceTask} from "@/lib/workspace-tasks";

export const runtime="nodejs";
export const maxDuration=60;

export function POST(req:NextRequest){
  return repApi(req,"phone",async({owner})=>{
    const origin=process.env.GOOGLE_REDIRECT_URI;
    if(!origin||!URL.canParse(origin)||new URL(origin).origin!==req.headers.get("origin")||
       !/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")??""))
      return taskJson({error:"Reopen this task and try again."},403);
    const input=phoneTaskInput.safeParse(await req.json());
    if(!input.success)return taskJson({error:"Confirm the matched LinkedIn contact before adding a call task."},400);
    return taskJson(await phoneTask(owner,input.data,{crm,lookup:getWorkspaceTask}));
  });
}
