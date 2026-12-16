import {accountFields,formFields,stockGuard,type StageSource} from "./inbound-stock.ts";
import {restrictedPeople} from "./workspace-contact-stop.ts";
import { normalizeCountry } from "./country-normalization.ts";
import { CONTACT_REVIEW_FIELDS, contactDisposition } from "./rm-review-core.ts";
import type { HubSpotRecord } from "./types.ts";

type Crm = StageSource & Pick<typeof import("./hubspot.ts"), "batchRead" | "readAssociations">;
const accounted = {complete:true,allowMissingSources:true} as const;
const single = (links?:string[]) => links?.length===1 ? links[0] : "";
const field = (row:HubSpotRecord|undefined,key:string) => String(row?.properties[key]??"").trim();
const unique = (ids:string[]) => [...new Set(ids.filter(Boolean))];

// Reports preserve free text for review. A planner needs a recognized country
// or an explicit unknown. This dictionary holds public names only, never CRM data.
function countryNames() {
  const en=new Intl.DisplayNames("en",{type:"region",fallback:"none"});
  const ar=new Intl.DisplayNames("ar",{type:"region",fallback:"none"});
  const names=new Map<string,string>();
  const letters="ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for(const first of letters)for(const last of letters){
    const code=first+last;
    if(["ZZ","XA","XB","EU","EZ","UN"].includes(code))continue;
    const name=en.of(code);
    if(!name)continue;
    names.set(name.toLowerCase(),name);
    if(code!=="NA")names.set(code.toLowerCase(),name); // "NA" is also a common missing value.
    const localized=ar.of(code);
    if(localized)names.set(localized,name);
  }
  return names;
}
const countries=countryNames();
export const canonicalCountry=(raw:string)=>countries.get(normalizeCountry(raw).toLowerCase())||"";

export const STOCK_CONTACT_FIELDS=["lifecyclestage",...formFields,...CONTACT_REVIEW_FIELDS.filter(k=>k!=="rm_feedback"),"sdr_followup_signal","sdr_outreach_outcome",
  "hs_sequences_is_enrolled","do_not_contact","do_not_call"];
export function protectedContact(person:HubSpotRecord) {
  return contactDisposition(person.properties).stopped || !!field(person,"rm_next_followup_date") ||
    !/^(?:none|no|false|0)?$/i.test(field(person,"sdr_followup_signal")) ||
    /^(?:replied_connected|replacement_task_created|not[ _-]?interested|do[ _-]?not[ _-]?contact|no[ _-]?follow[ _-]?up)$/i.test(field(person,"sdr_outreach_outcome")) ||
    /^(?:do[ _-]?not[ _-]?(?:contact|call)|unsubscribed)$/i.test(field(person,"hs_lead_status")) ||
    ["hs_sequences_is_enrolled","do_not_contact","do_not_call"].some(k=>/^(?:true|yes|1)$/i.test(field(person,k)));
}

