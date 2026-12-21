import { SDR_OWNERS, type SdrKey } from "./sdr-owners.ts";
import type { QueueRep } from "./ownership-report.ts";
import type { HubSpotRecord } from "./types.ts";

export const queueReps = ["marita","daniel"] as const;
export const queueOwner = (id:string):QueueRep|undefined => queueReps.find(k=>SDR_OWNERS[k].ownerId===id);
export const activeStates = ["NOT_STARTED","IN_PROGRESS","WAITING","DEFERRED"];
export const completeLinks = {complete:true,allowMissingSources:true} as const;
export const property = (r:HubSpotRecord|undefined,k:string) => String(r?.properties[k]??"").trim();
export const uniqueIds = (ids:string[]) => [...new Set(ids.filter(Boolean))];
export const primaryLinks = {...completeLinks,hubspotDefinedTypeId:1};

// With no company to authorize a rep, respect the contact SDR. Only fall
// back to the standard owner if this is actually a rep in this workspace.
export function contactOwnerProblem(rep:SdrKey, person:HubSpotRecord) {
  const sdr = property(person,"sdr_owner");
  const standard = property(person,"hubspot_owner_id");
  const owner = sdr || (Object.values(SDR_OWNERS).some(r => r.ownerId === standard) ? standard : "");
  if (owner && owner !== SDR_OWNERS[rep].ownerId) return "Contact assigned to a different SDR";
}

export function ownershipProblem(rep:SdrKey, contacts:string[], companies:string[], person?:HubSpotRecord, company?:HubSpotRecord, primary?:string[]) {
  if (contacts.length>1) return "Multiple contacts on this task";
  if (!person) return "No verified task contact";
  if (companies.length>1) return "Multiple companies on this task";
  const standard=property(person,"associatedcompanyid");
  if (primary && (primary.length>1 || primary.length===1 && standard && primary[0]!==standard))
    return "Conflicting primary company links";
  const expected=primary?.[0] || standard || property(person,"company_id");
  if (companies[0] && expected && companies[0]!==expected) return "Task and contact point to different companies";
  if (!company || !companies.length && !primary?.length && !standard) return "No verified task company";
  const contactOwner=property(person,"sdr_owner"), companyOwner=property(company,"sdr_owner");
  if (companyOwner && contactOwner && companyOwner!==contactOwner) return "Contact and company SDRs disagree";
  const assigned=companyOwner || contactOwner;
  if(assigned && assigned!==SDR_OWNERS[rep].ownerId)
    return queueOwner(assigned) ? "Task assigned to a different SDR" : "SDR outside these two queues";
}

type Reader=Pick<typeof import("./hubspot.ts"),"readAssociations"|"batchRead">;

// An unlinked person has no company owner who could arbitrate two open
// queues. Verify this exact contact's reverse links before each action.
export async function concurrentContact(crm: Reader, rep: SdrKey, contactId: string, taskId: string) {
  const tasks = (await crm.readAssociations("contacts","tasks",[contactId],completeLinks)).get(contactId) ?? [];
  if (!tasks.includes(taskId)) return "Task links changed. Refresh the queue";
  const others = tasks.filter(id => id !== taskId);
  if (!others.length) return;
  const rows = new Map((await crm.batchRead("tasks",others,["hs_task_status","hubspot_owner_id"])).map(r=>[r.id,r]));
  for (const id of others) {
    const row = rows.get(id);
    if (!row) return "Could not verify related tasks";
    if (row.archived || !activeStates.includes(property(row,"hs_task_status"))) continue;
    const owner = property(row,"hubspot_owner_id");
    if (owner !== SDR_OWNERS[rep].ownerId && Object.values(SDR_OWNERS).some(r=>r.ownerId===owner))
      return "Contact has open tasks with another SDR";
  }
}

// Recheck both reverse edges at the point of use. A recent change must not
// need to wait for the next Team View refresh or HubSpot search indexing.
export async function concurrentQueue(crm:Reader,rep:SdrKey,person:HubSpotRecord,company:HubSpotRecord,taskId:string) {
  if (rep!=="marita" && rep!=="daniel") return;
  // An explicit, matching company owner already excludes the other SDR.
  if (property(company,"sdr_owner")===SDR_OWNERS[rep].ownerId) return;
  const [members,accounts]=await Promise.all([
    crm.readAssociations("companies","contacts",[company.id],completeLinks),
    crm.readAssociations("companies","tasks",[company.id],completeLinks),
  ]);
  const memberIds=uniqueIds([person.id,...(members.get(company.id)??[])]);
  const primary=await crm.readAssociations("contacts","companies",memberIds,primaryLinks);
  const people=await crm.readAssociations("contacts","tasks",
    memberIds.filter(id=>id===person.id || primary.get(id)?.includes(company.id)),completeLinks);
  const linked=uniqueIds([...Array.from(people.values()).flat(),...(accounts.get(company.id)??[])]);
  if (!linked.includes(taskId)) return "Task links changed. Refresh the queue";
  const others=linked.filter(id=>id!==taskId);
  if (!others.length) return;
  const rows=await crm.batchRead("tasks",others,["hs_task_status","hubspot_owner_id"]);
  if (others.some(id=>!rows.some(row=>row.id===id))) return "Could not verify related tasks";
  const split=rows.some(row=>{
    const other=queueOwner(property(row,"hubspot_owner_id"));
    return other && other!==rep && !row.archived && activeStates.includes(property(row,"hs_task_status"));
  });
  if (split) return "Both queues have open tasks without a confirmed company SDR";
}
