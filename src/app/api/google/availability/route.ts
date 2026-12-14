import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  isFreeBusyAuthorizationErrorText,
  isStaleGoogleCredentialText,
} from "@/lib/calendar-availability";
import {
  CALENDAR_ORGANIZER_IDS,
  calendarOrganizer,
} from "@/lib/calendar-organizers";
import { HUBSPOT_TIMEZONE } from "@/lib/config";
import {
  GoogleCalendarError,
  canWriteSalesCalendar,
  calendarConnectionStatus,
  calendarSelection,
  checkCalendarAvailability,
  configuredSalesCalendars,
  disconnectGoogleCalendar,
} from "@/lib/google-calendar";
import { listOwners } from "@/lib/hubspot";
import { calendarAccess } from "@/lib/calendar-access";
import { meetingInterval } from "@/lib/meeting-time";
import {
  SALES_REP_OWNER_ID_SET,
  SALES_REP_SELECTION_LABEL,
} from "@/lib/sales-reps";

export const runtime = "nodejs";

const availabilitySchema = z.object({
  salesHostBooking: z.boolean().optional(),
  includeOrganizerAsAttendee: z.boolean().optional(),
  organizerId: z.enum(CALENDAR_ORGANIZER_IDS).default("marita"),
  salesOwnerId: z.string().regex(/^\d+$/),
  secondaryEmail: z.string().trim().email().max(254).toLowerCase().optional(),
  date: z.iso.date(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  durationMinutes: z.number().int().refine((value) => [15, 30, 45, 60].includes(value)),
});

function validOrigin(request: NextRequest) {
  const expected = process.env.GOOGLE_REDIRECT_URI
    ? new URL(process.env.GOOGLE_REDIRECT_URI).origin
    : "";
  return Boolean(expected && request.headers.get("origin") === expected);
}

function errorText(error: unknown) {
  if (error instanceof GoogleCalendarError) return `${error.message} ${error.details}`.trim();
  return error instanceof Error ? error.message : String(error);
}

export async function POST(request: NextRequest) {
  if (!validOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = availabilitySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({
      error: "Invalid availability request",
      details: parsed.error.flatten(),
    }, { status: 400 });
  }

  const input = parsed.data;
  const delegated = request.headers.has("x-workspace-mode");
  const actor = delegated && !body.organizerId ? null : calendarAccess(request, input.organizerId, "calendar");
  if (!actor) return NextResponse.json({ error: "Sign in as the calendar organizer." }, { status: 403 });
  const organizer = calendarOrganizer(input.organizerId);
  try {
    const connection = await calendarConnectionStatus(input.organizerId);
    if (!connection.connected || !connection.email) {
      return NextResponse.json({
        status: "unavailable",
        busy: [],
        checkedAt: new Date().toISOString(),
        message: `Connect ${organizer.shortName} Google Calendar before checking Sales availability.`,
        reconnectRequired: true,
      });
    }

    const owners = await listOwners();
    const salesOwner = (await configuredSalesCalendars(owners, input.organizerId)).find(owner => owner.id === input.salesOwnerId);
    if (!salesOwner || !SALES_REP_OWNER_ID_SET.has(salesOwner.id)) {
      return NextResponse.json({
        error: `Choose ${SALES_REP_SELECTION_LABEL} as the Sales Rep`,
      }, { status: 400 });
    }
    const selection = calendarSelection(salesOwner, connection.email, input.secondaryEmail);
    if (!selection) {
      return NextResponse.json({ error: "Confirm the sales host’s Talentera and Bayt work addresses." }, { status: 400 });
    }

    const interval = meetingInterval(
      input.date,
      input.time,
      input.durationMinutes,
      HUBSPOT_TIMEZONE,
    );
    if (new Date(interval.startUtc).getTime() <= Date.now()) {
      return NextResponse.json({ error: "Meeting time must be in the future" }, { status: 400 });
    }

    const booking = actor !== "legacy" && input.salesHostBooking === true;
    const skipOrganizer = booking && input.includeOrganizerAsAttendee === false && input.organizerId !== "bassam";
    const availability = await checkCalendarAvailability({
      ...selection,
      skipOrganizer,
      timeMin: interval.startUtc,
      timeMax: interval.endUtc,
      timeZone: HUBSPOT_TIMEZONE,
    }, input.organizerId);

    // Free/busy consent cannot create a meeting on someone else's calendar.
    const canHost = booking && availability.status === "available" && request.headers.get("x-workspace-mode") !== "simulate"
      ? await canWriteSalesCalendar(input.organizerId, selection.calendarId) : undefined;
    const blocked = availability.blockedBy === "organizer" ? organizer.shortName
      : availability.blockedBy === "secondary" ? selection.secondaryCalendarId : selection.calendarId;
    return NextResponse.json({
      canHost,
      ...(actor !== "legacy" || selection.secondaryCalendarId ? { status: availability.status, hostStatus: availability.hostStatus,
        salesStatus: availability.salesStatus, secondaryStatus: availability.secondaryStatus,
        checkedAt: availability.checkedAt } : availability),
      salesOwner: {
        id: salesOwner.id,
        name: salesOwner.name,
        email: salesOwner.email,
        calendarEmail: salesOwner.calendarEmail,
        secondaryEmail: selection.secondaryCalendarId,
      },
      timeZone: HUBSPOT_TIMEZONE,
      startUtc: interval.startUtc,
      endUtc: interval.endUtc,
      message: availability.status === "available"
        ? selection.secondaryCalendarId
          ? `${skipOrganizer ? "" : organizer.shortName + " is free. "}Both calendars for ${salesOwner.name} are free.`
          : `${skipOrganizer ? "" : organizer.shortName + " is free. "}One calendar checked for ${salesOwner.name} · ${selection.calendarId} is free.`
        : availability.status === "busy"
          ? `${blocked} is busy during this time.`
          : `Free/Busy access is unavailable for ${blocked}. Ask the Google Workspace admin to share availability with ${organizer.shortName}.`,
      reconnectRequired: false,
    });
  } catch (error) {
    const details = errorText(error);
    const staleCredential = isStaleGoogleCredentialText(details);
    const missingScope = isFreeBusyAuthorizationErrorText(details);

    if (staleCredential && !delegated) {
      await disconnectGoogleCalendar(input.organizerId).catch((disconnectError) => {
        console.error("Unable to clear stale Google Calendar connection", disconnectError);
      });
    }

    console.error("Sales Rep availability check failed", {
      staleCredential,
      missingScope,
      ...(!delegated && { salesOwnerId: input.salesOwnerId, error }),
    });

    return NextResponse.json({
      status: "unavailable",
      busy: [],
      checkedAt: new Date().toISOString(),
      message: staleCredential
        ? `${organizer.shortName} Calendar connection expired. Reconnect it before booking.`
        : missingScope
          ? `Reconnect ${organizer.shortName} Calendar once to approve the new Free/Busy permission.`
          : "Sales Rep availability could not be verified. Booking remains blocked.",
      reconnectRequired: staleCredential || missingScope,
    });
  }
}
