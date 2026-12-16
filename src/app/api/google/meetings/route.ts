import {holdInvitation,recentInvite} from "@/lib/meeting-feedback";
import {trackOutcome} from "@/lib/workspace-hooks";
import { revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  bookingAvailabilityIssue,
  isFreeBusyAuthorizationErrorText,
  isStaleGoogleCredentialText,
} from "@/lib/calendar-availability";
import { HUBSPOT_TIMEZONE, hubspotListUrl, hubspotRecordUrl } from "@/lib/config";
import {
  GoogleCalendarError,
  canWriteSalesCalendar,
  calendarConnectionStatus,
  calendarSelection,
  configuredSalesCalendars,
  checkCalendarAvailability,
  createCalendarDraft,
  deleteCalendarEvent,
  disconnectGoogleCalendar,
  sendCalendarInvitations,
} from "@/lib/google-calendar";
import {
  CALENDAR_ORGANIZER_IDS,
  calendarOrganizer,
} from "@/lib/calendar-organizers";
import {
  HubSpotApiError,
  archiveMeeting,
  batchRead,
  createMeeting,
  listOwners,
  readActivity,
  searchAll,
} from "@/lib/hubspot";
import { meetingDurations, meetingInterval } from "@/lib/meeting-time";
import { calendarAccess } from "@/lib/calendar-access";
import { assignedInvitee, canInvite, privateBriefText, schedulerEmail } from "@/lib/workspace-scheduler";
import { workspaceDisallows } from "@/lib/workspace-contact-stop";
import { checkMeetingGuests, validateGuestList } from "@/lib/meeting-guests";
import { workspaceManagerName } from "@/lib/workspace-auth";
import { getWorkspaceTask } from "@/lib/workspace-tasks";
import {
  BASSAM_OWNER_ID,
  SALES_REP_OWNER_ID_SET,
  SALES_REP_SELECTION_LABEL,
} from "@/lib/sales-reps";

export const runtime = "nodejs";
export const maxDuration = 60;

const CONTACT_LOOKUP_PROPERTIES = ["firstname", "lastname", "email", "company"] as const;
const normalizedEmailSchema = z.string().trim().email().max(254).transform((value) => value.toLowerCase());

type BookingStage =
  | "calendar_connection"
  | "contact_lookup"
  | "calendar_availability"
  | "calendar_draft"
  | "hubspot_meeting"
  | "calendar_invitations";

const BOOKING_STAGE_LABELS: Record<BookingStage, string> = {
  calendar_connection: "Google Calendar connection",
  contact_lookup: "contact lookup",
  calendar_availability: "Sales Rep availability recheck",
  calendar_draft: "Google Calendar event creation",
  hubspot_meeting: "HubSpot meeting logging",
  calendar_invitations: "calendar invitation delivery",
};

