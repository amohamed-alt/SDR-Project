import type { NextRequest } from "next/server";
import { z } from "zod";
import { cursor, ownerKey, taskApi, taskJson } from "@/lib/workspace-task-api";
import { workspaceTasks } from "@/lib/workspace-tasks";

export const runtime = "nodejs";
export const maxDuration = 90;
const schema = z.object({owner:ownerKey.optional(), after:cursor}).strict();

export function GET(req:NextRequest) {
  return taskApi(req, "manager", async () => {
    const {owner,after} = schema.parse(Object.fromEntries(req.nextUrl.searchParams));
    return taskJson(await workspaceTasks.candidates(owner,after));
  });
}
