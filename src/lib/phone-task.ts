import {z} from "zod";
import {personProfile} from "./phone-lookup.ts";
import {eligible,inspect} from "./phone-records.ts";
import {activeStates,completeLinks,property} from "./ownership-rules.ts";
import {createJournaledTask,FollowupTaskError} from "./rm-task-journal.ts";
import {SDR_OWNERS} from "./sdr-owners.ts";
import type {HubSpotRecord} from "./types.ts";
import {workspaceDisallows} from "./workspace-contact-stop.ts";
import {isNumberOwner,type NumberOwner} from "./workspace-numbers.ts";
import {crmId} from "./workspace-task-api.ts";
import {riyadhDay,workspaceContactFlags} from "./workspace-task-store.ts";
import type {WorkspaceTask} from "./workspace-task-types.ts";

export const phoneTaskInput=z.strictObject({
  taskId:crmId,contactId:crmId,companyId:crmId,targetId:crmId,confirm:z.literal(true),
  profile:z.string().max(640).transform(personProfile).pipe(z.string().min(1)),
});
type Input=z.infer<typeof phoneTaskInput>;
type Crm=Parameters<typeof inspect>[0] & Pick<typeof import("./hubspot.ts"),
  "confirmEmptyHistory"|"createFollowupTaskOnce"|"HubSpotApiError">;
type Context={
  crm:Crm;lookup:(owner:NumberOwner,id:string,beforeDial:true)=>Promise<WorkspaceTask|null>;
  directory?:string;clock?:()=>Date;
};
const taskFields=["hs_task_type","hs_task_status","hubspot_owner_id","hs_task_subject","hs_timestamp"];
const strict={complete:true,requireEverySource:true} as const;
const exact=(ids:string[]|undefined,id:string)=>ids?.length===1&&ids[0]===id;
const denied=()=>new FollowupTaskError("Recheck the LinkedIn match, account owner and call permissions.",403);
const changed=()=>new FollowupTaskError("Check the existing tasks and associations for this contact in HubSpot.");
const unverified=()=>new FollowupTaskError("Task not confirmed. Check the worklist before retrying.",502);
const stamp=(r:HubSpotRecord)=>{
  const raw=property(r,"hs_timestamp");
  return /^\d{13}$/.test(raw)?Number(raw):Date.parse(raw);
};

async function verifyOptions(crm:Crm,ownerId:string){
  const [owners,defs]=await Promise.all([crm.listOwners(),crm.getPropertyDefinitions("tasks",["hs_task_type","hs_task_status","hs_timestamp"])]);
  const enabled=(key:string,value:string)=>defs.find(d=>d.name===key&&!d.archived)?.options?.some(o=>o.value===value&&!o.hidden);
  if(!owners.some(o=>o.id===ownerId)||!enabled("hs_task_type","CALL")||!enabled("hs_task_status","NOT_STARTED")||
     !defs.some(d=>d.name==="hs_timestamp"&&!d.archived&&d.type==="datetime"))
    throw new FollowupTaskError("HubSpot could not confirm the owner or call task options.",503);
}

// A different channel or a deferred callback is still open work. Never change
// that task's date, type, associations or owner to make a new call appear.
async function openWork(crm:Crm,r:Input,ownerId:string){
  const map=await crm.readAssociations("contacts","tasks",[r.targetId],completeLinks);
  const ids=map.get(r.targetId)??[];
  if(r.targetId===r.contactId&&!ids.includes(r.taskId))throw changed();
  if(!ids.length){
    if(!await crm.confirmEmptyHistory("contacts","tasks",r.targetId))throw changed();
    return;
  }
  if(ids.length>500||new Set(ids).size!==ids.length)throw changed();
  const rows=await crm.batchRead("tasks",ids,taskFields);
  const pending=new Set(ids);
  if(rows.length!==ids.length||rows.some(row=>row.archived||!pending.delete(row.id)))throw changed();
  const active=rows.filter(row=>property(row,"hs_task_status")!=="COMPLETED");
  if(active.some(row=>!activeStates.includes(property(row,"hs_task_status"))||
     property(row,"hubspot_owner_id")!==ownerId||!property(row,"hs_task_type")))throw changed();
  return active.find(row=>property(row,"hs_task_type")==="CALL")?.id??active[0]?.id;
}

