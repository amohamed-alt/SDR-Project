import type {getPropertyDefinitions} from "./hubspot.ts";

// HubSpot can return portal-specific IDs for contact and company stages.
// Never assume the same number means the same stage across object types.
export async function lifecycleMap(crm:{getPropertyDefinitions?:typeof getPropertyDefinitions},kind:"contacts"|"companies"){
 const labels=new Map<string,string>();
 try{
   const definitions=await crm.getPropertyDefinitions?.(kind,["lifecyclestage"]);
   const field=definitions?.find(f=>f.name==="lifecyclestage"&&!f.archived);
   for(const entry of field?.options??[]){
     if(entry.label?.trim())labels.set(String(entry.value),entry.label.trim());
   }
 }catch{
   // Unresolved IDs stay in review even if the properties endpoint failed.
 }
 return labels;
}
export function leadState(stage:string|undefined,labels:ReadonlyMap<string,string>){
 const raw=(stage||"").trim();
 const label=(labels.get(raw)??raw).replace(/[_-]+/g," ").trim();
 if(/^(?:customer|existing (?:client|customer)|unqualified|disqualified|churned|lost)$/i.test(label))return "exclude";
 if(/^(?:opportunity|sales qualified lead|sql|open deal)$/i.test(label))return "sales";
 if(/^\d+$/.test(label))return "unknown";
 return "open";
}
