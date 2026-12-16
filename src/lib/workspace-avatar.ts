import { createHmac, timingSafeEqual } from "node:crypto";
import { sdrAdminSecret } from "./sdr-admin-auth.ts";

// A separate optional display preference, never an identity or authorization source.
export const avatarCookie = "sdr_worklist_picture";
export const avatarOptions = {
  path: "/api/workspace/session", httpOnly: true, sameSite: "strict", secure: true,
} as const;

function googlePicture(input: unknown) {
  if (typeof input !== "string" || input.length > 1024) return;
  if (!/^https:\/\/lh[0-9]\.googleusercontent\.com\/[\w=\/-]+$/.test(input)) return;
  return input;
}

function signature(session: string, encoded: string) {
  return createHmac("sha256", sdrAdminSecret())
    .update(["worklist-avatar-v1", session, encoded].join("|")).digest("base64url");
}

export function signPicture(session: string, picture: unknown) {
  const safe = googlePicture(picture);
  if (!session || !safe || !sdrAdminSecret()) return "";
  const encoded = Buffer.from(safe).toString("base64url");
  return encoded + "." + signature(session, encoded);
}

export function sessionPicture(session?: string, cookie?: string) {
  if (!session || !cookie || cookie.length > 1500 || !sdrAdminSecret()) return;
  const [encoded, secret, extra] = cookie.split(".");
  if (!encoded || !secret || extra !== undefined) return;
  const actual = Buffer.from(secret);
  const expected = Buffer.from(signature(session, encoded));
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return;
  return googlePicture(Buffer.from(encoded, "base64url").toString("utf8"));
}
