import type {HubSpotRecord} from "./types.ts";
import type {getPropertyDefinitions} from "./hubspot.ts";
import {formEvidence} from "./inbound-evidence.ts";
import {leadState,lifecycleMap} from "./inbound-lifecycle.ts";

export const formFields=["recent_conversion_date","recent_conversion_event_name"] as const;
export const accountFields=["lifecyclestage","hs_lead_status","account_type","account_status"] as const;
const prop=(row:HubSpotRecord,key:string)=>String(row.properties[key]??"").trim();
const stage=(row:HubSpotRecord)=>prop(row,"lifecyclestage");
export type StageSource=Partial<{getPropertyDefinitions:typeof getPropertyDefinitions}>;

// Use the same check at preview, refresh and transfer time. Optional schema
// lookups are cached by HubSpot's client. An inaccessible numeric stage must
// not silently qualify the account as new.
export async function stockGuard(crm:StageSource,kind:"contacts"|"companies",records:Iterable<HubSpotRecord>,scope:"subject"|"sibling"="subject"){
  const needsMap=Array.from(records).some(r=>/^\d+$/.test(stage(r)));
  const labels=needsMap?await lifecycleMap(crm,kind):new Map<string,string>();
  const now=Date.now();
  const sibling=scope==="sibling";
  return (row:HubSpotRecord)=>{
    const raw=stage(row);
    // A disqualification can be specific to an individual. It does not
    // disqualify another employee, or override a recent account enquiry.
    const disqualified=(s:string)=>/^(?:unqualified|disqualified|lost)$/i.test(s);
    const state=leadState(raw,labels);
    if(state==="unknown")return "Verify lifecycle stage";
    if((state==="exclude"&&(!sibling||!disqualified(labels.get(raw)??raw)))||
       (!sibling&&disqualified(prop(row,"hs_lead_status")))||
       /^(?:existing[ _-]?(?:client|customer)|customer)$/i.test(prop(row,"hs_lead_status"))||
       /^(?:active|churned|active[ _-]?customer)$/i.test(prop(row,"account_status"))||
       /^(?:retention|customer|existing[ _-]?client)$/i.test(prop(row,"account_type")))return "Protected lifecycle or account";
    if(state==="sales"||/^(?:open[ _-]?deal|bad[ _-]?timing)$/i.test(prop(row,"hs_lead_status")))return "Check existing sales work";
    if(kind==="contacts"){
      const form=formEvidence(prop(row,"recent_conversion_event_name"),prop(row,"recent_conversion_date"),now);
      if(form?.kind==="demo"&&Date.parse(form.at)>=now-90*86400000)return "Recent demo form · check ownership";
    }
    return "";
  };
}
