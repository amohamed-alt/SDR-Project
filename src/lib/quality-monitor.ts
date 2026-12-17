import {createHash} from "node:crypto";
import {CALL_DISPOSITION_LABELS,HUBSPOT_PORTAL_ID,HUBSPOT_UI_DOMAIN,hubspotRecordUrl} from "./config.ts";
import {bookingMarker} from "./handoff-attribution.ts";
import {meetingCreatorId} from "./owner-attribution.ts";
import {maqsamAgentKey,isCompletedMaqsamCall} from "./maqsam-agent.mjs";
import {maqsamPhone} from "./maqsam-phone.ts";
import type {MaqsamCallRecord} from "./maqsam-types.ts";
import {SDR_OWNERS} from "./sdr-owners.ts";
import type {HubSpotRecord} from "./types.ts";
import {loadReviews} from "./quality-ledger.ts";
import type {CallScope,ReviewState} from "./quality-rubric.ts";
import {readQualityReceipts} from "./quality-receipts.ts";

const reps=["daniel","marita"] as const;
type Rep=typeof reps[number];
type Links=Map<string,string[]>;
type Call=MaqsamCallRecord;
type Dependencies={
  crm:Pick<typeof import("./hubspot.ts"),"searchAll"|"readAssociations"|"listOwners">;
  calls:()=>Promise<Call[]>;
  status:()=>Promise<{caughtUp:boolean;updatedAt:string;from:string;retrying?:boolean}|null>;
  receipts?:typeof readQualityReceipts;
  reviews?:typeof loadReviews;
};
type Span=1|7;
const minute=60_000;
const day=1440*minute;
const windowMs=90_000;
const digits=(s?:string|null)=>s&&/^[1-9]\d{0,19}$/.test(s)?s:"";
const time=(s?:string|null)=>s&&/^\d{13}$/.test(s)?Number(s):Date.parse(s||"");
const phone=(s?:string|null)=>maqsamPhone(s&&/^[1-9]\d{7,14}$/.test(s)?"+"+s:s||"");
const excerpt=(s?:string|null,max=250)=>String(s||"").replace(/<[^>]{0,2048}>/g," ").replace(/&nbsp;/gi," ")
  .replace(/https?:\/\/\S+/gi,"[link]").replace(/[^\s@]{1,128}@[^\s@]{1,256}\.[^\s@]+/gu,"[email]").replace(/\+?\p{Nd}(?:[\p{Nd}()\s.\-\u200e\u200f]*\p{Nd}){7,}/gu,"[number]")
  .replace(/\s+/g," ").trim().slice(0,max);
const identity=(call:Call)=>maqsamAgentKey(call,{maritaEmail:process.env.MAQSAM_TARGET_AGENT_EMAIL,danielEmail:process.env.MAQSAM_DANIEL_AGENT_EMAIL});
const at=(c:Call)=>c.timestamp&&c.timestamp>0?c.timestamp*1000:time(c.noteTimestamp);
const callRef=(c:Call)=>String(c.callId??c.referenceId??c.callKey).trim()||c.callKey;
const key=(c:Call)=>createHash("sha256").update(identity(c)+"/"+callRef(c)).digest("base64url");
function range(days:Span,now:number){
  const from=new Date(now+180*minute-(days-1)*day).toISOString().slice(0,10);
  return {from,start:Date.parse(from+"T00:00:00+03:00"),end:now};
}
function providerCalls(records:Call[],start:number,end:number){
  const selected=new Map<string,Call>();
  for(const c of records){
    const ts=at(c);
    if(c.direction?.toLowerCase()!=="outbound"||!Number.isFinite(ts)||ts<start||ts>end||identity(c)==="unknown")continue;
    const id=key(c),previous=selected.get(id);
    if(!previous||time(c.updatedAt)>(time(previous.updatedAt)||0))selected.set(id,c);
  }
  return [...selected.values()].sort((a,b)=>at(b)-at(a));
}

