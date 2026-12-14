import { NextRequest, NextResponse } from "next/server";
import { verifyCalendarGrant } from "@/lib/calendar-access";
import { connectGoogleCalendar } from "@/lib/google-calendar";
import { issueVerifiedSession, pinsPaused, SESSION } from "@/lib/workspace-auth";
import {
  isSignInState, signInCookie, signInCookieOptions, signInRole, verifyGoogleSignIn,
} from "@/lib/workspace-google";

export const runtime = "nodejs";

async function signIn(request: NextRequest, state: string) {
  const params = request.nextUrl.searchParams;
  const verifier = request.cookies.get(signInCookie)?.value ?? "";
  const actor = signInRole(state, verifier);
  const redirect = new URL("/", process.env.GOOGLE_REDIRECT_URI || "https://sdr.dashboardtalentera.tech");
  let session: string | null = null;
  if (actor) {
    redirect.searchParams.set("signin", actor);
    if (pinsPaused() && !params.has("error") && params.getAll("state").length === 1 &&
        params.getAll("code").length === 1 &&
        await verifyGoogleSignIn(state, verifier, params.get("code") ?? "") === actor && pinsPaused()) {
      session = issueVerifiedSession(actor);
    }
  }
  redirect.searchParams.set("login", session ? "success" : "error");
  const response = NextResponse.redirect(redirect);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.cookies.set(signInCookie, "", { ...signInCookieOptions, maxAge: 0 });
  if (session) {
    response.cookies.set(SESSION, session, {
      httpOnly: true, sameSite: "strict", secure: true, path: "/", maxAge: 28_800,
    });
  }
  return response;
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const state = params.get("state") ?? "";
  if (isSignInState(state)) return signIn(request, state);
  const grant = verifyCalendarGrant(
    state,
    request.cookies.get("sdr_google_oauth_state")?.value ?? "",
  );
  const redirect = new URL("/", process.env.GOOGLE_REDIRECT_URI || "https://sdr.dashboardtalentera.tech");
  let status = "error";
  if (grant) {
    const { organizerId, legacy } = grant;
    if (legacy) {
      redirect.searchParams.set("workspace", "1");
      redirect.searchParams.set("organizer", organizerId);
    } else {
      redirect.searchParams.set("signin", organizerId === "abdullah" ? "manager" : organizerId);
    }
    const code = params.get("code");
    if (params.has("error")) status = "denied";
    else if (code) {
      try {
        await connectGoogleCalendar(code, organizerId);
        status = "connected";
      } catch {
        // Never log OAuth responses, exchange codes or credentials.
        console.error("Google OAuth connection failed", { organizerId });
      }
    }
  }
  redirect.searchParams.set("calendar", status);
  const response = NextResponse.redirect(redirect);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.cookies.set("sdr_google_oauth_state", "", {
    httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "lax", maxAge: 0, path: "/api/google/callback",
  });
  return response;
}
