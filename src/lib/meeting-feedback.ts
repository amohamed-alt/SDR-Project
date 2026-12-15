import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { openWorkspace, sealWorkspace } from "./workspace-sealed.ts";
import { hubspotRecordUrl } from "./config.ts";

type Crm=Pick<typeof import("./hubspot.ts"),"batchRead"|"readAssociations"|"listOwners">;
type Reader=Pick<Crm,"batchRead"|"readAssociations">;
const id=z.string().regex(/^[1-9]\d{0,19}$/);
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const booking=z.strictObject({id,ownerId:id,owner:z.enum(["marita","daniel"]),person:digest,at:z.number().int().positive(),
 scheduledEnd:z.number().int().positive().optional(),operator:z.enum(["rep","manager"]).optional()});
export type MeetingRef=z.infer<typeof booking>;
export type CheckedMeeting={status:"held"|"noShows"|"changed"|"upcoming";end:number;contactId:string};
export const feedbackInput=z.strictObject({
 key:digest,revision:z.number().int().min(0).max(9999),end:z.number().int().positive(),confirm:z.literal(true),
 decision:z.enum(["pending","qualified","no_need","no_fit","timing","no_next_step"]),
});
type ReviewInput=z.infer<typeof feedbackInput>;
type Feedback={decision:ReviewInput["decision"];revision:number};
export type MeetingReview=Feedback&Pick<ReviewInput,"key"|"end">&{
 status:CheckedMeeting["status"];operator?:MeetingRef["operator"];owner:string;company:string;host:string;contactUrl:string;
};
export type MeetingSummary={rows:MeetingReview[];unverified:number};

const day=86400000;
const sha=(...fields:string[])=>createHash("sha256").update(JSON.stringify(fields)).digest("hex");
const home=(root?:string)=>path.join(root??process.env.SDR_WORKSPACE_DIR??"/app/data/workspace","meeting-feedback-v1");
const keyOf=(x:MeetingRef)=>sha(x.id,x.ownerId,x.owner,x.person);
async function names(folder:string){
 return readdir(folder).catch(e=>{if(e.code==="ENOENT")return [] as string[];throw e;});
}
async function once(filename:string,body:string){
 await mkdir(path.dirname(filename),{recursive:true,mode:0o700});
 try{await writeFile(filename,body,{mode:0o600,flag:"wx"});return true;}
 catch(e){if((e as NodeJS.ErrnoException).code==="EEXIST")return false;throw e;}
}

// Keep one pointer per verified workspace booking, including phone-first bookings.
// No name, email, title, agenda, private feedback or contact ID enters this file.
export async function rememberBooking(input:unknown,root?:string){
 const value=booking.parse(input),key=keyOf(value);
 const created=await once(path.join(home(root),"booked",key),sealWorkspace("booking-"+key,value));
 await once(path.join(home(root),"person",value.person,key),"");
 return created;
}
async function readBooking(key:string,root?:string){
 const raw=await readFile(path.join(home(root),"booked",key),"utf8");
 const value=booking.parse(openWorkspace("booking-"+key,raw));
 if(key!==keyOf(value))throw Error("Invalid booking reference");
 return value;
}
const active=(value:MeetingRef,now:number)=>value.at<=now&&(value.scheduledEnd??value.at)>=now-30*day;
export type InviteNotice={key:string;at:number;end?:number;operator?:MeetingRef["operator"]};

// Only read pointers for a task the current actor is already allowed to invite.
// A receipt is evidence of a past send, never evidence of current availability.
export async function recentInvite(owner:string,contactId:string,root?:string):Promise<InviteNotice|undefined>{
 const person=sha(owner,contactId);
 const keys=await names(path.join(home(root),"person",person));
 const now=Date.now();
 let latest:InviteNotice|undefined;
 for(const key of keys){
   if(!digest.safeParse(key).success)continue;
   const item=await readBooking(key,root);
   if(item.person!==person||item.owner!==owner||!active(item,now))continue;
   if(!latest||latest.at<item.at||(latest.at===item.at&&latest.key<key)){
     latest={key,at:item.at,end:item.scheduledEnd,operator:item.operator};
   }
 }
 return latest;
}

// One server process handles current task scheduling. Hold concurrent clicks
// across tabs while writing, then recheck the durable receipt on each attempt.
const inviting=new Set<string>();
export function holdInvitation(owner:string,contactId:string){
 const key=sha(owner,contactId);
 if(inviting.has(key))return null;
 inviting.add(key);
 let held=true;
 return ()=>{if(held)inviting.delete(key);held=false;};
}

