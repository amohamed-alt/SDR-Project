import type { NextRequest } from "next/server";
import { z } from "zod";
import { cursor, ownerKey, taskApi, taskJson } from "@/lib/workspace-task-api";
import { taskReadOwner } from "@/lib/workspace-task-scope";
import { workspaceTasks } from "@/lib/workspace-tasks";

export const runtime = "nodejs";
export const maxDuration = 60;
const page = z.object({owner:ownerKey.optional(),after:cursor,view:z.enum(["all","forms"]).optional()}).strict();

export function GET(req:NextRequest) {
  return taskApi(req,"either", async actor => {
    const query = page.parse(Object.fromEntries(req.nextUrl.searchParams));
    const owner = taskReadOwner(req,actor,query.owner);
    return taskJson(await workspaceTasks.online(owner,query.after,query.view));
  });
}
