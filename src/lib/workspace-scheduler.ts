import type { HubSpotOwner } from "./types.ts";
import type { WorkspaceTask } from "./workspace-task-types.ts";
import type { CalendarOrganizerId } from "./calendar-organizers.ts";
import type { DraftSet } from "./outreach-copy.ts";
import { SALES_REP_OWNER_ID_SET } from "./sales-reps.ts";
import { SDR_OWNERS } from "./sdr-owners.ts";

export const schedulerDomains = ["talentera.com", "bayt.net", "bayt.com", "evalufy.com"] as const;
const validEmail = /^[a-z0-9._+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
export function schedulerEmail(value: string) {
  return validEmail.test(value) && schedulerDomains.some(domain => value.toLowerCase().endsWith("@" + domain));
}

export function salesCalendars(owners: HubSpotOwner[]) {
  return owners.flatMap(owner => {
    const email = owner.email?.trim().toLowerCase() ?? "";
    if (!SALES_REP_OWNER_ID_SET.has(owner.id) || !schedulerEmail(email)) return [];
    return [{ id: owner.id, name: owner.name, email }];
  });
}

export type SchedulerStatus = {
  configured: boolean;
  connected: boolean;
  organizerId: CalendarOrganizerId;
  expectedEmail: string;
  email?: string;
  salesOwners?: ReturnType<typeof salesCalendars>;
  timeZone: string;
};

export function canInvite(task: WorkspaceTask | null, actor: string, contactId: string, email: string) {
  return !!task && (actor === "daniel" || actor === "marita") && task.owner === actor
    && ["NOT_STARTED", "IN_PROGRESS", "WAITING", "DEFERRED"].includes(task.status)
    && !!task.contactId && task.contactId === contactId && !task.doNotContact && !task.emailOptOut
    && validEmail.test(email) && task.email.trim().toLowerCase() === email.trim().toLowerCase();
}

export function assignedInvitee(actor: string, assigned: string) {
  return (actor === "daniel" || actor === "marita") && assigned === SDR_OWNERS[actor].ownerId;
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