// The review list and hook analytics use the same CRM evidence. Missing,
// reassigned or ambiguous records cannot become completed or failed meetings.
export async function checkMeetings<T extends MeetingRef>(items:T[],crm:Reader,now:number){
 const verified=new Map<T,CheckedMeeting>();
 for(let i=0;i<items.length;i+=75){
  const batch=items.slice(i,i+75),ids=[...new Set(batch.map(x=>x.id))];
  try{
   const [rows,links]=await Promise.all([
    crm.batchRead("meetings",ids,["hs_meeting_end_time","hs_meeting_outcome","hubspot_owner_id"]),
    crm.readAssociations("meetings","contacts",ids,{complete:true,allowMissingSources:true}),
   ]);
   const records=new Map(rows.map(row=>[row.id,row]));
   for(const item of batch){
    const {id,person,ownerId,at,owner}=item,row=records.get(id);
    if(!row||row.archived||row.properties.hubspot_owner_id!==ownerId)continue;
    const contactId=links.get(id)?.find(cid=>sha(owner,cid)===person);
    if(!contactId)continue;
    const outcome=row.properties.hs_meeting_outcome;
    const raw=String(row.properties.hs_meeting_end_time||"");
    const end=/^\d{13}$/.test(raw)?Number(raw):Date.parse(raw);
    if(!Number.isFinite(end)||end<=at)continue;
    let status:CheckedMeeting["status"]|undefined;
    if(outcome==="CANCELED"||outcome==="RESCHEDULED")status="changed";
    else if(end<=now&&outcome==="COMPLETED")status="held";
    else if(end<=now&&outcome==="NO_SHOW")status="noShows";
    else if(end>now&&outcome==="SCHEDULED")status="upcoming";
    if(status)verified.set(item,{status,end,contactId});
   }
  }catch{/* No inferred outcomes on failure. */}
 }
 return verified;
}
const fileKey=(key:string,end:number)=>sha(key,String(end));
const pending:Feedback={decision:"pending",revision:0};
export async function feedbackFor(ref:MeetingRef,end:number,root?:string):Promise<Feedback>{
 const k=fileKey(keyOf(ref),end),dir=path.join(home(root),"reviews",k);
 const latest=(await names(dir)).filter(n=>/^\d{5}$/.test(n)).sort().at(-1);
 if(!latest)return pending;
 const entry=openWorkspace("review-"+k+"-"+latest,await readFile(path.join(dir,latest),"utf8"));
 const {decision}=feedbackInput.pick({decision:true}).parse(entry);
 return {decision,revision:Number(latest)};
}

export async function bookingReviews(crm:Crm,root?:string):Promise<MeetingSummary>{
 const refs:MeetingRef[]=[],now=Date.now();
 let unverified=0;
 const keys=(await names(path.join(home(root),"booked"))).filter(k=>digest.safeParse(k).success);
 for(let i=0;i<keys.length;i+=32){
  await Promise.all(keys.slice(i,i+32).map(async key=>{
   try{const item=await readBooking(key,root);if(active(item,now))refs.push(item)}
   catch{unverified++}
  }));
 }
 const checked=await checkMeetings(refs,crm,now);
 unverified+=refs.length-checked.size;
 const people=new Map<string,string>();
 const ids=[...new Set(Array.from(checked.values(),value=>value.contactId))];
 const owners=checked.size?await crm.listOwners().catch(()=>[]):[];
 for(let i=0;i<ids.length;i+=75){
  const part=await crm.batchRead("contacts",ids.slice(i,i+75),["company"]).catch(()=>[]);
  for(const row of part)if(!row.archived)people.set(row.id,String(row.properties.company||"").slice(0,150));
 }
 const rows:MeetingReview[]=[];
 for(const [item,{contactId,status,end}] of checked){
  const feedback=status==="held"?await feedbackFor(item,end,root):pending;
  const name=owners.find(x=>x.id===item.ownerId)?.name||"";
  rows.push({...feedback,key:keyOf(item),owner:item.owner,operator:item.operator,status,end,
   contactUrl:hubspotRecordUrl("contact",contactId),company:people.get(contactId)||"Linked contact",
   host:name&&!name.includes("@")?name:"Sales host"});
 }
 rows.sort((a,b)=>b.end-a.end);
 return {rows,unverified};
}

// Fresh read-back and an exclusive revision file make stale tabs harmless.
// A change in the meeting end, rep, contact or host invalidates prior feedback.
export async function saveSalesReview(body:unknown,crm:Crm,root?:string){
 const parsed=feedbackInput.safeParse(body);
 if(!parsed.success)return {ok:false};
 const {key,end,decision,revision}=parsed.data;
 const item=await readBooking(key,root).catch(()=>null),now=Date.now();
 if(!item||!active(item,now))return {ok:false};
 const current=(await checkMeetings([item],crm,now)).get(item);
 if(!current||current.status!=="held"||end!==current.end)return {ok:false};
 const existing=await feedbackFor(item,end,root);
 if(existing.revision!==revision)return {ok:false};
 const k=fileKey(key,end),next=String(revision+1).padStart(5,"0");
 const record=sealWorkspace("review-"+k+"-"+next,{decision});
 return {ok:await once(path.join(home(root),"reviews",k,next),record)};
}
