import {createHash} from "node:crypto";
import {createJournaledTask,FollowupTaskError} from "./rm-task-journal.ts";
import {copyTrials} from "./workspace-trials.ts";
import {hasWorkContact} from "./work-contact.ts";
import {completeLinks,primaryLinks} from "./ownership-rules.ts";
import {SDR_OWNERS,type SdrKey} from "./sdr-owners.ts";
import type {WorkspaceTask} from "./workspace-task-types.ts";
import {nextObjectId} from "./workspace-task-page.ts";

type Crm=Pick<typeof import("./hubspot.ts"),"completeTaskOnce"|"createFollowupTaskOnce"|"readAssociations"|"batchRead"|"confirmEmptyHistory">;
type Deps={crm:Crm;directory:string;trialDirectory?:string;
 get:(owner:SdrKey,id:string)=>Promise<WorkspaceTask|null>;
 done:(owner:SdrKey,id:string)=>Promise<boolean>};
type Request={taskId:string;companyId:string;contactId:string;due:string;expectedDue:string};
const strict={complete:true,requireEverySource:true} as const;
const open=["NOT_STARTED","IN_PROGRESS","WAITING","DEFERRED"];
const addDay=(day:string,n:number)=>new Date(Date.parse(day+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);

export async function weekLoad(crm:Pick<typeof import("./hubspot.ts"),"searchWorkspacePage">,owner:SdrKey,day:string) {
  const start=Date.parse(day+"T00:00:00+03:00")+86400000;
  const days=Array.from({length:7},(_,i)=>({date:addDay(day,i+1),open:0,calls:0}));
  let last:string|null=null;
  for(let page=0;page<25;page++){
    const result=await crm.searchWorkspacePage("tasks",["hs_timestamp","hs_task_type"],[
      {propertyName:"hubspot_owner_id",operator:"EQ",value:SDR_OWNERS[owner].ownerId},
      {propertyName:"hs_task_status",operator:"IN",values:open},
      {propertyName:"hs_timestamp",operator:"BETWEEN",value:String(start),highValue:String(start+7*86400000-1)},
      ...(last?[{propertyName:"hs_object_id",operator:"GT" as const,value:last}]:[]),
    ],"hs_object_id",200);
    for(const row of result.results){
      const raw=String(row.properties.hs_timestamp);
      const i=Math.floor(((/^\d{13}$/.test(raw)?Number(raw):Date.parse(raw))-start)/86400000);
      if(!days[i])throw Error("Schedule changed");
      days[i].open++;
      if(row.properties.hs_task_type==="CALL")days[i].calls++;
    }
    last=nextObjectId(result,last??undefined);
    if(!last)break;
  }
  if(last)throw Error("Incomplete preview");
  const candidates=days.filter(d=>new Date(d.date+"T00:00:00Z").getUTCDay()<=4&&d.open<75);
  // Prefer a near date but avoid adding another callback to a busy morning.
  const suggested=candidates.slice(0,3).sort((a,b)=>a.open-b.open)[0]?.date??null;
  return {days,suggested};
}

// Never mutate an existing follow-up in order to record today's completed work.
// A reusable creation receipt protects the gap between two HubSpot operations.
export async function planCall({crm,get,directory,trialDirectory,done}:Deps,owner:SdrKey,input:Request){
  const {taskId,contactId,companyId,expectedDue,due}=input;
  const target=Date.parse(due);
  if(!Number.isFinite(target)||target<=Date.now()||new Date(target).toISOString()!==due)
    throw new FollowupTaskError("Pick a future time.",400);
  const source=async()=>{
    const t=await get(owner,taskId);
    if(!t||t.owner!==owner||t.id!==taskId||t.companyId!==companyId||t.contactId!==contactId||
      (!companyId&&!hasWorkContact(t))||!open.includes(t.status)||
      t.due!==expectedDue||t.doNotContact!==false||t.workspaceChannels?.call||t.ownershipConflict||t.trials?.wrong||t.trials?.exhausted||
      t.trials?.replied||!t.phone||t.type!=="CALL")throw new FollowupTaskError("Task, owner or contact changed. Refresh before scheduling.");
    return t;
  };
  const original=await source();
  const title=("Follow-up · Call · "+[original.firstName,original.lastName,original.company].filter(Boolean).join(" · ")).replace(/[<>\r\n]/g," ").slice(0,180).trim();
  const payload={ownerId:SDR_OWNERS[owner].ownerId,contactId,...(companyId?{companyId}:{}),dealId:"",dueAt:due,title,type:"CALL" as const};
  // Verify the direct task links even on a retry. A missing batch source
  // cannot establish that a contact-only task has no company association.
  const verifyLinks=async(ids:string[])=>{
    const [linked,accountsVerified]=await Promise.all([
      crm.readAssociations("tasks","contacts",ids,strict),
      companyId ? crm.readAssociations("tasks","companies",ids,completeLinks)
        .then(async accounts=>{
          // Older tasks can inherit the verified contact primary. The newly
          // created successor must still have its own exact, direct link.
          for(const id of ids){
            const row=accounts.get(id);
            if(row?.length===1 && row[0]===companyId)continue;
            if(id!==taskId || row?.length || !hasWorkContact(original) ||
              !await crm.confirmEmptyHistory("tasks","companies",id))return false;
            const primary=(await crm.readAssociations("contacts","companies",[contactId],primaryLinks)).get(contactId);
            if(primary?.length!==1||primary[0]!==companyId)return false;
          }
          return true;
        })
        : Promise.all(ids.map(id=>crm.confirmEmptyHistory("tasks","companies",id))).then(results=>results.every(Boolean)),
    ]);
    if(!accountsVerified||ids.some(id=>linked.get(id)?.length!==1||linked.get(id)?.[0]!==contactId))
      throw new FollowupTaskError("Review the task and company links before continuing.");
  };
  const verify=async(id:string)=>{
    const t=await get(owner,id);
    if(!t||id===taskId||t.id!==id||t.owner!==owner||t.type!=="CALL"||t.subject!==title||
      (!companyId&&!hasWorkContact(t))||!open.includes(t.status)||
      t.contactId!==contactId||t.companyId!==companyId||t.due!==due||t.ownershipConflict||t.doNotContact!==false||t.workspaceChannels?.call||t.phone!==original.phone)
      throw new FollowupTaskError("Could not verify the next call. The current task stays open.",502);
    return {id};
  };
  const receipt=await createJournaledTask({
    directory,key:"next-call:"+taskId,lockKey:companyId?"company:"+companyId:"contact:"+contactId,
    payload:{...payload,expectedDue,phoneHash:createHash("sha256").update(original.phone).digest("hex")},
    check:async()=>{
      const current=await source();
      await verifyLinks([taskId]);
      const associated=await crm.readAssociations("contacts","tasks",[contactId],strict);
      const other=associated.get(contactId);
      if(!other?.includes(taskId)||current.phone!==original.phone)
        throw new FollowupTaskError("Review the task and company links before continuing.");
      const ids=other.filter(id=>id!==taskId);
      if(ids.length>500)throw new FollowupTaskError("Too many related tasks to check safely.");
      const tasks=await crm.batchRead("tasks",ids,["hs_task_status","hs_task_type"]);
      const verified=new Set(tasks.filter(t=>!t.archived).map(t=>t.id));
      if(tasks.length!==ids.length||ids.some(id=>!verified.has(id))||tasks.some(t=>!t.properties.hs_task_status||!t.properties.hs_task_type||
         t.properties.hs_task_type==="CALL"&&t.properties.hs_task_status!=="COMPLETED"))
        throw new FollowupTaskError("Another call is open or could not be checked. Review existing tasks before adding a follow-up.");
    },create:()=>crm.createFollowupTaskOnce(payload),verify,
  });
  try{
    const current=await source();
    if(current.phone!==original.phone)throw Error();
    await verifyLinks([taskId,receipt.task.id]);
    await copyTrials(current,receipt.task.id,trialDirectory);
    await verify(receipt.task.id);
    if((await source()).phone!==original.phone)throw Error();
    try{await crm.completeTaskOnce(taskId)}catch{/* verify a possible timeout */}
    if(!await done(owner,taskId))throw Error();
  }catch{
    throw new FollowupTaskError("The next call exists. Completion is unconfirmed. Refresh and check both tasks before continuing.",502);
  }
  return {completed:true,taskId,nextId:receipt.task.id,due,reused:receipt.reused};
}
