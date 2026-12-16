import { workspaceDisallows } from "./workspace-contact-stop.ts";
import { contactDisposition } from "./rm-review-core.ts";
import type { HubSpotRecord } from "./types.ts";

const normalize = (email: string) => email.trim().toLowerCase();
const fields = [
  "email", "hs_additional_emails", "hs_email_optout", "hs_email_bounce",
  "do_not_contact", "do_not_call", "sdr_outreach_outcome", "sdr_followup_signal",
  "hs_lead_status", "unqualified_sub_reason", "rm_meeting_outcome", "rm_validation_reason",
] as const;

// Syntax is checked by the booking schema. Reserved addresses include both
// identities of a host, even though only one of them owns the event.
export function validateGuestList(emails: string[], reserved: string[]): boolean {
  const used = new Set(reserved.map(normalize));
  for (const email of emails.map(normalize)) {
    if (!email || used.has(email)) return false;
    used.add(email);
  }
  return true;
}

// Match the task email restrictions without imposing task ownership on guests.
function suppressed({ properties }: HubSpotRecord) {
  const field = (key: string) => String(properties[key] ?? "").trim();
  return contactDisposition(properties).stopped ||
    ["hs_email_optout", "do_not_contact", "do_not_call"].some(key => /^(true|yes|1)$/i.test(field(key))) ||
    Number(field("hs_email_bounce")) > 0 ||
    /^(do[ _-]?not[ _-]?(contact|call)|unsubscribed)$/i.test(field("hs_lead_status")) ||
    ["sdr_outreach_outcome", "sdr_followup_signal"].some(key =>
      /^(do[ _-]?not[ _-]?contact|not[ _-]?interested|no[ _-]?follow[ _-]?up)/i.test(field(key)));
}

export async function checkMeetingGuests(
  emails: string[], search: typeof import("./hubspot.ts").searchAll,
): Promise<{ allowed: boolean; contactIds: string[] }> {
  const blocked = { allowed: false, contactIds: [] };
  const guests = emails.map(normalize);
  const matched = new Map<string, string>();
  function accept(email: string, row: HubSpotRecord) {
    if (row.archived || !row.id || suppressed(row) ||
      (matched.has(email) && matched.get(email) !== row.id)) return false;
    matched.set(email, row.id);
    return true;
  }
  // Eight maximum-length addresses plus the property list fit in HubSpot's
  // 3,000-character search payload. Let lookup errors abort the booking.
  for (let i = 0; i < guests.length; i += 8) {
    const values = guests.slice(i, i + 8);
    const records = await search("contacts", fields, [{ propertyName: "email", operator: "IN", values }]);
    for (const row of records) {
      const email = normalize(row.properties.email || "");
      if (!values.includes(email) || !accept(email, row)) return blocked;
    }
  }
  // Token searches can return partial matches. Only exact secondary addresses
  // may affect the invitation or become CRM associations. Leave the lookups
  // on the shared HubSpot search throttle and stop at the first blocked guest.
  for (const email of guests) {
    if (matched.has(email)) continue;
    const records = await search("contacts", fields, [
      { propertyName: "hs_additional_emails", operator: "CONTAINS_TOKEN", value: email },
    ]);
    for (const row of records) {
      if (!row.properties.hs_additional_emails) return blocked;
      if (!row.properties.hs_additional_emails.split(";").map(normalize).includes(email)) continue;
      if (!accept(email, row)) return blocked;
    }
  }
  const ids = guests.map(email => matched.get(email)).filter(id => id !== undefined);
  if((await Promise.all(ids.map(id=>workspaceDisallows(id,"email")))).some(Boolean))return blocked;
  return { allowed: true, contactIds: [...new Set(ids)] };
}
