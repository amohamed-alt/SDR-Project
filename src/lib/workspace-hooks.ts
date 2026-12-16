import {companyWindows,emptyCompany,type CompanySummary,type SendStamp} from "./hook-company.ts";
import {createHash} from "node:crypto";
import path from "node:path";
import {mkdir,readdir,readFile,writeFile} from "node:fs/promises";
import {marketCode,withSender,type DraftSet,type OutreachLanguage} from "./outreach-copy.ts";
import {openWorkspace,sealWorkspace} from "./workspace-sealed.ts";
import {replyDraft} from "./draft-asks.ts";
import {checkMeetings,feedbackFor,rememberBooking,type MeetingRef} from "./meeting-feedback.ts";
import {caseIds,type ExampleId} from "./conversation-examples.ts";
import {bindReplyEvidence,readLabel} from "./reply-evidence.ts";
import {emptyEvidence,type ReplyEvidence} from "./reply-options.ts";
import {copyAngle} from "./workspace-copy-angles.ts";
import {confirmedCta, type CtaArm} from "./cta-test.ts";
import {captureTrigger} from "./trigger-capture.ts";
import type {TriggerStamp} from "./trigger-snapshot.ts";
import type {WorkspaceTask} from "./workspace-task-types.ts";

const channels=["email","whatsapp","linkedin"] as const;
type Channel=typeof channels[number];
type Variant={ctaV1?:CtaArm;example?:ExampleId;label:string;lang:string;market:string;sector:string;news:boolean};
type Touch=Variant&SendStamp&{account?:string;operator?:"rep"|"manager";channel:Channel;person:string;owner:string;trigger?:TriggerStamp};
type MeetingLink={companyId?:string;id:string;ownerId:string;scheduledEnd?:number;operator?:MeetingRef["operator"]};
type Crm=Pick<typeof import("./hubspot.ts"),"batchRead"|"readAssociations">;
type Outcome="held"|"upcoming"|"changed"|"noShows"|"unverified";
export type HookRow=Omit<Touch,"at"|"person"|"account"|"firm"|"trigger">&Record<Outcome,number>&{
  companies?:CompanySummary;
  evidence?:ReturnType<typeof emptyEvidence>;
  people:number;sent:number;replies:number;positive:number;meetings:number;fullWindow:number;qualified:number;notQualified:number;
};
const day=86400000;
const sha=(...args:string[])=>createHash("sha256").update(JSON.stringify(args)).digest("hex");
const folder=(root?:string)=>path.join(root??process.env.SDR_WORKSPACE_DIR??"/app/data/workspace","hooks-v1");
// Index by company as well as contact where available. Keep the legacy
// namespace readable only for equally unscoped events.
const accountKey=(owner:string,cid:string,company?:string)=>company?sha("account",owner,cid,company):undefined;
const key=(owner:string,id:string,cid:string,c:Channel,body:string,subject?:string,company?:string)=>
 sha(owner,id,cid,...(company?["account",company]:[]),c,body.trim().replace(/\r\n/g,"\n"),c==="email"?subject?.trim()||"":"");
