import {createHash,randomBytes} from "node:crypto";
import {mkdir,readdir,writeFile} from "node:fs/promises";
import path from "node:path";
import type {SdrKey} from "./sdr-owners.ts";
import type {Channel} from "./outreach-copy.ts";
import {contactChannels, type StopKeys} from "./channel-preferences.ts";

// Explicit choices follow the CRM person across companies and queue owners.
// Keep the legacy unprefixed receipts as global stops. Several channel choices
// can be recorded in one exclusive file creation, then reviewed individually.
type Scope=Channel|"all";
type Actor=SdrKey|"manager";
const folder=(contactId:string)=>path.join(process.env.SDR_WORKSPACE_DIR||"/app/data/workspace","contact-stops",
 createHash("sha256").update("contact:"+contactId).digest("hex"));
const valid=/^[a-f0-9]{32}$/;
const isChannel=(v:string):v is Channel=>contactChannels.some(channel=>channel===v);
const cleared=(scope:Scope,key:string)=>(scope==="all"?"":scope+"-")+key+".cleared";
export async function contactStops(contactId:string):Promise<StopKeys&{all?:string}>{
 const out:StopKeys&{all?:string}={};
 if(!contactId)return out;
 const files=await readdir(folder(contactId)).catch(e=>{if(e.code==="ENOENT")return [] as string[];throw e});
 const names=new Set(files);
 for(const name of files.sort()){
  const [prefix,last]=name.split("-");
  const key=last??prefix;
  if(!valid.test(key))continue;
  if(!last){
    if(!names.has(cleared("all",key)))out.all=key;
  }else{
    for(const scope of prefix.split("+"))if(isChannel(scope)&&!names.has(cleared(scope,key)))out[scope]=key;
  }
 }
 return out;
}
export async function getStop(contactId:string,scope:Scope="all"):Promise<string>{
 if(scope!=="all"&&!isChannel(scope))throw Error("Invalid preference");
 return (await contactStops(contactId))[scope]??"";
}
export async function workspaceDisallows(contactId:string,channel:Channel){
 const active=await contactStops(contactId);
 return !!(active.all||active[channel]);
}
async function record(contactId:string,actor:Actor,scopes:Channel[]){
 if(!/^[1-9]\d*$/.test(contactId))throw Error("Invalid person");
 const key=randomBytes(16).toString("hex");
 const dir=folder(contactId);
 const name=(scopes.length?scopes.join("+")+"-":"")+key;
 await mkdir(dir,{recursive:true,mode:0o700});
 await writeFile(path.join(dir,name),JSON.stringify({actor,at:Date.now(),scopes:scopes.length?scopes:["all"]}),{flag:"wx",mode:0o600});
 return key;
}
export async function addChannelStops(contactId:string,actor:Actor,channels:Channel[]):Promise<StopKeys>{
 if(!Array.isArray(channels)||!channels.length||channels.length>3||
    new Set(channels).size!==channels.length||!channels.every(isChannel))throw Error("Choose channels to stop");
 const current=await contactStops(contactId);
 const extra=contactChannels.filter(ch=>channels.includes(ch)&&!current[ch]);
 const key=extra.length?await record(contactId,actor,extra):"";
 return Object.fromEntries(channels.map(ch=>[ch,current[ch]||key]));
}
export async function addStop(contactId:string,actor:Actor,scope:Scope="all"){
 if(!/^[1-9]\d*$/.test(contactId))throw Error("Invalid person");
 if(scope!=="all")return (await addChannelStops(contactId,actor,[scope]))[scope]!;
 return await getStop(contactId)||record(contactId,actor,[]);
}
// Append a separate receipt. An old tab cannot release a later stop.
export async function releaseStop(contactId:string,key:string,scope:Scope="all"){
 if(scope!=="all"&&!isChannel(scope)||!valid.test(key)||key!==await getStop(contactId,scope))return false;
 try{
   await writeFile(path.join(folder(contactId),cleared(scope,key)),JSON.stringify({actor:"manager",at:Date.now(),permissionVerified:true}),{flag:"wx",mode:0o600});
   return !(await getStop(contactId,scope));
 }catch(error){
   if((error as NodeJS.ErrnoException).code==="EEXIST")return false;
   throw error;
 }
}

// A saved buyer preference is evidence that a company needs human review
// before it is treated as untouched. It does not block a different person.
export async function restrictedPeople(ids:readonly string[],channel?:Channel){
 const pending=[...new Set(ids.filter(Boolean))];
 const blocked=new Set<string>();
 async function read(){
   while(pending.length){
     const id=pending.pop()!;
     const active=await contactStops(id);
     if(active.all||(channel?active[channel]:Object.keys(active).length))blocked.add(id);
   }
 }
 await Promise.all(Array.from({length:Math.min(pending.length,12)},read));
 return blocked;
}
