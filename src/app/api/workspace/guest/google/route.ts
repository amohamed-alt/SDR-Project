import { NextRequest, NextResponse } from "next/server";
import { workspaceActor, workspaceManagerName } from "@/lib/workspace-auth";
import { guestFromRequest } from "@/lib/workspace-guest";
import { guestVerifierCookie, signInCookieOptions, startGuestSignIn } from "@/lib/workspace-google";

export const runtime = "nodejs";

export function GET(request: NextRequest) {
  const domains = request.nextUrl.searchParams.getAll("domain");
  const available = !guestFromRequest(request) && !workspaceActor(request) && !workspaceManagerName(request);
  const flow = available && domains.length === 1 ? startGuestSignIn(domains[0]) : null;
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  if (!flow) return NextResponse.json({ error: "Guest sign-in unavailable." }, { status: 403, headers });
  const response = NextResponse.redirect(flow.url, { headers });
  response.cookies.set(guestVerifierCookie, flow.verifier, { ...signInCookieOptions, secure: true });
  return response;
}
