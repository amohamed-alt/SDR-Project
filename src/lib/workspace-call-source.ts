import type { WorkspaceTask } from "./workspace-task-types.ts";

type CallSource = Pick<WorkspaceTask, "type" | "subject" | "insights" | "contactId" | "companyId">;

// A recovery reminder still refers to the original contact and failed number.
export function isRecoveryReminder(task: Pick<CallSource, "type" | "subject">) {
  return task.type === "TODO" && /^Follow-up · (Wrong number|All trials) ·/i.test(task.subject);
}

// Use the original task ID for the whole call. For another task type the
// task store must have verified one person and their company (insights).
// The caller still checks ownership, open status, preferences and dial evidence.
export function supportsTaskCall(task: CallSource) {
  return task.type === "CALL" || (
    task.insights === true && !!task.companyId && !!task.contactId && !isRecoveryReminder(task)
  );
}
