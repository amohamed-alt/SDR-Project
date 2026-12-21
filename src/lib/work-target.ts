import { hasCompanyTransition, hasTransitionMarker } from "./workspace-trials.ts";
import { hasWorkContact } from "./work-contact.ts";
import type { WorkspaceTask } from "./workspace-task-types.ts";
import type { SdrKey } from "./sdr-owners.ts";

type Target = {taskId:string; contactId:string; companyId:string};
type Lookup = (owner:SdrKey,id:string)=>Promise<WorkspaceTask|null>;

// Continue an already-open contact editor only across our own verified
// association. The operation still checks the refreshed target independently.
export async function currentTarget<T extends Target>(owner:SdrKey,input:T,lookup:Lookup,directory?:string):Promise<T> {
  if (input.companyId!=="" || !await hasTransitionMarker({owner,contactId:input.contactId},directory)) return input;
  const t=await lookup(owner,input.taskId);
  if (!t || t.id!==input.taskId || t.owner!==owner || t.contactId!==input.contactId ||
      !t.companyId || !hasWorkContact(t) || !await hasCompanyTransition(t,directory)) return input;
  return {...input,companyId:t.companyId};
}

// A signed external handoff must retain its original contact-only binding.
// Never use this projection for a database write or to skip a channel check.
export async function handoffContact(owner:SdrKey,input:Target,t:WorkspaceTask|null,directory?:string) {
  const refreshed=await currentTarget(owner,input,async()=>t,directory);
  return t && refreshed!==input ? {...t,companyId:"",insights:undefined,contactOnly:true as const} : t;
}