export async function phoneTask(rep:string,r:Input,{crm,lookup,directory="/app/data/workspace-tasks",clock=()=>new Date()}:Context){
  if(!isNumberOwner(rep)||r.confirm!==true)throw denied();
  const {taskId,companyId,contactId,targetId,profile}=r;
  const scope={owner:rep,companyId,profile};
  const ownerId=SDR_OWNERS[rep].ownerId;
  const source=async()=>{
    const task=await lookup(scope.owner,taskId,true);
    eligible(task,scope,{action:"check",taskId,companyId,contactId,profile});
    if(task.companyLeadStatus==="UNQUALIFIED"||targetId===contactId&&(task.trials?.wrong||task.trials?.exhausted))throw denied();
    return task;
  };
  // Authenticate before touching a company lock or a previous receipt.
  const task=await source();
  const match=async()=>{
    const {existing,phone,cols}=await inspect(crm,task,scope);
    if(!phone||existing?.id!==targetId||property(existing,"sdr_owner")!==ownerId)throw denied();
    return {phone,cols};
  };
  // Schema/history reads may take time. Refresh just the matched person and
  // account before writing, without repeating the portal-wide search.
  const confirmMatch=async({phone,cols}:Awaited<ReturnType<typeof match>>)=>{
    const [people,accounts,links]=await Promise.all([
      crm.batchRead("contacts",[targetId],[...cols,"firstname","lastname","phone","mobilephone","phone_number_status",
        "sdr_owner","country","associatedcompanyid","company_id","do_not_contact","do_not_call","hs_lead_status",
        "sdr_outreach_outcome","sdr_followup_signal","rm_meeting_outcome","rm_validation_reason","unqualified_sub_reason"]),
      crm.batchRead("companies",[companyId],["name","sdr_owner","do_not_contact","do_not_call","hs_lead_status"]),
      crm.activityIds("contacts",targetId,"companies"),
    ]);
    const existing=people[0],company=accounts[0];
    const profiles=new Set(cols.map(col=>personProfile(property(existing,col))).filter(Boolean));
    const flags=workspaceContactFlags(property(existing,"country")||task.country,existing);
    if(people.length!==1||existing.id!==targetId||existing.archived||property(existing,"sdr_owner")!==ownerId||
       profiles.size!==1||!profiles.has(profile)||flags.doNotContact||flags.phone!==phone||!exact(links,companyId)||
       ["company_id","associatedcompanyid"].some(key=>property(existing,key)&&property(existing,key)!==companyId)||
       accounts.length!==1||company.id!==companyId||company.archived||property(company,"name")!==task.company||
       (property(company,"sdr_owner")&&property(company,"sdr_owner")!==ownerId)||
       workspaceContactFlags("",company).doNotContact||await workspaceDisallows(targetId,"call"))throw denied();
    return ["Call", [property(existing,"firstname"),property(existing,"lastname")].filter(Boolean).join(" "),task.company,"LinkedIn"]
      .filter(Boolean).join(" · ").replace(/[<>\r\n]/g," ").slice(0,180).trim();
  };
  const dueAt=new Date(riyadhDay(clock())+"T23:59:59+03:00").toISOString();
  let existingId:string|undefined,title:string|undefined;
  const result=await createJournaledTask<{id:string}>({
    // One first task per matched person, including retries from another source
    // card or across midnight. Share the lock used by queue transfers.
    key:"phone-task:"+targetId,lockKey:"company:"+companyId,directory,
    payload:{companyId,ownerId,targetId,profile},releaseOnRejectedPost:crm.HubSpotApiError,
    async check(){
      const target=await match();
      existingId=await openWork(crm,r,ownerId);
      if(!existingId)await verifyOptions(crm,ownerId);
      if((await source()).company!==task.company)throw denied();
      title=await confirmMatch(target);
    },
    recoverAfterCheck:()=>existingId,
    async create(){
      if(existingId)return {id:existingId};
      if(!title)throw denied();
      return crm.createFollowupTaskOnce({ownerId,companyId,contactId:targetId,type:"CALL",title,dueAt,dealId:""});
    },
    async verify(id){
      // A receipt alone never authorizes exposing another SDR's work.
      if(!title)await confirmMatch(await match());
      const [rows,contacts,companies]=await Promise.all([
        crm.batchRead("tasks",[id],taskFields),
        crm.readAssociations("tasks","contacts",[id],strict),
        crm.readAssociations("tasks","companies",[id],strict),
      ]);
      const row=rows[0];
      if(rows.length!==1||row.id!==id||row.archived||property(row,"hubspot_owner_id")!==ownerId||
         !exact(contacts.get(id),targetId)||!exact(companies.get(id),companyId)||
         !activeStates.includes(property(row,"hs_task_status"))||!property(row,"hs_task_type")||
         (title&&!existingId&&(property(row,"hs_task_type")!=="CALL"||property(row,"hs_task_status")!=="NOT_STARTED"||
           property(row,"hs_task_subject")!==title||stamp(row)!==Date.parse(dueAt))))throw unverified();
      return {id};
    },
  }).catch(error=>{
    if(error instanceof FollowupTaskError&&!/meeting/i.test(error.message))throw error;
    throw unverified();
  });
  return {taskId:result.task.id,reused:result.reused||!!existingId,verified:true};
}
