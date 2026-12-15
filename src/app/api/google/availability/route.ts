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
import { getWorkspaceTask } from "@/lib/workspace-tasks";
import { recentInvite, type InviteNotice } from "@/lib/meeting-feedback";
import { calendarAccess } from "@/lib/calendar-access";
import { readHostFreeBusy } from "@/lib/domain-freebusy";
import { meetingDurations, meetingInterval } from "@/lib/meeting-time";
import {
  SALES_REP_OWNER_ID_SET,
  SALES_REP_SELECTION_LABEL,
} from "@/lib/sales-reps";

export const runtime = "nodejs";

const availabilitySchema = z.object({
  hostOnly: z.boolean().optional(),
  taskId: z.string().regex(/^[1-9]\d{0,19}$/).optional(),
  salesHostBooking: z.boolean().optional(),
  includeOrganizerAsAttendee: z.boolean().optional(),
  organizerId: z.enum(CALENDAR_ORGANIZER_IDS).default("marita"),
  salesOwnerId: z.string().regex(/^\d+$/),
  secondaryEmail: z.string().trim().email().max(254).toLowerCase().optional(),
  date: z.iso.date(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  durationMinutes: z.number().int().refine((value) => meetingDurations.includes(value)),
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
  if (input.hostOnly && (actor === "legacy" || input.salesHostBooking)) {
    return NextResponse.json({ error: "Check sales availability separately from booking." }, { status: 400 });
  }
  const organizer = calendarOrganizer(input.organizerId);
  try {
    const owners = await listOwners();
    const salesOwner = (await configuredSalesCalendars(owners, input.organizerId)).find(owner => owner.id === input.salesOwnerId);
    if (!salesOwner || !SALES_REP_OWNER_ID_SET.has(salesOwner.id)) {
      return NextResponse.json({
        error: `Choose ${SALES_REP_SELECTION_LABEL} as the Sales Rep`,
      }, { status: 400 });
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

    // A host-only lookup uses the two team grants. Never look up the rep's
    // token, probe a caller-supplied address or authorize a booking here.
    if (input.hostOnly) {
      const primary = salesOwner.calendarEmail ?? salesOwner.email;
      const secondary = salesOwner.secondaryEmail;
      if (salesOwner.pairInvalid || !secondary || (input.secondaryEmail && input.secondaryEmail !== secondary)) {
        return NextResponse.json({ error: "Check the two configured calendars for this sales host." }, { status: 400 });
      }
      const [salesStatus, secondaryStatus] = await Promise.all([primary, secondary].map(
        address => readHostFreeBusy(salesOwner.id, address, interval.startUtc, interval.endUtc),
      ));
      const states = [salesStatus, secondaryStatus];
      const status = states.includes("unavailable") ? "unavailable" : states.includes("busy") ? "busy" : "available";
      return NextResponse.json({
        hostOnly: true, canHost: false, hostStatus: "skipped", salesStatus, secondaryStatus,
        status, checkedAt: new Date().toISOString(), salesOwner,
        message: status === "available" ? `Both calendars for ${salesOwner.name} are free.`
          : status === "busy" ? `${salesOwner.name} is busy during this time.`
          : "Could not verify both calendars. Check team availability sharing.",
      }, { headers: { "Cache-Control": "private, no-store" } });
    }

    const connection = await calendarConnectionStatus(input.organizerId);
    if (!connection.connected || !connection.email) {
      return NextResponse.json({
        status: "unavailable", checkedAt: new Date().toISOString(),
        message: `Connect ${organizer.shortName} Calendar for booking, or check the sales host only.`,
        reconnectRequired: true,
      });
    }
    const selection = calendarSelection(salesOwner, connection.email, input.secondaryEmail);
    if (!selection) {
      return NextResponse.json({ error: "Confirm the sales host’s Talentera and Bayt work addresses." }, { status: 400 });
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
    // Keep host-only lookups independent from contact and invitation history.
    let previousInvitation:InviteNotice|undefined;
    if(canHost&&input.taskId&&(actor==="daniel"||actor==="marita")){
      const task=await getWorkspaceTask(actor,input.taskId);
      if(task?.id!==input.taskId||task.owner!==actor||!task.contactId||task.ownershipConflict||task.doNotContact||task.emailOptOut||task.status==="COMPLETED"){
        return NextResponse.json({error:"Check task access and contact preferences before inviting."},{status:409});
      }
      previousInvitation=await recentInvite(actor,task.contactId);
    }
    const blocked = availability.blockedBy === "organizer" ? organizer.shortName
      : availability.blockedBy === "secondary" ? selection.secondaryCalendarId : selection.calendarId;
    return NextResponse.json({
      canHost,previousInvitation,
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

    if (staleCredential && !delegated && !input.hostOnly) {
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
