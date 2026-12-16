import {stockGuard,type StageSource} from "./inbound-stock.ts";
import {restrictedPeople} from "./workspace-contact-stop.ts";
import type {HubSpotRecord} from "./types.ts";
import {SDR_OWNERS} from "./sdr-owners.ts";
import {ATTEMPT_DISPOSITIONS,CONNECTED_DISPOSITIONS} from "./meeting-creator-queue.ts";
import {maqsamPhone} from "./maqsam-phone.ts";
import {STOCK_CONTACT_FIELDS,protectedContact} from "./workspace-country.ts";
import {hasTouchSignal} from "./workspace-transfer.ts";
import {managedNew,SOURCE_FIELDS} from "./workspace-stock.ts";
import {taskKind} from "./workspace-task-kind.ts";
import {OPEN} from "./workspace-task-store.ts";
import {nextObjectId} from "./workspace-task-page.ts";
import {combine,type DialLookup} from "./workspace-review-dial.ts";
import type {CallEvidence,ReviewOwner,ReviewRow,ReviewSeed,Verdict} from "./workspace-review-types.ts";

export type ReviewCrm=StageSource & Pick<typeof import("./hubspot.ts"),
  "searchWorkspacePage"|"readAssociations"|"batchRead"|"confirmEmptyHistory">;
export type Group={companyId:string;tasks:ReviewSeed[]};
const unique=(ids:string[])=>[...new Set(ids.filter(Boolean))];
const flat=(links:Map<string,string[]>)=>unique([...links.values()].flat());
const val=(r:HubSpotRecord|undefined,k:string)=>String(r?.properties[k]??"").trim();
const index=(rows:HubSpotRecord[])=>new Map(rows.filter(r=>!r.archived).map(r=>[r.id,r]));
const taskFields=["hubspot_owner_id","hs_task_subject","hs_task_body","hs_task_type","hs_task_status",...SOURCE_FIELDS];
const evidenceFields=["country","phone","sdr_owner","hs_lead_status","lifecyclestage","notes_last_contacted",
  "num_contacted_notes","hs_last_logged_call_date","hs_last_sales_activity_timestamp"];
const links={complete:true,allowMissingSources:true} as const;
const valid=(id:string)=>/^[1-9]\d{0,19}$/.test(id);
const single=(ids?:string[])=>ids?.length===1?ids[0]:"";
const companyOf=(row?:HubSpotRecord)=>val(row,"associatedcompanyid")||val(row,"company_id");
const currentKind=(row:HubSpotRecord)=>managedNew(row)?"new":taskKind(val(row,"hs_task_subject"),val(row,"hs_task_body"));
// Match the worklist's single-contact choice and primary company precedence.
// The stricter whole-account checks below are independent of card labels.
function card(row:HubSpotRecord,owner:ReviewOwner,contact?:HubSpotRecord,company?:HubSpotRecord):ReviewSeed{
  const conflict=[contact,company].some(r=>val(r,"sdr_owner")&&val(r,"sdr_owner")!==SDR_OWNERS[owner].ownerId);
  const managed=managedNew(row)&&!conflict;
  return {id:row.id,owner,managed,kind:managed?"new":taskKind(val(row,"hs_task_subject"),val(row,"hs_task_body"))};
}

export async function reviewSeeds(crm:ReviewCrm,owner:ReviewOwner,after?:string){
  const ownerId=SDR_OWNERS[owner].ownerId;
  const page=await crm.searchWorkspacePage("tasks",["hs_object_id"],[
    {propertyName:"hubspot_owner_id",operator:"EQ",value:ownerId},
    {propertyName:"hs_task_status",operator:"IN",values:OPEN},
    ...(after?[{propertyName:"hs_object_id",operator:"GT",value:after}]:[]),
  ],"hs_object_id",200);
  const next=nextObjectId(page,after);
  const fresh=index(await crm.batchRead("tasks",page.results.map(t=>t.id),taskFields));
  const ids=page.results.map(t=>t.id).filter(id=>val(fresh.get(id),"hubspot_owner_id")===ownerId&&
    OPEN.includes(val(fresh.get(id),"hs_task_status")));
  const [direct,linked]=await Promise.all([
    crm.readAssociations("tasks","companies",ids,links),crm.readAssociations("tasks","contacts",ids,links),
  ]);
  const people=flat(linked);
  const [parents,contactsById]=await Promise.all([
    crm.readAssociations("contacts","companies",people.slice(0,600),links),
    crm.batchRead("contacts",unique(ids.map(id=>single(linked.get(id)))),["associatedcompanyid","company_id","sdr_owner"]).then(index),
  ]);
  const companyIds=unique([...ids.map(id=>single(direct.get(id))),...[...contactsById.values()].map(companyOf)]);
  const companiesById=index(await crm.batchRead("companies",companyIds,["sdr_owner"]));
  const items=ids.map(id=>{
    const row=fresh.get(id)!;
    const contacts=linked.get(id)||[];
    const accounts=unique([...(direct.get(id)||[]),...contacts.flatMap(c=>parents.get(c)||[])]);
    const companyId=accounts.length===1&&valid(accounts[0])&&contacts.every(c=>parents.get(c)?.length===1)?accounts[0]:"";
    const contact=contactsById.get(single(contacts));
    const task=card(row,owner,contact,companiesById.get(companyOf(contact)||single(direct.get(id))));
    return {companyId,task};
  });
  return {items,next,total:page.total,changed:page.results.length-ids.length};
}

