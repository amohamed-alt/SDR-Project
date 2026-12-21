import type { WorkspaceTask } from "./workspace-task-types.ts";
import { hasWorkContact } from "./work-contact.ts";

type CallSource = Pick<WorkspaceTask, "type" | "subject" | "insights" | "contactId" | "companyId" |
  "contactOnly" | "ownershipConflict" | "ownershipReason">;

// A recovery reminder still refers to the original contact and failed number.
export function isRecoveryReminder(task: Pick<CallSource, "type" | "subject">) {
  return task.type === "TODO" && /^Follow-up · (Wrong number|All trials) ·/i.test(task.subject);
}

// Use the original task ID for the whole call. For another task type the
// task store must have verified the contact and its current association scope.
// The caller still checks ownership, open status, preferences and dial evidence.
export function supportsTaskCall(task: CallSource) {
  return task.type === "CALL" || (
    hasWorkContact(task) && !isRecoveryReminder(task)
  );
}
