import type {NextRequest} from "next/server";
import * as crm from "@/lib/hubspot";
import {listMaqsamCalls,maqsamHistoryStatus} from "@/lib/maqsam-calls";
import {qualityConversation,qualityReport} from "@/lib/quality-monitor";
import {workspaceManagerName} from "@/lib/workspace-auth";
import {hasRepHeaders} from "@/lib/workspace-delegation";
import {taskApi,taskJson} from "@/lib/workspace-task-api";

export const runtime="nodejs";
export const maxDuration=75;
const pending=new Map<number,ReturnType<typeof qualityReport>>();

export function GET(request:NextRequest){
  return taskApi(request,"manager",async()=>{
    if(workspaceManagerName(request)!=="Abdullah"||hasRepHeaders(request))return taskJson({error:"Manager access required."},403);
    const params=request.nextUrl.searchParams;
    const raw=params.get("days")??"1",id=params.get("conversation");
    if(!["1","7"].includes(raw)||params.getAll("days").length>1||params.getAll("conversation").length>1||
      (id!==null&&!/^[\w-]{43}$/.test(id)))return taskJson({error:"Invalid quality review request."},400);
    const days=raw==="1"?1:7;
    if(id){
      const conversation=qualityConversation(await listMaqsamCalls(),days,id);
      return conversation?taskJson(conversation):taskJson({error:"Call unavailable in this date range."},404);
    }
    let report=pending.get(days);
    if(!report){
      report=qualityReport(days,{crm,calls:listMaqsamCalls,status:maqsamHistoryStatus}).finally(()=>pending.delete(days));
      pending.set(days,report);
    }
    return taskJson(await report);
  });
}
