import {createHash,randomUUID} from "node:crypto";
import {mkdirSync,readFileSync,renameSync,rmdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {z} from "zod";
import {openWorkspace,sealWorkspace} from "./workspace-sealed.ts";
import {defaultLimits,maxDailyCredits,personProfile,phonePrice,type PhoneBudget,type PhoneSettings} from "./phone-lookup.ts";
import {FollowupTaskError} from "./rm-task-journal.ts";
import {lemlistPhone,type PhoneProvider} from "./lemlist-phone.ts";
import type {NumberOwner} from "./workspace-numbers.ts";

const daily=z.number().int().min(0).max(maxDailyCredits).multipleOf(phonePrice);
const limits=z.strictObject({marita:daily,daniel:daily});
export const phoneSettingsInput=z.discriminatedUnion("action",[
  z.strictObject({action:z.literal("connect"),key:z.string().trim().min(8).max(512).regex(/^[^\s:]+$/),limits,price:z.literal(phonePrice)}),
  z.strictObject({action:z.literal("limits"),limits}),
  z.strictObject({action:z.literal("disconnect"),confirm:z.literal(true)}),
]);
const entry=z.object({
  id:z.string().uuid(),owner:z.enum(["daniel","marita"]),companyId:z.string().regex(/^\d+$/),
  status:z.enum(["reserved","pending","found","empty","review"]),started:z.number().int(),day:z.string(),
  job:z.string().optional(),phone:z.string().optional(),balance:z.number().int().optional(),
  person:z.object({firstName:z.string(),lastName:z.string(),title:z.string()}).optional(),
});
type Entry=z.infer<typeof entry>;
const ledger=z.object({
  key:z.string(),version:z.string(),paused:z.boolean(),limits,
  entries:z.record(z.string().regex(/^[a-f0-9]{64}$/),entry),
});
type Ledger=z.infer<typeof ledger>;
export type PhoneScope={owner:NumberOwner;companyId:string;profile:string};
const busy=()=>new FollowupTaskError("A phone request is being saved. Check again shortly.");
const stale=()=>new FollowupTaskError("Lookup status changed. Check the saved result before continuing.");
const context="lemlist-phone-ledger-v1";
const dayMs=86400000;
const day=(now:number)=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Riyadh"}).format(new Date(now));
const hash=(url:string)=>createHash("sha256").update(url).digest("hex");
export const phoneDirectory=()=>join(process.env.SDR_WORKSPACE_DIR||"/app/data/workspace","phone-lookup");

function usage(data:Ledger,owner:NumberOwner,now:number):PhoneBudget{
  const limit=data.limits[owner],today=day(now);
  let used=0,reserved=0;
  for(const row of Object.values(data.entries)){
    if(row.owner!==owner||row.day!==today||row.status==="empty")continue;
    if(row.status==="found")used+=phonePrice;
    else reserved+=phonePrice;
  }
  return {enabled:!!data.key&&!data.paused,used,reserved,limit,remaining:Math.max(0,limit-used-reserved)};
}

function inspect(data:Ledger,{owner,companyId,profile}:PhoneScope){
  if(!profile||personProfile(profile)!==profile)throw new FollowupTaskError("Enter a LinkedIn person profile.",400);
  const row=data.entries[hash(profile)];
  if(row&&(row.owner!==owner||row.companyId!==companyId))
    throw new FollowupTaskError("This profile belongs to another account or SDR. Ask Abdullah to review the company.");
  return row;
}

// One short, local critical section protects reservations across tabs and workers.
// Provider calls are made outside the lock. Losing a response never frees a slot.
export function createPhoneLedger(dir=phoneDirectory(),provider:PhoneProvider=lemlistPhone,clock=Date.now){
  const path=join(dir,"state.enc"),lock=join(dir,"state.lock");
  function read():Ledger{
    try{return ledger.parse(openWorkspace(context,readFileSync(/* turbopackIgnore: true */ path,"utf8")));}
    catch(error){
      if((error as NodeJS.ErrnoException).code==="ENOENT")return {key:"",version:"",paused:false,limits:{...defaultLimits},entries:{}};
      throw new FollowupTaskError("Could not read the phone credit ledger. Lookups are paused.",503);
    }
  }
  function change<T>(apply:(d:Ledger)=>T):T{
    mkdirSync(/* turbopackIgnore: true */ dir,{recursive:true,mode:0o700});
    try{mkdirSync(/* turbopackIgnore: true */ lock,{mode:0o700});}catch{throw busy();}
    try{
      const data=read();
      const result=apply(data);
      const temp=path+"."+randomUUID()+".tmp";
      writeFileSync(/* turbopackIgnore: true */ temp,sealWorkspace(context,ledger.parse(data)),{mode:0o600,flag:"wx"});
      renameSync(/* turbopackIgnore: true */ temp,/* turbopackIgnore: true */ path);
      return result;
    }finally{rmdirSync(/* turbopackIgnore: true */ lock);}
  }
  function summary(data:Ledger):PhoneSettings{
    const now=clock();
    return {connected:!!data.key,paused:data.paused,usage:{daniel:usage(data,"daniel",now),marita:usage(data,"marita",now)}};
  }
  async function settings(checkBalance=false):Promise<PhoneSettings>{
    const data=read();
    return {...summary(data),...(checkBalance&&data.key?{balance:await provider.balance(data.key)}:{})};
  }
  async function configure(raw:unknown):Promise<PhoneSettings>{
    const input=phoneSettingsInput.parse(raw);
    const before=read();
    const balance=input.action==="connect"?await provider.balance(input.key):undefined;
    return change(data=>{
      if(data.version!==before.version)throw stale();
      if(input.action==="connect"){
        data.key=input.key;data.paused=false;data.limits=input.limits;
      }else if(input.action==="limits")data.limits=input.limits;
      else data.key="";
      data.version=randomUUID();
      return {...summary(data),balance};
    });
  }
  function budget(owner:NumberOwner){return usage(read(),owner,clock());}
  // Local joins only. Never query the provider or expose the phone list in
  // the manager response. A missing ledger is different from a zero yield.
  function briefMatches(){
    const data=read();
    if(!data.version)return null;
    return Object.values(data.entries).flatMap(e=>e.status==="found"&&e.phone?
      [{owner:e.owner,started:e.started,phone:e.phone}]:[]);
  }
  function cached(scope:PhoneScope){
    const row=inspect(read(),scope);
    if(!row)return undefined;
    const age=clock()-row.started;
    if(row.status==="empty"&&age>=7*dayMs||row.status==="found"&&age>=90*dayMs)return undefined;
    if(row.status==="reserved"&&age>90_000)return {...row,status:"review" as const};
    return row;
  }
  async function start(scope:PhoneScope){
    const prior=cached(scope);
    if(prior)return prior;
    const before=read();
    if(!before.key||before.paused)throw new FollowupTaskError("Paid lookups are off. Ask Abdullah to check lemlist.",403);
    const balance=await provider.balance(before.key);
    if(balance<phonePrice)throw new FollowupTaskError("The lemlist team has fewer than 20 credits.",409);
    const reservation=change(data=>{
      if(data.version!==before.version||!data.key||data.paused)throw stale();
      const now=clock();
      for(const [id,e] of Object.entries(data.entries)){
        if((e.status==="empty"&&now-e.started>=7*dayMs)||(e.status==="found"&&now-e.started>=90*dayMs))delete data.entries[id];
      }
      if(inspect(data,scope))throw busy();
      if(usage(data,scope.owner,now).remaining<phonePrice)throw new FollowupTaskError("Daily phone credits reached. Saved results are still available.",429);
      const row:Entry={owner:scope.owner,companyId:scope.companyId,id:randomUUID(),started:now,day:day(now),status:"reserved",balance};
      data.entries[hash(scope.profile)]=row;
      return row;
    });
    const result=await provider.start(before.key,scope.profile).catch(()=>({status:"review" as const}));
    const output=change(data=>{
      const e=inspect(data,scope);
      if(e?.id!==reservation.id||e.status!=="reserved")throw stale();
      if(result.status==="rejected"){delete data.entries[hash(scope.profile)];return null;}
      if(result.status==="pending"){e.job=result.job;e.status="pending";}
      else e.status="review";
      return e;
    });
    if(!output)throw new FollowupTaskError("lemlist declined the request. No daily credit was used. Check the profile and account.",502);
    return output;
  }
  async function poll(scope:PhoneScope){
    const d=read(),row=inspect(d,scope);
    if(!row||row.status!=="pending"||!row.job)return cached(scope);
    if(!d.key)throw new FollowupTaskError("Reconnect lemlist to retrieve a pending result.");
    const result=await provider.result(d.key,row.job,scope.profile);
    if(result.status==="pending")return row;
    const balance=result.status==="found"?await provider.balance(d.key).catch(()=>undefined):undefined;
    return change(data=>{
      const e=inspect(data,scope);
      if(e?.id!==row.id||data.version!==d.version)throw stale();
      if(e.status!=="pending")return e;
      e.status=result.status;
      if(result.status==="found"){
        e.phone=result.phone;e.person=result.person;
        // The API has no max-cost parameter. Stop subsequent requests on
        // evidence of a tariff change or an unexplained higher balance delta.
        if(result.overPrice||(balance!==undefined&&e.balance!==undefined&&e.balance-balance>phonePrice&&
          clock()-e.started<90_000&&!Object.values(data.entries).some(other=>other.id!==e.id&&
            Math.abs(other.started-e.started)<90_000&&other.status!=="empty")))data.paused=true;
      }
      delete e.balance;
      return e;
    });
  }
  return {settings,configure,budget,cached,start,poll,briefMatches};
}
export type PhoneLedger=ReturnType<typeof createPhoneLedger>;
