import type {NextRequest} from "next/server";
import {workspaceManagerName} from "@/lib/workspace-auth";
import {hasRepHeaders} from "@/lib/workspace-delegation";
import {taskApi,taskJson} from "@/lib/workspace-task-api";
import {bookingReviews,feedbackInput,saveSalesReview} from "@/lib/meeting-feedback";
import * as crm from "@/lib/hubspot";

export const runtime="nodejs";
function run(req:NextRequest,write=false){
 return taskApi(req,"manager",async()=>{
  if(workspaceManagerName(req)!=="Abdullah"||hasRepHeaders(req))return taskJson({error:"Manager access required."},403);
  if(!write)return taskJson(await bookingReviews(crm));
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")||""))return taskJson({error:"JSON required."},415);
  const input=feedbackInput.parse(await req.json());
  const result=await saveSalesReview(input,crm);
  return result.ok?taskJson(result):taskJson({error:"Review changed or meeting no longer verified. Refresh and check again."},409);
 });
}
export const GET=(req:NextRequest)=>run(req);
export const POST=(req:NextRequest)=>run(req,true);
