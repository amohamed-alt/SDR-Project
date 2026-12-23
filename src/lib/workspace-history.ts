import {ATTEMPT_DISPOSITIONS,CONNECTED_DISPOSITIONS,WRONG_NUMBER_DISPOSITION} from "./meeting-creator-queue.ts";
import type {WorkspaceTask} from "./workspace-task-types.ts";
import type {HubSpotRecord} from "./types.ts";
type Crm=Pick<typeof import("./hubspot.ts"),"readAssociations"|"batchRead"|"confirmEmptyHistory">;
const clean=(v:unknown,limit=380)=>String(v||"").replace(/<[^>]*>/g," ").replace(/&nbsp;/gi," ").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/&amp;/gi,"&").replace(/\s+/g," ").trim().slice(0,limit);
const at=(r:HubSpotRecord)=>{
  const raw=String(r.properties.hs_timestamp||r.createdAt);
  return /^\d{13}$/.test(raw)?Number(raw):Date.parse(raw)||0;
};
const disposition=(r:HubSpotRecord)=>String(r.properties.hs_call_disposition||"").toLowerCase();
const connected=(r:HubSpotRecord)=>CONNECTED_DISPOSITIONS.has(disposition(r));
const failed=(r:HubSpotRecord)=>ATTEMPT_DISPOSITIONS.has(disposition(r))||
  (!disposition(r)&&["BUSY","NO_ANSWER"].includes(String(r.properties.hs_call_status)));
const outcome=(r:HubSpotRecord)=>connected(r)?"Connected":disposition(r)===WRONG_NUMBER_DISPOSITION?"Wrong number":failed(r)?"Unanswered":"Unconfirmed";
export async function contactHistory(crm:Crm,t:Pick<WorkspaceTask,"companyId"|"contactId">,includeMessages=false){
  const links=async(from:"contacts"|"companies",to:"calls"|"notes"|"emails"|"communications",id:string)=>{
    if(!id)return;
    try{
      const map=await crm.readAssociations(from,to,[id],{complete:true,allowMissingSources:true});
      if(map.has(id))return map.get(id);
      if(await crm.confirmEmptyHistory(from,to,id))return [];
    }catch{/* Missing scope, incomplete batch or inconclusive direct read. */}
  };
  const [people,accounts,notes]=await Promise.all([links("contacts","calls",t.contactId),links("companies","calls",t.companyId),links("contacts","notes",t.contactId)]);
  // Never let a large account hide the contact's history. Only request note
  // text for calls linked to this person, not calls to other employees.
  const personIds=people&&people.length<=500?people:[];
  const accountIds=accounts&&accounts.length<=500?accounts.filter(id=>!personIds.includes(id)):[];
  const [mine,others,noteRows]=await Promise.all([
    personIds.length?crm.batchRead("calls",personIds,["hs_call_body","hs_call_disposition","hs_call_status","hs_timestamp"]).catch(()=>[]):[],
    accountIds.length?crm.batchRead("calls",accountIds,["hs_call_disposition","hs_call_status"]).catch(()=>[]):[],
    notes?.length&&notes.length<=200?crm.batchRead("notes",notes,["hs_timestamp","hs_note_body"]).catch(()=>[]):[],
  ]);
  function rows(ids:string[]|undefined,records:HubSpotRecord[]){
    const found=new Map(records.filter(r=>!r.archived).map(r=>[r.id,r]));
    return (ids||[]).flatMap(id=>found.has(id)?[found.get(id)!]:[]).sort((a,b)=>at(b)-at(a));
  }
  function status(ids:string[]|undefined,list:HubSpotRecord[]){
    if(list.some(connected))return "connected";
    if(!ids||ids.length!==list.length||list.some(c=>!failed(c)))return "unknown";
    return list.length?"attempted":"none";
  }
  const personal=rows(people,mine),company=rows(accounts,[...mine,...others]),checkedNotes=rows(notes,noteRows);
  const notesChecked=!!notes&&checkedNotes.length===notes.length;
  const last=personal.length===people?.length?personal[0]:undefined;
  const note=notesChecked?checkedNotes[0]:undefined;
  async function channel(kind:"emails"|"communications"){
    const ids=await links("contacts",kind,t.contactId);
    const fields=kind==="emails"?["hs_email_subject","hs_email_text"]:["hs_communication_channel_type","hs_communication_body"];
    const records=ids?.length&&ids.length<=500?await crm.batchRead(kind,ids,["hs_timestamp",...fields]).catch(()=>[]):[];
    const items=rows(ids,records);
    return {complete:ids?.length===items.length,items:items.map(r=>({
      at:at(r),kind:kind==="emails"?"Email":clean(r.properties.hs_communication_channel_type)||"Message",
      text:fields.map(k=>clean(r.properties[k],2000)).filter(Boolean).join(" · ")
    }))};
  }
  const [mail,messages]=includeMessages?await Promise.all([channel("emails"),channel("communications")]):[{complete:false,items:[]},{complete:false,items:[]}];
  const timeline=[
    ...personal.map(r=>({at:at(r),kind:"Call",outcome:outcome(r),text:clean(r.properties.hs_call_body,4000)||clean(r.properties.hs_call_status)})),
    ...checkedNotes.map(r=>({at:at(r),kind:"Note",text:clean(r.properties.hs_note_body,4000)})),
    ...mail.items,...messages.items
  ].sort((a,b)=>b.at-a.at);
  const incomplete=!notesChecked||personal.length!==people?.length||!mail.complete||!messages.complete;
  return {timeline,incomplete,contact:status(people,personal),company:status(accounts,company),count:personal.length,
    callsComplete:people?.length===personal.length,connectedCount:personal.filter(connected).length,
    lastCall:last?{at:at(last),note:clean(last.properties.hs_call_body,4000),outcome:outcome(last)}:null,
    lastNote:note?{at:at(note),note:clean(note.properties.hs_note_body)}:null,
    notesChecked};
}
export type ContactHistory=Awaited<ReturnType<typeof contactHistory>>;
