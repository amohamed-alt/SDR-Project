import { createHmac, timingSafeEqual } from "node:crypto";
import { FollowupTaskError } from "./rm-task-journal.ts";
import { SDR_OWNERS, type SdrKey } from "./sdr-owners.ts";
import { managedNew, SOURCE_FIELDS } from "./workspace-stock.ts";
import { workspaceRequests } from "./workspace-requests.ts";
import { stockMarkets } from "./workspace-country.ts";
import { oldestDue, defaultRule, pickByCountry, type CountryRule } from "./country-mix.ts";
import { OPEN, riyadhDay } from "./workspace-task-store.ts";
import type { HubSpotRecord } from "./types.ts";
import type { SearchFilter } from "./hubspot.ts";
import type { PlanItem, PlanList, PlanDay, PlanPreview, PlanResult } from "./workspace-plan-types.ts";

type Crm = Pick<typeof import("./hubspot.ts"), "searchWorkspacePage" | "batchRead" | "getPropertyDefinitions" | "updateTaskDueDatesOnce" | "readAssociations">;
type Scope = "overdue" | "all";
type Selection = Pick<PlanItem,"id"|"due"|"updated"|"country">;
type SignedRow = Selection & {target:string;companyId?:string};
type Receipt = {owner:SdrKey;expires:number;day:string;rows:SignedRow[];requestId?:string;cap?:number};
const fields = ["hubspot_owner_id","hs_task_status","hs_timestamp","hs_lastmodifieddate","hs_task_subject","hs_task_body","hs_task_priority","hs_task_type",...SOURCE_FIELDS];
const batchSize = 25;
const pageSize = 200;
const millis = 86400000;
const inFlight = new Set<string>();
const invalid = (message:string)=>new FollowupTaskError(message,400);
const stale = ()=>new FollowupTaskError("The plan or the tasks changed. Refresh the list and preview again.",409);
const instant = (value:unknown)=>{
  const raw=String(value??"").trim();
  const time=/^\d{13}$/.test(raw)?Number(raw):Date.parse(raw);
  return Number.isFinite(time)?new Date(time).toISOString():"";
};
const prop = (r:HubSpotRecord,key:string)=>String(r.properties[key]??"").trim();
const owned = (r:HubSpotRecord|undefined,owner:SdrKey):r is HubSpotRecord=>!!r && !r.archived &&
  prop(r,"hubspot_owner_id")===SDR_OWNERS[owner].ownerId && OPEN.includes(prop(r,"hs_task_status"));
const filters = (owner:SdrKey):SearchFilter[]=>[
  {propertyName:"hubspot_owner_id",operator:"EQ",value:SDR_OWNERS[owner].ownerId},
  {propertyName:"hs_task_status",operator:"IN",values:OPEN},
];
function toItem(record:HubSpotRecord,now:number):PlanItem {
  const due=instant(prop(record,"hs_timestamp"));
  const subject=prop(record,"hs_task_subject");
  const updated=instant(prop(record,"hs_lastmodifieddate")||record.updatedAt);
  return {
    id:record.id,subject:subject||"Untitled task",kind:"new",
    due,updated,priority:prop(record,"hs_task_priority"),overdue:!!due&&Date.parse(due)<now,
  };
}
const same = (a:Selection,b:Selection)=>a.id===b.id && a.due===b.due && !!a.updated && a.updated===b.updated;

