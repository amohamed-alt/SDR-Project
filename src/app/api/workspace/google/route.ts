import { NextRequest, NextResponse } from "next/server";
import { pinsPaused } from "@/lib/workspace-auth";
import { signInCookie, signInCookieOptions, startGoogleSignIn } from "@/lib/workspace-google";

export const runtime = "nodejs";

export function GET(request: NextRequest) {
  const actors = request.nextUrl.searchParams.getAll("actor");
  const accounts = request.nextUrl.searchParams.getAll("account");
  const account = accounts.at(0);
  const destinations = request.nextUrl.searchParams.getAll("worklist");
  const worklist = destinations.length === 1 && destinations[0] === "1";
  const flow = (!destinations.length || worklist) && actors.length === 1 && accounts.length <= 1 && pinsPaused() &&
    (account === undefined || account === "talentera" || account === "evalufy")
    ? startGoogleSignIn(actors[0], account, worklist) : null;
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  if (!flow) return NextResponse.json({ error: "Sign-in unavailable." }, { status: 403, headers });
  const response = NextResponse.redirect(flow.url, { headers });
  response.cookies.set(signInCookie, flow.verifier, signInCookieOptions);
  return response;
}
