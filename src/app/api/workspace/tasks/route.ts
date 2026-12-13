import type { NextRequest } from "next/server";
import { z } from "zod";
import { crmId, cursor, ownerKey, taskApi, taskJson } from "@/lib/workspace-task-api";
import { workspaceTasks } from "@/lib/workspace-tasks";

export const runtime = "nodejs";
export const maxDuration = 60;
const list = z.object({ owner:ownerKey.optional(), scope:z.enum(["today","overdue","all"]).default("today"), after:cursor }).strict();
const complete = z.object({action:z.literal("complete"), taskId:crmId, confirm:z.literal(true)}).strict();

export function GET(req:NextRequest) {
  return taskApi(req, "either", async actor => {
    const query = list.parse(Object.fromEntries(req.nextUrl.searchParams));
    if (actor !== "manager" && query.owner && query.owner !== actor) return taskJson({error:"You may only view your own tasks."},403);
    const owner = actor === "manager" ? query.owner : actor;
    if (!owner) return taskJson({error:"Select a team member."},400);
    return taskJson(await workspaceTasks.list(owner,query.scope,query.after));
  });
}

export function POST(req:NextRequest) {
  return taskApi(req, "sdr", async actor => {
    if (actor === "manager") return taskJson({error:"Only the assigned SDR may complete a task."},403);
    const { taskId } = complete.parse(await req.json());
    return taskJson(await workspaceTasks.complete(actor,taskId));
  });
}
