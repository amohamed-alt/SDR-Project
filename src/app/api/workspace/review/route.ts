import type {NextRequest} from "next/server";
import {z} from "zod";
import * as crm from "@/lib/hubspot";
import {workspaceManagerName} from "@/lib/workspace-auth";
import {hasRepHeaders} from "@/lib/workspace-delegation";
import {taskApi,taskJson} from "@/lib/workspace-task-api";
import {createInventoryReview} from "@/lib/workspace-review";

export const runtime="nodejs";
export const maxDuration=60;
const review=createInventoryReview(crm);
const request=z.strictObject({action:z.enum(["start","continue","restart"])});
const admin=(req:NextRequest)=>!hasRepHeaders(req)&&workspaceManagerName(req)==="Abdullah";

export function GET(req:NextRequest){
  return taskApi(req,"manager",async()=>admin(req)?taskJson(await review.get()):taskJson({error:"Manager access required."},403));
}
export function POST(req:NextRequest){
  return taskApi(req,"manager",async()=>{
    if(!admin(req))return taskJson({error:"Manager access required."},403);
    const {action}=request.parse(await req.json());
    const {progress,latest}=await review.step(action);
    // The previous report is already on screen. Keep subsequent batches small.
    return taskJson({progress,latest:progress?null:latest});
  });
}
