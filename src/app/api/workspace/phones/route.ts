import type {NextRequest} from "next/server";
import {repApi} from "@/lib/workspace-delegation";
import {taskJson} from "@/lib/workspace-task-api";
import {getWorkspaceTask} from "@/lib/workspace-tasks";
import {createPhoneLedger} from "@/lib/phone-ledger";
import {isNumberOwner} from "@/lib/workspace-numbers";
import {phoneInput,phoneRequest} from "@/lib/phone-records";
import * as crm from "@/lib/hubspot";

export const runtime="nodejs";
export const maxDuration=60;

export function GET(req:NextRequest){
  return repApi(req,"phone",async({owner})=>isNumberOwner(owner)?
    taskJson(createPhoneLedger().budget(owner)):taskJson({error:"Phone lookup is unavailable for this rep."},403));
}

export function POST(req:NextRequest){
  return repApi(req,"phone",async({owner})=>{
    const origin=process.env.GOOGLE_REDIRECT_URI;
    if(!origin||!URL.canParse(origin)||new URL(origin).origin!==req.headers.get("origin")||
       !req.headers.get("content-type")?.startsWith("application/json"))return taskJson({error:"Reopen this task and try again."},403);
    const input=phoneInput.safeParse(await req.json());
    if(!input.success)return taskJson({error:"Check the LinkedIn profile and contact details."},400);
    return taskJson(await phoneRequest(owner,input.data,{crm,lookup:getWorkspaceTask}));
  });
}