async function save(file:string,data:object,once=false){
 await mkdir(path.dirname(file),{recursive:true,mode:0o700});
 try{await writeFile(file,JSON.stringify(data),{mode:0o600,flag:once?"wx":"w"});return true}
 catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;return false;}
}
async function read<T>(file:string):Promise<T|null>{
 try{return JSON.parse(await readFile(file,"utf8")) as T}
 catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return null;throw e;}
}
type Result={questions?:import("./draft-asks.ts").ReplyQuestions;caseId?:ExampleId;suggestedExample?:ExampleId;source?:unknown;draft:DraftSet;angle?:number;local?:boolean;localChannels?:readonly string[];newsChannels?:readonly string[]};
// The key is bound to the actual text, including the subject, and to this recipient.
// Never persist the message, recipient details, or the provider's raw response here.
export async function rememberDraft(t:Pick<WorkspaceTask,"owner"|"id"|"contactId"|"country"|"sector">&Partial<Pick<WorkspaceTask,"companyId">>,lang:OutreachLanguage,r:Result,root?:string){
 if(!t.contactId||r.local)return;
 const label=copyAngle(t.owner,r.angle).angleLabel;
 const hint=r.caseId??r.suggestedExample;
 const exercise=hint&&caseIds.includes(hint)?hint:undefined;
 const done=new Set<string>();
 const reply=replyDraft(t,lang,r.draft,r.questions,exercise);
 for(const option of [r.draft,reply])for(const draft of [option,withSender(option,t.owner,lang,"abdullah")]){
  for(const c of channels){
   if(!draft[c]||r.localChannels?.includes(c)||r.newsChannels?.includes(c))continue;
   const k=key(t.owner,t.id,t.contactId,c,draft[c],draft.subject,t.companyId);
   if(done.has(k))continue;
   done.add(k);
   const goal=reply[c]===r.draft[c]?"":option===reply?" · Reply":" · Meeting";
   const variant:Variant={example:exercise,label:label+goal,lang,market:marketCode(t.country),sector:t.sector||"unknown",news:!!r.source};
   await save(path.join(folder(root),"variants",k),variant);
  }
 }
}
type Message={companyId?:string;taskId:string;contactId:string;channel:Channel;body:string;subject?:string;ctaTest?:string|null};
type ConnectedCall={channel:"call";taskId:string;contactId:string;companyId:string;activityId:string;body:string;at:number};
export async function trackTouch(owner:string,m:Message|ConnectedCall,root?:string,delegated:boolean|null=false,task?:WorkspaceTask|null){
 if(m.channel==="call"){
   const at=m.at,base=folder(root),account=accountKey(owner,m.contactId,m.companyId);
   if(!account||!task||task.owner!==owner||task.id!==m.taskId||task.contactId!==m.contactId||task.companyId!==m.companyId||
      !/^[1-9]\d{0,19}$/.test(m.activityId)||!Number.isSafeInteger(at)||at<=0||at>Date.now()+1000)return;
   const k=sha("confirmed-call-v1",owner,m.activityId),person=sha(owner,m.contactId);
   const trigger=await captureTrigger(owner,m,task,at,root);
   const row={account,firm:sha("company-v1",m.companyId),operator:delegated===null?undefined:delegated?"manager":"rep",at,person,owner,channel:m.channel,trigger};
   // Logged calls have their own directory. Never count them in written-message reports.
   if(!await save(path.join(base,"connected",k),row,true))return;
   const pointer=path.join(base,"latest",account,"call");
   const existing=await read<{at?:number}>(pointer);
   if(!existing?.at||existing.at<at)await save(pointer,{k,at});
   return;
 }
 const k=key(owner,m.taskId,m.contactId,m.channel,m.body,m.subject,m.companyId),base=folder(root);
 const test=confirmedCta(owner,m);
 const variant:Variant=test?
  {ctaV1:test.arm,label:"Email CTA v1 · "+test.arm,lang:test.lang,market:"",sector:"",news:false}:
  await read<Variant>(path.join(base,"variants",k))||
  {label:"Edited or local",lang:/[\u0600-\u06ff]/.test(m.body)?"ar":"en",market:"",sector:"",news:false};
 const person=sha(owner,m.contactId),account=accountKey(owner,m.contactId,m.companyId);
 // A separate, server-only key can recognize repeated outreach across
 // products and owners. It never participates in CRM reply attribution.
 const firm=m.companyId&&/^[1-9]\d{0,19}$/.test(m.companyId)?sha("company-v1",m.companyId):undefined;
 const at=Date.now();
 const trigger=await captureTrigger(owner,m,task,at,root);
 const row:Touch={...variant,account,firm,operator:delegated?"manager":"rep",at,person,owner,channel:m.channel,...(trigger?{trigger}:{})};
 if(!await save(path.join(base,"sent",k),row,true))return;
 await save(path.join(base,"latest",account??person,m.channel),{k});
}
// A pause without a matched touch is not evidence for any angle. Keep
// one flag per list/contact per day and no message or CRM IDs.
type Unmatched={at:number;reason:"unknown"|"noSend"};
async function noteUnmatched(base:string,person:string,channel?:Channel){
 const event:Unmatched={at:Date.now(),reason:channel?"noSend":"unknown"};
 const dayKey=Math.floor(event.at/day);
 await save(path.join(base,"unmatched",person+"."+dayKey),event,true);
 return false;
}
export async function unmatchedReplies(root?:string){
 const dir=path.join(folder(root),"unmatched"),now=Date.now();
 const people=new Map<string,Unmatched>();
 for(const filename of await names(dir)){
   const key=filename.match(/^([a-f0-9]{64})\.(\d+)$/);
   if(!key||Number(key[2])<Math.floor((now-30*day)/day))continue;
   const entry=await read<Unmatched>(path.join(dir,filename));
   if(!entry||entry.at>now||entry.at<now-30*day||people.has(key[1])&&people.get(key[1])!.at>=entry.at)continue;
   people.set(key[1],entry);
 }
 const unknown=Array.from(people.values()).filter(x=>x.reason==="unknown").length;
 return {people:people.size,unknown,noSend:people.size-unknown};
}
export async function trackOutcome(owner:string,contactId:string,outcome:"reply"|"positive"|"meeting",channel?:Channel,root?:string,meeting?:MeetingLink,reply?:{companyId:string;at:number}){
 const base=folder(root),person=sha(owner,contactId);
 if(outcome!=="meeting"&&!channel)return noteUnmatched(base,person);
 if(outcome==="meeting"&&meeting&&validLink(meeting)){
   await rememberBooking({id:meeting.id,ownerId:meeting.ownerId,owner,person,at:Date.now(),scheduledEnd:meeting.scheduledEnd,operator:meeting.operator},root).catch(()=>{});
 }
 const account=accountKey(owner,contactId,outcome==="meeting"?meeting?.companyId:reply?.companyId);
 let pack:ReplyEvidence["pack"];
 const reported=outcome!=="meeting"&&reply?Math.min(Date.now(),reply.at):Date.now();
 let latest="",at=reported-14*day;
 // A later confirmed conversation takes precedence over a written message
 // for a booking only. Replies still match the actual reported channel.
 const eligible:readonly (Channel|"call")[]=channel?[channel]:outcome==="meeting"?["call",...channels]:channels;
 for(const c of eligible){
  const link=await read<{k:string}>(path.join(base,"latest",account??person,c));
  if(!link||!/^[a-f0-9]{64}$/.test(link.k))continue;
  const row=await read<Omit<Touch,"channel">&{channel:Channel|"call"}>(path.join(base,c==="call"?"connected":"sent",link.k));
  if(row&&row.person===person&&row.account===account&&row.channel===c&&row.owner===owner&&row.at>at&&row.at<=reported){
    at=row.at;latest=link.k;
    pack=row.example&&caseIds.includes(row.example)&&(row.lang==="en"||row.lang==="ar")
      ?{example:row.example,language:row.lang}:undefined;
  }
 }
 // Freeze the first association even when there was no written message.
 // A duplicate notification after a later send must never award it a booking.
 if(outcome==="meeting"&&meeting&&validLink(meeting)){
   const slot=path.join(base,"bookings",sha("booking",meeting.id));
   if(!await save(slot,{k:latest},true)){
     const existing=await read<{k:string}>(slot);
     return !!existing?.k&&existing.k===latest;
   }
 }
 if(!latest)return outcome==="meeting"?false:noteUnmatched(base,person,channel);
 // A message earns at most one booking. Keep its original verified identity
 // encrypted, with no subject, attendee, contact or notes in the attribution file.
 const event:{at:number;link?:string}={at:Date.now()};
 if(outcome==="meeting"&&meeting&&validLink(meeting)){
   try{event.link=sealWorkspace("hook-meeting:"+latest,{id:meeting.id,ownerId:meeting.ownerId})}
   catch{/* An unavailable storage key must never turn an issued invite into a retry. */}
 }
 await save(path.join(base,"outcomes",latest+"."+outcome),event,true);
 if(outcome!=="meeting"&&channel&&reply){
   await bindReplyEvidence({owner,contactId,companyId:reply.companyId},reply.at,{k:latest,channel,pack},root).catch(()=>{});
 }
 return true;
}
const names=(dir:string)=>readdir(dir).catch(e=>{if(e.code==="ENOENT")return [] as string[];throw e});
function validLink(value:unknown):value is MeetingLink{
 const ref=value as MeetingLink;
 const id=(v:unknown)=>typeof v==="string"&&/^[1-9]\d{0,19}$/.test(v);
 return !!ref&&id(ref.id)&&id(ref.ownerId);
}
type Booking=MeetingRef&{stats:HookRow};

