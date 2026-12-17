import {z} from "zod";
import {BOOKING_MEETING_SOURCES,CONNECTED_CALL_DISPOSITION} from "./config.ts";
import {bookingMarker} from "./handoff-attribution.ts";
import {maqsamPhone} from "./maqsam-phone.ts";
import {meetingCreatorId} from "./owner-attribution.ts";
import {CALL_TARGET} from "./outreach-copy.ts";
import {phonePrice} from "./phone-lookup.ts";
import {briefCallSamples} from "./quality-monitor.ts";
import {SDR_OWNERS} from "./sdr-owners.ts";
import type {MaqsamCallRecord} from "./maqsam-types.ts";
import type {HubSpotRecord,HubSpotOwner} from "./types.ts";
import type {HookRow} from "./workspace-hooks.ts";
import type {PhoneLedger} from "./phone-ledger.ts";

const reps=["marita","daniel"] as const;
type Rep=typeof reps[number];
type Reader=Pick<typeof import("./hubspot.ts"),"searchAll"|"readAssociations"|"listOwners">;
type Calls=ReturnType<typeof briefCallSamples>;
type Sources={
  crm:Reader;
  calls:()=>Promise<MaqsamCallRecord[]>;
  status:()=>Promise<{from:string;caughtUp:boolean;updatedAt:string}|null>;
  phones:PhoneLedger["briefMatches"];
  hooks:()=>Promise<HookRow[]>;
};
const hour=3600_000,day=24*hour;
export const briefDay=(at:number)=>new Date(at+3*hour).toISOString().slice(0,10);
const at=(value?:string|null)=>/^\d{13}$/.test(value||"")?Number(value):Date.parse(value||"");
const distinct=(rows:HubSpotRecord[])=>[...new Map(rows.filter(r=>r.id&&!r.archived).map(r=>[r.id,r])).values()];
async function available<T>(load:()=>T|Promise<T>){
  try{return await load()}catch{return null}
}

// Align the meeting day with the booking time, not the appointment. A calendar
// sync and a manually recorded outcome for the same slot count only once.
function bookings(rows:HubSpotRecord[],links:Map<string,string[]>,owners:HubSpotOwner[],start:number,now:number){
  const creators=reps.map(key=>meetingCreatorId(owners,SDR_OWNERS[key].ownerId));
  if(!creators[0]||!creators[1]||creators[0]===creators[1])return null;
  const groups=new Map<string,HubSpotRecord[]>();
  for(const row of distinct(rows)){
    const p=row.properties,created=at(p.hs_createdate||row.createdAt);
    const slot=at(p.hs_meeting_start_time||p.hs_timestamp);
    if(!(created>=start&&created<=now)||created>slot)continue;
    const people=[...new Set(links.get(row.id))].sort().join(",");
    const key=people&&Number.isFinite(slot)?people+"/"+Math.floor(slot/hour):"record/"+row.id;
    const list=groups.get(key)||[];
    list.push(row);groups.set(key,list);
  }
  return [...groups.values()].flatMap(group=>{
    const row=group.find(r=>BOOKING_MEETING_SOURCES.has(r.properties.hs_meeting_source||""))??group[0];
    const markers=new Set(group.map(r=>bookingMarker(r.properties.hs_internal_meeting_notes||"")).filter(Boolean));
    if(markers.size>1)return [];
    const owner=[...markers][0]??reps.find((_,i)=>creators[i]===row.properties.hs_created_by_user_id);
    if(!owner)return [];
    return [{owner,created:at(row.properties.hs_createdate||row.createdAt),people:links.get(row.id)||[]}];
  });
}

// Suggest a test window only with comparable samples, using completed days.
// Multiple redials to one number on the same day and hour count only once.
function bestHour(calls:Calls,start:number){
  const seen=new Set<string>();
  const counts=Array.from({length:24},(_,hour)=>({hour,days:new Set<string>(),people:new Set<string>(),answered:0,dials:0}));
  for(const c of [...calls].reverse()){
    if(c.at>=start||!c.phone)continue;
    const slot=counts[new Date(c.at+3*hour).getUTCHours()];
    const stamp=briefDay(c.at),key=stamp+"/"+slot.hour+"/"+c.phone;
    if(seen.has(key))continue;
    seen.add(key);slot.days.add(stamp);slot.people.add(c.phone);slot.dials++;
    if(c.answered)slot.answered++;
  }
  const sample=counts.filter(s=>s.dials>=20&&s.days.size>=3&&s.people.size>=10)
    .sort((a,b)=>b.answered/b.dials-a.answered/a.dials||b.dials-a.dials);
  if(sample.length<2||!sample[0].answered||sample[0].answered*sample[1].dials===sample[1].answered*sample[0].dials)return null;
  const {hour:h,dials,answered}=sample[0];
  return {hour:h,dials,answered};
}

