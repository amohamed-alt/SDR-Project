import type { NextRequest } from "next/server";
import { z } from "zod";
import { crmId, cursor, ownerKey, taskApi, taskJson } from "@/lib/workspace-task-api";
import { workspaceTasks } from "@/lib/workspace-tasks";
import { hasRepHeaders, repApi, repScope } from "@/lib/workspace-delegation";

export const runtime = "nodejs";
export const maxDuration = 60;
const list = z.object({ owner:ownerKey.optional(), scope:z.enum(["today","overdue","all"]).default("today"), after:cursor }).strict();
const complete = z.object({action:z.literal("complete"), taskId:crmId, confirm:z.literal(true)}).strict();

export function GET(req:NextRequest) {
  return taskApi(req, "either", async actor => {
    const query = list.parse(Object.fromEntries(req.nextUrl.searchParams));
    const scope = repScope(req,actor,"tasks");
    if ((!scope && hasRepHeaders(req)) || (scope && query.owner && query.owner !== scope.owner)) {
      return taskJson({error:"Check the selected team member."},403);
    }
    const owner = scope?.owner ?? query.owner;
    if (!owner) return taskJson({error:"Select a team member."},400);
    return taskJson(await workspaceTasks.list(owner,query.scope,query.after));
  });
}

export function POST(req:NextRequest) {
  return repApi(req, "complete", async ({owner}) => {
    const { taskId } = complete.parse(await req.json());
    return taskJson(await workspaceTasks.complete(owner,taskId));
  });
}
