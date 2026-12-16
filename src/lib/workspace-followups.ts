import {createHash} from "node:crypto";
import {createJournaledTask,FollowupTaskError} from "./rm-task-journal.ts";
import {copyTrials} from "./workspace-trials.ts";
import {SDR_OWNERS,type SdrKey} from "./sdr-owners.ts";
import type {WorkspaceTask} from "./workspace-task-types.ts";
import {nextObjectId} from "./workspace-task-page.ts";

type Crm=Pick<typeof import("./hubspot.ts"),"completeTaskOnce"|"createFollowupTaskOnce"|"readAssociations"|"batchRead">;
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
      !open.includes(t.status)||
      t.due!==expectedDue||t.doNotContact!==false||t.workspaceChannels?.call||t.ownershipConflict||t.trials?.wrong||t.trials?.exhausted||
      t.trials?.replied||!t.phone||t.type!=="CALL")throw new FollowupTaskError("Task, owner or contact changed. Refresh before scheduling.");
    return t;
  };
  const original=await source();
  const title=("Follow-up · Call · "+[original.firstName,original.lastName,original.company].filter(Boolean).join(" · ")).replace(/[<>\r\n]/g," ").slice(0,180).trim();
  const payload={ownerId:SDR_OWNERS[owner].ownerId,contactId,companyId,dealId:"",dueAt:due,title,type:"CALL" as const};
  // The card can show a company inferred from the contact. Require actual
  // one-to-one task links, including when reusing a previous creation receipt.
  const verifyLinks=async(ids:string[])=>{
    const [linked,accounts]=await Promise.all([
      crm.readAssociations("tasks","contacts",ids,strict),crm.readAssociations("tasks","companies",ids,strict),
    ]);
    if(ids.some(id=>linked.get(id)?.length!==1||linked.get(id)?.[0]!==contactId||
      accounts.get(id)?.length!==1||accounts.get(id)?.[0]!==companyId))
      throw new FollowupTaskError("Review the task and company links before continuing.");
  };
  const verify=async(id:string)=>{
    const t=await get(owner,id);
    if(!t||id===taskId||t.id!==id||t.owner!==owner||t.type!=="CALL"||t.subject!==title||
      !open.includes(t.status)||
      t.contactId!==contactId||t.companyId!==companyId||t.due!==due||t.ownershipConflict||t.doNotContact!==false||t.workspaceChannels?.call||t.phone!==original.phone)
      throw new FollowupTaskError("Could not verify the next call. The current task stays open.",502);
    return {id};
  };
  const receipt=await createJournaledTask({
    directory,key:"next-call:"+taskId,lockKey:"company:"+companyId,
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
