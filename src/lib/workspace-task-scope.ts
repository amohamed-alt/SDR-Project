import type { NextRequest } from "next/server";
import type { SdrKey } from "./sdr-owners.ts";
import type { WorkspaceActor } from "./workspace-auth.ts";
import { hasRepHeaders, repScope } from "./workspace-delegation.ts";
import { FollowupTaskError } from "./rm-task-journal.ts";

// Managers may read a selected portfolio. A rep can never choose another
// owner through query parameters or mix in delegation headers.
export function taskReadOwner(request:NextRequest, actor:WorkspaceActor, requested?:SdrKey) {
  const scope = repScope(request,actor,"tasks");
  if (request.nextUrl.searchParams.getAll("owner").length > 1 ||
    (!scope && (actor!=="manager" || hasRepHeaders(request))) ||
    (scope && requested && requested !== scope.owner)) {
    throw new FollowupTaskError("Check the selected team member.",403);
  }
  const owner = scope?.owner ?? requested;
  if (!owner) throw new FollowupTaskError("Select a team member.",400);
  return owner;
}
