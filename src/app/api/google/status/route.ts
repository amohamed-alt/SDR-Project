import { NextRequest, NextResponse } from "next/server";
import { calendarOrganizerId } from "@/lib/calendar-organizers";
import { calendarConnectionStatus, disconnectGoogleCalendar, expectedGoogleEmail } from "@/lib/google-calendar";
import { calendarAccess } from "@/lib/calendar-access";
import { HUBSPOT_TIMEZONE } from "@/lib/config";
import { listOwners } from "@/lib/hubspot";
import { salesCalendars } from "@/lib/workspace-scheduler";

export const runtime = "nodejs";

function validOrigin(request: NextRequest) {
  const expected = process.env.GOOGLE_REDIRECT_URI ? new URL(process.env.GOOGLE_REDIRECT_URI).origin : "";
  return Boolean(expected && request.headers.get("origin") === expected);
}

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("organizer");
  const organizerId = calendarOrganizerId(raw);
  const headers = { "Cache-Control": "private, no-store", Vary: "Cookie, x-workspace-mode, x-workspace-owner" };
  if (process.env.DEMO_MODE === "true") return NextResponse.json({ configured: false, connected: false }, { headers });
  if ((request.headers.has("x-workspace-mode") && raw !== organizerId) || !calendarAccess(request, organizerId, "calendar")) {
    return NextResponse.json({ error: "Sign in as the calendar organizer." }, { status: 403, headers });
  }
  try {
    const options = request.nextUrl.searchParams.get("options") === "1";
    const salesOwners = options ? await listOwners().then(salesCalendars).catch(() => undefined) : undefined;
    return NextResponse.json(
      {
        ...await calendarConnectionStatus(organizerId), organizerId, salesOwners,
        timeZone: HUBSPOT_TIMEZONE, expectedEmail: expectedGoogleEmail(organizerId),
      }, { headers },
    );
  } catch (error) {
    console.error("Google Calendar status failed", error);
    return NextResponse.json({ configured: true, connected: false, error: "Unable to read calendar connection" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  if (!validOrigin(request)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const organizerId = calendarOrganizerId(request.nextUrl.searchParams.get("organizer"));
  if (!calendarAccess(request, organizerId)) return NextResponse.json({ error: "Sign in as the calendar organizer." }, { status: 403 });
  try {
    await disconnectGoogleCalendar(organizerId);
    return NextResponse.json({ configured: true, connected: false });
  } catch (error) {
    console.error("Google Calendar disconnect failed", error);
    return NextResponse.json({ error: "Unable to disconnect Google Calendar" }, { status: 500 });
  }
}
