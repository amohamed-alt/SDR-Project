import { supportsTaskCall } from "./workspace-call-source.ts";
import { createHash } from "node:crypto";
import type * as hubspot from "./hubspot.ts";
import { SDR_OWNERS } from "./sdr-owners.ts";
import { createJournaledTask, FollowupTaskError } from "./rm-task-journal.ts";
import { OPEN, riyadhDay } from "./workspace-task-store.ts";
import { protectedContact, STOCK_CONTACT_FIELDS } from "./workspace-country.ts";
import { workspaceDisallows } from "./workspace-contact-stop.ts";
import { maqsamPhone } from "./maqsam-phone.ts";
import { recoveryRole } from "./recovery-role.ts";
import type { WorkspaceTask } from "./workspace-task-types.ts";
import type { HubSpotRecord } from "./types.ts";

type Crm=Pick<typeof hubspot,"readAssociations"|"confirmEmptyHistory"|"batchRead"|"listOwners"|"getPropertyDefinitions"|"createFollowupTaskOnce">;
type Option={id:string;label:string;detail:string};
type Candidate=Option & {contactId:string;title:string;type:"CALL"|"TODO"};
type Result={options:Option[];createdId?:string};
const fields=["hs_task_status","hs_task_type","hs_task_subject","hs_timestamp","hubspot_owner_id"];
const hr=/\b(?:hr|hrbp|hrm|chro|human resources?|recruit(?:ment|er|ing)|talent|people (?:operations|partner|and culture)|staffing)\b|الموارد البشرية|توظيف|استقطاب|المواهب/i;
const clean=(s:string)=>s.replace(/[<>\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim();
const get=(r:HubSpotRecord,k:string)=>String(r.properties[k]??"").trim();
const unique=(ids:string[])=>[...new Set(ids.filter(Boolean))];
const fail=(message="The task or company changed. Refresh the worklist."):never=>{throw new FollowupTaskError(message)};
const metadata={complete:true,allowMissingSources:true} as const;
const exactly=(ids:string[]|undefined,id:string)=>ids?.length===1 && ids[0]===id;
const option=({id,label,detail}:Candidate)=>({id,label,detail});

// The API authenticates the SDR, reloads this task, and verifies its trial
// history. This layer independently checks current company membership, ownership,
// suppression and live open work, including tasks linked only through contacts.
export function createTrialRecovery(crm:Crm,directory="/app/data/workspace-tasks",clock=()=>new Date()) {
  async function links(from:"tasks"|"companies"|"contacts",to:"tasks"|"companies"|"contacts"|"calls",ids:string[]){
    const map=await crm.readAssociations(from,to,ids,metadata);
    for(const id of ids)if(!map.has(id)){
      if(!await crm.confirmEmptyHistory(from,to,id))fail("Unverified HubSpot associations. Check the account.");
      map.set(id,[]);
    }
    return map;
  }
  async function read(kind:"contacts"|"companies"|"tasks",ids:string[],properties:string[]){
    const found=await crm.batchRead(kind,ids,properties);
    const rows=new Map(found.filter(r=>!r.archived).map(r=>[r.id,r]));
    return ids.map(id=>rows.get(id)??fail("A linked HubSpot record is missing."));
  }
  return async function recoverTrial(task:WorkspaceTask,wrong:boolean,choice?:string):Promise<Result>{
    if(!Object.hasOwn(SDR_OWNERS,task.owner)||!task.companyId||!task.contactId||!task.id||!task.phone||
      task.doNotContact!==false||task.workspaceChannels?.call||task.ownershipConflict||!supportsTaskCall(task)||!OPEN.includes(task.status))fail();
    const {companyId,contactId}=task;
    const ownerId=SDR_OWNERS[task.owner].ownerId;
    const conflict=(row:HubSpotRecord)=>!!get(row,"sdr_owner")&&get(row,"sdr_owner")!==ownerId;
    const marker=wrong?"Wrong number":"All trials";

    async function inspect(skipId?:string){
      const [[company],membership,companyTasks,sourceContacts,sourceCompanies]=await Promise.all([
        read("companies",[companyId],["name","country","gtm_country","sdr_owner","do_not_call","do_not_contact","hs_lead_status"]),
        links("companies","contacts",[companyId]),links("companies","tasks",[companyId]),
        links("tasks","contacts",[task.id]),links("tasks","companies",[task.id]),
      ]);
      const ids=membership.get(companyId)!;
      const direct=sourceCompanies.get(task.id)!;
      if(ids.length>100||!ids.includes(contactId)||!exactly(sourceContacts.get(task.id),contactId)||
        (direct.length&&!exactly(direct,companyId))||direct.includes(companyId)!==companyTasks.get(companyId)!.includes(task.id)||
        conflict(company)||protectedContact(company))fail("Company links, coverage or contact permissions need review.");
      const [members,reverse,personTasks]=await Promise.all([
        read("contacts",ids,["associatedcompanyid","company_id","sdr_owner","firstname","lastname","country","jobtitle",
          "mobilephone","phone","phone_number_status","notes_last_contacted",...STOCK_CONTACT_FIELDS]),
        links("contacts","companies",ids),links("contacts","tasks",ids),
      ]);
      const origin=members.find(p=>p.id===contactId)??fail();
      if(protectedContact(origin)||await workspaceDisallows(contactId,"call")||members.some(p=>conflict(p)||!exactly(reverse.get(p.id),companyId)||
        ["associatedcompanyid","company_id"].some(k=>get(p,k)&&get(p,k)!==companyId))||
        !personTasks.get(contactId)!.includes(task.id)||(!direct.length&&get(origin,"associatedcompanyid")!==companyId))fail();
      const phones=(p:HubSpotRecord)=>unique(["mobilephone","phone"].map(k=>
        maqsamPhone(get(p,k),get(p,"country")||get(company,"country")||get(company,"gtm_country"))));
      const original=phones(origin);
      if(original[0]!==task.phone)fail("The original number changed. Review the contact first.");
      const allIds=unique([...companyTasks.get(companyId)!,...[...personTasks.values()].flat()]);
      if(allIds.length>1000)fail("Review the account history in HubSpot.");
      const tasks=await read("tasks",allIds,fields);
      const source=tasks.find(r=>r.id===task.id)??fail();
      if(get(source,"hubspot_owner_id")!==ownerId||get(source,"hs_task_type")!==task.type||!OPEN.includes(get(source,"hs_task_status")))fail();
      const busy=new Set<string>();
      for(const row of tasks){
        if(row.id===task.id||row.id===skipId||get(row,"hs_task_status")==="COMPLETED")continue;
        const contacts=ids.filter(id=>personTasks.get(id)!.includes(row.id));
        if(get(row,"hubspot_owner_id")!==ownerId||!OPEN.includes(get(row,"hs_task_status"))||!contacts.length||
          contacts.includes(contactId)||/^Follow-up · (?:All trials|Wrong number) ·/i.test(get(row,"hs_task_subject")))
          fail("Another open task needs review. Use the existing worklist.");
        for(const id of contacts)busy.add(id);
      }
      const options:Candidate[]=[];
      const companyName=clean(get(company,"name"))||"Company #"+companyId;
      function add(person:HubSpotRecord,type:"CALL"|"TODO",action:string,label:string,detail:string,phone=""){
        const title=clean(["Follow-up",marker,action,companyName].join(" · ")).slice(0,200);
        // Bind the selected phone and identity, not just the position in the list.
        const id=createHash("sha256").update(JSON.stringify([task.id,ownerId,companyId,contactId,task.phone,
          person.id,phone,type,title,label,detail])).digest("hex").slice(0,32);
        options.push({id,contactId:person.id,type,title,label,detail});
      }
      if(wrong&&original[1]) {
        add(origin,"TODO","Verify alternate "+original[1]+" before calling","Verify alternate number",
          original[1]+" · On file for this contact · Verify before calling",original[1]);
      }else{
        const candidates=members.filter(p=>p.id!==contactId&&!busy.has(p.id)&&!protectedContact(p)&&
          hr.test(get(p,"jobtitle"))&&!get(p,"notes_last_contacted")&&
          !/wrong|invalid|exhausted|do[ _-]?not[ _-]?call/i.test(get(p,"phone_number_status"))&&
          /^(?:new|none|not[ _-]?contacted|untouched|0)?$/i.test(get(p,"sdr_outreach_outcome"))&&
          !!phones(p)[0]&&!original.includes(phones(p)[0]));
        const calls=candidates.length?await links("contacts","calls",candidates.map(p=>p.id)):new Map<string,string[]>();
        const used=new Set<string>();
        // Rank before phone de-duplication and the five-choice cutoff. All
        // existing eligibility checks still run, including on confirmation.
        const rank=(p:HubSpotRecord)=>recoveryRole(clean(get(p,"jobtitle")).slice(0,90),task.owner).rank;
        for(const person of candidates.sort((a,b)=>rank(a)-rank(b))){
          const number=phones(person)[0];
          const name=clean(get(person,"firstname")+" "+get(person,"lastname")).slice(0,90);
          if(!name||used.has(number)||calls.get(person.id)?.length||await workspaceDisallows(person.id,"call"))continue;
          used.add(number);
          add(person,"CALL","Call "+name,name,clean(get(person,"jobtitle")).slice(0,90)+" · "+number,number);
          if(options.length===5)break;
        }
      }
      if(!options.length){
        const action=wrong?"Research a corrected number before calling":"Find another HR contact";
        add(origin,"TODO",action,action,"No eligible alternative in HubSpot · Research task only");
      }
      return options;
    }

    if(choice===undefined)return {options:(await inspect()).map(option)};
    if(!/^[a-f0-9]{32}$/.test(choice))fail("Choose a current recovery option.");
    const resolve=async(skipId?:string)=>(await inspect(skipId)).find(row=>row.id===choice)??fail("Option changed. Review the account again.");
    let selected:Candidate|undefined;
    const dueAt=new Date(riyadhDay(clock())+"T23:59:59+03:00").toISOString();
    const result=await createJournaledTask({
      key:"trial-recovery:"+task.id,lockKey:"company:"+companyId,directory,
      payload:{ownerId,companyId,contactId,choice},
      async check(){
        const [owners,defs]=await Promise.all([
          crm.listOwners(),crm.getPropertyDefinitions("tasks",["hs_task_type","hs_task_status","hs_timestamp"]),
        ]);
        const enabled=(name:string,value:string)=>defs.find(d=>d.name===name)?.options?.some(o=>o.value===value&&!o.hidden);
        if(!owners.some(o=>o.id===ownerId)||!enabled("hs_task_status","NOT_STARTED")||
          !defs.some(d=>d.name==="hs_timestamp"&&d.type==="datetime"))fail("HubSpot ownership or task fields are unavailable.");
        selected=await resolve();
        if(!enabled("hs_task_type",selected.type))fail("HubSpot task type unavailable.");
      },
      create(){
        const row=selected??fail();
        return crm.createFollowupTaskOnce({ownerId,companyId,contactId:row.contactId,dealId:"",type:row.type,title:row.title,dueAt});
      },
      async verify(id){
        const row=selected??await resolve(id);
        const [[saved],people,accounts]=await Promise.all([
          read("tasks",[id],fields),links("tasks","contacts",[id]),links("tasks","companies",[id]),
        ]);
        const stamp=get(saved,"hs_timestamp");
        const time=/^\d{13}$/.test(stamp)?Number(stamp):Date.parse(stamp);
        if(!exactly(people.get(id),row.contactId)||!exactly(accounts.get(id),companyId)||get(saved,"hubspot_owner_id")!==ownerId||
          get(saved,"hs_task_type")!==row.type||get(saved,"hs_task_subject")!==row.title||get(saved,"hs_task_status")!=="NOT_STARTED"||
          !Number.isFinite(time)||(selected&&time!==Date.parse(dueAt)))throw new FollowupTaskError("Task unverified. Check HubSpot before retrying.",502);
        return saved;
      },
    });
    return {options:[],createdId:result.task.id};
  };
}

export async function recoverTrial(task:WorkspaceTask,wrong:boolean,choice?:string):Promise<Result>{
  return createTrialRecovery(await import("./hubspot.ts"))(task,wrong,choice);
}