function distribute(items:PlanItem[],days:PlanDay[]){
  // Existing commitments contribute to workload but cannot be selected.
  const ordered=[...items].sort((a,b)=>oldestDue(a,b)||a.id.localeCompare(b.id));
  const slots=days.map(day=>({day,load:day.existing,places:0}));
  for(let i=0;i<ordered.length;i++){
    const light=slots.reduce((a,b)=>a.load<=b.load?a:b);
    light.load++;
    light.places++;
  }
  // Spread each country's share over the available slots. Carry fractions
  // forward so that repeated small days also keep the overall split exact.
  const groups=new Map<string,{size:number;used:number;days:PlanDay[]}>();
  for(const row of ordered){
    const key=row.country||"";
    if(!groups.has(key))groups.set(key,{size:0,used:0,days:[]});
    groups.get(key)!.size++;
  }
  let assigned=0;
  for(const {day,places} of slots){
    for(let place=0;place<places;place++){
      assigned++;
      const deficit=(g:{size:number;used:number})=>g.size*assigned-g.used*ordered.length;
      const next=[...groups.values()].filter(g=>g.used<g.size).reduce((a,b)=>deficit(a)>=deficit(b)?a:b);
      next.used++;
      next.days.push(day);
    }
  }
  return ordered.map(item=>{
      const chosen=groups.get(item.country||"")!.days.shift()!;
      chosen[item.kind]++;
      const keep=!!item.due&&!item.overdue&&riyadhDay(new Date(item.due))===chosen.day;
      const target=keep?item.due:new Date(chosen.day+"T23:59:59+03:00").toISOString();
      return {...item,day:chosen.day,target};
    });
}

