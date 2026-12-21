import { FollowupTaskError } from "./rm-task-journal.ts";
import { contactOwnerProblem } from "./ownership-rules.ts";
import { hasWorkContact } from "./work-contact.ts";
import { hasCompanyTransition } from "./workspace-trials.ts";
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

// Recheck assignment and exact status before and after the single PATCH.
// Contact-only tasks have an additional ownership and reverse-link check in the store.
async function contactStatus(crm: Crm, task: WorkspaceTask) {
  const { owner, contactId, contactOnly } = task;
  const automatic = !!task.companyId && await hasCompanyTransition(task);
  const rows = await crm.batchRead("contacts", [contactId], ["sdr_owner", "hs_lead_status",
    "hubspot_owner_id", "associatedcompanyid"]);
  const row = rows[0];
  if (row?.id === contactId && !row.archived && !row.properties.sdr_owner && row.properties.hubspot_owner_id) {
    const assigned = Object.values(SDR_OWNERS).find(r => r.ownerId === row.properties.hubspot_owner_id);
    if (assigned && assigned.key !== owner)
      throw new FollowupTaskError('Contact belongs to ' + assigned.name + '. Ask a manager to reconcile the task and contact owners in HubSpot.');
  }
  if (rows.length !== 1 || !row || row.archived || row.id !== contactId ||
      row.properties.hs_lead_status === undefined ||
      (contactOnly ? row.properties.associatedcompanyid || contactOwnerProblem(owner, row)
        : automatic ? row.properties.associatedcompanyid !== task.companyId || contactOwnerProblem(owner, row)
        : row.properties.sdr_owner !== SDR_OWNERS[owner].ownerId &&
          (row.properties.sdr_owner || row.properties.hubspot_owner_id !== SDR_OWNERS[owner].ownerId ||
            row.properties.associatedcompanyid !== task.companyId)))
    throw new FollowupTaskError("Contact assignment or lead status could not be verified. Refresh the worklist.");
  return row.properties.hs_lead_status ?? "";
}

async function assignedTask(owner: SdrKey, taskId: string, lookup: Lookup) {
  const task = await lookup(owner, taskId);
  if (!task || task.id !== taskId || task.owner !== owner || !hasWorkContact(task) ||
      !["NOT_STARTED", "IN_PROGRESS", "WAITING", "DEFERRED"].includes(task.status))
    throw new FollowupTaskError("The active task or its contact could not be verified. Refresh the worklist.");
  return task;
}

export async function readWorklistStatus(owner: SdrKey, taskId: string, crm: Crm, lookup: Lookup) {
  const task = await assignedTask(owner, taskId, lookup);
  const [status, options] = await Promise.all([contactStatus(crm, task), activeOptions(crm)]);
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
    if (task.doNotContact !== false || (!task.contactOnly && task.companyLeadStatus === undefined) ||
        task.companyLeadStatus?.toUpperCase() === "UNQUALIFIED")
      throw new FollowupTaskError("The contact or company is restricted or could not be verified.");
    if (await contactStatus(crm, task) !== expectedStatus)
      throw new FollowupTaskError("The contact or lead status changed. Refresh the worklist.");
    if (expectedStatus !== status) {
      // A timeout can follow a committed write. Only a fresh read can confirm it.
      await crm.setContactLeadStatusOnce(contactId, status).catch(() => undefined);
      const verified = await contactStatus(crm, task).catch(() => null);
      if (verified !== status)
        throw new FollowupTaskError("Lead status could not be confirmed. Check HubSpot before retrying.", 502);
    }
    return { status, contactId, verified: true as const };
  } finally {
    pending.delete(contactId);
  }
}
