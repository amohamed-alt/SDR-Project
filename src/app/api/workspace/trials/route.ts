import { supportsTaskCall } from "@/lib/workspace-call-source";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { repApi, hasRepHeaders } from "@/lib/workspace-delegation";
import { contactCompanyId, crmId, taskJson } from "@/lib/workspace-task-api";
import { hasTaskContact } from "@/lib/work-contact";
import { getWorkspaceTask } from "@/lib/workspace-tasks";
import {replyKinds} from "@/lib/reply-options";
import { openReply, getTrials, updateReplyEvidence, reviewedResume } from "@/lib/workspace-trials";
import {trackOutcome} from "@/lib/workspace-hooks";
import { recoverTrial } from "@/lib/trial-recovery";
import { currentTarget } from "@/lib/work-target";

export const runtime="nodejs";
export const maxDuration=60;
const ids={taskId:crmId,companyId:contactCompanyId,contactId:crmId};
const body=z.discriminatedUnion("action",[
 z.strictObject({...ids,companyId:crmId,action:z.literal("find")}),
 z.strictObject({...ids,companyId:crmId,action:z.literal("create"),choice:z.string().regex(/^[a-f0-9]{32}$/),confirm:z.literal(true)}),
 z.strictObject({...ids,action:z.literal("resume"),reviewedAt:z.number().int().positive(),revision:z.number().int().min(0).max(999999).optional()}),
 z.strictObject({...ids,action:z.literal("label"),reviewedAt:z.number().int().positive(),revision:z.number().int().min(0).max(999998),value:z.enum(replyKinds)}),
 z.strictObject({...ids,action:z.literal("reply"),pauseOnly:z.literal(true).optional(),outcome:z.enum(["reply","positive"]).optional(),channel:z.enum(["email","whatsapp","linkedin"]).optional()}),
]);
export function POST(req:NextRequest){
 return repApi(req,"activity",async({owner})=>{
   const raw=body.parse(await req.json()), task=await getWorkspaceTask(owner,raw.taskId);
   const input=await currentTarget(owner,raw,async()=>task);
   if(!task||task.owner!==owner||task.id!==input.taskId||task.companyId!==input.companyId||task.contactId!==input.contactId||
      !hasTaskContact(task)||task.doNotContact!==false)
     return taskJson({error:"Recheck this task, its owner and the contact preferences."},403);
   if(input.action==="label"){
     if(!await updateReplyEvidence(task,input,hasRepHeaders(req)?"manager":"rep"))
       return taskJson({error:"This reply or its label changed. Refresh to review it."},409);
     return taskJson({trials:await getTrials(task)});
   }
   if(input.action==="resume"){
     if(!await reviewedResume(task,input,hasRepHeaders(req)?"manager":"rep"))
       return taskJson({error:"The reply changed or is restricted. Refresh and review it first."},409);
     return taskJson({trials:await getTrials(task),linked:false});
   }
   if(input.action==="reply"){
     const at=await openReply(task);
     if(!at)return taskJson({error:"This reply is already paused. Refresh to review it first."},409);
     const linked=!input.pauseOnly&&task.companyId?await trackOutcome(owner,task.contactId,input.outcome||"reply",input.channel,undefined,undefined,{at,companyId:task.companyId}).catch(()=>false):false;
     return taskJson({trials:await getTrials(task),linked});
   }
   if(!supportsTaskCall(task))return taskJson({error:"Verify the original contact and company before recovery."},403);
   const state=await getTrials(task);
   if(state.connected||state.replied||(!state.wrong&&!state.exhausted))
     return taskJson({error:"A confirmed wrong number or three unsuccessful calls are required."},409);
   return taskJson(await recoverTrial(task,state.wrong,input.action==="create"?input.choice:undefined));
 });
}