export function createTaskPlanner(crm:Crm,secret:string,clock:()=>number=Date.now,requests=workspaceRequests) {
  function sign(payload:string,session:string) {
    if (!secret||!session) throw stale();
    return createHmac("sha256",secret).update("sdr-plan-v2\0").update(session).update("\0").update(payload).digest("base64url");
  }
  function unpack(token:string,session:string,owner:SdrKey,now:number) {
    const parts=token.split(".");
    if(parts.length!==2) throw stale();
    const [payload,sig]=parts;
    const expected=Buffer.from(sign(payload,session));
    const provided=Buffer.from(sig);
    if(provided.length!==expected.length||!timingSafeEqual(expected,provided)) throw stale();
    const receipt:Receipt=JSON.parse(Buffer.from(payload,"base64url").toString("utf8"));
    if(receipt.owner!==owner||receipt.expires<=now||receipt.day!==riyadhDay(new Date(now)))throw stale();
    return receipt;
  }
  async function list(owner:SdrKey,scope:Scope,after?:string):Promise<PlanList> {
    const now=clock();
    const query=filters(owner);
    if(scope==="overdue") query.push({propertyName:"hs_timestamp",operator:"LT",value:String(now)});
    const page=await crm.searchWorkspacePage("tasks",fields,query,"hs_timestamp",pageSize,after);
    const all=page.results.filter(r=>owned(r,owner)&&(scope==="all"||toItem(r,now).overdue));
    const stock=all.filter(managedNew);
    const market=await stockMarkets(crm,stock.map(i=>i.id),SDR_OWNERS[owner].ownerId);
    const items=stock.filter(r=>market.has(r.id)).map(r=>({...toItem(r,now),...market.get(r.id)!}));
    return {owner,today:riyadhDay(new Date(now)),items,protectedCount:all.length-items.length,total:page.total,after:page.paging?.next?.after?String(page.paging.next.after):null};
  }
  async function current(ids:string[]) {
    const rows=await crm.batchRead("tasks",ids,fields);
    return new Map(rows.map(r=>[r.id,r]));
  }
  async function workload(owner:SdrKey,dates:string[],selected:Set<string>):Promise<PlanDay[]> {
    const counts=new Map<string,number>(dates.map(d=>[d,0]));
    const seen=new Set<string>();
    const cursors=new Set<string>();
    const query=filters(owner);
    query.push({propertyName:"hs_timestamp",operator:"BETWEEN",value:String(Date.parse(dates[0]+"T00:00:00+03:00")),
      highValue:String(Date.parse(dates.at(-1)+"T23:59:59.999+03:00"))});
    let after:string|undefined;
    do {
      const page=await crm.searchWorkspacePage("tasks",["hubspot_owner_id","hs_task_status","hs_timestamp"],query,"hs_timestamp",pageSize,after);
      for(const row of page.results) {
        if(selected.has(row.id)||seen.has(row.id)||!owned(row,owner))continue;
        seen.add(row.id);
        const due=instant(prop(row,"hs_timestamp"));
        if(!due)continue;
        const day=riyadhDay(new Date(due));
        if(counts.has(day))counts.set(day,counts.get(day)!+1);
      }
      after=page.paging?.next?.after?String(page.paging.next.after):undefined;
      if(after){
        if(cursors.has(after)||Number(after)>=10000)throw new FollowupTaskError("Narrow the date range to check existing tasks.",409);
        cursors.add(after);
      }
    }while(after);
    return dates.map(day=>({day,existing:counts.get(day)!,new:0,followup:0,unknown:0}));
  }
  async function preview(owner:SdrKey,scope:Scope,items:Selection[],dates:string[],session:string,stock?:{requestId?:string;cap?:number}):Promise<PlanPreview> {
    const now=clock(),day=riyadhDay(new Date(now));
    const ids=new Set(items.map(i=>i.id));
    if(!items.length||items.length>500||ids.size!==items.length)throw invalid("Select 1–500 distinct tasks.");
    if(!dates.length||dates.length>31||new Set(dates).size!==dates.length||dates.some(d=>{
      const n=Date.parse(d);
      return !Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==d||d<day||n>Date.parse(day)+90*millis;
    }))throw invalid("Select up to 31 dates within the next 90 days.");
    const [rows,properties]=await Promise.all([current([...ids]),crm.getPropertyDefinitions("tasks",["hs_timestamp"])]);
    if(!properties.some(p=>p.name==="hs_timestamp"&&p.type==="datetime"))throw new FollowupTaskError("Could not verify the HubSpot due date field.",502);
    const checked=items.map(input=>{
      const record=rows.get(input.id);
      if(!owned(record,owner)||!managedNew(record))throw stale();
      const item=toItem(record,now);
      if(!same(input,item)||(scope==="overdue"&&!item.overdue))throw stale();
      return item;
    });
    const [days,countries]=await Promise.all([workload(owner,[...dates].sort(),ids),stockMarkets(crm,[...ids],SDR_OWNERS[owner].ownerId)]);
    for(const [index,item] of checked.entries()){
      if(!countries.has(item.id))throw stale();
      Object.assign(item,countries.get(item.id));
      if(items[index].country!==undefined&&items[index].country!==item.country)throw stale();
    }
    const moves=distribute(checked,days);
    if(stock?.cap && days[0].existing+moves.length>stock.cap)throw stale();
    const receipt:Receipt={owner,day,...stock,expires:now+20*60*1000,rows:moves.map(({id,due,updated,target,country,companyId})=>({id,due,updated,target,country,companyId}))};
    const payload=Buffer.from(JSON.stringify(receipt)).toString("base64url");
    return {moves,days,token:payload+"."+sign(payload,session)};
  }
  // Top up only the gap in today's open workload. A specific rep request
  // asks for additional tasks, so it is limited by its own remaining count.
  async function fill(owner:SdrKey,session:string,rule:CountryRule=defaultRule(),requestId?:string) {
    const day=riyadhDay(new Date(clock()));
    const request=requestId?(await requests.list(owner)).items.find(r=>r.id===requestId):undefined;
    if(requestId&&(!request||request.country===undefined))throw stale();
    const existing=(await workload(owner,[day],new Set()))[0].existing;
    const count=request?request.count-request.filled:rule.count-existing;
    if(count<=0)return {empty:"Today's open tasks already meet the target."};
    const target:CountryRule=request?{...defaultRule(count),mode:request.country?"single":"all",primary:request.country||""}:{...rule,count};
    const inventory=new Map<string,PlanItem>();
    const visited=new Set<string>();
    let after:string|undefined;
    do {
      const page=await list(owner,"all",after);
      if(page.today!==day)throw stale();
      for(const row of page.items)if(row.companyId&&!inventory.has(row.companyId)&&(!row.due||riyadhDay(new Date(row.due))!==day)&&
        (target.mode==="all"||row.country===target.primary||target.mode==="mix"&&row.country===target.secondary))inventory.set(row.companyId,row);
      after=page.after||undefined;
      if(after&&(visited.has(after)||Number(after)>=10000))throw stale();
      if(after)visited.add(after);
    }while(after&&pickByCountry(target,[...inventory.values()]).missing);
    const {picked,shortfall}=pickByCountry(target,[...inventory.values()]);
    if(!picked.length)return {empty:"No matching new tasks outside today's queue. "+shortfall};
    const result=await preview(owner,"all",picked,[day],session,requestId?{requestId}:{cap:rule.count});
    return {...result,shortfall};
  }
  async function apply(owner:SdrKey,token:string,offset:number,session:string):Promise<PlanResult> {
    const now=clock();
    const receipt=unpack(token,session,owner,now);
    if(!Number.isInteger(offset)||offset<0||offset%batchSize!==0||offset>=receipt.rows.length)throw invalid("Invalid page.");
    const chunk=receipt.rows.slice(offset,offset+batchSize);
    const run=()=>write(owner,receipt,chunk,now);
    if(receipt.requestId)return requests.fulfillStock(owner,receipt.requestId,chunk,run);
    return receipt.cap ? requests.locked(owner,run) : run();
  }
  async function write(owner:SdrKey,receipt:Receipt,chunk:SignedRow[],now:number):Promise<PlanResult>{
    if(chunk.some(r=>inFlight.has(r.id)))throw stale();
    chunk.forEach(r=>inFlight.add(r.id));
    try {
      if(receipt.cap){
        const [today]=await workload(owner,[receipt.day],new Set(chunk.map(r=>r.id)));
        if(today.existing+chunk.length>receipt.cap)throw stale();
      }
      const before=await current(chunk.map(r=>r.id));
      const countries=await stockMarkets(crm,chunk.filter(r=>owned(before.get(r.id),owner)).map(r=>r.id),SDR_OWNERS[owner].ownerId);
      const results:PlanResult["results"]=chunk.map(entry=>{
        const id=entry.id,record=before.get(id);
        if(!owned(record,owner))return {id,status:"skipped",reason:"Closed, missing or reassigned."};
        if(!managedNew(record))return {id,status:"skipped",reason:"Protected task. No changes made."};
        const item=toItem(record,now);
        if(item.due===entry.target)return {id,status:"unchanged"};
        if(!countries.has(id)||entry.companyId!==countries.get(id)?.companyId||entry.country!==countries.get(id)?.country)
          return {id,status:"skipped",reason:"Market or account ownership changed. Review again."};
        if(!same(item,entry)||Date.parse(entry.target)<=clock())return {id,status:"skipped",reason:"The task or deadline changed."};
        return {id,status:"failed",reason:"Could not verify the new date. Check HubSpot."};
      });
      const edits=chunk.filter((_,i)=>results[i].status==="failed").map(({id,target})=>({id,target}));
      if(edits.length){
        if(clock()>=receipt.expires||receipt.day!==riyadhDay(new Date(clock())))throw stale();
        try {await crm.updateTaskDueDatesOnce(edits)}catch{/* A timeout may follow a successful update. Read back once. */}
        try {
          const saved=await current(edits.map(e=>e.id));
          for(const {id,target} of edits) {
            const r=saved.get(id);
            if(owned(r,owner)&&instant(prop(r,"hs_timestamp"))===target) {
              const i=results.findIndex(x=>x.id===id);
              results[i]={id,status:"updated"};
            }
          }
        }catch{/* Retain the unverified status for this batch. */}
      }
      return {results};
    }finally{chunk.forEach(r=>inFlight.delete(r.id))}
  }
  return {list,preview,fill,apply};
}
