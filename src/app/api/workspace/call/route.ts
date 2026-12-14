import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { outreachActor } from "@/lib/workspace-auth";
import { auditDelegation, repApi, repScope } from "@/lib/workspace-delegation";
import { crmId, taskJson } from "@/lib/workspace-task-api";
import { callStatus } from "@/lib/workspace-call-status";
import * as crm from "@/lib/hubspot";
import { getWorkspaceTask } from "@/lib/workspace-tasks";
import { dialWorkspaceTask } from "@/lib/maqsam-dial";

export const runtime = "nodejs";
const input = z.strictObject({
  owner: z.string().max(24),
  taskId: z.string().regex(/^\d{1,32}$/),
  phone: z.string().regex(/^\+[1-9]\d{7,14}$/),
});

function reply(code: string, status: number) {
  return NextResponse.json({ code }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: NextRequest) {
  return repApi(request, "activity", async ({owner}) => {
    const taskId=crmId.parse(request.nextUrl.searchParams.get("taskId"));
    return taskJson(await callStatus(owner,taskId,{lookup:getWorkspaceTask,crm}));
  });
}

export async function POST(request: NextRequest) {
  const initiator = outreachActor(request);
  if (!initiator) return reply("forbidden", 401);
  const scope = repScope(request, initiator, "dial");
  if (!scope) return reply("forbidden", 403);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply("invalid", 400);
  if (scope.owner !== parsed.data.owner) return reply("forbidden", 403);
  auditDelegation(initiator, scope, "dial", request);
  const actor = () => outreachActor(request) === initiator ? scope.owner : null;
  try {
    const result = await dialWorkspaceTask(parsed.data, { actor, lookup: getWorkspaceTask });
    if (result === "accepted") return reply(result, 200);
    if (result === "forbidden") return reply(result, 403);
    if (result === "configuration" || result === "uncertain") return reply(result, 503);
    if (result === "throttled" || result === "recent") return reply(result, 429);
    return reply(result, 409);
  } catch {
    return reply("unavailable", 503);
  }
}
