import { SDR_OWNERS } from "./sdr-owners.ts";
import type { HubSpotRecord } from "./types.ts";
import { nextObjectId } from "./workspace-task-page.ts";
import { managedNew, SOURCE_FIELDS } from "./workspace-stock.ts";
import { protectedContact, STOCK_CONTACT_FIELDS } from "./workspace-country.ts";
import { restrictedPeople } from "./workspace-contact-stop.ts";
import { getTrials } from "./workspace-trials.ts";
import { hasTouchSignal } from "./workspace-transfer.ts";
import { hasRecentDial } from "./maqsam-dial.ts";
import { maqsamPhone } from "./maqsam-phone.ts";
import { withOwnershipLock, OwnershipBusy } from "./ownership-lock.ts";
import { activeStates, completeLinks, primaryLinks, property as field, queueOwner, queueReps,
  ownershipProblem, uniqueIds as unique } from "./ownership-rules.ts";
import type { OwnershipCounts, OwnershipIssue, OwnershipReport, QueueRep } from "./ownership-report.ts";

type Crm=Pick<typeof import("./hubspot.ts"),"batchRead"|"searchWorkspacePage"|"readAssociations"|
  "listOwners"|"getPropertyDefinitions"|"updatePortfolioOnce"|"confirmEmptyHistory">;
type Entry={
  task:HubSpotRecord; rep:QueueRep; contacts:string[]; accounts:string[]; primary:string[];
  person?:HubSpotRecord; company?:HubSpotRecord; owners:string[]; problem?:string; gap:boolean;
  issue?:OwnershipIssue;
};
const ownerIds=queueReps.map(rep=>SDR_OWNERS[rep].ownerId);
const taskFields=["hubspot_owner_id","hs_task_status","hs_timestamp","hs_lastmodifieddate","hs_task_type",
  "hs_task_subject","hs_task_body",...SOURCE_FIELDS];
const peopleFields=unique([...STOCK_CONTACT_FIELDS,"associatedcompanyid","company_id","sdr_owner","notes_last_contacted","num_contacted_notes",
  "hs_last_logged_call_date","hs_lead_status","hs_last_sales_activity_timestamp","sdr_outreach_outcome",
  "phone_number_status","phone","mobilephone","country","lastmodifieddate"]);
const companyFields=["name","sdr_owner","hs_lastmodifieddate"];
const active=(row:HubSpotRecord)=>!row.archived && activeStates.includes(field(row,"hs_task_status"));
const collect=(items:Map<string,string[]>)=>unique([...items.values()].flat());
const single=(ids:string[])=>ids.length===1 ? ids[0] : "";
const same=(a:string[],b:string[])=>a.length===b.length && a.every(id=>b.includes(id));

async function allTasks(crm:Crm) {
  let after:string|undefined;
  const ids:string[]=[];
  do {
    const page=await crm.searchWorkspacePage("tasks",["hs_object_id"],[
      {propertyName:"hubspot_owner_id",operator:"IN",values:ownerIds},
      {propertyName:"hs_task_status",operator:"IN",values:activeStates},
      ...(after?[{propertyName:"hs_object_id",operator:"GT" as const,value:after}]:[]),
    ],"hs_object_id",200);
    after=nextObjectId(page,after)??undefined;
    ids.push(...page.results.map(r=>r.id));
  } while(after);
  return ids;
}

// A missing object in a successful batch is not evidence of an empty link.
// Abandon that snapshot. The next sweep starts from the latest open task IDs.
async function read(crm:Crm, kind:string, ids:string[], fields:string[]) {
  const rows=await crm.batchRead(kind,ids,fields);
  const map=new Map(rows.map(r=>[r.id,r]));
  if (map.size!==ids.length || ids.some(id=>!map.has(id))) throw Error("Incomplete ownership read");
  return map;
}

async function resolve(crm:Crm, ids:string[]):Promise<Entry[]> {
  const tasks=await read(crm,"tasks",ids,taskFields);
  const open=[...tasks.values()].filter(row=>active(row) && queueOwner(field(row,"hubspot_owner_id")));
  const keys=open.map(r=>r.id);
  const contacts=await crm.readAssociations("tasks","contacts",keys,completeLinks);
  const linked=await crm.readAssociations("tasks","companies",keys,completeLinks);
  const people=await read(crm,"contacts",collect(contacts),peopleFields);
  const primary=await crm.readAssociations("contacts","companies",[...people.keys()],primaryLinks);
  // Custom company_id is a legacy copy. It never overrides a HubSpot primary.
  const accounts=await read(crm,"companies",unique([...collect(linked),...collect(primary),
    ...[...people.values()].map(p=>field(p,"associatedcompanyid"))]),companyFields);
  return open.map(task=>{
    const rep=queueOwner(field(task,"hubspot_owner_id"))!;
    const personIds=contacts.get(task.id)??[], direct=linked.get(task.id)??[];
    const person=people.get(single(personIds));
    const actual=unique(personIds.flatMap(id=>[...(primary.get(id)??[]),field(people.get(id),"associatedcompanyid")]));
    const companies=unique([...direct,...actual]);
    const company=accounts.get(single(actual) || single(direct));
    const owners=unique([...personIds.map(id=>field(people.get(id),"sdr_owner")),
      ...companies.map(id=>field(accounts.get(id),"sdr_owner"))]);
    const problem=ownershipProblem(rep,personIds,direct,person,company,actual);
    const gap=!!problem && /^(No verified|Multiple)/.test(problem) &&
      !owners.some(id=>id!==SDR_OWNERS[rep].ownerId) &&
      !(direct.length && actual.length && !direct.some(id=>actual.includes(id)));
    return {rep,task,contacts:personIds,accounts:direct,person,company,primary:actual,owners,problem,gap};
  });
}

