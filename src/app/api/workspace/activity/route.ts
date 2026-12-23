import type {NextRequest} from "next/server";
import {z} from "zod";
import {taskApi,taskJson} from "@/lib/workspace-task-api";
import {hasRepHeaders,repApi} from "@/lib/workspace-delegation";
import {checkHandoff} from "@/lib/outreach-handoff";
import {trackTouch} from "@/lib/workspace-hooks";
import {logActivity,logInput} from "@/lib/workspace-activity";
import {workspaceCrmReadiness} from "@/lib/workspace-crm-readiness";
import {getWorkspaceTask} from "@/lib/workspace-tasks";
import {currentTarget,handoffContact} from "@/lib/work-target";
import {saveWorklistNote} from "@/lib/worklist-note";
import * as crm from "@/lib/hubspot";

export const runtime="nodejs";
export const maxDuration=60;
const internalNote=z.string().trim().min(1).max(1000).refine(text=>!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text));

export function GET(req:NextRequest){
  return taskApi(req,"manager",async()=>taskJson(await workspaceCrmReadiness(crm)));
}

export function POST(req:NextRequest) {
  return repApi(req,"activity",async ({owner})=>{
    const raw=await req.json();
    const {handoff,internalComment,...fields}=raw??{};
    const original=logInput.parse(fields);
    if(internalComment!==undefined&&original.channel!=="whatsapp")
      return taskJson({error:"Internal comments are available for WhatsApp only."},400);
    // Keep the private text out of the communication body, handoff and analytics.
    const whatsappConfirmation=internalComment===undefined?undefined:
      {comment:internalNote.parse(internalComment),handoff:z.string().max(100).parse(handoff)};
    const input=await currentTarget(owner,original,getWorkspaceTask);
    const matched:{task?:Awaited<ReturnType<typeof getWorkspaceTask>>}={};
    const receipt=await logActivity(owner,input,{crm,whatsappConfirmation,lookup:async(rep,id)=>{
      const current=await getWorkspaceTask(rep,id);
      if(original.channel!=="call"){
        const target=await handoffContact(rep,original,current);
        // A retry after a partial save has already logged this channel. Recheck
        // the original signature. The journal permits only an identical replay.
        const signed=whatsappConfirmation&&target?.trials?.whatsapp
          ? {...target,trials:{...target.trials,whatsapp:false}} : target;
        checkHandoff(rep,hasRepHeaders(req),signed,original,handoff);
      }
      matched.task=current;
      return current;
    }});
    if(receipt.logged&&!receipt.reused&&matched.task){
      const message=input.channel!=="call"?input:input.outcome==="connected"?
        {...input,body:req.headers.get("x-workspace-call-trigger")||"",activityId:receipt.activityId,at:Date.now()}:null;
      if(message)await trackTouch(owner,message,undefined,hasRepHeaders(req),matched.task)
        .catch(()=>console.warn("Activity attribution unavailable."));
    }
    if(whatsappConfirmation&&receipt.logged){
      try{
        const note=await saveWorklistNote(owner,{
          taskId:input.taskId,contactId:input.contactId,companyId:input.companyId,confirm:true,
          body:whatsappConfirmation.comment,whatsappActivityId:receipt.activityId,
        },crm,getWorkspaceTask);
        return taskJson({...receipt,commentSaved:true,noteId:note.noteId});
      }catch{
        return taskJson({...receipt,commentSaved:false,
          error:"WhatsApp logged. Internal comment not confirmed. Retry saving without resending."},502);
      }
    }
    return taskJson(receipt);
  });
}
