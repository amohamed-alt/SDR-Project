import { calendarAccess, issueCalendarGrant } from "@/lib/calendar-access";
import { NextRequest, NextResponse } from "next/server";
import { calendarOrganizerId } from "@/lib/calendar-organizers";
import { googleAuthorizationUrl, isGoogleCalendarConfigured } from "@/lib/google-calendar";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const raw = request.nextUrl.searchParams.get("organizer");
    const organizerId = calendarOrganizerId(raw);
    if (raw !== null && raw !== organizerId) return NextResponse.json({ error: "Unknown organizer." }, { status: 400 });
    const access = calendarAccess(request, organizerId);
    if (!access) return NextResponse.json({ error: "Sign in as the calendar organizer." }, { status: 403 });
    if (!await isGoogleCalendarConfigured(organizerId)) throw Error("Google Calendar is not configured");
    const state = issueCalendarGrant(organizerId, access === "legacy");
    const response = NextResponse.redirect(await googleAuthorizationUrl(state, organizerId));
    response.headers.set("Cache-Control", "private, no-store");
    response.cookies.set("sdr_google_oauth_state", state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 600,
      path: "/api/google/callback",
    });
    return response;
  } catch (error) {
    console.error("Google OAuth start failed", error);
    return NextResponse.json({ error: "Google Calendar OAuth is not configured correctly" }, { status: 503 });
  }
}
