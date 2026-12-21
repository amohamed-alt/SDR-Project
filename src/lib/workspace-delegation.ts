import type { NextRequest } from "next/server";
import type { SdrKey } from "./sdr-owners.ts";
import { workspaceManagerName, type WorkspaceActor } from "./workspace-auth.ts";
import { ownerKey, taskApi, taskJson } from "./workspace-task-api.ts";

type Operation = "tasks" | "requests" | "draft" | "ats" | "activity" | "complete" | "reschedule" | "nextCall" | "request" | "dial" | "calendar" | "booking" | "mail" | "phone" | "followup" | "leadStatus" | "note" | "resolveCompany";
type Scope = { owner: SdrKey; preview: boolean };
const canPreview = new Set<Operation>(["tasks", "requests", "draft", "ats", "calendar"]);

export function hasRepHeaders(req: NextRequest) {
  return ["x-workspace-owner","x-workspace-mode","x-workspace-confirm"].some(name => req.headers.has(name));
}

// The signed session remains the actor. A delegated scope is valid for just
// this request, so tabs can safely view different reps and modes at once.
export function repScope(req: NextRequest, actor: WorkspaceActor, action: Operation): Scope | null {
  if (actor !== "manager") return hasRepHeaders(req) ? null : { owner: actor, preview: false };
  const owner = ownerKey.safeParse(req.headers.get("x-workspace-owner"));
  const mode = req.headers.get("x-workspace-mode");
  if (!owner.success || (mode !== "live" && mode !== "simulate")) return null;
  if (mode === "simulate" && !canPreview.has(action)) return null;
  if (action === "dial" && req.headers.get("x-workspace-confirm") !== "dial") return null;
  return { owner: owner.data, preview: mode === "simulate" };
}

export function auditDelegation(actor: WorkspaceActor, scope: Scope, action: Operation, request?: NextRequest) {
  if (actor === "manager") {
    // Log the initiating role separately from the rep whose records are in scope.
    console.info("Workspace delegation requested", {
      actor, manager: request ? workspaceManagerName(request) : undefined, owner: scope.owner, action, mode: scope.preview ? "simulate" : "live",
    });
  }
}

export function repApi(req: NextRequest, action: Operation, run: (scope: Scope) => Promise<Response>) {
  return taskApi(req, "either", async actor => {
    const scope = repScope(req, actor, action);
    if (!scope) return taskJson({error:"Select a rep and the appropriate workspace mode."}, 403);
    auditDelegation(actor, scope, action, req);
    return run(scope);
  });
}