// A top-up must be actionable by exactly one SDR. Reject ambiguous contacts
// and check the primary company as well as every contact's SDR ownership.
export async function stockMarkets(crm:Crm,ids:string[],ownerId:string) {
  const result=new Map<string,{country:string;companyId:string}>();
  if(!ids.length)return result;
  const [contacts,companies]=await Promise.all([
    crm.readAssociations("tasks","contacts",ids,accounted),crm.readAssociations("tasks","companies",ids,accounted),
  ]);
  const allIds=unique(ids.map(id=>single(contacts.get(id))));
  const fields=["associatedcompanyid","company_id","sdr_owner","country",...STOCK_CONTACT_FIELDS];
  const index=(rows:HubSpotRecord[])=>new Map(rows.filter(r=>!r.archived).map(r=>[r.id,r]));
  const people=index(await crm.batchRead("contacts",allIds,fields));
  const [stops,protectPerson]=await Promise.all([restrictedPeople(allIds,"call"),stockGuard(crm,"contacts",people.values())]);
  const candidates=new Map<string,string>();
  for(const id of ids){
    const person=people.get(single(contacts.get(id)));
    if(!person||(companies.get(id)?.length||0)>1)continue;
    const company=unique([field(person,"associatedcompanyid"),field(person,"company_id"),single(companies.get(id))]);
    if(company.length!==1)continue;
    if(protectedContact(person)||protectPerson(person)||stops.has(person.id))continue;
    candidates.set(id,company[0]);
  }
  const companyIds=unique([...candidates.values()]);
  if(!companyIds.length)return result;
  const [accounts,members]=await Promise.all([
    crm.batchRead("companies",companyIds,["country","gtm_country","sdr_owner",...accountFields]).then(index),
    crm.readAssociations("companies","contacts",companyIds,accounted)
  ]);
  const protectCompany=await stockGuard(crm,"companies",accounts.values());
  const more=unique([...members.values()].flat()).filter(id=>!people.has(id));
  if(more.length)for(const [id,row] of index(await crm.batchRead("contacts",more,
    ["sdr_owner","hs_lead_status","lifecyclestage",...formFields])))people.set(id,row);
  // A different person at the account may have requested a demo or be in
  // sales discussions. Keep that business out of the automatic cold queue.
  const siblingGuard=await stockGuard(crm,"contacts",people.values(),"sibling");
  const protectedAccounts=new Set<string>();
  for(const [id,linked] of members)if(linked.some(member=>{
    const row=people.get(member);
    return !row||!!siblingGuard(row);
  }))protectedAccounts.add(id);
  const conflict=(record?:HubSpotRecord)=>!record||!!field(record,"sdr_owner")&&field(record,"sdr_owner")!==ownerId;
  for(const [id,companyId] of candidates){
    const account=accounts.get(companyId),contactId=single(contacts.get(id));
    const linked=members.get(companyId);
    if(!account||conflict(account)||protectedAccounts.has(companyId)||protectCompany(account)||!linked?.includes(contactId)||linked.some(c=>conflict(people.get(c))))continue;
    result.set(id,{companyId,country:canonicalCountry(field(people.get(contactId),"country"))||
      canonicalCountry(field(account,"country"))||canonicalCountry(field(account,"gtm_country"))});
  }
  return result;
}

// The caller supplies only task IDs already authorized for the current owner.
export async function taskCountries(crm:Crm,ids:string[]):Promise<Map<string,string>> {
  const tasks=unique(ids);
  const result=new Map(tasks.map(id=>[id,""]));
  if(!tasks.length)return result;

  async function read(kind:"contacts"|"companies",keys:string[],fields:string[]) {
    const records=keys.length?await crm.batchRead(kind,keys,fields):[];
    return new Map(records.filter(r=>!r.archived).map(r=>[r.id,r]));
  }
  const links=await crm.readAssociations("tasks","contacts",tasks,accounted);
  const contactIds=unique(tasks.map(id=>single(links.get(id))));
  const people=await read("contacts",contactIds,["country","associatedcompanyid","company_id"]);
  const companyByTask=new Map<string,string>();
  const unresolved:string[]=[];
  for(const id of tasks){
    const person=people.get(single(links.get(id)));
    const country=canonicalCountry(field(person,"country"));
    if(country){
      result.set(id,country);
      continue;
    }
    const company=field(person,"associatedcompanyid")||field(person,"company_id");
    if(company)companyByTask.set(id,company);
    else unresolved.push(id);
  }
  if(unresolved.length){
    const companies=await crm.readAssociations("tasks","companies",unresolved,accounted);
    for(const id of unresolved){
      const company=single(companies.get(id));
      if(company)companyByTask.set(id,company);
    }
  }
  const accounts=await read("companies",unique([...companyByTask.values()]),["country","gtm_country"]);
  for(const [id,company] of companyByTask){
    const account=accounts.get(company);
    result.set(id,canonicalCountry(field(account,"country"))||canonicalCountry(field(account,"gtm_country")));
  }
  return result;
}
