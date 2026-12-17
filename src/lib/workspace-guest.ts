import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { openWorkspace, sealWorkspace } from "./workspace-sealed.ts";
import { schedulerEmail } from "./workspace-scheduler.ts";

// Never interpret a simulation as a workspace role. The browser receives
// only an opaque, non-refreshable capability for the synthetic worklist.
const purpose = "worklist-guest-session-v1";
const lifetime = 20 * 60;
export const guestCookie = "__Host-sdr_guest";
export const guestOptions = {
  httpOnly: true, secure: true, path: "/", sameSite: "lax", maxAge: lifetime,
} as const;
export type Guest = { email: string; sessionId: string; expiresAt: number };

export function guestFamily(domain: string) {
  if (domain === "talentera.com") return "talentera";
  if (domain === "bayt.net" || domain === "bayt.com") return "bayt";
  return null;
}

export function guestEmail(email: string) {
  return email.length <= 254 && schedulerEmail(email) && guestFamily(email.split("@")[1]);
}

export function prepareGuest(email: string) {
  if (!guestEmail(email)) return null;
  const guest: Guest = {
    email, sessionId: randomBytes(24).toString("base64url"), expiresAt: Date.now() + lifetime * 1000,
  };
  return { guest, token: sealWorkspace(purpose, guest) };
}

export function guestFromRequest(req: NextRequest): Guest | null {
  const token = req.cookies.get(guestCookie)?.value;
  if (!token || token.length > 1024 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return null;
  try {
    const guest = openWorkspace(purpose, token) as Guest;
    const remaining = guest.expiresAt - Date.now();
    if (!Number.isSafeInteger(guest.expiresAt) || remaining <= 0 || remaining > lifetime * 1000 ||
        !/^[\w-]{32}$/.test(guest.sessionId) || !guestEmail(guest.email)) return null;
    return guest;
  } catch {
    return null;
  }
}
