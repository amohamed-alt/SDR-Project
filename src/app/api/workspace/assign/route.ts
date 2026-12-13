import type { NextRequest } from "next/server";
import { z } from "zod";
import { crmId, ownerKey, taskApi, taskJson } from "@/lib/workspace-task-api";
import { workspaceTasks } from "@/lib/workspace-tasks";
import { workspaceRequests } from "@/lib/workspace-requests";

export const runtime = "nodejs";
export const maxDuration = 300;
const schema = z.object({
  owner:ownerKey, contactIds:z.array(crmId).min(1).max(25), due:z.iso.date(), confirm:z.boolean(), requestId:z.uuid().optional(),
}).strict();

export function POST(req:NextRequest) {
  return taskApi(req, "manager", async () => {
    const body = schema.parse(await req.json());
    const run=()=>workspaceTasks.assign(body.owner,body.contactIds,body.due,body.confirm);
    return taskJson(body.requestId
      ? await workspaceRequests.fulfill(body.owner,body.requestId,body.contactIds.length,body.confirm,run)
      : await run());
  });
}