export function missingRow(group:Group,reason:string):ReviewRow{
  return {...group,name:group.companyId?"Company #"+group.companyId:"Task #"+group.tasks[0].id,
    companyCalls:"unknown",contactCalls:"unknown",maqsam:"unknown",verdict:"unknown",noConnected:false,
    eligible:false,strict:false,protected:true,notes:false,activity:false,followup:group.tasks.some(t=>t.kind==="followup"),
    conflict:new Set(group.tasks.map(t=>t.owner)).size>1,reasons:[reason]};
}

function callEvidence(links:string[]|undefined,records:Map<string,HubSpotRecord>):CallEvidence{
  if(!links)return "unknown";
  return combine(links.map(id=>{
    const call=records.get(id);
    const code=val(call,"hs_call_disposition").toLowerCase();
    if(CONNECTED_DISPOSITIONS.has(code))return "connected";
    if(ATTEMPT_DISPOSITIONS.has(code)||(!code&&/^(BUSY|NO_ANSWER)$/i.test(val(call,"hs_call_status"))))return "attempt";
    return "unknown";
  }));
}
const client=(r:HubSpotRecord)=>/^(?:unqualified|existing[ _-]?client|customer)$/i.test(val(r,"hs_lead_status"))||
  /^customer$/i.test(val(r,"lifecyclestage"))||/^(retention|customer|existing[ _-]?client)$/i.test(val(r,"account_type"))||
  /^(active|churned|active[ _-]?customer)$/i.test(val(r,"account_status"));
const priorTask=(t:HubSpotRecord)=>val(t,"hs_task_status")==="COMPLETED"&&
  (/CALL|EMAIL|LINKED_IN|WHATSAPP/i.test(val(t,"hs_task_type"))||
    /\b(?:called|call|whatsapp|email|linked[ -]?in|no answer|follow[ -]?up)\b/i.test(val(t,"hs_task_subject")));

type Edge=Parameters<ReviewCrm["confirmEmptyHistory"]>;
export type ReviewCheck={edge:Edge;rows:number[]};
type Lookup=(from:Edge[0],to:Edge[1],ids:string[])=>Promise<Map<string,string[]>>;
const channels=["notes","emails","meetings","communications"] as const;
type Activity={notes:boolean;touch:boolean;unknown:boolean};
async function otherActivity(lookup:Lookup,from:"companies"|"contacts",ids:string[]){
  const data=new Map<string,Activity>(ids.map(id=>[id,{notes:false,touch:false,unknown:false}]));
  for(const channel of channels){
    const map=await lookup(from,channel,ids).catch((error:unknown)=>{
      // Missing optional scopes prevent a clean verdict but need not erase
      // the independently verified company and contact call counts.
      if((error as {status?:number})?.status===403)return new Map<string,string[]>();
      throw error;
    });
    for(const [id,flags] of data){
      if(!map.has(id))flags.unknown=true;
      else if(map.get(id)?.length){
        if(channel==="notes")flags.notes=true;
        else flags.touch=true;
      }
    }
  }
  return data;
}

