import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { actorOrganizer, CALENDAR_ORGANIZER_IDS, type CalendarOrganizerId } from "./calendar-organizers.ts";
import { sdrAdminAuthorized, sdrAdminSecret } from "./sdr-admin-auth.ts";
import { outreachActor, workspaceManagerName } from "./workspace-auth.ts";
import { auditDelegation, hasRepHeaders, repScope } from "./workspace-delegation.ts";

// Delegation is request-scoped. Credential management (OAuth, disconnect)
// intentionally does not pass an operation and cannot use a rep scope.
export function calendarAccess(request: NextRequest, organizer: CalendarOrganizerId, operation?: "calendar" | "booking") {
  if (process.env.DEMO_MODE === "true") return null;
  if (workspaceManagerName(request) === "Bassam") return null;
  const actor = outreachActor(request);
  const managerName = actor === "manager" ? workspaceManagerName(request) : null;
  if (actor === "manager" && !managerName) return null;
  if (hasRepHeaders(request)) {
    if (actor !== "manager" || !operation || organizer === "abdullah" || organizer === "bassam") return null;
    const scope = repScope(request, actor, operation);
    if (!scope || scope.owner !== organizer) return null;
    if (operation === "booking") auditDelegation(actor, scope, operation, request);
    return scope.owner;
  }
  if (actor) return actorOrganizer(actor, managerName) === organizer ? actor : null;
  // Only the pre-existing organizer accounts support the legacy admin composer.
  return (organizer === "marita" || organizer === "abdullah") && sdrAdminAuthorized(request) ? "legacy" : null;
}

// Strict workspace cookies are absent on Google's redirect. The Lax callback
// cookie must match a signed, short-lived grant issued to the signed-in actor.
function sign(data: string) {
  const secret = sdrAdminSecret();
  if (!secret) throw Error("Missing workspace signing key");
  return createHmac("sha256", secret).update("calendar-link-v1|" + data).digest("base64url");
}

export function issueCalendarGrant(organizer: CalendarOrganizerId, legacy: boolean) {
  const data = [organizer, legacy ? "legacy" : "daily", Date.now() + 600_000, randomBytes(32).toString("hex")].join(".");
  return data + "." + sign(data);
}

export function verifyCalendarGrant(state: string, cookie: string) {
  if (!state || state.length > 200 || state !== cookie || !sdrAdminSecret() || process.env.DEMO_MODE === "true") return null;
  const [organizer, mode, expiry, nonce, signature, extra] = state.split(".");
  const id = CALENDAR_ORGANIZER_IDS.find(value => value === organizer);
  if (!id || extra !== undefined || !signature || !/^\d{13}$/.test(expiry) || Number(expiry) <= Date.now()) return null;
  const expected = Buffer.from(sign([id, mode, expiry, nonce].join(".")));
  const received = Buffer.from(signature);
  if (received.length !== expected.length || !timingSafeEqual(expected, received)) return null;
  return { organizerId: id, legacy: mode === "legacy" };
}
