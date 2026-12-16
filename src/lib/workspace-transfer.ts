import {accountFields,stockGuard} from "./inbound-stock.ts";
import {restrictedPeople} from "./workspace-contact-stop.ts";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, rmdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { SDR_OWNERS, type SdrKey } from "./sdr-owners.ts";
import { FollowupTaskError } from "./rm-task-journal.ts";
import { managedNew, SOURCE_FIELDS } from "./workspace-stock.ts";
import { canonicalCountry, protectedContact, STOCK_CONTACT_FIELDS } from "./workspace-country.ts";
import { maqsamPhone } from "./maqsam-phone.ts";
import { hasRecentDial } from "./maqsam-dial.ts";
import { hasMaqsamHistory } from "./maqsam-calls.ts";
import type { HubSpotRecord } from "./types.ts";
import type { AccountReview, AccountResult } from "./workspace-plan-types.ts";

type Crm=Pick<typeof import("./hubspot.ts"),"batchRead"|"readAssociations"|"confirmEmptyHistory"|"updatePortfolioOnce"|"listOwners"|"getPropertyDefinitions">;
type Kind="contacts"|"companies"|"tasks";
type Target={id:string;owner:string};
type State=Record<Kind,Target[]>;
type Ticket={from:SdrKey;to:SdrKey;id:string;signature:string;expires:number};
const field=(kind:Kind)=>kind==="tasks"?"hubspot_owner_id":"sdr_owner";
const val=(r:HubSpotRecord,name:string)=>String(r.properties[name]??"").trim();
const fail=(message:string):never=>{throw new FollowupTaskError(message)};
const reason=(e:unknown)=>e instanceof FollowupTaskError?e.message:"Could not verify the entire company in HubSpot.";
const unique=(ids:string[])=>[...new Set(ids)].sort();
const flatten=(links:Map<string,string[]>)=>unique([...links.values()].flat());
const digest=(raw:string)=>createHash("sha256").update(raw).digest("hex");
const details=["hs_task_subject","hs_task_body","hs_timestamp","hs_task_status","hs_task_type","hs_lastmodifieddate",...SOURCE_FIELDS];
const kinds:Kind[]=["contacts","companies","tasks"];
const historyFields=["notes_last_contacted","hs_last_logged_call_date","num_contacted_notes","hs_lead_status","phone"];
const activityTypes=["calls","communications","emails","meetings"] as const;
export function hasTouchSignal(row:HubSpotRecord) {
  return !!(val(row,"notes_last_contacted") || val(row,"hs_last_logged_call_date") || val(row,"hs_last_sales_activity_timestamp") ||
    val(row,"rm_meeting_outcome") || !/^(?:0+)?$/.test(val(row,"num_contacted_notes")) ||
    !/^(?:new|none|not[ _-]?contacted|untouched|0)?$/i.test(val(row,"sdr_outreach_outcome")) ||
    /attempt|^contacted$|^connected$|^called$|no[ _-]?answer|in[ _-]?progress|open[ _-]?deal|unqualified|bad[ _-]?timing/i.test(val(row,"hs_lead_status")) ||
    /wrong|exhausted|invalid/i.test(val(row,"phone_number_status")));
}
async function dialHistory(ids:string[],phones:string[]) {
  return await hasMaqsamHistory(ids,phones)||hasRecentDial(phones);
}