function group(entries:Entry[], select:(r:Entry)=>string[]) {
  const groups=new Map<string,Entry[]>();
  for(const row of entries) for(const key of unique(select(row))) {
    const list=groups.get(key)??[];
    list.push(row);
    groups.set(key,list);
  }
  return groups;
}

function analyze(entries:Entry[]) {
  const companies=group(entries,r=>[...r.accounts,...r.primary]);
  const contacts=group(entries,r=>r.contacts);
  const split=(group:Entry[])=>group.some(row=>row.rep!==group[0].rep);
  const repair=new Map<string,Entry[]>();
  for(const row of entries) {
    const keys=unique([...row.accounts,...row.primary]);
    const id=single(keys);
    const members=companies.get(id)??[row];
    const sharedPerson=row.contacts.some(id=>split(contacts.get(id)!));
    const sharedAccount=keys.some(key=>split(companies.get(key)!));
    if (!row.problem && !sharedPerson && !sharedAccount) continue;
    const owners=unique(members.flatMap(r=>r.owners));
    const target=queueOwner(single(owners));
    const reason=row.problem || (sharedPerson?"Contact in both queues":"Company in both queues");
    row.gap=row.gap && !sharedPerson && !sharedAccount;
    row.issue={id:row.task.id,rep:row.rep,company:field(row.company,"name").slice(0,160) || "Unverified company",
      reason,...(target?{target}:{}),result:"review"};
    if (!id || !target || !row.owners.length || !members.every(r=>r.person && single(r.primary)===id &&
      r.company?.id===id && r.accounts.length<=1 && (!r.accounts.length || r.accounts[0]===id))) continue;
    const moves=members.filter(r=>r.rep!==target);
    if (!moves.length || moves.length>100 || !moves.every(r=>r.owners.length===1 && managedNew(r.task) &&
      !hasTouchSignal(r.person!) && !protectedContact(r.person!) && contacts.get(r.person!.id)?.every(t=>t.rep===r.rep))) continue;
    repair.set(id,members);
  }
  // A protected or ambiguous sibling prevents a partial transfer.
  for(const members of repair.values()) for(const row of members)
    if(row.issue)row.issue.result="pending";
  return repair;
}

async function verifyOwners(crm:Crm) {
  const owners=await crm.listOwners();
  const meta=(await crm.getPropertyDefinitions("tasks",["hubspot_owner_id"])).find(m=>m.name==="hubspot_owner_id");
  if(meta?.type!=="enumeration" || ownerIds.some(id=>!owners.some(o=>o.id===id) ||
    meta.options?.length && !meta.options.some(o=>o.value===id && !o.hidden))) throw Error("Owner unavailable");
}

// Include team members outside the currently displayed queue in the write guard.
// Neither a partial search response nor a task's sales/RM owner can authorize a move.
async function verifyAccount(crm:Crm,id:string,members:Entry[],target:QueueRep) {
  const ownedBy=SDR_OWNERS[target].ownerId;
  const direct=await crm.readAssociations("companies","tasks",[id],completeLinks);
  const links=await crm.readAssociations("companies","contacts",[id],completeLinks);
  const people=links.get(id)??[];
  if (!people.length || !members.every(r=>people.includes(r.person!.id))) return false;
  const contacts=await read(crm,"contacts",people,["sdr_owner"]);
  if([...contacts.values()].some(r=>r.archived || field(r,"sdr_owner") && field(r,"sdr_owner")!==ownedBy)) return false;
  const reverse=await crm.readAssociations("contacts","tasks",people,completeLinks);
  if(!members.every(r=>reverse.get(r.person!.id)?.includes(r.task.id) &&
    (direct.get(id)?.includes(r.task.id)??false)===r.accounts.includes(id))) return false;
  const keys=unique([...collect(direct),...collect(reverse)]);
  const tasks=await read(crm,"tasks",keys,["hs_task_status","hubspot_owner_id"]);
  if (!same([...tasks.values()].filter(active).map(row=>row.id),members.map(r=>r.task.id))) return false;
  const moving=members.filter(row=>row.rep!==target);
  const movingIds=unique(moving.map(row=>row.person!.id));
  if((await restrictedPeople(movingIds)).size) return false;
  for(const row of moving) {
    const person=row.person!;
    const phones=["phone","mobilephone"].map(k=>maqsamPhone(field(person,k),field(person,"country"))).filter(Boolean);
    const trials=await getTrials({id:row.task.id,owner:row.rep,contactId:person.id,companyId:id,phone:phones[0]||""});
    if(hasRecentDial(phones) || trials.attempts || trials.wrong || trials.connected || trials.replied ||
      trials.email || trials.linkedin || trials.whatsapp || trials.evidenceUnavailable) return false;
  }
  for (const channel of ["calls","communications","emails","meetings"] as const) {
    const history=await crm.readAssociations("contacts",channel,movingIds,completeLinks);
    for(const key of movingIds)
      if(history.get(key)?.length || !history.has(key) && !await crm.confirmEmptyHistory("contacts",channel,key)) return false;
  }
  return true;
}