function marketHours(calls:Calls,start:number){
  const markets={"+966":"Saudi Arabia","+971":"UAE","+20":"Egypt","+974":"Qatar","+965":"Kuwait",
    "+973":"Bahrain","+968":"Oman","+962":"Jordan","+961":"Lebanon"};
  return Object.entries(markets).flatMap(([code,market])=>{
    const sample=bestHour(calls.filter(c=>c.phone.startsWith(code)),start);
    return sample?[{market,...sample}]:[];
  });
}

function hookSummary(rows:HookRow[]){
  const tracked=rows.filter(r=>(r.owner==="daniel"||r.owner==="marita")&&r.operator==="rep");
  const sum=(key:"sent"|"replies"|"positive"|"meetings"|"held"|"noShows"|"unverified")=>tracked.reduce((t,r)=>t+r[key],0);
  // Display an example with volume and evidence. This is an association, not a causal ranking.
  const sample=tracked.filter(r=>r.label!=="Edited or local"&&r.people>=10&&r.meetings>0&&r.fullWindow===r.sent&&r.companies?.single===r.sent)
    .sort((a,b)=>b.held-a.held||b.meetings-a.meetings||b.positive-a.positive)[0];
  return {
    counts:{sent:sum("sent"),replies:sum("replies"),positive:sum("positive"),meetings:sum("meetings"),
      held:sum("held"),noShows:sum("noShows"),unverified:sum("unverified")},
    sample:sample?{label:sample.label,channel:sample.channel,sent:sample.sent,positive:sample.positive,meetings:sample.meetings,held:sample.held}:null,
  };
}

// The scheduled read is a strict whitelist. Its fixed pair is [Marita, Daniel].
// No contact details, record links, hook labels or free text are on this surface.
const count=z.number().int().nonnegative();
const metric=count.nullable();
const row=z.object({
  target:count,dials:metric,answered:metric,logged:metric,connected:metric,booked:metric,
  negative:metric,timing:metric,preference:metric,
  lemlist:z.object({found:count,credits:count,dialed:metric,answered:metric,booked:metric}).nullable(),
  bestHour:z.object({hour:count.max(23),dials:count,answered:count}).nullable(),
});
const scheduled=z.object({
  day:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),generatedAt:count,maqsamCurrent:z.boolean(),
  team:z.tuple([row,row]),
  hooks30:z.object({sent:count,replies:count,positive:count,meetings:count,held:count,noShows:count,unverified:count}).nullable(),
  monthly:z.object({month:z.string().regex(/^\d{4}-\d{2}$/),usedUsd:z.number().nonnegative(),
    limitUsd:z.number().nonnegative(),availableUsd:z.number().nonnegative(),heldUsd:z.number().nonnegative(),blocked:z.boolean()}).nullable(),
});
export function scheduledBrief(brief:unknown){return scheduled.parse(brief)}
export type ManagerBrief=z.infer<typeof scheduled>&{
  example:ReturnType<typeof hookSummary>["sample"];
  detail:{markets:ReturnType<typeof marketHours>;lemlistConnected:number|null}[];
};

