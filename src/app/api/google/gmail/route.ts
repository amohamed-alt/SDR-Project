import type { NextRequest } from "next/server";
import {trackTouch} from "@/lib/workspace-hooks";
import { z } from "zod";
import * as crm from "@/lib/hubspot";
import { getWorkspaceTask } from "@/lib/workspace-tasks";
import { recordTrial } from "@/lib/workspace-trials";
import { logSentEmail } from "@/lib/workspace-email-log";
import { deliveryStatus, disconnectGmail, gmailStatus, hasManagerMailbox, retryGmailLog, sendGmail } from "@/lib/workspace-gmail";
import { workspaceManagerName } from "@/lib/workspace-auth";
import { syncMailboxStatus } from "@/lib/workspace-verification-sync";
import { checkMailRecipient, verifyMailbox } from "@/lib/workspace-verification";
import { hasRepHeaders, repApi } from "@/lib/workspace-delegation";
import { crmId, taskApi, taskJson } from "@/lib/workspace-task-api";

export const runtime = "nodejs";

const email=z.string().max(254).email();
const target=z.strictObject({taskId:crmId,companyId:crmId,contactId:crmId});
const retry=target.extend({action:z.literal("retryLog")});
const verification=z.strictObject({
  action:z.literal("verify"),taskId:crmId,companyId:crmId,contactId:crmId,to:email,
});
const message=z.strictObject({
  taskId:crmId,companyId:crmId,contactId:crmId,from:email,to:email,
  subject:z.string().trim().min(1).max(240).regex(/^[^\r\n\0]+$/),
  body:z.string().trim().min(1).max(12000),confirm:z.literal(true),
});
function matches(req:NextRequest,owner:string) {
  const ids=req.nextUrl.searchParams.getAll("organizer");
  return ids.length===1 && ids[0]===owner;
}
function sameOrigin(req:NextRequest) {
  const uri=process.env.GOOGLE_REDIRECT_URI;
  return !!uri && URL.canParse(uri) && req.headers.get("origin")===new URL(uri).origin;
}
const forbidden=()=>taskJson({error:"Verify the selected sender and sign in again."},403);
export async function GET(req:NextRequest) {
  if(matches(req,"abdullah"))return taskApi(req,"manager",async()=>{
    if(hasRepHeaders(req)||workspaceManagerName(req)!=="Abdullah")return forbidden();
    return taskJson(await gmailStatus("abdullah",false));
  });
  return repApi(req,"mail",async ({owner})=>{
    if(!matches(req,owner))return forbidden();
    const params=req.nextUrl.searchParams;
    const ids=target.safeParse({taskId:params.get("taskId"),contactId:params.get("contactId"),companyId:params.get("companyId")});
    const manager=workspaceManagerName(req)==="Abdullah";
    if (manager!==hasRepHeaders(req))return forbidden();
    const status=await gmailStatus(owner,manager);
    return taskJson({...status,...(ids.success&&{delivery:await deliveryStatus(owner,ids.data)}),
      ...(manager && hasManagerMailbox(owner) && {managerMailbox:await gmailStatus("abdullah",false)})});
  });
}
export async function POST(req:NextRequest) {
  return repApi(req,"mail",async ({owner})=>{
    if (!matches(req,owner) || !sameOrigin(req)) return forbidden();
    const manager=workspaceManagerName(req)==="Abdullah";
    if (manager!==hasRepHeaders(req))return forbidden();
    const input=await req.json().catch(()=>null);
    const retryInput=retry.safeParse(input);
    if(retryInput.success)return taskJson(await retryGmailLog(owner,retryInput.data,m=>logSentEmail(m,crm)));
    const verify=verification.safeParse(input);
    if (verify.success) {
      await checkMailRecipient(owner,verify.data,getWorkspaceTask);
      const verdict=await verifyMailbox(verify.data.to);
      const current=await checkMailRecipient(owner,verify.data,getWorkspaceTask);
      const sync=await syncMailboxStatus(current,verdict,crm);
      // Opening an external draft leaves the dashboard. Recheck after all provider round trips.
      if(verdict.result==="ok"&&!((await gmailStatus(owner,manager)).connected))
        await checkMailRecipient(owner,verify.data,getWorkspaceTask);
      return taskJson({...verdict,sync});
    }
    const parsed=message.safeParse(input);
    if (!parsed.success) return taskJson({error:"Review the task, sender, recipient, subject and message."},400);
    let confirmed:Awaited<ReturnType<typeof getWorkspaceTask>>=null;
    const receipt=await sendGmail(owner,manager,parsed.data,{
      lookup:async(rep,id)=>confirmed=await getWorkspaceTask(rep,id),recordTrial,log:m=>logSentEmail(m,crm),
      onVerification:(task,v)=>syncMailboxStatus(task,v,crm),
    });
    if(receipt.sent&&!receipt.reused)await trackTouch(owner,{...parsed.data,channel:"email",ctaTest:req.headers.get("x-workspace-cta-test")},undefined,manager,confirmed)
      .catch(()=>console.warn("Email attribution unavailable."));
    return taskJson(receipt);
  });
}
export async function DELETE(req:NextRequest) {
  return taskApi(req,"either",async actor=>{
    const owner=actor==="manager" ? workspaceManagerName(req)==="Abdullah" ? "abdullah" : null : actor;
    if (!owner || hasRepHeaders(req) || !matches(req,owner) || !sameOrigin(req)) return forbidden();
    await disconnectGmail(owner);
    return taskJson({connected:false});
  });
}