function signature(row:Entry) {
  return JSON.stringify([row.rep,row.person?.id,row.company?.id,row.contacts,row.accounts,row.primary,
    ...taskFields.map(k=>field(row.task,k)),...peopleFields.map(k=>field(row.person,k)),
    ...companyFields.map(k=>field(row.company,k))]);
}

async function repairAccount(crm:Crm,id:string,members:Entry[],checkLease:()=>Promise<void>) {
  const target=queueOwner(single(unique(members.flatMap(r=>r.owners))))!;
  const owner=SDR_OWNERS[target].ownerId;
  const ids=members.map(row=>row.task.id);
  if (!await verifyAccount(crm,id,members,target)) return;
  const current=await resolve(crm,ids);
  if(current.length!==members.length || !members.every(r=>current.some(n=>n.task.id===r.task.id && signature(n)===signature(r)))) return;
  const changes=current.filter(row=>row.rep!==target).map(row=>({id:row.task.id,owner}));
  await checkLease();
  // Never retry a POST on a lost response. Inspect every member even on HTTP failure.
  try { await crm.updatePortfolioOnce("tasks",changes); } catch { /* read back below */ }
  const verified=await resolve(crm,ids);
  for(const row of members) {
    if(!row.issue)continue;
    const matches=(r:Entry)=>verified.some(n=>n.task.id===r.task.id && n.rep===target && !n.problem &&
      n.person?.id===r.person?.id && n.company?.id===id && single(n.primary)===id &&
      field(n.task,"hs_timestamp")===field(r.task,"hs_timestamp") &&
      field(n.task,"hs_task_status")===field(r.task,"hs_task_status") && n.owners.includes(owner));
    const ok=row.rep===target ? members.every(matches) : matches(row);
    row.issue.result=ok?"repaired":"failed";
    if(ok && row.rep===target)row.issue.reason="Other queue returned to this SDR";
  }
}

export async function scanOwnership(crm:Crm, mode:OwnershipReport["mode"], checkLease:()=>Promise<void>,
    directory?:string):Promise<OwnershipReport> {
  const entries:Entry[]=[];
  const ids=await allTasks(crm);
  // Keep memory and concurrent batch requests bounded even during morning imports.
  for(let n=0;n<ids.length;n+=300) {
    await checkLease();
    entries.push(...await resolve(crm,ids.slice(n,n+300)));
  }
  const candidates=analyze(entries);
  if(mode==="automatic" && candidates.size) {
    const valid=await verifyOwners(crm).then(()=>true,()=>false);
    for(const [id,members] of candidates) {
      await checkLease();
      let status:OwnershipIssue["result"]="review";
      try {
        if(valid) await withOwnershipLock(id,()=>repairAccount(crm,id,members,checkLease),directory);
        else status="failed";
      } catch(e) { status=e instanceof OwnershipBusy?"pending":"failed"; }
      for(const row of members)if(row.issue?.result==="pending")row.issue.result=status;
    }
  }
  await checkLease();
  const counts=(rep?:QueueRep):OwnershipCounts=>{
    const queue=rep ? entries.filter(r=>r.rep===rep) : entries;
    const affected=queue.filter(r=>r.issue);
    const repaired=affected.filter(r=>r.issue?.result==="repaired").length;
    return {open:queue.length,affected:affected.length,repaired,outstanding:affected.length-repaired,
      linkGaps:affected.filter(r=>r.gap).length};
  };
  const issues=entries.flatMap(r=>r.issue?[r.issue]:[]);
  const total=counts(), at=new Date().toISOString();
  const changed=issues.filter(i=>i.result==="repaired" && i.target!==i.rep).length;
  return {mode,at,issues,byRep:{marita:counts("marita"),daniel:counts("daniel")},total,
    ...(changed?{lastRepair:{at,count:changed}}:{})};
}
