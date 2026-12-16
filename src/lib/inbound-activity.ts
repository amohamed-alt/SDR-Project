import type {HubSpotRecord} from "./types.ts";
import type {Attention} from "./inbound-evidence.ts";

type ActivityCrm=Pick<typeof import("./hubspot.ts"),"readAssociations"|"batchRead">;

// Metadata only. Avoid downloading any email or message bodies. A partial
// association response cannot clear a buyer for a first approach.
export async function formActivity(crm:ActivityCrm,ids:string[]){
  const result=new Map<string,Set<Attention>>(ids.map(id=>[id,new Set()]));
  if(!ids.length)return result;
  const unknown=()=>new Map<string,string[]>();
  const read=(kind:string)=>crm.readAssociations("contacts",kind,ids,{complete:true,allowMissingSources:true}).catch(unknown);
  const [emails,meetings,messages]=await Promise.all([read("emails"),read("meetings"),read("communications")]);
  const emailIds=Array.from(new Set(ids.flatMap(id=>emails.get(id)||[])));
  const index=new Map<string,HubSpotRecord>();
  const bounded=emailIds.slice(0,250);
  if(bounded.length){
    const records=await crm.batchRead("emails",bounded,["hs_email_direction","hs_email_status"]).catch(()=>[]);
    for(const r of records)if(!r.archived)index.set(r.id,r);
  }
  for(const [id,flags] of result){
    if(!emails.has(id)||!meetings.has(id)||!messages.has(id))flags.add("unverified");
    if(meetings.get(id)?.length)flags.add("meeting");
    if(messages.get(id)?.length)flags.add("message");
    for(const key of emails.get(id)??[]){
      const email=index.get(key)?.properties;
      if(!email){flags.add("unverified");continue}
      if(email.hs_email_direction==="INCOMING_EMAIL")flags.add("incoming");
      else if(email.hs_email_status!=="DRAFT"&&email.hs_email_direction!=="DRAFT_EMAIL")flags.add("email");
    }
    if(flags.has("incoming"))flags.delete("email");
  }
  return result;
}
