import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { createJournaledTask, taskIntentExists } from "./rm-task-journal.ts";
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
  if(typeof value!=="string" || /[\r\n]/.test(value))return "";
  const only=/^(?:[^<>]*)<([^<>\s,;]+)>$/.exec(value.trim())?.[1] || value.trim();
  return /^[^<>\s,;@]+@[^<>\s,;@]+$/.test(only)?only.toLowerCase():"";
}

function sameMessage(p: HubSpotProperties, email: SentEmail) {
  const from=address(email.from),to=address(email.to);
  if(!from||!to)return false;
  if((p.hs_email_from_email&&address(p.hs_email_from_email)!==from)||
     (p.hs_email_to_email&&address(p.hs_email_to_email)!==to))return false;
  if(p.hs_email_headers){
    try {
      const h=JSON.parse(p.hs_email_headers);
      if(address(h.from?.email)!==from||!Array.isArray(h.to)||h.to.length!==1||address(h.to[0]?.email)!==to||
         [h.cc,h.bcc].some(list=>list!=null&&(!Array.isArray(list)||list.length!==0)))return false;
    } catch { return false; }
  }else if(!p.hs_email_from_email||!p.hs_email_to_email)return false;
  return p.hubspot_owner_id===SDR_OWNERS[email.owner].ownerId && p.hs_email_direction==="EMAIL" &&
    p.hs_email_status==="SENT" && p.hs_email_subject===email.subject &&
    p.hs_email_text?.replace(/\r\n/g,"\n")===email.body.replace(/\r\n/g,"\n") &&
    stamp(p.hs_timestamp)===stamp(email.sentAt);
}

type Links={results:{id:string}[];paging?:{next?:unknown}};
const singleLink=(links:Links|undefined,id:string)=>!links?.paging?.next&&links?.results.length===1&&links.results[0].id===id;
const journalName=(key:string)=>createHash("sha256").update(key).digest("hex")+".json";

// Calls for this contact are serialized by createJournaledTask. A native CRM
// activity has no Gmail API ID. Before adopting a match, check all prior email
// journals, including those saved before receipt review was available. Only
// reconciliation pays this cost. The usual new-send path never scans files.
async function checkPriorMatches(directory:string,key:string,id:string){
  const own=journalName(key);
  const filenames=(await readdir(/* turbopackIgnore: true */ directory))
    .filter(n=>n!==own&&/^[a-f0-9]{64}\.json$/.test(n));
  for(let i=0;i<filenames.length;i+=24){
    await Promise.all(filenames.slice(i,i+24).map(async filename=>{
      const entry=JSON.parse(await readFile(/* turbopackIgnore: true */ join(directory,filename),"utf8"));
      if(entry.version!==1||(entry.taskId!==undefined&&(!/^[1-9]\d*$/.test(entry.taskId)||typeof entry.taskId!=="string"))||
         entry.taskId===id)throw Error("Check the email activity journal");
    }));
  }
}

type ReadCrm=Pick<Crm,"activityIds"|"readActivity"|"batchRead">;
export type EmailCheck="verified"|"pending"|"missing"|"changed"|"review";
const storage=()=>join(process.env.SDR_WORKSPACE_DIR || "/app/data/workspace","email-logs");

class CheckStopped extends Error{
  readonly result:EmailCheck;
  constructor(result:EmailCheck){super(result);this.result=result;}
}

// The monitor cannot provide a writer. It can only verify a unique existing
// email and repair our local acknowledgement, including after task closure.
export async function inspectSentEmail(email:SentEmail,crm:ReadCrm,directory=storage()){
  return reconcile(email,crm,directory);
}

// The caller has already sent through Gmail. A CRM failure must never trigger
// another send. Gmail's mailbox-specific internal ID is a journal key only.
export async function logSentEmail(email:SentEmail,crm:Crm,directory=storage()){
  return await reconcile(email,crm,directory,crm)==="verified";
}

