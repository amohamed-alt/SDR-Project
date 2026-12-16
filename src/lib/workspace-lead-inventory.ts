import {accountFields,stockGuard,type StageSource} from "./inbound-stock.ts";
import {restrictedPeople} from "./workspace-contact-stop.ts";
import { SDR_OWNERS } from "./sdr-owners.ts";
import { OPEN } from "./workspace-task-store.ts";
import { managedNew, SOURCE_FIELDS } from "./workspace-stock.ts";
import { hasTouchSignal } from "./workspace-transfer.ts";
import { canonicalCountry, protectedContact, STOCK_CONTACT_FIELDS } from "./workspace-country.ts";
import { taskKind } from "./workspace-task-kind.ts";
import type { HubSpotRecord } from "./types.ts";
import type { NumberOwner } from "./workspace-numbers.ts";
import type { LeadPage, LeadRow } from "./workspace-lead-summary.ts";

type Crm=StageSource & Pick<typeof import("./hubspot.ts"),"searchWorkspacePage"|"readAssociations"|"batchRead">;
const val=(r:HubSpotRecord|undefined,k:string)=>String(r?.properties[k]??"").trim();
const unique=(ids:string[])=>[...new Set(ids.filter(Boolean))];
const flatten=(m:Map<string,string[]>)=>unique([...m.values()].flat());
const index=(rows:HubSpotRecord[])=>new Map(rows.filter(r=>!r.archived).map(r=>[r.id,r]));
const accounted={complete:true,allowMissingSources:true} as const;
const taskFields=["hubspot_owner_id","hs_task_subject","hs_task_body","hs_task_type","hs_task_status",...SOURCE_FIELDS];
const activity=["notes_last_contacted","hs_last_logged_call_date","num_contacted_notes","hs_lead_status"];

// Cheap screening only. No token or write permission is issued from these results.
// The transfer preview rechecks every sibling, contact-only link and activity.
export async function inventoryPage(crm:Crm,owner:NumberOwner,after?:string):Promise<LeadPage> {
  const ownerId=SDR_OWNERS[owner].ownerId;
  const page=await crm.searchWorkspacePage("tasks",taskFields,[
    {propertyName:"hubspot_owner_id",operator:"EQ",value:ownerId},
    {propertyName:"hs_task_status",operator:"IN",values:OPEN},
  ],"hs_object_id",200,after);
  if(page.results.some(row=>row.archived||val(row,"hubspot_owner_id")!==ownerId||!OPEN.includes(val(row,"hs_task_status"))))
    throw Error("Inventory changed");
  const ids=page.results.map(r=>r.id);
  if(!ids.length)return {owner,total:page.total,after:null,rows:[]};
  const [direct,linked]=await Promise.all([
    crm.readAssociations("tasks","companies",ids,accounted),
    crm.readAssociations("tasks","contacts",ids,accounted),
  ]);
  const members=flatten(linked);
  const [contacts,reverse,personCalls]=await Promise.all([
    crm.batchRead("contacts",members,unique(["associatedcompanyid","company_id","sdr_owner","phone_number_status",
      "hs_last_sales_activity_timestamp",...activity,...STOCK_CONTACT_FIELDS])).then(index),
    crm.readAssociations("contacts","companies",members,accounted),
    crm.readAssociations("contacts","calls",members,accounted),
  ]);
  const stops=await restrictedPeople(members);
  const accountIds=unique([...flatten(direct),...flatten(reverse)]);
  const [companies,companyCalls]=await Promise.all([
    crm.batchRead("companies",accountIds,unique(["name","country","gtm_country","sdr_owner",...activity,...accountFields])).then(index),
    crm.readAssociations("companies","calls",accountIds,accounted),
  ]);
  const [protectCompany,protectPerson]=await Promise.all([
    stockGuard(crm,"companies",companies.values()),stockGuard(crm,"contacts",contacts.values())]);
  const conflict=(r:HubSpotRecord)=>!!val(r,"sdr_owner")&&val(r,"sdr_owner")!==ownerId;
  const rows=page.results.map((row):LeadRow=>{
    const people=linked.get(row.id)||[];
    const keys=unique([...(direct.get(row.id)||[]),...people.flatMap(id=>reverse.get(id)||[])]);
    const companyId=keys.length===1?keys[0]:"";
    const company=companies.get(companyId);
    const name=val(company,"name")||(companyId?"Company #"+companyId:"Task #"+row.id);
    const country=canonicalCountry(val(company,"country"))||canonicalCountry(val(company,"gtm_country"));
    const base={id:row.id,companyId,name,country};
    if(taskKind(val(row,"hs_task_subject"),val(row,"hs_task_body"))==="followup")
      return {...base,bucket:"followup",reason:"Follow-up stays with its SDR"};
    let reason="";
    if(!managedNew(row))reason="Rep-created or unverified task";
    else if(!company)reason="Unverified company";
    else if(conflict(company))reason="Another SDR owns the company";
    else if(protectCompany(company))reason=protectCompany(company);
    else if(companyCalls.get(companyId)?.length||hasTouchSignal(company))reason="Previous call or sales activity";
    else for(const id of people) {
      const person=contacts.get(id);
      if(!person||reverse.get(id)?.length!==1||["associatedcompanyid","company_id"].some(k=>val(person,k)&&val(person,k)!==companyId))reason="Unverified contact";
      else if(conflict(person)||protectedContact(person)||stops.has(id))reason="Protected contact or different SDR";
      else if(protectPerson(person))reason=protectPerson(person);
      else if(personCalls.get(id)?.length||hasTouchSignal(person))reason="Previous call or sales activity";
      if(reason)break;
    }
    return {...base,bucket:reason?"held":"candidate",reason};
  });
  return {owner,total:page.total,after:page.paging?.next?.after?String(page.paging.next.after):null,rows};
}
