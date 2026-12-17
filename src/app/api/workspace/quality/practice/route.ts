import type {NextRequest} from "next/server";
import {z} from "zod";
import {taskApi,taskJson} from "@/lib/workspace-task-api";
import {hasRepHeaders} from "@/lib/workspace-delegation";
import {workspaceManagerName} from "@/lib/workspace-auth";
import {listMaqsamCalls} from "@/lib/maqsam-calls";
import {qualityConversation} from "@/lib/quality-monitor";
import {callPractice} from "@/lib/call-practice";

export const runtime="nodejs";
const handle=z.string().regex(/^[\w-]{43}$/);
const input=z.strictObject({days:z.union([z.literal(1),z.literal(7)]),id:handle,basis:handle});
export function POST(req:NextRequest){
  return taskApi(req,"manager",async()=>{
    if(workspaceManagerName(req)!=="Abdullah"||hasRepHeaders(req))return taskJson({error:"forbidden"},403);
    const raw=await req.text();
    if(raw.length>400)return taskJson({error:"size"},413);
    const {days,id,basis}=input.parse(JSON.parse(raw));
    const conversation=qualityConversation(await listMaqsamCalls(),days,id);
    if(!conversation?.text||conversation.basis!==basis)return taskJson({error:"Refresh the conversation."},409);
    return taskJson(await callPractice(conversation.text));
  });
}