export async function reviewCompanies(crm:ReviewCrm,groups:Group[],dial:DialLookup){
  // A 207 identifies missing source edges, not a verified negative. Stage
  // provisional rows and their exact validation obligations together. They
  // remain private to the scan until every relevant edge has been resolved.
  const missing:ReviewCheck[]=[];
  const lookup:Lookup=async(from,to,ids)=>{
    const map=await crm.readAssociations(from,to,ids,links);
    for(const id of ids)if(!map.has(id)){
      missing.push({edge:[from,to,id],rows:[]});
      map.set(id,[]);
    }
    return map;
  };
  // Read distinct companies once across both portfolios. Limit fan-out for
  // pathological associations rather than silently certifying partial reads.
  const ids=groups.map(g=>g.companyId);
  const [companies,members,companyTasks]=await Promise.all([
    crm.batchRead("companies",ids,[...evidenceFields,"name","gtm_country","account_type","account_status"]).then(index),
    crm.readAssociations("companies","contacts",ids,links),lookup("companies","tasks",ids),
  ]);
  // A single exceptional portfolio must not consume all history slots and
  // make unrelated, smaller companies on the same page look incomplete.
  const contacts=unique(ids.slice().sort((a,b)=>(members.get(a)?.length||0)-(members.get(b)?.length||0))
    .flatMap(id=>members.get(id)||[])).slice(0,300);
  const [people,reverse,personTasks]=await Promise.all([
    crm.batchRead("contacts",contacts,unique([...evidenceFields,"mobilephone","associatedcompanyid","company_id",
      "phone_number_status",...STOCK_CONTACT_FIELDS])).then(index),
    crm.readAssociations("contacts","companies",contacts,links),lookup("contacts","tasks",contacts),
  ]);
  const [accountLinks,personLinks]=await Promise.all([lookup("companies","calls",ids),lookup("contacts","calls",contacts)]);
  const callIds=unique([...accountLinks.values(),...personLinks.values()].sort((a,b)=>a.length-b.length).flat()).slice(0,900);
  const taskIds=unique([...groups.flatMap(g=>g.tasks.map(t=>t.id)),...flat(companyTasks),...flat(personTasks)]).slice(0,600);
  const calls=index(await crm.batchRead("calls",callIds,["hs_call_disposition","hs_call_status"]));
  const history=index(await crm.batchRead("tasks",taskIds,taskFields));
  const openIds=[...history.values()].filter(t=>OPEN.includes(val(t,"hs_task_status"))).map(t=>t.id);
  const [taskPeople,taskCompanies]=await Promise.all([
    lookup("tasks","contacts",openIds),lookup("tasks","companies",openIds),
  ]);
  const [accountActivity,personActivity]=await Promise.all([otherActivity(lookup,"companies",ids),otherActivity(lookup,"contacts",contacts)]);
  const [stops,protectCompany,protectPerson]=await Promise.all([
    restrictedPeople(contacts),stockGuard(crm,"companies",companies.values()),stockGuard(crm,"contacts",people.values())]);
  const provisional=groups.map((group,position):ReviewRow=>{
    const id=group.companyId,account=companies.get(id),siblings=members.get(id);
    if(!account||!siblings?.length)return missingRow(group,"Company or contact membership unverified");
    const rows=siblings.flatMap(key=>people.has(key)?[people.get(key)!]:[]);
    const owner=SDR_OWNERS[group.tasks[0].owner].ownerId;
    const associated=unique([...(companyTasks.get(id)||[]),...siblings.flatMap(c=>personTasks.get(c)||[])]);
    const all=associated.flatMap(task=>history.has(task)?[history.get(task)!]:[]);
    const open=all.filter(t=>OPEN.includes(val(t,"hs_task_status")));
    const stale=group.tasks.some(t=>{
      const task=open.find(r=>r.id===t.id);
      if(!task||val(task,"hubspot_owner_id")!==SDR_OWNERS[t.owner].ownerId)return true;
      const contact=people.get(single(taskPeople.get(t.id)));
      const current=card(task,t.owner,contact,companies.get(companyOf(contact)||single(taskCompanies.get(t.id))));
      return t.kind!==current.kind||t.managed!==current.managed;
    });
    const changedLinks=open.some(t=>{
      const direct=taskCompanies.get(t.id),linked=taskPeople.get(t.id);
      return !direct||!linked||direct.some(key=>key!==id)||linked.some(key=>!siblings.includes(key))||
        direct.includes(id)!==companyTasks.get(id)?.includes(t.id)||
        siblings.some(key=>linked.includes(key)!==personTasks.get(key)?.includes(t.id));
    });
    const ambiguous=changedLinks||stale||rows.length!==siblings.length||rows.some(row=>reverse.get(row.id)?.length!==1||
      reverse.get(row.id)?.[0]!==id||["associatedcompanyid","company_id"].some(k=>val(row,k)&&val(row,k)!==id));
    const companyCalls=callEvidence(accountLinks.get(id),calls);
    const contactCalls=combine([...siblings.map(key=>callEvidence(personLinks.get(key),calls)),
      ...(ambiguous?["unknown" as const]:[])]);
    const records=[account,...rows];
    const phones=unique(records.flatMap(row=>["phone","mobilephone"].map(k=>
      maqsamPhone(val(row,k),val(row,"country")||val(account,"country")||val(account,"gtm_country")))));
    const maqsam=dial(siblings,phones);
    const outcome=combine([companyCalls,contactCalls,maqsam]);
    const noConnected=outcome==="clear"||outcome==="attempt";
    const activities=[accountActivity.get(id),...siblings.map(c=>personActivity.get(c))];
    const notes=activities.some(a=>a?.notes);
    const taskUnknown=!companyTasks.has(id)||siblings.some(c=>!personTasks.has(c))||all.length!==associated.length||
      all.some(t=>![...OPEN,"COMPLETED"].includes(val(t,"hs_task_status")))||stale||
      open.some(t=>!group.tasks.some(seed=>seed.id===t.id));
    const activity=activities.some(a=>a?.touch)||records.some(hasTouchSignal)||all.some(priorTask);
    const followup=group.tasks.some(t=>t.kind==="followup")||open.some(t=>currentKind(t)==="followup");
    const conflict=group.tasks.some(t=>SDR_OWNERS[t.owner].ownerId!==owner)||
      records.some(r=>!!val(r,"sdr_owner")&&val(r,"sdr_owner")!==owner)||open.some(t=>val(t,"hubspot_owner_id")!==owner);
    const protection=protectCompany(account)||rows.map(protectPerson).find(Boolean);
    const blocked=!!protection||records.some(client)||rows.some(protectedContact)||siblings.some(k=>stops.has(k));
    const incomplete=ambiguous||taskUnknown||activities.some(a=>!a||a.unknown);
    const verdict:Verdict=outcome==="connected"?"connected":outcome==="unknown"?"unknown":
      outcome==="attempt"?"attempted":activity?"activity":incomplete?"unknown":notes?"notes":followup?"followup":
      conflict?"conflict":blocked?"protected":"untouched";
    const strict=outcome==="clear"&&!activity&&!incomplete&&!notes&&!followup&&!blocked;
    const managed=open.length>0&&open.every(managedNew);
    const eligible=strict&&!conflict&&managed;
    // A confirmed connection is already definitive. For other dispositions
    // check missing calls; verify further channel gaps only where an empty
    // result could establish no previous outreach or a notes-only verdict.
    for(const check of missing){
      const [from,to,key]=check.edge;
      if(from==="companies"?key!==id:from==="contacts"?!siblings.includes(key):!open.some(t=>t.id===key))continue;
      if(to==="calls"||from==="tasks"||to==="tasks"||outcome==="clear"&&!activity&&!incomplete){
        check.rows.push(position);
      }
    }
    const reasons=[
      followup&&"Follow-up protected",conflict&&"Other SDR or split ownership",protection||blocked&&"Suppression, client or active sequence",
      notes&&"Notes on file",activity&&"Sales activity or contact signal",!managed&&"Unverified task source",
      ambiguous&&"Unclear contact links",taskUnknown&&"Open task history incomplete or changed",
      activities.some(a=>!a||a.unknown)&&"Channel history incomplete",maqsam==="unknown"&&"Maqsam unverified",
      (companyCalls==="unknown"||contactCalls==="unknown")&&"Call history incomplete",
      eligible&&"Managed stock",
    ].filter((reason):reason is string=>!!reason);
    return {...group,name:val(account,"name").slice(0,160)||"Company #"+id,
      companyCalls,contactCalls,maqsam,noConnected,strict,eligible,verdict,conflict,followup,notes,activity,
      protected:!eligible,reasons};
  });
  return {provisional,checks:missing.filter(check=>check.rows.length).sort((a,b)=>
    Number(b.edge[1]==="calls")-Number(a.edge[1]==="calls"))};
}

