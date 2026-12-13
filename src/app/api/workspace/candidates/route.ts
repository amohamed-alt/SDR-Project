import type { NextRequest } from "next/server";
import { z } from "zod";
import { cursor, ownerKey, taskApi, taskJson } from "@/lib/workspace-task-api";
import { workspaceTasks } from "@/lib/workspace-tasks";
import { canonicalCountry } from "@/lib/workspace-country";

export const runtime = "nodejs";
export const maxDuration = 90;
const schema = z.object({
  owner:ownerKey.optional(), target:ownerKey.optional(), after:cursor,
  countries:z.array(z.string().min(1).max(80).refine(c=>canonicalCountry(c)===c)).max(2),
}).strict();

export function GET(req:NextRequest) {
  return taskApi(req, "manager", async () => {
    const params=req.nextUrl.searchParams;
    const {owner,after,countries,target} = schema.parse({...Object.fromEntries(params),countries:params.getAll("countries")});
    return taskJson(await workspaceTasks.candidates(owner,after,countries,target));
  });
}
