import type {NextRequest} from "next/server";
import {z} from "zod";
import * as crm from "@/lib/hubspot";
import {workspaceManagerName} from "@/lib/workspace-auth";
import {hasRepHeaders} from "@/lib/workspace-delegation";
import {taskApi,taskJson} from "@/lib/workspace-task-api";
import {inspectGmailReceipt} from "@/lib/workspace-gmail";
import {inspectSentEmail} from "@/lib/workspace-email-log";

export const runtime="nodejs";
const requestSchema=z.strictObject({check:z.string().min(80).max(600)});

// No CRM writer, sender, task identifiers, raw email or Gmail grant can be
// supplied by the browser. Only our local acknowledgement may change.
export function POST(request:NextRequest){
  return taskApi(request,"manager",async()=>{
    if(workspaceManagerName(request)!=="Abdullah"||hasRepHeaders(request)||
       request.headers.get("sec-fetch-site")!=="same-origin")
      return taskJson({error:"Manager access required."},403);
    if(Number(request.headers.get("content-length")??0)>1024)return taskJson({error:"Invalid reference."},413);
    const raw=await request.text();
    if(raw.length>1024)return taskJson({error:"Invalid reference."},413);
    const {check}=requestSchema.parse(JSON.parse(raw));
    try{
      const result=await inspectGmailReceipt(check,email=>inspectSentEmail(email,{
        batchRead:crm.batchRead,activityIds:crm.activityIds,readActivity:crm.readActivity
      }));
      return taskJson({result});
    }catch{return taskJson({error:"Refresh the monitor before checking again."},409)}
  });
}
