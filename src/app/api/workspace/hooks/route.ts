import type {NextRequest} from "next/server";
import {workspaceManagerName} from "@/lib/workspace-auth";
import {hasRepHeaders} from "@/lib/workspace-delegation";
import {taskApi,taskJson} from "@/lib/workspace-task-api";
import * as crm from "@/lib/hubspot";
import {hookReport,unmatchedReplies} from "@/lib/workspace-hooks";
export const runtime="nodejs";
export function GET(req:NextRequest){
 return taskApi(req,"manager",async()=>{
  if(workspaceManagerName(req)!=="Abdullah"||hasRepHeaders(req))return taskJson({error:"Manager access required."},403);
  const [rows,unmatched]=await Promise.all([hookReport(undefined,crm,req.nextUrl.searchParams.get("window")==="full",req.nextUrl.searchParams.get("company")==="single"),unmatchedReplies()]);
  return taskJson({rows,unmatched});
 });
}
