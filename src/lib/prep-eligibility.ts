import type {WorkspaceTask} from "./workspace-task-types.ts";

export function reviewTaskNote(task:Pick<WorkspaceTask,"context">) {
  return /(?:\b(?:do not (?:call|contact|email)|unsubscribe|stop contacting|wrong number)\b|عدم (?:الاتصال|التواصل)|رقم (?:خاطئ|غلط)|لا تتصل|متتصلش)/iu.test(task.context??"");
}

export function canPrepare(task:WorkspaceTask) {
  return (task.owner==="marita"||task.owner==="daniel")&&!!task.contactId&&!!task.company&&
    !task.doNotContact&&!task.ownershipConflict&&!task.workspaceStop&&task.status!=="COMPLETED"&&
    !task.trials?.replied&&!task.trials?.exhausted&&!task.trials?.wrong&&
    !reviewTaskNote(task);
}