// Limit concurrency and time per request. The caller persists remaining
// checks, including after process restarts. Never discard a tail of 207s.
export async function confirmReviewBatch(crm:ReviewCrm,batch:Awaited<ReturnType<typeof reviewCompanies>>){
  const deadline=Date.now()+26_000;
  let budget=32;
  while(budget>0&&batch.checks.length&&Date.now()<deadline){
    const checks=batch.checks.slice(0,Math.min(3,budget));
    await Promise.all(checks.map(async({edge,rows})=>{
      const [from,to]=edge;
      const affected=rows.map(i=>batch.provisional[i]).filter(row=>
        to==="calls"||to==="tasks"||from==="tasks"||row.strict||row.verdict==="notes");
      if(!affected.length||await crm.confirmEmptyHistory(...edge).catch((error:unknown)=>{
        if((error as {status?:number})?.status===429)throw error;
        return false;
      }))return;
      for(const row of affected){
        const calls=to==="calls"||from==="tasks"||to==="tasks";
        if(calls){
          const key=from==="companies"?"companyCalls":"contactCalls";
          if(row[key]!=="connected")row[key]="unknown";
          row.noConnected=false;
        }
        row.protected=true;row.strict=false;row.eligible=false;
        if(row.verdict!=="connected"&&(calls||row.verdict!=="attempted"))row.verdict="unknown";
        const reason=calls?"Unverified call or task association":"Channel history incomplete";
        row.reasons=row.reasons.filter(label=>label!=="Managed stock");
        if(!row.reasons.includes(reason))row.reasons.push(reason);
      }
    }));
    batch.checks.splice(0,checks.length);
    budget-=checks.length;
  }
}
