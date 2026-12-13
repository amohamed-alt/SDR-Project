import { createHmac, timingSafeEqual } from "node:crypto";
import { FollowupTaskError } from "./rm-task-journal.ts";
import { SDR_OWNERS, type SdrKey } from "./sdr-owners.ts";
import { taskKind } from "./workspace-task-kind.ts";
import { OPEN, riyadhDay } from "./workspace-task-store.ts";
import type { HubSpotRecord } from "./types.ts";
import type { SearchFilter } from "./hubspot.ts";
import type { PlanItem, PlanList, PlanDay, PlanPreview, PlanResult } from "./workspace-plan-types.ts";

type Crm = Pick<typeof import("./hubspot.ts"), "searchWorkspacePage" | "batchRead" | "getPropertyDefinitions" | "updateTaskDueDatesOnce">;
type Scope = "overdue" | "all";
type Selection = Pick<PlanItem,"id"|"due"|"updated">;
type SignedRow = Selection & {target:string};
type Receipt = {owner:SdrKey;expires:number;day:string;rows:SignedRow[]};
const fields = ["hubspot_owner_id","hs_task_status","hs_timestamp","hs_lastmodifieddate","hs_task_subject","hs_task_body","hs_task_priority"];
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
    id:record.id,subject:subject||"Untitled task",kind:taskKind(subject,prop(record,"hs_task_body")),
    due,updated,priority:prop(record,"hs_task_priority"),overdue:!!due&&Date.parse(due)<now,
  };
}
const same = (a:Selection,b:Selection)=>a.id===b.id && a.due===b.due && !!a.updated && a.updated===b.updated;

function distribute(items:PlanItem[],days:PlanDay[]){
  // Order by customer commitments first, then the oldest deadlines. Balance
  // workload across selected dates, breaking ties toward the earlier day.
  const rank={followup:0,new:1,unknown:2};
  const count=(d:PlanDay)=>d.existing+d.followup+d.new+d.unknown;
  return [...items].sort((a,b)=>rank[a.kind]-rank[b.kind]||
    (a.due||"~").localeCompare(b.due||"~")||a.id.localeCompare(b.id)).map(item=>{
      const chosen=days.reduce((light,d)=>count(d)<count(light)?d:light);
      chosen[item.kind]++;
      const keep=!!item.due&&!item.overdue&&riyadhDay(new Date(item.due))===chosen.day;
      const target=keep?item.due:new Date(chosen.day+"T23:59:59+03:00").toISOString();
      return {...item,day:chosen.day,target};
    });
}

export function createTaskPlanner(crm:Crm,secret:string,clock:()=>number=Date.now) {
  function sign(payload:string,session:string) {
    if (!secret||!session) throw stale();
    return createHmac("sha256",secret).update("sdr-plan-v1\0").update(session).update("\0").update(payload).digest("base64url");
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
    const items=page.results.filter(r=>owned(r,owner)).map(r=>toItem(r,now)).filter(t=>scope==="all"||t.overdue);
    return {owner,today:riyadhDay(new Date(now)),items,total:page.total,after:page.paging?.next?.after?String(page.paging.next.after):null};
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
  async function preview(owner:SdrKey,scope:Scope,items:Selection[],dates:string[],session:string):Promise<PlanPreview> {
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
      if(!owned(record,owner))throw stale();
      const item=toItem(record,now);
      if(!same(input,item)||(scope==="overdue"&&!item.overdue))throw stale();
      return item;
    });
    const days=await workload(owner,[...dates].sort(),ids);
    const moves=distribute(checked,days);
    const receipt:Receipt={owner,day,expires:now+20*60*1000,rows:moves.map(({id,due,updated,target})=>({id,due,updated,target}))};
    const payload=Buffer.from(JSON.stringify(receipt)).toString("base64url");
    return {moves,days,token:payload+"."+sign(payload,session)};
  }
  async function apply(owner:SdrKey,token:string,offset:number,session:string):Promise<PlanResult> {
    const now=clock();
    const receipt=unpack(token,session,owner,now);
    if(!Number.isInteger(offset)||offset<0||offset%batchSize!==0||offset>=receipt.rows.length)throw invalid("Invalid page.");
    const chunk=receipt.rows.slice(offset,offset+batchSize);
    if(chunk.some(r=>inFlight.has(r.id)))throw stale();
    chunk.forEach(r=>inFlight.add(r.id));
    try {
      const before=await current(chunk.map(r=>r.id));
      const results:PlanResult["results"]=chunk.map(entry=>{
        const id=entry.id,record=before.get(id);
        if(!owned(record,owner))return {id,status:"skipped",reason:"Closed, missing or reassigned."};
        const item=toItem(record,now);
        if(item.due===entry.target)return {id,status:"unchanged"};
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
  return {list,preview,apply};
}