function textOf(call:Call){
  const segments=(call.segments||[]).filter(s=>s.content?.trim());
  if(segments.length)return segments.map(s=>(s.speaker?s.speaker+" · ":"")+s.content).join("\n");
  return call.transcription?.trim()||"";
}
const cleanText=(value:string)=>value.split(/\r?\n/).map(line=>excerpt(line,line.length)).filter(Boolean).join("\n");
function scopeOf(c:Call):CallScope{
  const id=key(c),duration=c.durationSeconds??0;
  const text=textOf(c);
  const lines=cleanText(text.slice(0,80_000)).split("\n").filter(Boolean).length;
  const basis=createHash("sha256").update(JSON.stringify([id,at(c),duration,c.state,text])).digest("base64url");
  return {id,basis,duration,lines,answered:isCompletedMaqsamCall(c)&&duration>0};
}
export function reviewScope(records:Call[],days:Span,id:string,now=Date.now()){
  const c=providerCalls(records,range(days,now).start,now).find(row=>key(row)===id);
  return c?scopeOf(c):null;
}
// Only the selected, in-scope conversation is returned. No audio or URLs.
export function qualityConversation(records:Call[],days:Span,id:string,now=Date.now()){
  const c=providerCalls(records,range(days,now).start,now).find(row=>key(row)===id);
  if(!c)return null;
  const raw=textOf(c);
  return {basis:scopeOf(c).basis,text:cleanText(raw.slice(0,80_000)),summary:cleanText((c.summary||"").slice(0,8000)),truncated:raw.length>80_000||(c.summary?.length??0)>8000};
}

