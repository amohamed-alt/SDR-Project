import { NextRequest, NextResponse } from "next/server";
import { verifyCalendarGrant } from "@/lib/calendar-access";
import { connectGoogleCalendar } from "@/lib/google-calendar";
import { issueVerifiedSession, pinsPaused, SESSION } from "@/lib/workspace-auth";
import { guestCookie, guestOptions, prepareGuest } from "@/lib/workspace-guest";
import { recordGuestEntry } from "@/lib/team-presence";
import {
  isSignInState, signInCookie, signInCookieOptions, signInRole, verifyGoogleSignIn, worklistSignIn,
  guestVerifierCookie, isGuestSignInState, verifyGuestSignIn,
} from "@/lib/workspace-google";
import { avatarCookie, avatarOptions, signPicture } from "@/lib/workspace-avatar";

export const runtime = "nodejs";

async function enterSimulation(request: NextRequest, state: string) {
  const params = request.nextUrl.searchParams;
  const verifier = request.cookies.get(guestVerifierCookie)?.value || "";
  const redirect = new URL("/worklist", process.env.GOOGLE_REDIRECT_URI || "https://sdr.dashboardtalentera.tech");
  let token = "";
  try {
    if (!params.has("error") && params.getAll("state").length === 1 && params.getAll("code").length === 1) {
      const email = await verifyGuestSignIn(state, verifier, params.get("code") ?? "");
      const prepared = email && prepareGuest(email);
      if (prepared && recordGuestEntry(prepared.guest)) token = prepared.token;
    }
  } catch {
    // Unavailable secure storage or audit trail means no guest admission.
  }
  if (!token) redirect.searchParams.set("guest", "error");
  const response = NextResponse.redirect(redirect);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.cookies.set(guestVerifierCookie, "", { ...signInCookieOptions, secure: true, maxAge: 0 });
  if (token) response.cookies.set(guestCookie, token, guestOptions);
  return response;
}

async function signIn(request: NextRequest, state: string) {
  const params = request.nextUrl.searchParams;
  const verifier = request.cookies.get(signInCookie)?.value ?? "";
  const actor = signInRole(state, verifier);
  const redirect = new URL("/", process.env.GOOGLE_REDIRECT_URI || "https://sdr.dashboardtalentera.tech");
  let session: string | null = null;
  let picture: unknown;
  if (actor) {
    if (worklistSignIn(state)) redirect.pathname = "/worklist";
    redirect.searchParams.set("signin", actor);
    if (pinsPaused() && !params.has("error") && params.getAll("state").length === 1 &&
        params.getAll("code").length === 1) {
      const identity = await verifyGoogleSignIn(state, verifier, params.get("code") ?? "", value => {picture = value});
      if (identity === "bassam") redirect.pathname = "/";
      if(identity && (identity===actor || actor==="manager" && identity==="bassam") && pinsPaused())session = issueVerifiedSession(identity);
    }
  }
  redirect.searchParams.set("login", session ? "success" : "error");
  const response = NextResponse.redirect(redirect);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.cookies.set(signInCookie, "", { ...signInCookieOptions, maxAge: 0 });
  if (session) {
    const avatar = signPicture(session, picture);
    response.cookies.set(avatarCookie, avatar, { ...avatarOptions, maxAge: avatar ? 28_800 : 0 });
    response.cookies.set(SESSION, session, {
      httpOnly: true, sameSite: "strict", secure: true, path: "/", maxAge: 28_800,
    });
  }
  return response;
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const state = params.get("state") ?? "";
  if (isGuestSignInState(state)) return enterSimulation(request, state);
  if (isSignInState(state)) return signIn(request, state);
  if (state.startsWith("sdr-reader-v1.")) {
    const {readerGrant,readerCookie,readerCookieOptions,connectReader}=await import("@/lib/domain-freebusy");
    const verifier=request.cookies.get(readerCookie)?.value || "";
    const domain=readerGrant(state,verifier);
    const location=new URL("/",process.env.GOOGLE_REDIRECT_URI || "https://sdr.dashboardtalentera.tech");
    let status="error";
    if (domain && params.getAll("state").length===1) {
      if (params.has("error")) status="denied";
      else if (params.getAll("code").length===1) {
        try {
          await connectReader(state,verifier,params.get("code")!);
          status="connected";
        } catch { /* Never include OAuth responses in logs or redirects. */ }
      }
    }
    location.searchParams.set("signin","manager");
    location.searchParams.set("reader",status);
    const res=NextResponse.redirect(location);
    res.headers.set("Cache-Control","private, no-store");
    res.headers.set("Referrer-Policy","no-referrer");
    res.cookies.set(readerCookie,"",{...readerCookieOptions,maxAge:0});
    return res;
  }
  if (state.startsWith("sdr-gmail-v1.")) {
    const {gmailGrant,gmailCookie,gmailCookieOptions,connectGmail}=await import("@/lib/workspace-gmail");
    const verifier=request.cookies.get(gmailCookie)?.value || "";
    const grant=gmailGrant(state,verifier);
    const location=new URL("/",process.env.GOOGLE_REDIRECT_URI || "https://sdr.dashboardtalentera.tech");
    let status="error";
    if (grant && params.getAll("state").length===1) {
      location.searchParams.set("signin",grant.owner==="abdullah"?"manager":grant.owner);
      if(grant.owner==="abdullah" && grant.worklist){
        location.searchParams.set("rep",grant.worklist);
        location.searchParams.set("screen","worklist");
      }
      if (params.has("error")) status="denied";
      else if (params.getAll("code").length===1) {
        try {
          await connectGmail(state,verifier,params.get("code")!);
          status="connected";
        } catch { /* Never include OAuth responses in logs or redirects. */ }
      }
    }
    location.searchParams.set("gmail",status);
    const response=NextResponse.redirect(location);
    response.headers.set("Cache-Control","private, no-store");
    response.headers.set("Referrer-Policy","no-referrer");
    response.cookies.set(gmailCookie,"",{...gmailCookieOptions,maxAge:0});
    return response;
  }
  const grant = verifyCalendarGrant(
    state,
    request.cookies.get("sdr_google_oauth_state")?.value ?? "",
  );
  const redirect = new URL("/", process.env.GOOGLE_REDIRECT_URI || "https://sdr.dashboardtalentera.tech");
  let status = "error";
  if (grant && params.getAll("state").length===1) {
    const { organizerId, legacy } = grant;
    if (legacy) {
      redirect.searchParams.set("workspace", "1");
      redirect.searchParams.set("organizer", organizerId);
    } else {
      redirect.searchParams.set("signin", organizerId === "abdullah" || organizerId==="bassam" ? "manager" : organizerId);
    }
    const code = params.get("code");
    if (params.has("error")) status = "denied";
    else if (code && params.getAll("code").length===1) {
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
