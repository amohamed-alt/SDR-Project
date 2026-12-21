import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { outreachActor } from "@/lib/workspace-auth";
import { auditDelegation, repApi, repScope } from "@/lib/workspace-delegation";
import { contactCompanyId, crmId, taskJson } from "@/lib/workspace-task-api";
import { callStatus } from "@/lib/workspace-call-status";
import { trackTouch } from "@/lib/workspace-hooks";
import { listMaqsamCalls } from "@/lib/maqsam-calls";
import * as crm from "@/lib/hubspot";
import { getWorkspaceTask } from "@/lib/workspace-tasks";
import { dialWorkspaceTaskDetailed } from "@/lib/maqsam-dial";
import { OwnershipBusy, withOwnershipLock } from "@/lib/ownership-lock";
import { currentTarget } from "@/lib/work-target";

export const runtime = "nodejs";
const input = z.strictObject({
  owner: z.string().max(24),
  taskId: z.string().regex(/^\d{1,32}$/),
  contactId: crmId,
  companyId: contactCompanyId,
  phone: z.string().regex(/^\+[1-9]\d{7,14}$/),
});

function reply(code: string, status: number, details?:Awaited<ReturnType<typeof dialWorkspaceTaskDetailed>>) {
  const headers=new Headers({"Cache-Control":"private, no-store"});
  if(code==="recent"&&details?.retryAfterSeconds)headers.set("Retry-After",String(details.retryAfterSeconds));
  return NextResponse.json(details??{code}, {status, headers});
}

export async function GET(request: NextRequest) {
  return repApi(request, "activity", async ({owner}) => {
    const taskId=crmId.parse(request.nextUrl.searchParams.get("taskId"));
    return taskJson(await callStatus(owner,taskId,{lookup:getWorkspaceTask,crm,providerCalls:listMaqsamCalls,includeActivityId:true,
      confirmedConnection:(task,activityId,at)=>trackTouch(owner,{channel:"call",contactId:task.contactId,
        taskId:task.id,companyId:task.companyId,body:"",activityId,at},undefined,null,task),
    }));
  });
}

export async function POST(request: NextRequest) {
  const initiator = outreachActor(request);
  if (!initiator) return reply("forbidden", 401);
  const scope = repScope(request, initiator, "dial");
  if (!scope) return reply("forbidden", 403);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    // Pre-deployment tabs only understand "task" as a refresh instruction.
    const missingLinks = parsed.error.issues.every(issue => issue.path[0] === "contactId" || issue.path[0] === "companyId");
    return missingLinks ? reply("task", 409) : reply("invalid", 400);
  }
  if (scope.owner !== parsed.data.owner) return reply("forbidden", 403);
  auditDelegation(initiator, scope, "dial", request);
  const actor = () => outreachActor(request) === initiator ? scope.owner : null;
  try {
    // A company match may have the contact lock for a few seconds.
    // Wait only before entering the dial operation. Never retry a dial.
    const until=Date.now()+5000;
    const start=async()=>{
      for (;;) {
        const target=await currentTarget(scope.owner,parsed.data,getWorkspaceTask);
        const scopeKey=target.companyId || {contactId:target.contactId};
        let started=false;
        try {
          return await withOwnershipLock(scopeKey,async()=>{
            if (request.signal.aborted) throw new OwnershipBusy();
            started=true;
            return dialWorkspaceTaskDetailed(target,{actor,lookup:(owner,id)=>getWorkspaceTask(owner,id,true)});
          });
        } catch(error) {
          if (started || !(error instanceof OwnershipBusy) || parsed.data.companyId ||
              request.signal.aborted || Date.now()>=until) throw error;
          await new Promise(resolve=>setTimeout(resolve,250));
        }
      }
    };
    const result = await start();
    const {code}=result;
    const status=code==="accepted"?200:code==="forbidden"?403:
      code==="configuration"||code==="uncertain"?503:code==="throttled"||code==="recent"?429:409;
    return reply(code,status,result);
  } catch (error) {
    if (error instanceof OwnershipBusy) return reply("task", 409);
    return reply("unavailable", 503);
  }
}
