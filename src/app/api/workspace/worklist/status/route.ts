import type { NextRequest } from "next/server";
import { z } from "zod";
import * as crm from "@/lib/hubspot";
import { repApi } from "@/lib/workspace-delegation";
import { crmId, taskJson } from "@/lib/workspace-task-api";
import { getWorkspaceTask } from "@/lib/workspace-tasks";
import { readWorklistStatus, updateWorklistStatus } from "@/lib/worklist-status";

export const runtime = "nodejs";
export const maxDuration = 60;

const form = z.object({
  taskId: crmId,
  contactId: crmId,
  expectedStatus: z.string().max(256),
  status: z.string().min(1).max(256),
  confirm: z.literal(true),
}).strict();

export function GET(req: NextRequest) {
  return repApi(req, "tasks", async ({ owner }) => {
    const taskId = crmId.parse(req.nextUrl.searchParams.get("taskId"));
    return taskJson(await readWorklistStatus(owner, taskId, crm, getWorkspaceTask));
  });
}

export function POST(req: NextRequest) {
  return repApi(req, "leadStatus", async ({ owner }) => {
    const change = form.parse(await req.json());
    return taskJson(await updateWorklistStatus(owner, change.taskId, change, crm, getWorkspaceTask));
  });
}
