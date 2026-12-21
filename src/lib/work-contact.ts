import type { WorkspaceTask } from "./workspace-task-types.ts";

type WorkContact = Pick<WorkspaceTask, "contactId" | "companyId" | "contactOnly" | "insights" |
  "ownershipConflict" | "ownershipReason">;

// Call only on task-store records, never on untrusted request fields. A contact
// without a linked account can authorize contact work, not company actions.
export function hasWorkContact(task: WorkContact): boolean {
  if (!task.contactId || task.ownershipConflict || task.ownershipReason) return false;
  return task.companyId
    ? task.insights === true && !task.contactOnly
    : task.companyId === "" && task.contactOnly === true && !task.insights;
}

// For person-scoped operations that independently verify the destination.
// A freshly verified company can appear while that person's editor is open.
// Never use this to authorize acting on a company supplied by the client.
export function matchesWorkContact(task: WorkContact, contactId: string, companyId: string): boolean {
  return hasWorkContact(task) && task.contactId === contactId &&
    (task.companyId === companyId || (companyId === "" && !!task.companyId && task.insights === true));
}

// UI paths which previously required only the two IDs (including previews).
// This does not authorize CRM writes. An absent account still needs explicit
// task-store verification before the contact can appear here.
export function hasTaskContact(task: WorkContact): boolean {
  return task.companyId
    ? !!task.contactId && !task.contactOnly && !task.ownershipConflict && !task.ownershipReason
    : hasWorkContact(task);
}

type ScopedContact = WorkContact & Pick<WorkspaceTask, "owner">;
export function sameTaskContact(a: ScopedContact, b: ScopedContact): boolean {
  return !!a.owner && a.owner === b.owner && a.contactId === b.contactId &&
    a.companyId === b.companyId && hasTaskContact(a) && hasTaskContact(b);
}
