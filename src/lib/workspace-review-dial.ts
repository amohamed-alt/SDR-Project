import {createHash} from "node:crypto";
import {listMaqsamCalls,maqsamHistoryStatus} from "./maqsam-calls.ts";
import {hasRecentDial} from "./maqsam-dial.ts";
import type {MaqsamCallRecord} from "./maqsam-types.ts";
import type {CallEvidence} from "./workspace-review-types.ts";

export const combine=(values:CallEvidence[]):CallEvidence=>values.includes("connected")?"connected":
  values.includes("unknown")?"unknown":values.includes("attempt")?"attempt":"clear";
export type DialLookup=(ids:string[],phones:string[])=>CallEvidence;
const fingerprint=(key:string)=>createHash("sha256").update(key).digest("hex");
const digits=(phone:string)=>phone.replace(/\D/g,"").replace(/^00/,"");

// Cache only matching keys and outcomes. A number shared by multiple people
// cannot identify which account was called. A positive match still blocks stock.
export function dialIndex(rows:MaqsamCallRecord[],recent=hasRecentDial):DialLookup{
  const contacts=new Map<string,CallEvidence>();
  const numbers=new Map<string,Set<string>>();
  for(const call of rows){
    const person=call.hubspotContactId&&call.matchStatus==="matched"?fingerprint("id:"+call.hubspotContactId):"";
    const state=call.state?.toLowerCase();
    const outcome:CallEvidence=(state==="completed"||state==="serviced")&&(call.durationSeconds??0)>0?"connected":
      (state==="no_answer"||state==="busy")&&call.durationSeconds===0?"attempt":"unknown";
    if(person)contacts.set(person,combine([contacts.get(person)??"clear",outcome]));
    if(call.phone){
      const phone=fingerprint("tel:"+digits(call.phone));
      const people=numbers.get(phone)??new Set<string>();
      people.add(person);numbers.set(phone,people);
    }
  }
  const loaded=rows.length>0;
  return (ids,phones)=>{
    if(!loaded)return "unknown";
    const people=new Set(ids.map(id=>fingerprint("id:"+id)));
    const outcomes=[...people].map(id=>contacts.get(id)??"clear");
    for(const phone of phones){
      const linked=numbers.get(fingerprint("tel:"+digits(phone)));
      if(linked&&[...linked].some(id=>!people.has(id)))outcomes.push("unknown");
    }
    try{if(recent(phones))outcomes.push("unknown")}catch{outcomes.push("unknown")}
    return combine(outcomes);
  };
}
let cached:{version:string;lookup:DialLookup}|undefined;
export async function reviewDialHistory():Promise<DialLookup>{
  try{
    const status=await maqsamHistoryStatus();
    if(!status?.caughtUp)return ()=>"unknown";
    const version=status.importedThrough+"|"+status.updatedAt;
    if(cached?.version!==version)cached={version,lookup:dialIndex(await listMaqsamCalls())};
    return cached.lookup;
  }catch{return ()=>"unknown"}
}
