import {SDR_OWNERS} from "./sdr-owners.ts";
import type {WorkspaceTask} from "./workspace-task-types.ts";
import type {verifyMailbox} from "./workspace-verification.ts";

type Crm=Pick<typeof import("./hubspot.ts"),"getPropertyDefinitions"|"readMailboxContact"|"setMailboxStatusOnce">;
type Task=Pick<WorkspaceTask,"owner"|"contactId"|"email">;
type Verdict=Awaited<ReturnType<typeof verifyMailbox>>;
export type MailboxSync="saved"|"current"|"skipped"|"unconfirmed";
const values={ok:"valid",invalid:"invalid",disposable:"invalid",catch_all:"catch_all",unknown:"unknown",error:""} as const;

// A verification result belongs to the exact address checked. The CRM field
// is informational only. No CRM value can unlock an unverified send.
export async function syncMailboxStatus(task:Task,v:Verdict,crm:Crm):Promise<MailboxSync>{
  const status=values[v.result], id=task.contactId;
  if(!status || !task.email || v.expiresAt<=Date.now())return "skipped";
  try {
    const matches=(row:Awaited<ReturnType<Crm["readMailboxContact"]>>)=>row.id===id&&!row.archived&&
      row.properties.email?.trim().toLowerCase()===task.email.trim().toLowerCase()&&
      (!row.properties.sdr_owner||row.properties.sdr_owner===SDR_OWNERS[task.owner].ownerId);
    const [def]=await crm.getPropertyDefinitions("contacts",["gtm_email_status"]);
    if(def?.name!=="gtm_email_status"||def.archived||def.modificationMetadata?.readOnlyValue||
      def.type!=="enumeration"||!def.options?.some(o=>o.value===status&&!o.hidden))return "unconfirmed";
    const row=await crm.readMailboxContact(id);
    if(!matches(row))return "skipped";
    const prior=row.properties.gtm_email_status;
    if(prior===status)return "current";
    // A cached response must not undo a later update by another verifier or rep.
    if(v.expiresAt<=Date.now() || (prior&&(status==="unknown"||!Object.values<string>(values).includes(prior))) ||
       row.propertiesWithHistory?.gtm_email_status?.some(item=>Date.parse(item.timestamp)>v.checkedAt))return "skipped";
    await crm.setMailboxStatusOnce(id,status).catch(()=>undefined);
    const saved=await crm.readMailboxContact(id);
    return matches(saved)&&saved.properties.gtm_email_status===status?"saved":"unconfirmed";
  }catch{return "unconfirmed";}
}
