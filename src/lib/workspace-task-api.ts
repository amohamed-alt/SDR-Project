import type { NextRequest } from "next/server";
import { z } from "zod";
import { FollowupTaskError } from "./rm-task-journal.ts";
import { outreachActor, workspaceActor, type WorkspaceActor } from "./workspace-auth.ts";

export const ownerKey = z.enum(["marita", "daniel", "ursula", "zein"]);
export const crmId = z.string().regex(/^[1-9]\d{0,19}$/);
// An explicit empty value pins an action to an unlinked contact. Compare to
// the fresh task on the server; never accept this as a company record ID.
export const contactCompanyId = crmId.or(z.literal(""));
export const cursor = z.string().regex(/^\d{1,20}$/).optional();

export function taskJson(value: unknown, status = 200) {
  return Response.json(value, {status, headers:{"Cache-Control":"private, no-store", Vary:"Cookie"}});
}
export async function taskApi(req: NextRequest, role: "manager" | "sdr" | "either", action:(actor: WorkspaceActor)=>Promise<Response>) {
  const actor = role==="either" ? outreachActor(req) : workspaceActor(req);
  if (!actor) return taskJson({error:"Sign in to the SDR workspace."},401);
  if ((role === "manager" && actor !== "manager") || (role === "sdr" && actor === "manager")) {
    return taskJson({error:"This operation is not available for your role."},403);
  }
  if (process.env.DEMO_MODE === "true") return taskJson({error:"Live HubSpot tasks are unavailable in demo mode."},503);
  try {
    return await action(actor);
  } catch (err) {
    if (err instanceof FollowupTaskError) return taskJson({error:err.message},err.status);
    if (err instanceof z.ZodError || err instanceof SyntaxError) return taskJson({error:"Invalid task request."},400);
    return taskJson({error:req.method === "GET" ? "Could not verify the requested HubSpot records. Please retry." :
      "Could not confirm the operation. Check HubSpot before retrying."},502);
  }
}
