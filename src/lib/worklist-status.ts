import { FollowupTaskError } from "./rm-task-journal.ts";
import { SDR_OWNERS, type SdrKey } from "./sdr-owners.ts";
import type { WorkspaceTask } from "./workspace-task-types.ts";

type Crm = Pick<typeof import("./hubspot.ts"),
  "batchRead" | "contactLeadStatusDefinition" | "setContactLeadStatusOnce">;
type Lookup = (owner: SdrKey, taskId: string) => Promise<WorkspaceTask | null>;
type Change = { contactId: string; expectedStatus: string; status: string; confirm: true };
const pending = new Set<string>();

async function activeOptions(crm: Crm) {
  const field = await crm.contactLeadStatusDefinition().catch(() => null);
  if (field?.name === "hs_lead_status" && field.type === "enumeration" && !field.archived &&
      !field.calculated && !field.externalOptions && !field.modificationMetadata?.readOnlyValue) {
    const options = field.options?.filter(o => !o.hidden && o.value?.trim() && o.label?.trim())
      .map(({ value, label }) => ({ value, label }));
    if (options?.length) return options;
  }
  throw new FollowupTaskError("HubSpot lead status options are unavailable. No change was made.", 502);
}

// The task owner is not proof of contact ownership. Re-read the contact's
// assigned SDR and exact status before changing it and after the single PATCH.
async function contactStatus(crm: Crm, owner: SdrKey, contactId: string) {
  const rows = await crm.batchRead("contacts", [contactId], ["sdr_owner", "hs_lead_status"]);
  const row = rows[0];
  if (rows.length !== 1 || !row || row.archived || row.id !== contactId ||
      row.properties.sdr_owner !== SDR_OWNERS[owner].ownerId || row.properties.hs_lead_status === undefined)
    throw new FollowupTaskError("Contact assignment or lead status could not be verified. Refresh the worklist.");
  return row.properties.hs_lead_status ?? "";
}

async function assignedTask(owner: SdrKey, taskId: string, lookup: Lookup) {
  const task = await lookup(owner, taskId);
  if (!task || task.id !== taskId || task.owner !== owner || !task.contactId || !task.companyId ||
      task.insights !== true || task.ownershipConflict ||
      !["NOT_STARTED", "IN_PROGRESS", "WAITING", "DEFERRED"].includes(task.status))
    throw new FollowupTaskError("The active task, contact and company could not be verified. Refresh the worklist.");
  return task;
}

export async function readWorklistStatus(owner: SdrKey, taskId: string, crm: Crm, lookup: Lookup) {
  const task = await assignedTask(owner, taskId, lookup);
  const [status, options] = await Promise.all([contactStatus(crm, owner, task.contactId), activeOptions(crm)]);
  return { status, options };
}

export async function updateWorklistStatus(owner: SdrKey, taskId: string, change: Change, crm: Crm, lookup: Lookup) {
  const { contactId, expectedStatus, status } = change;
  if (change.confirm !== true) throw new FollowupTaskError("Confirm the change first.", 400);
  if (pending.has(contactId)) throw new FollowupTaskError("This contact is already being updated. Refresh shortly.");
  pending.add(contactId);
  try {
    const options = await activeOptions(crm);
    if (!options.some(option => option.value === status))
      throw new FollowupTaskError("Choose an active HubSpot lead status.", 400);
    const task = await assignedTask(owner, taskId, lookup);
    if (task.contactId !== contactId || task.leadStatus !== expectedStatus)
      throw new FollowupTaskError("The contact or lead status changed. Refresh the worklist.");
    if (task.doNotContact !== false || task.companyLeadStatus === undefined ||
        task.companyLeadStatus.toUpperCase() === "UNQUALIFIED")
      throw new FollowupTaskError("The contact or company is restricted or could not be verified.");
    if (await contactStatus(crm, owner, contactId) !== expectedStatus)
      throw new FollowupTaskError("The contact or lead status changed. Refresh the worklist.");
    if (expectedStatus !== status) {
      // A timeout can follow a committed write. Only a fresh read can confirm it.
      await crm.setContactLeadStatusOnce(contactId, status).catch(() => undefined);
      const verified = await contactStatus(crm, owner, contactId).catch(() => null);
      if (verified !== status)
        throw new FollowupTaskError("Lead status could not be confirmed. Check HubSpot before retrying.", 502);
    }
    return { status, contactId, verified: true as const };
  } finally {
    pending.delete(contactId);
  }
}
