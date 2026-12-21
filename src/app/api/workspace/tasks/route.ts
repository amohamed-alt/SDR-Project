import * as capacityCrm from '@/lib/hubspot'
import { reserveDay } from '@/lib/day-capacity'
import type { NextRequest } from "next/server";
import { z } from "zod";
import { contactCompanyId, crmId, cursor, ownerKey, taskApi, taskJson } from "@/lib/workspace-task-api";
import { workspaceTasks } from "@/lib/workspace-tasks";
import { currentTarget } from "@/lib/work-target";
import { auditDelegation, repScope } from "@/lib/workspace-delegation";
import { taskReadOwner } from "@/lib/workspace-task-scope";
import { taskHiring } from "@/lib/task-hiring";
import { attachHiringReviews } from "@/lib/hiring-review";
import { withMailReceipts } from "@/lib/workspace-gmail";

export const runtime = "nodejs";
export const maxDuration = 60;
const list = z.object({
  owner:ownerKey.optional(), scope:z.enum(["today","overdue","all"]).default("today"),
  after:cursor, paging:z.literal("stable").optional(),
}).strict();
const complete = z.object({
  action:z.literal("complete"), taskId:crmId, confirm:z.literal(true),
  expectedDue:z.union([z.iso.datetime(),z.literal("")]).optional(),
}).strict();
const reschedule = z.object({
  action:z.literal("reschedule"), taskId:crmId, confirm:z.literal(true),
  expectedDue:z.union([z.iso.datetime(),z.literal("")]), due:z.iso.datetime({precision:3}),
}).strict();
const nextCall=reschedule.extend({action:z.literal("nextCall"),contactId:crmId,companyId:contactCompanyId});
const change = z.discriminatedUnion("action",[complete,reschedule,nextCall]);

export function GET(req:NextRequest) {
  return taskApi(req, "either", async actor => {
    const query = list.parse(Object.fromEntries(req.nextUrl.searchParams));
    const owner = taskReadOwner(req,actor,query.owner);
    const page=await workspaceTasks.list(owner,query.scope,query.after,new Date(),query.paging==="stable");
    await attachHiringReviews(page.tasks);
    const eligible=page.tasks.filter(t=>t.ats?.linked&&t.insights&&!t.doNotContact&&!t.ownershipConflict&&
      ![t.leadStatus,t.companyLeadStatus].includes("UNQUALIFIED"));
    if(eligible.length) {
      try {
        const hiring=await taskHiring(eligible);
        for(const task of eligible)task.hiring=hiring.get(task.companyId);
      } catch {
        // Public evidence must never block CRM tasks or hide an upstream failure.
        for(const task of eligible)task.hiring={status:"unavailable",checkedAt:"",sourceUrl:"",jobs:[],activeJobs:0,newJobs7d:0};
      }
    }
    const mail=repScope(req,actor,"mail");
    return taskJson(mail?.owner===owner&&!mail.preview?await withMailReceipts(page):page);
  });
}

export function POST(req:NextRequest) {
  return taskApi(req, "either", async actor => {
    const data = change.parse(await req.json());
    const scope = repScope(req,actor,data.action);
    if (!scope || scope.preview) return taskJson({error:"Select a rep and switch to live mode."},403);
    auditDelegation(actor,scope,data.action,req);
    if(data.action==="nextCall"){
      const target=await currentTarget(scope.owner,data,workspaceTasks.get)
      return taskJson(await reserveDay(capacityCrm,scope.owner,data.due,'',()=>workspaceTasks.nextCall(scope.owner,target)))
    }
    return taskJson(data.action==="complete" ? await workspaceTasks.complete(scope.owner,data.taskId,data.expectedDue)
      : await reserveDay(capacityCrm,scope.owner,data.due,data.expectedDue,()=>workspaceTasks.reschedule(scope.owner,data.taskId,data.expectedDue,data.due)));
  });
}
