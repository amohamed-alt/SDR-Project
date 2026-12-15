import { join } from "node:path";
import { createJournaledTask } from "./rm-task-journal.ts";
import { SDR_OWNERS, type SdrKey } from "./sdr-owners.ts";
import type { HubSpotProperties } from "./types.ts";

type SentEmail = {
  owner: SdrKey; taskId: string; companyId: string; contactId: string;
  from: string; to: string; subject: string; body: string; sentAt: string; messageId: string;
};
type Crm = Pick<typeof import("./hubspot.ts"),
  "activityIds" | "activityLink" | "batchRead" | "createActivityOnce" | "getPropertyDefinitions" | "readActivity">;

function stamp(value: string | null | undefined) {
  return value && /^\d{13}$/.test(value) ? Number(value) : Date.parse(value || "");
}
function address(value: unknown) {
  return typeof value==="string" ? (value.match(/<([^<>]+)>$/)?.[1] || value).trim().toLowerCase() : "";
}
function sameMessage(p: HubSpotProperties, email: SentEmail) {
  let from=address(p.hs_email_from_email), to=address(p.hs_email_to_email);
  if(!from || !to) {
    try {
      const headers=JSON.parse(p.hs_email_headers || "");
      from ||= address(headers.from?.email);
      if(headers.to?.length===1)to ||= address(headers.to[0].email);
    } catch { return false; }
  }
  return from===address(email.from) && to===address(email.to) &&
    p.hubspot_owner_id===SDR_OWNERS[email.owner].ownerId && p.hs_email_direction==="EMAIL" &&
    p.hs_email_status==="SENT" && p.hs_email_subject===email.subject &&
    p.hs_email_text?.replace(/\r\n/g,"\n")===email.body.replace(/\r\n/g,"\n") &&
    Math.abs(stamp(p.hs_timestamp)-stamp(email.sentAt))<=120_000;
}

// The caller has already sent through Gmail. A CRM failure must never trigger
// another send. Gmail's mailbox-specific internal ID is a journal key only.
export async function logSentEmail(email: SentEmail, crm: Crm,
  directory=join(process.env.SDR_WORKSPACE_DIR || "/app/data/workspace","email-logs")): Promise<boolean> {
  try {
    const { owner, taskId, contactId, companyId, messageId, from, to, subject, body, sentAt }=email;
    if(!Object.hasOwn(SDR_OWNERS,owner) || !messageId.trim() || !subject.trim() || !body.trim() ||
       ![taskId,contactId,companyId].every(id=>/^[1-9]\d{0,19}$/.test(id)) ||
       ![from,to].every(value=>/^[^<>\s,;@]+@[^<>\s,;@]+$/.test(value)) ||
       !Number.isFinite(stamp(sentAt)))return false;
    const values:Record<string,string>={
      hubspot_owner_id:SDR_OWNERS[owner].ownerId, hs_timestamp:new Date(stamp(sentAt)).toISOString(),
      hs_email_direction:"EMAIL", hs_email_status:"SENT", hs_email_subject:subject, hs_email_text:body,
      hs_email_headers:JSON.stringify({from:{email:from},to:[{email:to}],cc:[],bcc:[]}),
    };
    const fields=Object.keys(values);
    const readFields=[...fields,"hs_email_from_email","hs_email_to_email"];
    let existing:string|undefined;
    let links:{id:string;typeId:number}[]=[];
    await createJournaledTask<{id:string}>({
      key:JSON.stringify(["gmail",address(from),messageId]), lockKey:["email",contactId].join("/"),
      directory,payload:{taskId,contactId,companyId,values},
      async check(){
        const [contacts,companies,affiliations,tasks,history]=await Promise.all([
          crm.activityIds("tasks",taskId,"contacts"),crm.activityIds("tasks",taskId,"companies"),
          crm.activityIds("contacts",contactId,"companies"),crm.batchRead("tasks",[taskId],["hubspot_owner_id"]),
          crm.activityIds("contacts",contactId,"emails"),
        ]);
        if(contacts.length!==1 || contacts[0]!==contactId || companies.length>1 ||
           (companies.length===1 && companies[0]!==companyId) || !affiliations.includes(companyId) ||
           tasks.length!==1 || tasks[0].id!==taskId || tasks[0].archived ||
           tasks[0].properties.hubspot_owner_id!==values.hubspot_owner_id) throw Error("Task associations changed");

        // A connected inbox may have logged the same message already. Incomplete
        // history or an ambiguous recent match needs review, never a second POST.
        const rows=await crm.batchRead("emails",history,readFields);
        const ids=new Set(rows.filter(row=>!row.archived).map(row=>row.id));
        if(!history.every(id=>ids.has(id)))throw Error("Incomplete email history");
        for(const {id,properties:p} of rows){
          if(!history.includes(id) || p.hs_email_direction==="INCOMING_EMAIL" || p.hs_email_subject!==subject)continue;
          if(Math.abs(stamp(p.hs_timestamp)-stamp(sentAt))>15*60_000)continue;
          if(existing || !sameMessage(p,email))throw Error("Check the existing email");
          existing=id;
        }
        if(existing)return;
        const [defs,contactLink,companyLink]=await Promise.all([
          crm.getPropertyDefinitions("emails",fields),crm.activityLink("emails","contacts"),crm.activityLink("emails","companies"),
        ]);
        for(const name of fields) {
          const def=defs.find(item=>item.name===name);
          if(!def || def.archived || def.modificationMetadata?.readOnlyValue ||
             (def.type==="enumeration" && name!=="hubspot_owner_id" &&
              !def.options?.some(o=>!o.hidden && o.value===values[name])))throw Error("Email field unsupported");
        }
        links=[{id:contactId,typeId:contactLink},{id:companyId,typeId:companyLink}];
      },
      recoverAfterCheck:()=>existing,
      async create(){
        return existing ? {id:existing} : crm.createActivityOnce("emails",values,links);
      },
      async verify(id){
        const row=await crm.readActivity("emails",id,readFields);
        if(row.id!==id || row.archived || !sameMessage(row.properties,email) ||
           !row.associations?.contacts?.results.some(r=>r.id===contactId) ||
           !row.associations?.companies?.results.some(r=>r.id===companyId))throw Error("Unverified email activity");
        return row;
      },
    });
    return true;
  } catch { return false; }
}