async function reconcile(email:SentEmail,crm:ReadCrm,directory:string,writer?:Crm):Promise<EmailCheck>{
  try {
    const { owner, taskId, contactId, companyId, messageId, from, to, subject, body, sentAt }=email;
    if(!Object.hasOwn(SDR_OWNERS,owner) || !messageId.trim() || !subject.trim() || !body.trim() ||
       ![taskId,contactId,companyId].every(id=>/^[1-9]\d{0,19}$/.test(id)) ||
       ![from,to].every(value=>/^[^<>\s,;@]+@[^<>\s,;@]+$/.test(value)) ||
       !Number.isFinite(stamp(sentAt)))return "review";
    const values:Record<string,string>={
      hubspot_owner_id:SDR_OWNERS[owner].ownerId, hs_timestamp:new Date(stamp(sentAt)).toISOString(),
      hs_email_direction:"EMAIL", hs_email_status:"SENT", hs_email_subject:subject, hs_email_text:body,
      hs_email_headers:JSON.stringify({from:{email:from},to:[{email:to}],cc:[],bcc:[]}),
    };
    const fields=Object.keys(values);
    const readFields=[...fields,"hs_email_from_email","hs_email_to_email"];
    const key=JSON.stringify(["gmail",address(from),messageId]);
    let createdHere=false;
    let existing:string|undefined;
    let links:{id:string;typeId:number}[]=[];
    let checked=false;
    async function check(){
        checked=true;
        const [contacts,companies,affiliations,tasks,history,people,firms]=await Promise.all([
          crm.activityIds("tasks",taskId,"contacts"),crm.activityIds("tasks",taskId,"companies"),
          crm.activityIds("contacts",contactId,"companies"),crm.batchRead("tasks",[taskId],["hubspot_owner_id"]),
          crm.activityIds("contacts",contactId,"emails"),
          crm.batchRead("contacts",[contactId],["email"]),crm.batchRead("companies",[companyId],["hs_object_id"]),
        ]);
        if(contacts.length!==1 || contacts[0]!==contactId || companies.length>1 ||
           (companies.length===1 && companies[0]!==companyId) || !affiliations.includes(companyId) ||
           (!writer&&(affiliations.length!==1||companies.length!==1)) ||
           people.length!==1 || people[0].id!==contactId || people[0].archived || address(people[0].properties.email)!==address(to) ||
           firms.length!==1 || firms[0].id!==companyId || firms[0].archived ||
           tasks.length!==1 || tasks[0].id!==taskId || tasks[0].archived ||
           tasks[0].properties.hubspot_owner_id!==values.hubspot_owner_id) throw new CheckStopped("changed");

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
        if(existing)return checkPriorMatches(directory,key,existing);
        if(!writer)throw new CheckStopped(await taskIntentExists(directory,key)?"pending":"missing");
        const [defs,contactLink,companyLink]=await Promise.all([
          writer.getPropertyDefinitions("emails",fields),writer.activityLink("emails","contacts"),writer.activityLink("emails","companies"),
        ]);
        for(const name of fields) {
          const def=defs.find(item=>item.name===name);
          if(!def || def.archived || def.modificationMetadata?.readOnlyValue ||
             (def.type==="enumeration" && name!=="hubspot_owner_id" &&
              !def.options?.some(o=>!o.hidden && o.value===values[name])))throw Error("Email field unsupported");
        }
        links=[{id:contactId,typeId:contactLink},{id:companyId,typeId:companyLink}];
    }
    await createJournaledTask<{id:string}>({
      key, lockKey:["email",contactId].join("/"),
      directory,payload:{taskId,contactId,companyId,values},
      check,
      recoverAfterCheck:()=>existing,
      async create(){
        if(existing)return {id:existing};
        if(!writer)throw new CheckStopped("review");
        const activity=await writer.createActivityOnce("emails",values,links);
        createdHere=true;
        return activity;
      },
      async verify(id){
        // A completed local journal normally skips preflight. A manager
        // inspection must still see current links, owner, address and history.
        if(!writer&&!checked)await check();
        if(!writer&&existing!==id)throw new CheckStopped("review");
        const row=await crm.readActivity("emails",id,readFields);
        if(row.id!==id || row.archived || !sameMessage(row.properties,email) ||
           !singleLink(row.associations?.contacts,contactId) || !singleLink(row.associations?.companies,companyId))throw Error("Unverified email activity");
        if(!createdHere&&existing!==id)await checkPriorMatches(directory,key,id);
        return row;
      },
    });
    return "verified";
  } catch(error) { return error instanceof CheckStopped?error.result:"review"; }
}