const prompts=[
  ["Contact preference",/do(?:n't| not) (?:call|contact|message)|remove me|stop calling|unsubscribe|لا تتواصل|لا تتصل|ماتتصلش|ما تتصل|احذف رقمي|شيل رقمي/i,
    "Check the contact’s request and CRM permissions before any more outreach."],
  ["Interest",/not interested|no interest|مش مهتم|غير مهتم|ما عندنا اهتمام/i,
    "Check whether the rep acknowledged the objection and respected the contact’s response."],
  ["Timing",/call (?:me )?(?:back|later)|not (?:now|a good time)|next (?:week|month)|كلمني بعد|وقت ثاني|مش دلوقتي|الأسبوع (?:الجاي|القادم)/i,
    "Check whether they agreed on a specific follow-up time."],
  ["Budget",/too expensive|no budget|out of (?:our )?budget|غالي|ما في ميزانية|مفيش ميزانية/i,
    "Listen for what the buyer needs before discussing budget or pricing."],
] as const;
function evidence(record:Call,body:string){
  const transcript=textOf(record),summary=record.summary||"";
  const sentiment=excerpt(record.sentiment,48),tags=(record.tags||[]).slice(0,8).map(x=>excerpt(x,40));
  const negative=[sentiment,...tags].some(x=>/^(?:very |strongly )?negative(?: sentiment)?$|^سلبي(?:ة)?$/i.test(x));
  let cue:{title:string;source:string;quote:string;action:string}|undefined;
  for(const [title,pattern,action] of prompts){
    for(const [source,text] of [["Maqsam transcript",transcript],["Maqsam summary",summary],["HubSpot call notes",body]]){
      const i=text.search(pattern);
      if(i<0)continue;
      cue={title,source,quote:excerpt(text.slice(Math.max(0,i-90),i+130)),action};
      break;
    }
    if(cue)break;
  }
  return {negative,sentiment,tags,cue,hasTranscript:!!transcript,summary:excerpt(summary,320),notes:excerpt(body,350),
    recording:false,noteStatus:record.hubspotNoteStatus||"not_applicable"};
}

// Shared server-side evidence for the daily brief. Neither dialled numbers
// nor matching IDs leave the server. Avoid examining historical transcripts.
export function briefCallSamples(records:Call[],start:number,today:number,end:number){
  return providerCalls(records,start,end).map(call=>{
    const ts=at(call);
    const signal=ts>=today?evidence(call,""):null;
    return {
      at:ts,owner:identity(call),phone:phone(call.phone),
      contact:call.matchStatus==="matched"?digits(call.hubspotContactId):"",
      answered:isCompletedMaqsamCall(call)&&(call.durationSeconds??0)>0,
      negative:!!signal?.negative,cue:signal?.cue?.title,
    };
  });
}
function linked(links:Links|null,record?:HubSpotRecord){
  if(!record||!links)return "";
  const ids=links.get(record.id)??[];
  return ids.length===1?digits(ids[0]):"";
}
const crmAt=(row:HubSpotRecord)=>time(row.properties.hs_timestamp);
const direction=(row:HubSpotRecord)=>row.properties.hs_call_direction?.trim().toUpperCase();
const riyadhDay=(ts:number)=>Math.floor((ts+180*minute)/day);
function matchingEvidence(candidate:HubSpotRecord,ms:number,number:string){
  const id=digits(candidate.id);
  const destination=!!phone(candidate.properties.hs_call_to_number);
  const label=candidate.properties.hs_object_source_label;
  return {via:number&&destination?"number":"contact",outbound:direction(candidate)==="OUTBOUND",destination,
    elapsed:Math.round((crmAt(candidate)-ms)/1000),
    source:label==="CRM_UI"?"HubSpot UI":label==="INTEGRATION"?"Integration":"HubSpot",
    ...(id?{url:"https://"+HUBSPOT_UI_DOMAIN+"/calls/"+HUBSPOT_PORTAL_ID+"/review/"+id+
      "?utm_source=sdr_project&utm_medium=dashboard&utm_campaign=quality"}:{})};
}
function matchCalls(calls:Call[],logs:HubSpotRecord[],links:Links|null){
  const byMinute=new Map<number,HubSpotRecord[]>();
  const byContactDay=new Map<string,HubSpotRecord[]>();
  const incompleteDays=new Set<number>();
  for(const log of logs){
    if(direction(log)==="INBOUND")continue;
    const minuteId=Math.floor(crmAt(log)/minute);
    const rows=byMinute.get(minuteId)||[];
    rows.push(log);byMinute.set(minuteId,rows);
    const date=riyadhDay(crmAt(log));
    if(!links&&!phone(log.properties.hs_call_to_number))incompleteDays.add(date);
    for(const id of links?.get(log.id)||[]){
      const k=date+"/"+id,entries=byContactDay.get(k)||[];
      entries.push(log);byContactDay.set(k,entries);
    }
  }
  const used=new Map<string,number>();
  const candidates=calls.map(c=>{
    const number=phone(c.phone),contact=c.matchStatus==="matched"?digits(c.hubspotContactId):"";
    const minuteId=Math.floor(at(c)/minute);
    let incomplete=false,differentNumber=false;
    const choices=[-2,-1,0,1,2].flatMap(delta=>byMinute.get(minuteId+delta)||[]).filter(row=>{
      if(Math.abs(crmAt(row)-at(c))>windowMs)return false;
      const to=phone(row.properties.hs_call_to_number);
      if(number&&to){
        if(number!==to&&contact&&linked(links,row)===contact)differentNumber=true;
        return number===to;
      }
      const id=linked(links,row);
      if(!id||!contact)incomplete=true;
      return !!contact&&id===contact;
    });
    for(const row of choices)used.set(row.id,(used.get(row.id)||0)+1);
    const date=riyadhDay(at(c));
    const sameDay=!!contact&&!!byContactDay.get(date+"/"+contact)?.length;
    return {choices,number,contact,sameDay,differentNumber,incomplete:incomplete||incompleteDays.has(date)};
  });
  return candidates.map(({choices,number,contact,incomplete,sameDay,differentNumber},i)=>{
    // Both the Maqsam call and the CRM activity need exactly one candidate.
    // A manual log elsewhere that day is a reason to review, never a timed match.
    const candidate=choices.length===1?choices[0]:undefined;
    const link=linked(links,candidate);
    const conflict=!!(candidate&&((contact&&link&&contact!==link)||(links?.get(candidate.id)?.length??0)>1));
    const row=candidate&&!conflict&&used.get(candidate.id)===1?candidate:undefined;
    const confirmed=!!row&&direction(row)==="OUTBOUND"&&!!number&&phone(row.properties.hs_call_to_number)===number;
    const reason=choices.length>1?"several-records":conflict?"contact-conflict":candidate&&!row?"record-reused":
      !candidate&&differentNumber?"different-number":undefined;
    return {match:row?matchingEvidence(row,at(calls[i]),number):undefined,conflict:reason,
      row:confirmed?row:undefined,probable:!!row&&!confirmed,number,contact:conflict?"":contact||linked(links,row),
      ambiguous:!!reason,incomplete,sameDay};
  });
}
// An otherwise unaccounted outbound log to the same number may be owned
// by the other rep. It is a clue to check, never evidence for a match.
// Keep the other record, its contact, notes and disposition out of the row.
function unclaimedTimes(rep:Rep,provider:Call[],records:HubSpotRecord[],end:number){
  const other=reps.find(r=>r!==rep)!;
  const dialed=new Map<string,number[]>(),unclaimed=new Map<string,number[]>();
  const uncertain:number[]=[];
  function add(index:Map<string,number[]>,number:string,ms:number){
    const dates=index.get(number)||[];
    dates.push(ms);index.set(number,dates);
  }
  for(const call of provider){
    if(identity(call)!==other)continue;
    const number=phone(call.phone);
    if(number)add(dialed,number,at(call));
    else uncertain.push(at(call));
  }
  for(const log of records){
    if(log.archived||direction(log)!=="OUTBOUND"||log.properties.hubspot_owner_id!==SDR_OWNERS[other].ownerId)continue;
    const ms=crmAt(log),number=phone(log.properties.hs_call_to_number);
    if(!number||!Number.isFinite(ms)||ms>end||dialed.get(number)?.some(ts=>Math.abs(ts-ms)<=windowMs))continue;
    // It may still be that rep's own call if a nearby dial has no number.
    if(!uncertain.some(ts=>Math.abs(ts-ms)<=windowMs))add(unclaimed,number,ms);
  }
  return unclaimed;
}
function qualityForRep(rep:Rep,provider:Call[]|null,records:HubSpotRecord[]|null,links:Links|null,
  bookings:Map<string,number[]>|null,creatorMapped:boolean,start:number,end:number){
  const context=(provider||[]).filter(c=>identity(c)===rep);
  const calls=context.filter(c=>at(c)>=start);
  const otherTimes=unclaimedTimes(rep,provider||[],records||[],end);
  const owner=SDR_OWNERS[rep].ownerId;
  const owned=records?.filter(r=>!r.archived&&r.properties.hubspot_owner_id===owner);
  const invalidTime=owned?.some(r=>!Number.isFinite(crmAt(r))&&direction(r)!=="INBOUND");
  const logs=owned?.filter(r=>crmAt(r)<=end);
  const period=logs?.filter(row=>crmAt(row)>=start);
  // A log may fall 90s before midnight and belong to a provider call
  // another 90s earlier. Evaluate uniqueness before trimming the day.
  const matched=matchCalls(context,logs||[],links).filter((_,i)=>at(context[i])>=start);
  const rows=calls.map((call,index)=>{
    const {row,probable,number,contact,ambiguous,incomplete,sameDay}=matched[index];
    const date=at(call),duration=call.durationSeconds??null;
    const rival=!row&&!probable&&!ambiguous&&otherTimes.get(number)?.some(ms=>Math.abs(ms-date)<=windowMs);
    const conflict=rival?"other-owner":matched[index].conflict;
    const sync=!logs?"unknown":row?"logged":probable?"probable":ambiguous||rival?"ambiguous":
      (invalidTime||incomplete||!number&&(!contact||!links))?"unknown":
      date+(duration||0)*1000+10*minute>end?"pending":sameDay?"review":"missing";
    const disposition=row?.properties.hs_call_disposition;
    const status=excerpt(call.state,36)||"Unknown";
    const {answered,basis,lines}=scopeOf(call);
    const quality=evidence(call,row?.properties.hs_call_body||"");
    quality.recording=/^https:\/\//i.test(row?.properties.hs_call_recording_url||"");
    const meetingAt=contact&&bookings?(bookings.get(contact)||[]).find(ts=>ts>date):undefined;
    const meeting=meetingAt?"booked":!contact||!bookings||!creatorMapped?"unknown":"none";
    const localDay=new Date(date+180*minute).toISOString().slice(0,10);
    return {id:key(call),basis,lines,localDay,match:matched[index].match,conflict,
      review:undefined as ReviewState|undefined,at:date,rep,contact:excerpt(call.contactName,70)||"Contact unknown",last4:number.slice(-4),
      contactUrl:contact?hubspotRecordUrl("contact",contact):undefined,status,answered,duration,sync,
      disposition:disposition&&Object.hasOwn(CALL_DISPOSITION_LABELS,disposition)?CALL_DISPOSITION_LABELS[disposition]:undefined,
      meeting,meetingAt,quality};
  });
  const people=new Set<string>(),converted=new Set<string>();
  for(const [i,row] of rows.entries()){
    if(!row.answered||row.meeting==="unknown")continue;
    people.add(matched[i].contact);
    if(row.meeting==="booked")converted.add(matched[i].contact);
  }
  const counted=!!provider&&!!logs;
  return {rep,rows,provider:provider?calls.length:null,crm:period?.length??null,
    noDestination:period?.filter(row=>direction(row)!=="INBOUND"&&!phone(row.properties.hs_call_to_number)).length??null,
    manual:period?.filter(row=>row.properties.hs_object_source_label==="CRM_UI").length??null,
    crmOutbound:period?.filter(row=>direction(row)==="OUTBOUND").length??null,
    crmInbound:period?.filter(row=>direction(row)==="INBOUND").length??null,
    crmUnknown:period?.filter(row=>!["INBOUND","OUTBOUND"].includes(direction(row)||"")).length??null,
    matched:counted?rows.filter(x=>x.sync==="logged").length:null,missing:counted?rows.filter(x=>x.sync==="missing").length:null,
    probable:counted?rows.filter(x=>x.sync==="probable").length:null,
    pending:counted?rows.filter(x=>x.sync==="pending").length:null,
    unresolved:counted?rows.filter(x=>["review","unknown","ambiguous"].includes(x.sync)).length:null,
    answered:provider?rows.filter(r=>r.answered).length:null,negative:provider?rows.filter(x=>x.quality.negative).length:null,
    attributable:provider&&bookings&&creatorMapped?people.size:null,converted:provider&&bookings&&creatorMapped?converted.size:null};
}

export async function qualityReport(days:Span,{crm,calls,status,receipts=readQualityReceipts,reviews=loadReviews}:Dependencies,now=Date.now()){
  const {from,start,end}=range(days,now);
  const warnings:string[]=[];
  async function read<T>(action:()=>Promise<T>,warning:string):Promise<T|null>{
    try{return await action();}catch{warnings.push(warning);return null;}
  }
  function filters(propertyName:string,low=start){
    return [{propertyName,operator:"GTE",value:new Date(low).toISOString()},{propertyName,operator:"LTE",value:new Date(end).toISOString()}];
  }
  const [stored,checkpoint,records,meetings,owners,messages]=await Promise.all([
    read(calls,"Maqsam store unavailable."),
    read(status,"Maqsam import status unavailable."),
    read(()=>crm.searchAll("calls",["hs_timestamp","hubspot_owner_id","hs_object_source_label","hs_call_direction","hs_call_to_number","hs_call_disposition","hs_call_body","hs_call_recording_url"],
      [...filters("hs_timestamp",start-windowMs),{propertyName:"hubspot_owner_id",operator:"IN",values:reps.map(rep=>SDR_OWNERS[rep].ownerId)}]),
      "HubSpot call search unavailable. Sync gaps are unknown."),
    read(()=>crm.searchAll("meetings",["hs_createdate","hs_created_by_user_id","hs_internal_meeting_notes","hs_meeting_outcome"],filters("hs_createdate")),
      "HubSpot meeting search unavailable."),
    read(()=>crm.listOwners(),"HubSpot creator mapping unavailable."),
    read(()=>receipts(start,end),"Message receipts unavailable."),
  ]);
  if(stored&&!stored.length)warnings.push("Maqsam has no stored records. Check the import before relying on totals.");
  const provider=stored?.length?providerCalls(stored,start-2*windowMs,end):null;
  const checkpointTime=time(checkpoint?.updatedAt);
  if(!checkpoint?.caughtUp||!Number.isFinite(checkpointTime)||now-checkpointTime>30*minute||checkpoint.from>from)
    warnings.push("Maqsam import is incomplete or delayed. Only stored calls are included.");
  const unique=records?[...new Map(records.map(row=>[row.id,row])).values()]:null;
  const creators=reps.map(rep=>meetingCreatorId(owners||[],SDR_OWNERS[rep].ownerId));
  const mappings=reps.map((rep,i)=>!!creators[i]&&creators.indexOf(creators[i])===creators.lastIndexOf(creators[i]));
  if(mappings.includes(false))warnings.push("Missing or conflicting creator IDs. Only explicit booking markers can confirm these meetings.");
  const selected=meetings?.flatMap(item=>{
    const p=item.properties,when=time(p.hs_createdate||item.createdAt);
    if(item.archived||!(when>=start&&when<=end)||!["SCHEDULED","COMPLETED","RESCHEDULED"].includes(p.hs_meeting_outcome||""))return [];
    const rep=bookingMarker(p.hs_internal_meeting_notes||"")||reps.find((_,i)=>mappings[i]&&creators[i]===p.hs_created_by_user_id);
    return rep?[{rep,id:item.id,when}]:[];
  });
  async function associations(kind:string,items?:{id:string}[]|null){
    if(!items)return null;
    if(!items.length)return new Map<string,string[]>();
    return read(()=>crm.readAssociations(kind,"contacts",items.map(x=>x.id),{complete:true,allowMissingSources:true}),
      "HubSpot "+kind+" contact links unavailable.");
  }
  const [callLinks,meetingLinks]=await Promise.all([associations("calls",unique),associations("meetings",selected)]);
  const team=reps.map((rep,i)=>{
    const bookings=meetingLinks?new Map<string,number[]>():null;
    for(const item of selected||[]){
      if(rep!==item.rep||!bookings)continue;
      for(const id of meetingLinks?.get(item.id)||[]){
        if(!digits(id))continue;
        const dates=bookings.get(id)||[];
        dates.push(item.when);bookings.set(id,dates);
      }
    }
    if(bookings)for(const dates of bookings.values())dates.sort((a,b)=>a-b);
    return qualityForRep(rep,provider,unique,callLinks,bookings,mappings[i],start,end);
  });
  const rows=team.flatMap(rep=>rep.rows);
  const saved=await read(()=>reviews(rows),"Saved manager reviews unavailable.");
  for(const row of rows)row.review=saved?saved.get(row.id):{unavailable:true};
  if(saved&&rows.some(r=>r.review?.unavailable))warnings.push("Some saved reviews could not be read. Check before scoring.");
  return {days,from,generatedAt:now,checkpoint:Number.isFinite(checkpointTime)?checkpoint?.updatedAt:null,warnings,team,messages};
}
export type QualityReport=Awaited<ReturnType<typeof qualityReport>>;
export type QualityRow=QualityReport["team"][number]["rows"][number];
