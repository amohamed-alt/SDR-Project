import type { NextRequest } from "next/server";
import { z } from "zod";
import * as crm from "@/lib/hubspot";
import { repApi } from "@/lib/workspace-delegation";
import { contactCompanyId, crmId, taskJson } from "@/lib/workspace-task-api";
import { getWorkspaceTask } from "@/lib/workspace-tasks";
import { saveWorklistNote } from "@/lib/worklist-note";
import { currentTarget } from "@/lib/work-target";

export const runtime = "nodejs";
export const maxDuration = 60;

const form = z.object({
  taskId: crmId,
  contactId: crmId,
  companyId: contactCompanyId,
  body: z.string().trim().min(1).max(4000),
  confirm: z.literal(true),
}).strict();

export function POST(req: NextRequest) {
  return repApi(req, "note", async ({ owner }) => {
    const input = await currentTarget(owner,form.parse(await req.json()),getWorkspaceTask);
    return taskJson(await saveWorklistNote(owner, input, crm, getWorkspaceTask));
  });
}
