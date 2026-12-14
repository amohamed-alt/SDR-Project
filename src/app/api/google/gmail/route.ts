import type { NextRequest } from "next/server";
import { z } from "zod";
import * as crm from "@/lib/hubspot";
import { getWorkspaceTask } from "@/lib/workspace-tasks";
import { recordTrial } from "@/lib/workspace-trials";
import { logSentEmail } from "@/lib/workspace-email-log";
import { disconnectGmail, gmailStatus, sendGmail } from "@/lib/workspace-gmail";
import { checkMailRecipient, verifyMailbox } from "@/lib/workspace-verification";
import { hasRepHeaders, repApi } from "@/lib/workspace-delegation";
import { crmId, taskApi, taskJson } from "@/lib/workspace-task-api";

export const runtime = "nodejs";

const email=z.string().max(254).email();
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
  return repApi(req,"mail",async ({owner})=>matches(req,owner)
    ? taskJson(await gmailStatus(owner,hasRepHeaders(req))) : forbidden());
}
export async function POST(req:NextRequest) {
  return repApi(req,"mail",async ({owner})=>{
    if (!matches(req,owner) || !sameOrigin(req)) return forbidden();
    const input=await req.json().catch(()=>null);
    const verify=verification.safeParse(input);
    if (verify.success) {
      const status=await gmailStatus(owner,hasRepHeaders(req));
      if (!status.configured || (hasRepHeaders(req) && !status.canSend)) return forbidden();
      await checkMailRecipient(owner,verify.data,getWorkspaceTask);
      const verdict=await verifyMailbox(verify.data.to);
      // Manual Gmail compose leaves this application and has no server-side
      // confirmation step. Recheck eligibility after the provider round trip.
      if (!status.connected && verdict.result==="ok") await checkMailRecipient(owner,verify.data,getWorkspaceTask);
      return taskJson(verdict);
    }
    const parsed=message.safeParse(input);
    if (!parsed.success) return taskJson({error:"Review the task, sender, recipient, subject and message."},400);
    return taskJson(await sendGmail(owner,hasRepHeaders(req),parsed.data,{
      lookup:getWorkspaceTask,recordTrial,log:m=>logSentEmail(m,crm),
    }));
  });
}
export async function DELETE(req:NextRequest) {
  return taskApi(req,"sdr",async owner=>{
    if (owner==="manager" || hasRepHeaders(req) || !matches(req,owner) || !sameOrigin(req)) return forbidden();
    await disconnectGmail(owner);
    return taskJson({connected:false});
  });
}
