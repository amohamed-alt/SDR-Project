import { NextRequest, NextResponse } from "next/server";
import { verifyCalendarGrant } from "@/lib/calendar-access";
import { connectGoogleCalendar } from "@/lib/google-calendar";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const grant = verifyCalendarGrant(
    params.get("state") ?? "",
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
