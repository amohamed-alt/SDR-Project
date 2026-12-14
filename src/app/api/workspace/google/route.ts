import { NextRequest, NextResponse } from "next/server";
import { pinsPaused } from "@/lib/workspace-auth";
import { signInCookie, signInCookieOptions, startGoogleSignIn } from "@/lib/workspace-google";

export const runtime = "nodejs";

export function GET(request: NextRequest) {
  const actors = request.nextUrl.searchParams.getAll("actor");
  const accounts = request.nextUrl.searchParams.getAll("account");
  const valid = accounts.length === 0 || (accounts.length === 1 && accounts[0] === "evalufy");
  const flow = valid && actors.length === 1 && pinsPaused() ? startGoogleSignIn(actors[0], accounts.length === 1) : null;
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  if (!flow) return NextResponse.json({ error: "Sign-in unavailable." }, { status: 403, headers });
  const response = NextResponse.redirect(flow.url, { headers });
  response.cookies.set(signInCookie, flow.verifier, signInCookieOptions);
  return response;
}