const bookingSchema = z.object({
  requestId: z.string().uuid(),
  salesHostBooking: z.boolean().optional(),
  guestEmails: z.array(normalizedEmailSchema).max(20).default([]),
  taskId: z.string().regex(/^[1-9]\d{0,19}$/).optional(),
  reviewed: z.object({
    invitationConfirmed: z.literal(true),
    previousInvitation: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    contactEmail: normalizedEmailSchema.optional(),
    companyId: z.string().regex(/^[1-9]\d{0,19}$/).optional(),
    bassamEmail: normalizedEmailSchema,
    guestEmails: z.array(normalizedEmailSchema).max(20),
    includeOrganizerAsAttendee: z.boolean(),
    organizerEmail: normalizedEmailSchema,
    salesEmail: normalizedEmailSchema,
    calendarEmail: normalizedEmailSchema.optional(),
    secondaryEmail: normalizedEmailSchema.optional(),
  }).optional(),
  organizerId: z.enum(CALENDAR_ORGANIZER_IDS).default("marita"),
  contactEmails: z.array(normalizedEmailSchema).max(20).default([])
    .refine((emails) => new Set(emails).size === emails.length, "Contact emails must be unique"),
  contactIds: z.array(z.string().regex(/^\d+$/)).max(20).default([])
    .refine((ids) => new Set(ids).size === ids.length, "Contact IDs must be unique"),
  salesOwnerId: z.string().regex(/^\d+$/),
  secondaryEmail: normalizedEmailSchema.optional(),
  includeOrganizerAsAttendee: z.boolean().default(false),
  includeBassamAsAttendee: z.boolean().default(false),
  title: z.string().trim().min(3).max(180),
  date: z.iso.date(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  durationMinutes: z.number().int().refine((value) => meetingDurations.includes(value)),
  meetingType: z.enum(["google-meet", "no-video"]),
  agenda: z.string().trim().max(2_000),
}).superRefine((input, context) => {
  for (const key of ["title","agenda"] as const) {
    if (privateBriefText(input[key])) context.addIssue({
      code: "custom", path: [key], message: "Remove the private sales brief from the invitation."
    });
  }
  const attendeeCount = input.contactEmails.length + input.contactIds.length + input.guestEmails.length;
  if (attendeeCount === 0) {
    context.addIssue({
      code: "custom",
      path: ["contactEmails"],
      message: "Add at least one contact email or HubSpot contact",
    });
  }
  if (attendeeCount > 20) {
    context.addIssue({
      code: "custom",
      path: ["contactEmails"],
      message: "A meeting can include at most 20 selected contacts",
    });
  }
});

interface MeetingContactDetail {
  id: string | null;
  name: string;
  email: string;
  company: string;
  inHubSpot: boolean;
}

function value(record: { properties: Record<string, string | null | undefined> }, key: string) {
  return record.properties[key]?.trim() ?? "";
}

function contactDetailFromRecord(record: {
  id: string | number;
  properties: Record<string, string | null | undefined>;
}): MeetingContactDetail {
  const email = value(record, "email").toLowerCase();
  const name = [value(record, "firstname"), value(record, "lastname")]
    .filter(Boolean)
    .join(" ") || email || "HubSpot contact";

  return {
    id: String(record.id),
    name,
    email,
    company: value(record, "company"),
    inHubSpot: true,
  };
}

function validOrigin(request: NextRequest) {
  const expected = process.env.GOOGLE_REDIRECT_URI ? new URL(process.env.GOOGLE_REDIRECT_URI).origin : "";
  return Boolean(expected && request.headers.get("origin") === expected);
}

async function resolveContactByEmail(email: string): Promise<MeetingContactDetail> {
  const matches = await searchAll(
    "contacts",
    CONTACT_LOOKUP_PROPERTIES,
    [{ propertyName: "email", operator: "EQ", value: email }],
  );
  const contact = matches.find(
    (record) => value(record, "email").toLowerCase() === email,
  ) ?? matches[0];

  if (!contact) {
    return { id: null, name: email, email, company: "", inHubSpot: false };
  }

  return contactDetailFromRecord(contact);
}

function uniqueContacts(contacts: MeetingContactDetail[]) {
  const seen = new Set<string>();
  return contacts.filter((contact) => {
    const key = contact.email || `hubspot:${contact.id ?? ""}`;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function validationMessage(error: z.ZodError) {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "request"}: ${issue.message}`)
    .join("; ");
}

function errorText(error: unknown) {
  if (error instanceof GoogleCalendarError) return `${error.message} ${error.details}`.trim();
  if (error instanceof HubSpotApiError) return `${error.message} ${error.details}`.trim();
  return error instanceof Error ? error.message : String(error);
}

function isStaleGoogleCredential(error: unknown) {
  return isStaleGoogleCredentialText(errorText(error));
}

function isFreeBusyAuthorizationError(error: unknown) {
  return isFreeBusyAuthorizationErrorText(errorText(error));
}

function bookingErrorMessage(
  stage: BookingStage,
  error: unknown,
  organizerName: string,
) {
  if (isStaleGoogleCredential(error)) {
    return `${organizerName} Google Calendar connection is expired or no longer decryptable. Reconnect ${organizerName} Calendar, then send the invitation again.`;
  }
  if (stage === "calendar_availability" && isFreeBusyAuthorizationError(error)) {
    return `Reconnect ${organizerName} Calendar once to approve the Free/Busy permission, then check the Sales Rep again.`;
  }
  if (error instanceof GoogleCalendarError) {
    return `${error.message} (${BOOKING_STAGE_LABELS[stage]}).`;
  }
  if (error instanceof HubSpotApiError) {
    return `HubSpot could not log the meeting during ${BOOKING_STAGE_LABELS[stage]}.`;
  }
  return `Meeting failed during ${BOOKING_STAGE_LABELS[stage]}. Please try again.`;
}

export async function POST(request: NextRequest) {
  if (!validOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = bookingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({
      error: `Invalid meeting details: ${validationMessage(parsed.error)}`,
      details: parsed.error.flatten(),
    }, { status: 400 });
  }

  const input = parsed.data;
  const delegated = request.headers.has("x-workspace-mode");
  const actor = delegated && !body.organizerId ? null : calendarAccess(request, input.organizerId, "booking");
  if (!actor || (actor === "manager" && input.taskId) ||
    (actor === "legacy" && (input.taskId || input.reviewed || input.salesHostBooking || input.guestEmails.length))) {
    return NextResponse.json({ error: "Sign in as the rep scheduling this meeting." }, { status: 403 });
  }
  const workspace = actor !== "legacy";
  const reviewed = input.reviewed;
  if (workspace && (!input.salesHostBooking || !body.organizerId || !reviewed || input.contactEmails.length ||
    input.includeBassamAsAttendee || input.contactIds.length !== (input.taskId ? 1 : 0) ||
    !!reviewed.contactEmail !== !!input.taskId || (!input.taskId && reviewed.companyId) || (input.organizerId === "bassam" && !input.includeOrganizerAsAttendee))) {
    return NextResponse.json({ error: "Refresh the scheduler and review the sales host and guests." }, { status: 403 });
  }
  if (reviewed && (reviewed.includeOrganizerAsAttendee !== input.includeOrganizerAsAttendee ||
    reviewed.guestEmails.length !== input.guestEmails.length ||
    reviewed.guestEmails.some((email, i) => email !== input.guestEmails[i]))) {
    return NextResponse.json({ error: "The guest list changed. Review the invitation again." }, { status: 409 });
  }
  const organizer = calendarOrganizer(input.organizerId);
  let stage: BookingStage = "calendar_connection";
  let calendarEventId = "";
  let calendarAccessToken = "";
  let bookingCalendar: string | undefined;
  let taskCompanyId: string | undefined;
  let hubspotMeetingId = "";
  let releaseInvite:(()=>void)|null=null;

  try {
    const connection = await calendarConnectionStatus(input.organizerId);
    if (!connection.connected || !connection.email) {
      return NextResponse.json({
        error: `Connect ${organizer.shortName} Google Calendar before sending`,
      }, { status: 409 });
    }

    stage = "contact_lookup";
    if (reviewed && connection.email !== reviewed.organizerEmail) {
      return NextResponse.json({ error: "The booking account changed. Review the invitation again." }, { status: 409 });
    }
    if (input.taskId && actor !== "manager" && actor !== "legacy") {
      const task = await getWorkspaceTask(actor, input.taskId);
      if (task?.id !== input.taskId || !reviewed?.contactEmail || (task.companyId || undefined) !== reviewed.companyId ||
          !canInvite(task, actor, input.contactIds[0], reviewed.contactEmail)) {
        return NextResponse.json({ error: "Task access, company, contact preferences or addresses changed. Refresh and review." }, { status: 409 });
      }
      taskCompanyId = task.companyId || undefined;
      releaseInvite=holdInvitation(actor,task.contactId);
      if(!releaseInvite)return NextResponse.json({error:"An invitation is in progress for this contact. Check Calendar before retrying."},{status:409});
      const last=await recentInvite(actor,task.contactId);
      if(last?.key!==reviewed.previousInvitation){
        return NextResponse.json({error:"Another invitation was recorded or changed. Review the latest invitation before sending."},{status:409});
      }
    }
    const [emailContactDetails, legacyContactRecords, owners] = await Promise.all([
      Promise.all(input.contactEmails.map((email) => resolveContactByEmail(email))),
      input.contactIds.length
        ? batchRead("contacts", input.contactIds, actor === "legacy"
          ? CONTACT_LOOKUP_PROPERTIES : [...CONTACT_LOOKUP_PROPERTIES, "sdr_owner"])
        : Promise.resolve([]),
      listOwners(),
    ]);

    const legacyContactsById = new Map(
      legacyContactRecords.map((contact) => [String(contact.id), contact]),
    );
    const missingLegacyContactId = input.contactIds.find(
      (contactId) => !legacyContactsById.has(contactId),
    );
    if (missingLegacyContactId) {
      return NextResponse.json({
        error: "A selected HubSpot contact no longer exists. Refresh the dashboard and add the contact again.",
      }, { status: 400 });
    }
    if (input.taskId && (legacyContactRecords.length !== 1 || legacyContactRecords[0].archived ||
      !assignedInvitee(actor, value(legacyContactRecords[0], "sdr_owner")))) {
      return NextResponse.json({ error: "HubSpot must assign this contact to the selected rep before booking." }, { status: 403 });
    }

    const legacyContactDetails = input.contactIds.map((contactId) =>
      contactDetailFromRecord(
        legacyContactsById.get(contactId) as (typeof legacyContactRecords)[number],
      ),
    );
    // A manually added address is an invitation recipient, never a substitute
    // for the assigned task contact, nor permission to reassign a CRM record.
    const contactDetails = uniqueContacts([...emailContactDetails, ...legacyContactDetails,
      ...input.guestEmails.map(email => ({ email, name: email, company: "", inHubSpot: false, id: null }))]);

    if (!contactDetails.length) {
      return NextResponse.json({ error: "Add at least one valid contact email before sending" }, { status: 400 });
    }

    const missingLegacyEmail = legacyContactDetails.find((contact) => !contact.email);
    if (missingLegacyEmail) {
      return NextResponse.json({
        error: `${missingLegacyEmail.name} has no email address in HubSpot. Add the attendee by email instead.`,
      }, { status: 400 });
    }

    const salesOwner = (await configuredSalesCalendars(owners, input.organizerId)).find(owner => owner.id === input.salesOwnerId);
    if (!salesOwner || !SALES_REP_OWNER_ID_SET.has(salesOwner.id)) {
      return NextResponse.json({
        error: `Choose ${SALES_REP_SELECTION_LABEL} as the Sales Rep`,
      }, { status: 400 });
    }
    const selection = calendarSelection(salesOwner, connection.email, input.secondaryEmail);
    if (!selection || (actor !== "legacy" && (selection.secondaryCalendarId !== input.reviewed!.secondaryEmail
      || salesOwner.calendarEmail !== input.reviewed!.calendarEmail))) {
      return NextResponse.json({ error: "The sales calendars changed. Review both work addresses again." }, { status: 409 });
    }
    if (reviewed && (salesOwner.email !== reviewed.salesEmail
      || (input.taskId && contactDetails[0].email !== reviewed.contactEmail))) {
      return NextResponse.json({ error: "A recipient changed. Refresh and review again." }, { status: 409 });
    }

    const bassamOwner = owners.find((owner) => owner.id === BASSAM_OWNER_ID);
    const bassamEmail = bassamOwner?.email?.trim().toLowerCase();
    const includeBassam = (workspace || input.includeBassamAsAttendee) && salesOwner.id !== BASSAM_OWNER_ID;
    if ((workspace || includeBassam) && (!bassamEmail || !schedulerEmail(bassamEmail) ||
        (reviewed && reviewed.bassamEmail !== bassamEmail))) {
      return NextResponse.json({ error: "Confirm Bassam’s current HubSpot address and review the invitation again." }, { status: 409 });
    }
    if (workspace) {
      bookingCalendar = selection.calendarId;
      const reserved = [connection.email, salesOwner.email, bookingCalendar, selection.secondaryCalendarId, bassamEmail]
        .filter((email): email is string => !!email);
      if (!validateGuestList([...legacyContactDetails.map(contact => contact.email), ...input.guestEmails], reserved)) {
        return NextResponse.json({ error: "Remove duplicate addresses or guests already included in this meeting." }, { status: 400 });
      }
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

    stage = "calendar_availability";
    const availability = await checkCalendarAvailability({
      ...selection,
      skipOrganizer: workspace && !input.includeOrganizerAsAttendee,
      timeMin: interval.startUtc,
      timeMax: interval.endUtc,
      timeZone: HUBSPOT_TIMEZONE,
    }, input.organizerId);
    const availabilityIssue = bookingAvailabilityIssue(availability,
      availability.blockedBy === "organizer" ? organizer.shortName :
        availability.blockedBy === "secondary" ? selection.secondaryCalendarId! : salesOwner.name);
    if (availabilityIssue) {
      return NextResponse.json({
        ...availabilityIssue,
        ...(actor === "legacy" && !selection.secondaryCalendarId && { availability }),
      }, { status: availabilityIssue.status });
    }

    if (bookingCalendar && !await canWriteSalesCalendar(input.organizerId, bookingCalendar)) {
      return NextResponse.json({ error: "Ask the sales host to share their calendar with the booking account using Make changes to events." }, { status: 409 });
    }
    stage = "contact_lookup";
    const manual = input.guestEmails.length ? await checkMeetingGuests(input.guestEmails, searchAll) : undefined;
    if (manual && !manual.allowed) {
      return NextResponse.json({ error: "Review guest addresses and HubSpot contact preferences before inviting." }, { status: 409 });
    }
    const primaryContact = contactDetails[0];
    const hubspotContactIds = input.taskId || !manual
      ? contactDetails.flatMap((contact) => contact.id ? [contact.id] : [])
      : manual.contactIds;
    const recipients = new Set([...hubspotContactIds, ...(manual?.contactIds??[])]);
    if ((await Promise.all([...recipients].map(id=>workspaceDisallows(id,"email")))).some(Boolean)) {
      return NextResponse.json({error:"Check the current team contact preferences before inviting."},{status:409});
    }
    const primaryHubSpotContact = contactDetails.find((contact) => Boolean(contact.id));
    // Calendar event descriptions are visible to guests. Keep CRM IDs and
    // association metadata in internal notes and private event properties.
    const description = [
      input.agenda,
      "",
      ...(!workspace ? [`Booked by: ${organizer.name} (${connection.email})`] : []),
      `Sales host: ${salesOwner.name} (${bookingCalendar ?? salesOwner.email})`,
      ...(includeBassam && bassamOwner?.email
        ? [`Additional attendee: ${bassamOwner.name} (${bassamOwner.email})`]
        : []),
    ].join("\n").trim();

    stage = "calendar_draft";
    const draft = await createCalendarDraft({
      requestId: input.requestId,
      title: input.title,
      description,
      startDateTime: interval.startLocal,
      endDateTime: interval.endLocal,
      timeZone: HUBSPOT_TIMEZONE,
      hubspotContactId: hubspotContactIds[0] ?? "",
      hubspotOwnerId: input.salesOwnerId,
      createGoogleMeet: input.meetingType === "google-meet",
    }, input.organizerId, bookingCalendar);
    calendarEventId = draft.event.id;
    calendarAccessToken = draft.accessToken;

    const associationSummary = contactDetails
      .map((contact) => `${contact.name} (${contact.id ? `HubSpot ${contact.id}` : "email only"})`)
      .join(", ");

    stage = "hubspot_meeting";
    const hubspotMeeting = await createMeeting({
      contactIds: hubspotContactIds,
      ownerId: input.salesOwnerId,
      title: input.title,
      body: input.agenda,
      internalNotes: `Booked by ${delegated ? `${workspaceManagerName(request)} (manager) for ` : ""}${organizer.name} through SDR Command Center. Google organizer: ${bookingCalendar ?? connection.email}. Attendees: ${associationSummary}.${includeBassam ? " Bassam Hamed included." : ""}${input.includeOrganizerAsAttendee ? " Booking account included." : ""}`,
      startAt: interval.startUtc,
      endAt: interval.endUtc,
      externalUrl: draft.event.htmlLink,
      location: draft.meetLink || "Google Calendar",
    });
    if (!hubspotMeeting?.id) throw Error("HubSpot did not confirm the meeting ID");
    hubspotMeetingId = hubspotMeeting.id;
    if (actor !== "legacy") {
      const verified = await readActivity("meetings", hubspotMeetingId, ["hubspot_owner_id", "hs_meeting_start_time"]);
      if (verified.id !== hubspotMeetingId || verified.archived ||
        value(verified, "hubspot_owner_id") !== input.salesOwnerId ||
        Date.parse(value(verified, "hs_meeting_start_time")) !== Date.parse(interval.startUtc) ||
        !hubspotContactIds.every(id => verified.associations?.contacts?.results.some(contact => contact.id === id))) {
        throw Error("HubSpot meeting ownership and contact association could not be verified.");
      }
    }

    stage = "calendar_invitations";
    const publishedEvent = await sendCalendarInvitations(
      draft.event.id,
      [
        ...(!workspace ? [salesOwner.email] : []),
        ...contactDetails.map((contact) => contact.email),
        ...(input.includeOrganizerAsAttendee && input.organizerId !== "bassam" ? [connection.email] : []),
        ...(includeBassam && bassamEmail ? [bassamEmail] : []),
      ],
      draft.accessToken,
      bookingCalendar,
    );

    if(input.taskId&&(actor==="daniel"||actor==="marita")&&input.contactIds[0]){
      await trackOutcome(actor,input.contactIds[0],"meeting",undefined,undefined,{id:hubspotMeetingId,ownerId:input.salesOwnerId,companyId:taskCompanyId,scheduledEnd:Date.parse(interval.endUtc),operator:delegated?"manager":"rep"}).catch(()=>{});
    }
    try {
      revalidateTag("sdr-dashboard", "max");
    } catch (cacheError) {
      console.error("Meeting created but dashboard cache refresh failed", {
        requestId: input.requestId,
        cacheError,
      });
    }

    return NextResponse.json({
      success: true,
      contacts: contactDetails.map(({ id, name, email, inHubSpot }) => ({ id, name, email, inHubSpot })),
      organizerIncluded: input.includeOrganizerAsAttendee,
      bassamIncluded: workspace || includeBassam,
      salesOwner: { id: salesOwner.id, name: salesOwner.name, email: salesOwner.email },
      calendarEventId: publishedEvent.id,
      calendarUrl: publishedEvent.htmlLink || draft.event.htmlLink,
      meetLink: publishedEvent.hangoutLink || draft.meetLink,
      hubspotMeetingId,
      hubspotContactUrl: primaryHubSpotContact
        ? hubspotRecordUrl("contact", primaryHubSpotContact.id as string)
        : hubspotListUrl("meeting"),
      hubspotLinkLabel: primaryHubSpotContact
        ? "Open primary HubSpot timeline"
        : "Open HubSpot meetings",
      primaryContact: {
        name: primaryContact.name,
        email: primaryContact.email,
        inHubSpot: primaryContact.inHubSpot,
      },
    });
  } catch (error) {
    if (calendarEventId) {
      await deleteCalendarEvent(calendarEventId, calendarAccessToken || undefined, input.organizerId, bookingCalendar).catch((rollbackError) => {
        console.error("Calendar rollback failed", rollbackError);
      });
    }
    if (hubspotMeetingId) {
      await archiveMeeting(hubspotMeetingId).catch((rollbackError) => {
        console.error("HubSpot meeting rollback failed", rollbackError);
      });
    }

    const staleGoogleCredential = isStaleGoogleCredential(error);
    const freeBusyAuthorizationError = isFreeBusyAuthorizationError(error);
    if (staleGoogleCredential && !delegated) {
      await disconnectGoogleCalendar(input.organizerId).catch((disconnectError) => {
        console.error("Unable to clear stale Google Calendar connection", disconnectError);
      });
    }

    console.error("Meeting booking failed", {
      stage,
      freeBusyAuthorizationError,
      ...(!delegated && { requestId: input.requestId, error }),
    });

    const status = staleGoogleCredential || freeBusyAuthorizationError
      ? 409
      : error instanceof GoogleCalendarError || error instanceof HubSpotApiError
        ? error.status
        : 500;

    return NextResponse.json({
      error: bookingErrorMessage(stage, error, organizer.shortName),
      errorCode: `${stage}_${
        staleGoogleCredential
          ? "stale_google_connection"
          : freeBusyAuthorizationError
            ? "free_busy_reconnect_required"
            : "failed"
      }`,
      requestId: input.requestId,
    }, { status: status >= 400 && status < 600 ? status : 500 });
  } finally {
    releaseInvite?.();
  }
}