export async function managerBrief({crm,calls,status,phones,hooks}:Sources,monthly:unknown,now=Date.now()):Promise<ManagerBrief>{
  const today=briefDay(now),start=Date.parse(today+"T00:00:00+03:00"),since=start-28*day;
  const bounds=(propertyName:string)=>[
    {propertyName,operator:"GTE",value:new Date(start).toISOString()},
    {propertyName,operator:"LTE",value:new Date(now).toISOString()},
  ];
  const [provider,checkpoint,ledger,history,records,bookingsToday]=await Promise.all([
    available(async()=>{const all=await calls();return all.length?briefCallSamples(all,since,start,now):null}),
    available(status),available(phones),available(async()=>hookSummary(await hooks())),
    available(async()=>distinct(await crm.searchAll("calls",["hs_timestamp","hubspot_owner_id","hs_call_disposition","hs_call_to_number","hs_call_direction"],
      [...bounds("hs_timestamp"),{propertyName:"hubspot_owner_id",operator:"IN",values:reps.map(k=>SDR_OWNERS[k].ownerId)}]))
      .filter(r=>at(r.properties.hs_timestamp)>=start&&at(r.properties.hs_timestamp)<=now)),
    available(async()=>{
      const meetings=await crm.searchAll("meetings",["hs_createdate","hs_created_by_user_id","hs_internal_meeting_notes","hs_meeting_start_time",
        "hs_timestamp","hs_meeting_source"],bounds("hs_createdate"));
      if(!meetings.length)return [];
      const links=await crm.readAssociations("meetings","contacts",meetings.map(m=>m.id),{complete:true,allowMissingSources:true});
      return bookings(meetings,links,await crm.listOwners(),start,now);
    }),
  ]);
  const current=!!provider&&!!checkpoint?.caughtUp&&checkpoint.from<=today&&Math.abs(now-at(checkpoint.updatedAt))<hour/2;
  const detail:ManagerBrief["detail"]=[];
  const team=reps.map((rep:Rep)=>{
    const all=provider?.filter(c=>c.owner===rep);
    const recent=all?.filter(c=>c.at>=start);
    const logs=records?.filter(r=>r.properties.hubspot_owner_id===SDR_OWNERS[rep].ownerId);
    const booked=bookingsToday?.filter(item=>item.owner===rep);
    const saved=ledger?.filter(r=>r.owner===rep&&r.started<=now);
    const found=saved?.filter(r=>r.started>=start).length??0;
    const completeHistory=current&&checkpoint&&checkpoint.from<=briefDay(since)&&all;
    const savedTimes=new Map<string,number>();
    for(const item of saved||[])savedTimes.set(item.phone,Math.min(item.started,savedTimes.get(item.phone)??Infinity));
    const matches=recent?.filter(c=>c.phone&&(savedTimes.get(c.phone)??Infinity)<=c.at);
    const connected=logs?.filter(r=>r.properties.hs_call_disposition===CONNECTED_CALL_DISPOSITION);
    const destinations=connected?.filter(r=>r.properties.hs_call_direction?.trim().toUpperCase()!=="INBOUND")
      .map(({properties:p})=>{
        const raw=p.hs_call_to_number?.trim()||"";
        const number=maqsamPhone(/^[1-9]\d{7,14}$/.test(raw)?"+"+raw:raw);
        return p.hs_call_direction?.trim().toUpperCase()==="OUTBOUND"&&number?{number,at:at(p.hs_timestamp)}:null;
      });
    const lemlistConnected=destinations&&saved&&!destinations.includes(null)?new Set(destinations.flatMap(item=>
      item&&(savedTimes.get(item.number)??Infinity)<=item.at?[item.number]:[])).size:null;
    detail.push({markets:completeHistory?marketHours(completeHistory,start):[],lemlistConnected});
    const numbers=matches?new Set(matches.map(c=>c.phone)):null;
    const answered=matches?new Set(matches.filter(c=>c.answered).map(c=>c.phone)):null;
    const bookedNumbers=matches&&booked?new Set(matches.filter(c=>c.answered&&c.contact&&
      booked.some(b=>b.created>c.at&&b.people.includes(c.contact))).map(c=>c.phone)):null;
    return {
      target:CALL_TARGET,dials:recent?.length??null,answered:recent?.filter(c=>c.answered).length??null,
      logged:logs?.length??null,connected:connected?.length??null,
      booked:booked?.length??null,negative:recent?.filter(c=>c.negative).length??null,
      timing:recent?.filter(c=>c.cue==="Timing").length??null,preference:recent?.filter(c=>c.cue==="Contact preference").length??null,
      bestHour:completeHistory?bestHour(completeHistory,start):null,
      lemlist:saved?{found,credits:found*phonePrice,dialed:numbers?.size??null,answered:answered?.size??null,booked:bookedNumbers?.size??null}:null,
    };
  });
  const money=scheduled.shape.monthly.safeParse(monthly);
  const brief=scheduledBrief({day:today,generatedAt:now,maqsamCurrent:current,team,hooks30:history?.counts??null,
    monthly:money.success&&money.data?.month===today.slice(0,7)?money.data:null});
  return {...brief,example:history?.sample??null,detail};
}
