import type {NextRequest} from "next/server";
import {taskApi,taskJson} from "@/lib/workspace-task-api";
import {createPhoneLedger} from "@/lib/phone-ledger";
import {hasRepHeaders} from "@/lib/workspace-delegation";
import {workspaceManagerName} from "@/lib/workspace-auth";

export const runtime="nodejs";
const admin=(req:NextRequest)=>!hasRepHeaders(req)&&workspaceManagerName(req)==="Abdullah";
const denied=()=>taskJson({error:"Only Abdullah can manage phone lookup."},403);

export function GET(req:NextRequest){
  return taskApi(req,"manager",async()=>admin(req)?
    taskJson(await createPhoneLedger().settings(req.nextUrl.searchParams.get("check")==="balance")):denied());
}

export function POST(req:NextRequest){
  return taskApi(req,"manager",async()=>{
    const origin=process.env.GOOGLE_REDIRECT_URI;
    if(!admin(req)||!origin||!URL.canParse(origin)||new URL(origin).origin!==req.headers.get("origin")||
      !origin.startsWith("https://")||!req.headers.get("content-type")?.startsWith("application/json"))return denied();
    return taskJson(await createPhoneLedger().configure(await req.json()));
  });
}
