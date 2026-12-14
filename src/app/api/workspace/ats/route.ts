import type { NextRequest } from "next/server";
import { z } from "zod";
import { crmId, taskJson } from "@/lib/workspace-task-api";
import { repApi } from "@/lib/workspace-delegation";
import { getWorkspaceTask } from "@/lib/workspace-tasks";
import { checkWorkspaceAts } from "@/lib/workspace-ats";
import * as hubspot from "@/lib/hubspot";

const input = z.object({ taskId: crmId, companyId: crmId, action: z.literal("search") }).strict();

export function POST(request: NextRequest) {
  return repApi(request, "ats", async ({owner,preview}) => {
    const { taskId, companyId } = input.parse(await request.json());
    return taskJson(await checkWorkspaceAts(owner, taskId, companyId, getWorkspaceTask, hubspot, undefined, preview));
  });
}