async function verifyBookings(bookings:Booking[],crm:Crm,now:number,root?:string){
 const checked=await checkMeetings(bookings,crm,now);
 for(const [booking,{status,end}] of checked){
    const {stats}=booking;
    stats[status]++;stats.unverified--;
    if(status==="held"){
     const result=await feedbackFor(booking,end,root).catch(()=>null);
     if(result?.decision==="qualified")stats.qualified++;
     else if(result&&result.decision!=="pending")stats.notQualified++;
    }
 }
}
export async function hookReport(root?:string,crm?:Crm,fullWindow=false,singleOnly=false){
 const now=Date.now(),bookings:Booking[]=[];
 const base=folder(root),sent=path.join(base,"sent");
 const keys=await names(sent),outcomes=new Set(await names(path.join(base,"outcomes")));
 const group=new Map<string,HookRow>(),people=new Map<string,Set<string>>(),firms=new Map<string,Set<string>>();
 const stamps:SendStamp[]=[],active:{k:string;row:Touch}[]=[];
 for(let i=0;i<keys.length;i+=48){
   await Promise.all(keys.slice(i,i+48).filter(k=>/^[a-f0-9]{64}$/.test(k)).map(async k=>{
    const row=await read<Touch>(path.join(sent,k));
    if(!row||!Number.isFinite(row.at)||row.at>now)return;
    stamps.push({at:row.at,firm:row.firm});
    if(row.at>=now-30*day&&(!fullWindow||row.at<=now-14*day))active.push({k,row});
   }));
 }
 const status=companyWindows(stamps,now);
 for(let i=0;i<active.length;i+=48){
   await Promise.all(active.slice(i,i+48).map(async ({k,row})=>{
    const coverage=status(row);
    if(singleOnly&&coverage!=="single")return;
    const mature=row.at<=now-14*day;
    const {label,lang,news,channel,owner,market,sector,example,operator,ctaV1}=row;
    const id=sha(label,lang,String(news),channel,owner,market,sector,example||"",operator||"");
    const stats:HookRow=group.get(id)??{evidence:emptyEvidence(),...(ctaV1?{ctaV1}:{}),label,lang,news,channel,owner,market,sector,example,operator,people:0,sent:0,replies:0,positive:0,meetings:0,
      held:0,qualified:0,notQualified:0,upcoming:0,changed:0,noShows:0,unverified:0,fullWindow:0};
    const accounts=firms.get(id)??new Set<string>();
    if(row.firm&&/^[a-f0-9]{64}$/.test(row.firm))accounts.add(row.firm);
    firms.set(id,accounts);
    const summary=stats.companies??=emptyCompany();
    summary.known=accounts.size;
    summary[coverage]++;
    const recipients=people.get(id)??new Set<string>();
    if(row.person)recipients.add(row.person);
    people.set(id,recipients);
    stats.people=recipients.size;
    stats.sent++;
    if(mature)stats.fullWindow++;
    const positive=outcomes.has(k+".positive");
    if(positive||outcomes.has(k+".reply"))stats.replies++;
    if(positive)stats.positive++;
    group.set(id,stats);
    if(positive||outcomes.has(k+".reply")){
      const record=await readLabel(k,root).catch(()=>null);
      (stats.evidence??=emptyEvidence())[record?.value??"unknown"]++;
    }
    if(outcomes.has(k+".meeting")){
     stats.meetings++;stats.unverified++;
     if(!crm)return;
     try{
      const entry=await read<{at:number;link?:string}>(path.join(base,"outcomes",k+".meeting"));
      if(!entry?.link||!(entry.at>=row.at&&entry.at<=now))return;
      const link=openWorkspace("hook-meeting:"+k,entry.link);
      if(validLink(link)&&(owner==="daniel"||owner==="marita"))bookings.push({...link,owner,person:row.person,stats,at:entry.at});
     }catch{/* Keep old, unreadable or unlinked invitations in Check. */}
    }
   }));
 }
 if(crm)await verifyBookings(bookings,crm,now,root);
 return Array.from(group.values()).sort((a,b)=>a.owner.localeCompare(b.owner)||a.label.localeCompare(b.label)||
   a.channel.localeCompare(b.channel)||a.lang.localeCompare(b.lang)||String(a.market).localeCompare(String(b.market))||
   (a.example||"").localeCompare(b.example||"")||(a.operator||"").localeCompare(b.operator||"")||
   String(a.sector).localeCompare(String(b.sector))||Number(a.news)-Number(b.news));
}
