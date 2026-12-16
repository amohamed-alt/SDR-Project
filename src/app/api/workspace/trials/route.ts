import type { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { repApi, hasRepHeaders } from "@/lib/workspace-delegation";
import { crmId, taskJson } from "@/lib/workspace-task-api";
import { getWorkspaceTask } from "@/lib/workspace-tasks";
import {replyKinds} from "@/lib/reply-options";
import { recordTrial, getTrials, updateReplyEvidence } from "@/lib/workspace-trials";
import {trackOutcome} from "@/lib/workspace-hooks";
import { recoverTrial } from "@/lib/trial-recovery";

export const runtime="nodejs";
export const maxDuration=60;
const ids={taskId:crmId,companyId:crmId,contactId:crmId};
const body=z.discriminatedUnion("action",[
 z.strictObject({...ids,action:z.literal("find")}),
 z.strictObject({...ids,action:z.literal("create"),choice:z.string().regex(/^[a-f0-9]{32}$/),confirm:z.literal(true)}),
 z.strictObject({...ids,action:z.literal("resume"),reviewedAt:z.number().int().positive()}),
 z.strictObject({...ids,action:z.literal("label"),reviewedAt:z.number().int().positive(),revision:z.number().int().min(0).max(999998),value:z.enum(replyKinds)}),
 z.strictObject({...ids,action:z.literal("reply"),pauseOnly:z.literal(true).optional(),outcome:z.enum(["reply","positive"]).optional(),channel:z.enum(["email","whatsapp","linkedin"]).optional()}),
]);
export function POST(req:NextRequest){
 return repApi(req,"activity",async({owner})=>{
   const input=body.parse(await req.json()), task=await getWorkspaceTask(owner,input.taskId);
   if(!task||task.owner!==owner||task.id!==input.taskId||task.companyId!==input.companyId||task.contactId!==input.contactId||
      task.ownershipConflict||task.doNotContact!==false)
     return taskJson({error:"Recheck this task, its owner and the contact preferences."},403);
   if(input.action==="label"){
     if(!await updateReplyEvidence(task,input,hasRepHeaders(req)?"manager":"rep"))
       return taskJson({error:"This reply or its label changed. Refresh to review it."},409);
     return taskJson({trials:await getTrials(task)});
   }
   if(input.action==="reply"||input.action==="resume"){
     if(input.action==="resume"&&(await getTrials(task)).replyAt!==input.reviewedAt)
       return taskJson({error:"The reply changed. Refresh and review it first."},409);
     // A late resume can clear only the exact reply that was reviewed.
     const at=input.action==="resume"?input.reviewedAt+1:Date.now();
     await recordTrial(task,{id:randomUUID(),kind:input.action,at});
     const linked=input.action==="reply"&&!input.pauseOnly?await trackOutcome(owner,task.contactId,input.outcome||"reply",input.channel,undefined,undefined,{at,companyId:task.companyId}).catch(()=>false):false;
     return taskJson({trials:await getTrials(task),linked});
   }
   if(task.type!=="CALL")return taskJson({error:"Contact recovery requires a call task."},403);
   const state=await getTrials(task);
   if(state.connected||state.replied||(!state.wrong&&!state.exhausted))
     return taskJson({error:"A confirmed wrong number or three unsuccessful calls are required."},409);
   return taskJson(await recoverTrial(task,state.wrong,input.action==="create"?input.choice:undefined));
 });
}
