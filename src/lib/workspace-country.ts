import { normalizeCountry } from "./country-normalization.ts";
import type { HubSpotRecord } from "./types.ts";

type Crm = Pick<typeof import("./hubspot.ts"), "batchRead" | "readAssociations">;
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
