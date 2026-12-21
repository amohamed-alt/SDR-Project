import type { NextRequest } from "next/server";
import { z } from "zod";
import * as crm from "@/lib/hubspot";
import { hasRecentDial } from "@/lib/maqsam-dial";
import { linkWorkCompany } from "@/lib/work-company";
import { repApi } from "@/lib/workspace-delegation";
import { crmId, taskJson } from "@/lib/workspace-task-api";
import { getWorkspaceTask } from "@/lib/workspace-tasks";

export const runtime="nodejs";
export const maxDuration=60;
const input=z.strictObject({taskId:crmId,contactId:crmId,companyId:z.literal("")});

export function POST(req:NextRequest) {
  return repApi(req,"resolveCompany",async ({owner})=>{
    const {taskId,contactId}=input.parse(await req.json());
    return taskJson(await linkWorkCompany(owner,taskId,contactId,{
      crm,lookup:getWorkspaceTask,recentDial:hasRecentDial,
    }));
  });
}
