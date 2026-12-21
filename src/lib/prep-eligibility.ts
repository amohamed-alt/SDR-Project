import type {WorkspaceTask} from "./workspace-task-types.ts";
import {hasWorkContact} from "./work-contact.ts";

// Contact-only research can use public evidence. It never confers an account
// association or permission to update a company record.
export function isContactResearch(task: Partial<Pick<WorkspaceTask,"contactId"|"companyId"|"contactOnly"|
  "insights"|"ats"|"ownershipConflict"|"ownershipReason">>) {
  return task.contactOnly===true && task.companyId==="" && !!task.contactId && !task.ats?.linked &&
    hasWorkContact({...task,contactId:task.contactId,companyId:task.companyId});
}

export function reviewTaskNote(task:Pick<WorkspaceTask,"context">) {
  return /(?:\b(?:do not (?:call|contact|email)|unsubscribe|stop contacting|wrong number)\b|عدم (?:الاتصال|التواصل)|رقم (?:خاطئ|غلط)|لا تتصل|متتصلش)/iu.test(task.context??"");
}

export function canPrepare(task:WorkspaceTask) {
  return (task.owner==="marita"||task.owner==="daniel")&&!!task.contactId&&
    (task.contactOnly?isContactResearch(task):!!task.company)&&!task.ownershipReason&&
    !task.doNotContact&&!task.ownershipConflict&&!task.workspaceStop&&task.status!=="COMPLETED"&&
    !task.trials?.replied&&!task.trials?.exhausted&&!task.trials?.wrong&&
    !reviewTaskNote(task);
}
