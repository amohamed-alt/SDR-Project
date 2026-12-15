import {createHash} from "node:crypto";
import path from "node:path";
import {mkdir,readdir,readFile,writeFile} from "node:fs/promises";
import {marketCode,withSender,type DraftSet,type OutreachLanguage} from "./outreach-copy.ts";
import {copyAngle} from "./workspace-copy-angles.ts";
import type {WorkspaceTask} from "./workspace-task-types.ts";

const channels=["email","whatsapp","linkedin"] as const;
type Channel=typeof channels[number];
type Variant={label:string;lang:string;market:string;sector:string;news:boolean};
type Touch=Variant&{at:number;channel:Channel;person:string;owner:string};
export type HookRow=Omit<Touch,"at"|"person">&{sent:number;replies:number;positive:number;meetings:number};
const day=86400000;
const sha=(...args:string[])=>createHash("sha256").update(JSON.stringify(args)).digest("hex");
const folder=(root?:string)=>path.join(root??process.env.SDR_WORKSPACE_DIR??"/app/data/workspace","hooks-v1");
const key=(owner:string,id:string,cid:string,c:Channel,body:string,subject?:string)=>
 sha(owner,id,cid,c,body.trim().replace(/\r\n/g,"\n"),c==="email"?subject?.trim()||"":"");
async function save(file:string,data:object,once=false){
 await mkdir(path.dirname(file),{recursive:true,mode:0o700});
 try{await writeFile(file,JSON.stringify(data),{mode:0o600,flag:once?"wx":"w"})}
 catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;}
}
async function read<T>(file:string):Promise<T|null>{
 try{return JSON.parse(await readFile(file,"utf8")) as T}
 catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return null;throw e;}
}
type Result={source?:unknown;draft:DraftSet;angle?:number;local?:boolean;localChannels?:readonly string[];newsChannels?:readonly string[]};
// The key is bound to the actual text, including the subject, and to this recipient.
// Never persist the message, recipient details, or the provider's raw response here.
export async function rememberDraft(t:Pick<WorkspaceTask,"owner"|"id"|"contactId"|"country"|"sector">,lang:OutreachLanguage,r:Result,root?:string){
 if(!t.contactId||r.local)return;
 const label=copyAngle(t.owner,r.angle).angleLabel;
 const done=new Set<string>();
 for(const draft of [r.draft,withSender(r.draft,t.owner,lang,"abdullah")]){
  for(const c of channels){
   if(!draft[c]||r.localChannels?.includes(c))continue;
   const k=key(t.owner,t.id,t.contactId,c,draft[c],draft.subject);
   if(done.has(k))continue;
   done.add(k);
   const variant:Variant={label,lang,market:marketCode(t.country),sector:t.sector||"unknown",news:!!r.source||!!r.newsChannels?.includes(c)};
   await save(path.join(folder(root),"variants",k),variant);
  }
 }
}
type Message={taskId:string;contactId:string;channel:Channel;body:string;subject?:string};
export async function trackTouch(owner:string,m:Message,root?:string){
 const k=key(owner,m.taskId,m.contactId,m.channel,m.body,m.subject),base=folder(root);
 const variant=await read<Variant>(path.join(base,"variants",k))||
  {label:"Edited or local",lang:/[\u0600-\u06ff]/.test(m.body)?"ar":"en",market:"",sector:"",news:false};
 const person=sha(owner,m.contactId);
 const row:Touch={...variant,at:Date.now(),person,owner,channel:m.channel};
 await save(path.join(base,"sent",k),row,true);
 await save(path.join(base,"latest",person,m.channel),{k});
}
export async function trackOutcome(owner:string,contactId:string,outcome:"reply"|"positive"|"meeting",channel?:Channel,root?:string){
 const base=folder(root),person=sha(owner,contactId);
 let latest="",at=Date.now()-14*day;
 for(const c of channel?[channel]:channels){
  const link=await read<{k:string}>(path.join(base,"latest",person,c));
  if(!link||!/^[a-f0-9]{64}$/.test(link.k))continue;
  const row=await read<Touch>(path.join(base,"sent",link.k));
  if(row&&row.person===person&&row.channel===c&&row.owner===owner&&row.at>at&&row.at<=Date.now()){
    at=row.at;latest=link.k;
  }
 }
 if(!latest)return false;
 await save(path.join(base,"outcomes",latest+"."+outcome),{at:Date.now()},true);
 return true;
}
const names=(dir:string)=>readdir(dir).catch(e=>{if(e.code==="ENOENT")return [] as string[];throw e});
export async function hookReport(root?:string){
 const base=folder(root),sent=path.join(base,"sent");
 const keys=await names(sent),outcomes=new Set(await names(path.join(base,"outcomes")));
 const group=new Map<string,HookRow>();
 for(let i=0;i<keys.length;i+=48){
   await Promise.all(keys.slice(i,i+48).filter(k=>/^[a-f0-9]{64}$/.test(k)).map(async k=>{
    const row=await read<Touch>(path.join(sent,k));
    if(!row||row.at<Date.now()-30*day||row.at>Date.now())return;
    const {label,lang,news,channel,owner,market,sector}=row;
    const id=sha(label,lang,String(news),channel,owner,market,sector);
    const stats=group.get(id)??{label,lang,news,channel,owner,market,sector,sent:0,replies:0,positive:0,meetings:0};
    stats.sent++;
    const positive=outcomes.has(k+".positive");
    if(positive||outcomes.has(k+".reply"))stats.replies++;
    if(positive)stats.positive++;
    if(outcomes.has(k+".meeting"))stats.meetings++;
    group.set(id,stats);
   }));
 }
 return Array.from(group.values()).sort((a,b)=>b.meetings-a.meetings||b.positive-a.positive||b.replies-a.replies||b.sent-a.sent);
}
