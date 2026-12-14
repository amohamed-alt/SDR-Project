import { NextRequest, NextResponse } from "next/server";
import { calendarOrganizerId } from "@/lib/calendar-organizers";
import {
  calendarConnectionStatus, configuredSalesCalendars, disconnectGoogleCalendar, expectedGoogleEmail, setAvailabilitySharing,
} from "@/lib/google-calendar";
import { calendarAccess } from "@/lib/calendar-access";
import { HUBSPOT_TIMEZONE } from "@/lib/config";
import { listOwners } from "@/lib/hubspot";
import { BASSAM_OWNER_ID } from "@/lib/sales-reps";
import { schedulerEmail } from "@/lib/workspace-scheduler";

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
  if (((raw !== null || request.headers.has("x-workspace-mode")) && raw !== organizerId) || !calendarAccess(request, organizerId, "calendar")) {
    return NextResponse.json({ error: "Sign in as the calendar organizer." }, { status: 403, headers });
  }
  try {
    const options = request.nextUrl.searchParams.get("options") === "1";
    const owners = options ? await listOwners().catch(() => undefined) : undefined;
    const salesOwners = owners ? await configuredSalesCalendars(owners, organizerId).catch(() => undefined) : undefined;
    const bassam = owners?.find(owner => owner.id === BASSAM_OWNER_ID)?.email?.trim().toLowerCase();
    const status = await calendarConnectionStatus(organizerId);
    if (request.headers.has("x-workspace-mode")) delete status.shareOwnAvailability;
    return NextResponse.json(
      {
        ...status, organizerId, salesOwners, bassamEmail: bassam && schedulerEmail(bassam) ? bassam : undefined,
        timeZone: HUBSPOT_TIMEZONE, expectedEmail: status.email || await expectedGoogleEmail(organizerId),
      }, { headers },
    );
  } catch (error) {
    console.error("Google Calendar status failed", error);
    return NextResponse.json({ configured: true, connected: false, error: "Unable to read calendar connection" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  if (!validOrigin(request)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const raw = request.nextUrl.searchParams.get("organizer");
  const organizerId = calendarOrganizerId(raw);
  const actor = calendarAccess(request, organizerId);
  if (!actor || actor === "legacy" || raw !== organizerId) {
    return NextResponse.json({ error: "Sign in as the calendar owner." }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  if (typeof body?.email !== "string" || typeof body?.shareOwnAvailability !== "boolean") {
    return NextResponse.json({ error: "Confirm the account and availability choice." }, { status: 400 });
  }
  try {
    await setAvailabilitySharing(organizerId, body.email, body.shareOwnAvailability);
    return NextResponse.json({ shareOwnAvailability: body.shareOwnAvailability });
  } catch {
    return NextResponse.json({ error: "Could not confirm your calendar. Refresh and try again." }, { status: 409 });
  }
}

export async function DELETE(request: NextRequest) {
  if (!validOrigin(request)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const raw = request.nextUrl.searchParams.get("organizer");
  const organizerId = calendarOrganizerId(raw);
  if (raw !== null && raw !== organizerId) return NextResponse.json({ error: "Unknown organizer." }, { status: 400 });
  if (!calendarAccess(request, organizerId)) return NextResponse.json({ error: "Sign in as the calendar organizer." }, { status: 403 });
  try {
    await disconnectGoogleCalendar(organizerId);
    return NextResponse.json({ configured: true, connected: false });
  } catch (error) {
    console.error("Google Calendar disconnect failed", error);
    return NextResponse.json({ error: "Unable to disconnect Google Calendar" }, { status: 500 });
  }
}
