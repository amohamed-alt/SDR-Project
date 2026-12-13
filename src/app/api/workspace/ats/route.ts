import type { NextRequest } from "next/server";
import { z } from "zod";
import { crmId, taskApi, taskJson } from "@/lib/workspace-task-api";
import { getWorkspaceTask } from "@/lib/workspace-tasks";
import { checkWorkspaceAts } from "@/lib/workspace-ats";
import * as hubspot from "@/lib/hubspot";

const input = z.object({ taskId: crmId, companyId: crmId, action: z.literal("search") }).strict();

export function POST(request: NextRequest) {
  return taskApi(request, "sdr", async actor => {
    if (actor === "manager") return taskJson({ error: "Forbidden" }, 403);
    const { taskId, companyId } = input.parse(await request.json());
    return taskJson(await checkWorkspaceAts(actor, taskId, companyId, getWorkspaceTask, hubspot));
  });
}
