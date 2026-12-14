export interface CalendarBusyPeriod {
  start: string;
  end: string;
}

export type CalendarAvailabilityStatus = "available" | "busy" | "unavailable";

export interface CalendarAvailability {
  status: CalendarAvailabilityStatus;
  calendarId: string;
  busy: CalendarBusyPeriod[];
  checkedAt: string;
  reason?: string;
}

export interface GoogleFreeBusyResponse {
  calendars?: Record<string, {
    busy?: CalendarBusyPeriod[];
    errors?: Array<{ domain?: string; reason?: string }>;
  }>;
}

export function classifyFreeBusyResponse(
  calendarId: string,
  payload: GoogleFreeBusyResponse,
  checkedAt = new Date().toISOString(),
): CalendarAvailability {
  const exactEntry = payload.calendars?.[calendarId];
  const caseInsensitiveEntry = Object.entries(payload.calendars ?? {})
    .find(([key]) => key.toLowerCase() === calendarId.toLowerCase())?.[1];
  const entry = exactEntry ?? caseInsensitiveEntry;

  if (!entry) {
    return {
      status: "unavailable",
      calendarId,
      busy: [],
      checkedAt,
      reason: "Google did not return availability for this calendar.",
    };
  }

  if (entry.errors?.length) {
    const reasons = entry.errors
      .map((error) => error.reason || error.domain)
      .filter((reason): reason is string => Boolean(reason));
    return {
      status: "unavailable",
      calendarId,
      busy: [],
      checkedAt,
      reason: reasons.length
        ? `Calendar access was denied (${[...new Set(reasons)].join(", ")}).`
        : "Calendar access was denied.",
    };
  }

  if (!Array.isArray(entry.busy) || entry.busy.some(period =>
    !period || !(Date.parse(period.start) < Date.parse(period.end)))) {
    return { status: "unavailable", calendarId, busy: [], checkedAt, reason: "Incomplete Free/Busy response." };
  }
  const busy = entry.busy;

  return {
    status: busy.length ? "busy" : "available",
    calendarId,
    busy,
    checkedAt,
  };
}

export function classifyMeetingAvailability(
  organizer: string, sales: string, payload: GoogleFreeBusyResponse, secondary?: string,
) {
  const checkedAt = new Date().toISOString();
  const host = classifyFreeBusyResponse(organizer, payload, checkedAt);
  const rep = classifyFreeBusyResponse(sales, payload, checkedAt);
  const other = secondary ? classifyFreeBusyResponse(secondary, payload, checkedAt) : undefined;
  const required = other ? [host, rep, other] : [host, rep];
  const failed = required.find(row => row.status === "unavailable")
    ?? required.find(row => row.status === "busy");
  return {
    ...(failed ?? rep),
    hostStatus: host.status,
    salesStatus: rep.status,
    secondaryStatus: other?.status,
    blockedBy: !failed ? null : failed === host ? "organizer" : failed === other ? "secondary" : "sales",
  };
}

export function isStaleGoogleCredentialText(value: string) {
  return /invalid_grant|refresh token|token.+revoked|token.+expired|authenticate data|bad decrypt|stored google credential|credential.+invalid|unable to authenticate/i
    .test(value);
}

export function isFreeBusyAuthorizationErrorText(value: string) {
  return /insufficient.+scope|insufficient authentication scopes|calendar(?:\.events)?\.freebusy|free.?busy.+permission/i
    .test(value);
}

export function bookingAvailabilityIssue(
  availability: CalendarAvailability,
  salesRepName: string,
) {
  if (availability.status === "available") return null;

  if (availability.status === "busy") {
    return {
      status: 409,
      errorCode: "sales_rep_busy",
      error: `${salesRepName} is busy during this time. Choose another slot and check availability again.`,
    } as const;
  }

  return {
    status: 409,
    errorCode: "sales_rep_availability_unavailable",
    error: `Availability for ${salesRepName} could not be verified. Booking is blocked until Free/Busy access is available.`,
  } as const;
}
