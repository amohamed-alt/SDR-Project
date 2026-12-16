import { invitationHeld } from "./reply-options.ts";
import type { HubSpotOwner } from "./types.ts";
import type { WorkspaceTask } from "./workspace-task-types.ts";
import type { CalendarOrganizerId } from "./calendar-organizers.ts";
import type { DraftSet } from "./outreach-copy.ts";
import { BASSAM_OWNER_ID, SALES_REP_OWNER_ID_SET } from "./sales-reps.ts";
import { SDR_OWNERS, type SdrKey } from "./sdr-owners.ts";

export {privateBriefText} from "./private-brief.ts";

export const schedulerDomains = ["talentera.com", "bayt.net", "bayt.com", "evalufy.com"] as const;
const validEmail = /^[a-z0-9._+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
export function schedulerEmail(value: string) {
  return validEmail.test(value) && schedulerDomains.some(domain => value.toLowerCase().endsWith("@" + domain));
}

export const organizerSalesIds = {
  zein: SDR_OWNERS.zein.ownerId, ursula: SDR_OWNERS.ursula.ownerId, bassam: BASSAM_OWNER_ID,
} as const;

function family(email: string) {
  if (!schedulerEmail(email)) return null;
  const domain = email.toLowerCase().split("@")[1];
  return domain === "talentera.com" ? "talentera" : domain === "bayt.net" || domain === "bayt.com" ? "bayt" : null;
}

export function validCalendarPair(primary: string, secondary: string) {
  return !!family(primary) && !!family(secondary) && family(primary) !== family(secondary);
}

export function salesCalendars(owners: HubSpotOwner[], pairs: Record<string, unknown> = {}) {
  return owners.flatMap(owner => {
    const email = owner.email?.trim().toLowerCase() ?? "";
    if (!SALES_REP_OWNER_ID_SET.has(owner.id) || !schedulerEmail(email)) return [];
    const entry = pairs[owner.id];
    const values = entry === undefined ? [] : Array.isArray(entry) ? entry : [entry];
    const addresses = values.map(value => typeof value === "string" ? value.trim().toLowerCase() : "");
    const alternatives = addresses.filter(address => validCalendarPair(email, address));
    // A private two-address entry can pin both Google accounts by owner ID,
    // even when HubSpot uses an alias. Only the CRM address receives invites.
    const primary = addresses.filter(address => !!family(address) && family(address) === family(email));
    // A configured pair may never silently degrade to a single calendar.
    const pairInvalid = entry !== undefined && (alternatives.length !== 1
      || (addresses.length !== 1 && (addresses.length !== 2 || primary.length !== 1)));
    return [{ id: owner.id, name: owner.name, email, secondaryEmail: alternatives[0],
      calendarEmail: primary[0] !== email ? primary[0] : undefined, pairInvalid }];
  });
}

export type SchedulerStatus = {
  configured: boolean;
  connected: boolean;
  organizerId: CalendarOrganizerId;
  expectedEmail: string;
  email?: string;
  bassamEmail?: string;
  shareOwnAvailability?: boolean;
  salesOwners?: ReturnType<typeof salesCalendars>;
  timeZone: string;
};

function sdr(actor: string): actor is SdrKey {
  return Object.hasOwn(SDR_OWNERS, actor);
}

export function canInvite(task: WorkspaceTask | null, actor: string, contactId: string, email: string) {
  return !!task && !task.ownershipConflict && !(task.trials?.replied && (task.trials.evidenceUnavailable || invitationHeld(task.trials.evidence?.value)))
    && sdr(actor) && task.owner === actor
    && ["NOT_STARTED", "IN_PROGRESS", "WAITING", "DEFERRED"].includes(task.status)
    && !!task.contactId && task.contactId === contactId && !task.doNotContact && !task.workspaceChannels?.email && !task.emailOptOut
    && validEmail.test(email) && task.email.trim().toLowerCase() === email.trim().toLowerCase();
}

export function assignedInvitee(actor: string, assigned: string) {
  return sdr(actor) && assigned === SDR_OWNERS[actor].ownerId;
}

// Google identity selects the account. The rep still reviews and sends inside
// Gmail. No Gmail read, modify or send scope is requested.
export function gmailCompose(task: WorkspaceTask, draft: DraftSet, account: string) {
  if (!schedulerEmail(account) || !canInvite(task, task.owner, task.contactId, task.email)
    || !draft.subject.trim() || !draft.email.trim()) return "";
  const url = new URL("https://mail.google.com/mail/");
  url.search = new URLSearchParams({
    authuser: account, view: "cm", fs: "1", to: task.email,
    su: draft.subject.replace(/[\r\n]/g, " "), body: draft.email,
  }).toString();
  return url.toString();
}