export function createAccountTransfer(crm:Crm,secret:string,clock:()=>number=Date.now,directory="/app/data/workspace-tasks",
  attempted:typeof dialHistory=dialHistory) {
  function mac(data:string,session:string) {
    if(!secret||!session)fail("Sign in again.");
    return createHmac("sha256",secret).update("sdr-account-v1\0").update(session).update("\0").update(data).digest("base64url");
  }
  async function checkOwners(from:SdrKey,to:SdrKey) {
    if(!["marita","daniel"].includes(from)||!["marita","daniel"].includes(to)||from===to)fail("Choose a different SDR.");
    const owners=await crm.listOwners();
    const ids=[from,to].map(key=>SDR_OWNERS[key].ownerId);
    if(ids.some(id=>!owners.some(o=>o.id===id)))fail("Both owners must be active.");
    await Promise.all(kinds.map(async kind=>{
      const meta=(await crm.getPropertyDefinitions(kind,[field(kind)])).find(m=>m.name===field(kind));
      if(!meta||meta.type!=="enumeration"||meta.options?.length&&ids.some(id=>!meta.options!.some(o=>o.value===id&&!o.hidden))) {
        fail("Could not verify an SDR ownership field.");
      }
    }));
  }
  async function links(from:Kind,to:Kind|typeof activityTypes[number],ids:string[]) {
    const map=await crm.readAssociations(from,to,ids,{complete:true,allowMissingSources:true});
    for(const id of ids)if(!map.has(id)) {
      if(!await crm.confirmEmptyHistory(from,to,id))fail("Missing association history.");
      map.set(id,[]);
    }
    return map;
  }
  async function read(kind:Kind,ids:string[],props:string[]=[]) {
    const rows=await crm.batchRead(kind,ids,[field(kind),...props]);
    const lookup=new Map(rows.filter(r=>!r.archived).map(r=>[r.id,r]));
    return unique(ids).map(id=>lookup.get(id)??fail("A linked record is missing."));
  }

  // Follow company and contact edges in BOTH directions. The visible page of
  // tasks is only a set of seeds, never an exhaustive list of an account's work.
  async function inspect(id:string,from:SdrKey,staged?:{before:State;target:string}) {
    const owner=SDR_OWNERS[from].ownerId;
    const [[company],people,companyTasks]=await Promise.all([
      read("companies",[id],unique(["name","country","gtm_country",...historyFields,...accountFields])),
      links("companies","contacts",[id]), links("companies","tasks",[id]),
    ]);
    const peopleIds=flatten(people);
    if(!peopleIds.length||peopleIds.length>100)fail("Expected 1–100 linked contacts.");
    const [members,reverse,personTasks]=await Promise.all([
      read("contacts",peopleIds,unique(["associatedcompanyid","company_id","country","mobilephone","phone_number_status",
        "hs_last_sales_activity_timestamp",...historyFields,...STOCK_CONTACT_FIELDS])),
      links("contacts","companies",peopleIds),links("contacts","tasks",peopleIds)
    ]);
    const [protectCompany,protectPerson]=await Promise.all([
      stockGuard(crm,"companies",[company]),stockGuard(crm,"contacts",members)]);
    const protection=protectCompany(company)||members.map(protectPerson).find(Boolean);
    if(protection)fail(protection);
    for(const row of [company,...members]) {
      if(staged?val(row,"sdr_owner")!==staged.target:(val(row,"sdr_owner")&&val(row,"sdr_owner")!==owner))
        fail("Account already has another SDR.");
      if(hasTouchSignal(row))fail("A contact or company already has an outreach or sales signal.");
    }
    if((await restrictedPeople(peopleIds)).size)fail("A team contact preference needs review.");
    for(const p of members) {
      const bound=reverse.get(p.id)!;
      if(bound.length!==1||bound[0]!==id||["associatedcompanyid","company_id"].some(key=>val(p,key)&&val(p,key)!==id)) {
        fail("A contact belongs to multiple or conflicting accounts.");
      }
      if(protectedContact(p))fail("Active follow-up, suppression or sequence.");
    }
    const all=unique([...flatten(companyTasks),...flatten(personTasks)]);
    if(all.length>1000)fail("Account history needs manual review.");
    const taskHistory=await read("tasks",all,details);
    if(taskHistory.some(r=>val(r,"hs_task_status")==="COMPLETED" &&
      (/CALL|EMAIL|LINKED_IN|WHATSAPP/i.test(val(r,"hs_task_type")) ||
        /\b(?:called|call|whatsapp|email|linked[ -]?in|no answer|follow[ -]?up)\b/i.test(val(r,"hs_task_subject")))))
      fail("Completed outreach found on the account.");
    const open=taskHistory.filter(r=>val(r,"hs_task_status")!=="COMPLETED");
    if(!open.length||open.length>100)fail("Expected 1–100 open tasks.");
    if(open.some(row=>val(row,"hubspot_owner_id")!==owner||!managedNew(row)))fail("Follow-up, another owner or protected task on this account.");
    const taskIds=open.map(r=>r.id);
    const [taskCompanies,taskPeople]=await Promise.all([links("tasks","companies",taskIds),links("tasks","contacts",taskIds)]);
    const edges=taskIds.map(task=>{
      const direct=taskCompanies.get(task)!,contacts=taskPeople.get(task)!;
      if(direct.some(link=>link!==id)||contacts.some(c=>!peopleIds.includes(c))||
        direct.includes(id)!==companyTasks.get(id)!.includes(task)||
        peopleIds.some(c=>personTasks.get(c)!.includes(task)!==contacts.includes(c)))fail("An open task has ambiguous account links.");
      return [task,direct,unique(contacts)];
    });
    // A call is an attempt whatever its disposition, duration or direction.
    // Include activities logged solely to another contact at the same company.
    for(const channel of activityTypes) {
      const [accountHistory,personHistory]=await Promise.all([
        links("companies",channel,[id]),links("contacts",channel,peopleIds)
      ]);
      if(flatten(accountHistory).length||flatten(personHistory).length)
        fail(channel==="calls"?"Prior call found, including unanswered attempts.":"Activity already exists · "+channel+".");
    }
    const phones=unique([company,...members].flatMap(row=>["phone","mobilephone"].map(k=>
      maqsamPhone(val(row,k),val(row,"country")||val(company,"country")||val(company,"gtm_country")))).filter(Boolean));
    const attemptedCall=await attempted(peopleIds,phones).catch(()=>fail("Maqsam history is unavailable or behind. Try again later."));
    if(attemptedCall)fail("A recent dial or Maqsam call already exists.");
    const rows={companies:[company],contacts:members,tasks:open};
    const state:State={companies:[],contacts:[],tasks:[]};
    for(const kind of kinds)state[kind]=rows[kind].map(row=>({id:row.id,owner:val(row,field(kind))}));
    const name=val(company,"name")||"Company #"+id;
    const countries=unique(members.map(p=>canonicalCountry(val(p,"country"))||canonicalCountry(val(company,"country"))||canonicalCountry(val(company,"gtm_country"))||"Unknown"));
    const normalized=staged?{...state,companies:staged.before.companies,contacts:staged.before.contacts}:state;
    const signature=digest(JSON.stringify([normalized,peopleIds,phones,name,countries,edges,open.map(row=>details.map(k=>val(row,k)))]));
    return {state,signature,name,countries};
  }
  async function preview(from:SdrKey,to:SdrKey,seeds:string[],session:string):Promise<AccountReview>{
    if(!seeds.length||seeds.length>25||unique(seeds).length!==seeds.length)fail("Select 1–25 tasks.");
    await checkOwners(from,to);
    const [direct,contacts,rows]=await Promise.all([links("tasks","companies",seeds),links("tasks","contacts",seeds),read("tasks",seeds,details)]);
    const accountsByContact=await links("contacts","companies",flatten(contacts));
    const groups=new Map<string,string[]>();
    const result:AccountReview={from,to,accounts:[],blocked:[]};
    for(const row of rows) {
      const id=row.id;
      const matches=unique([...direct.get(id)!,...contacts.get(id)!.flatMap(c=>accountsByContact.get(c)!)]);
      if(matches.length!==1||val(row,"hubspot_owner_id")!==SDR_OWNERS[from].ownerId||!managedNew(row)) {
        result.blocked.push({id,reason:"Protected task or ambiguous company."});
      } else groups.set(matches[0],[...groups.get(matches[0])||[],id]);
    }
    const pending=[...groups];
    async function worker(){
      while(pending.length){
        const [id,selected]=pending.shift()!;
        try {
          const {state,signature,name,countries}=await inspect(id,from);
          if(selected.some(seed=>!state.tasks.some(task=>task.id===seed)))fail("Association changed.");
          const payload=Buffer.from(JSON.stringify({id,from,to,signature,expires:clock()+20*60_000})).toString("base64url");
          result.accounts.push({id,name,countries,contacts:state.contacts.length,tasks:state.tasks.length,token:payload+"."+mac(payload,session)});
        }catch(err){result.blocked.push({id:selected[0],reason:reason(err)})}
      }
    }
    await Promise.all([worker(),worker()]);
    return result;
  }

  async function current(kind:Kind,rows:Target[]) {
    return (await read(kind,rows.map(r=>r.id))).map(r=>({id:r.id,owner:val(r,field(kind))}));
  }
  async function update(kind:Kind,rows:Target[]) {
    try{await crm.updatePortfolioOnce(kind,rows)}catch{/* Always reconcile once before taking any further action. */}
    const saved=await current(kind,rows);
    if(saved.some((r,i)=>r.owner!==rows[i].owner))fail("Partial write.");
  }
  async function apply(token:string,session:string):Promise<AccountResult>{
    const [payload,sig,...extra]=token.split(".");
    const expected=Buffer.from(mac(payload,session));
    if(!sig||extra.length||expected.length!==Buffer.byteLength(sig)||!timingSafeEqual(expected,Buffer.from(sig)))fail("Invalid preview.");
    const t:Ticket=JSON.parse(Buffer.from(payload,"base64url").toString());
    const {id,from,to}=t;
    if(t.expires<=clock())fail("Preview expired.");
    await checkOwners(from,to);
    await mkdir(/* turbopackIgnore: true */directory,{recursive:true,mode:0o700});
    const lock=path.join(directory,digest("company:"+id)+".lock");
    try{await mkdir(/* turbopackIgnore: true */lock)}catch{fail("Company busy or interrupted. Review HubSpot.");}
    let uncertain=false;
    try{
      const {signature,state}=await inspect(id,from);
      if(signature!==t.signature||t.expires<=clock())fail("Company changed. Preview again.");
      const target=SDR_OWNERS[to].ownerId;
      // Persist before images before touching HubSpot. A crash or unresolved
      // partial write keeps the company locked until it is manually checked.
      const journal=path.join(directory,"move-"+digest(payload)+".json");
      await writeFile(/* turbopackIgnore: true */journal,JSON.stringify({from,to,state,started:clock()}),{flag:"wx",mode:0o600});
      const touched:Kind[]=[];
      try {
        for(const kind of kinds) {
          if(kind==="tasks") {
            // Re-read every task and link after account updates. Never override
            // a new commitment or ownership change made during this transfer.
            if((await inspect(id,from,{before:state,target})).signature!==signature)fail("Task history changed.");
          }else if(JSON.stringify(await current(kind,state[kind]))!==JSON.stringify(state[kind]))fail("Ownership changed.");
          touched.push(kind);
          await update(kind,state[kind].map(r=>({id:r.id,owner:target})));
        }
        const after=await inspect(id,to);
        if(kinds.some(kind=>after.state[kind].some(r=>r.owner!==target)||
          after.state[kind].map(r=>r.id).join()!==state[kind].map(r=>r.id).join()))fail("Company changed during transfer.");
        return {id,status:"moved",reason:"SDR ownership verified."};
      }catch{
        // HubSpot has no transaction spanning three objects. Undo only fields
        // still set to the value submitted here. Never overwrite a third owner.
        for(const kind of touched.reverse()){
          try {
            const live=await current(kind,state[kind]);
            if(live.some((r,i)=>r.owner!==target&&r.owner!==state[kind][i].owner))uncertain=true;
            const restore=state[kind].filter((_,i)=>live[i].owner===target);
            if(restore.length)await update(kind,restore);
          }catch{uncertain=true}
        }
        if(!uncertain)try{
          const restored=await inspect(id,from);
          if(JSON.stringify(restored.state)!==JSON.stringify(state))uncertain=true;
        }catch{uncertain=true}
        return uncertain ? {id,status:"unconfirmed",reason:"Partial transfer possible. Company locked. Review HubSpot immediately."}:
          {id,status:"reverted",reason:"Could not complete. Original ownership verified."};
      }
    }catch(err){return {id,status:"blocked",reason:reason(err)}}
    finally{if(!uncertain)await rmdir(/* turbopackIgnore: true */lock)}
  }
  return {preview,apply};
}
