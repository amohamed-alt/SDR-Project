import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {planCall,weekLoad} from "../src/lib/workspace-followups.ts";
import {contactHistory} from "../src/lib/workspace-history.ts";
import {recordTrial,getTrials} from "../src/lib/workspace-trials.ts";
import {orderQueue} from "../src/lib/workspace-queue.ts";
import {CONNECTED_DISPOSITIONS} from "../src/lib/meeting-creator-queue.ts";
const task={id:"21",status:"NOT_STARTED",contactId:"1",companyId:"2",owner:"marita",phone:"+966501234567",type:"CALL",due:"2020-01-01T09:00:00.000Z",subject:"Call A",doNotContact:false};
const due="2090-01-02T09:00:00.000Z";
const input={taskId:"21",contactId:"1",companyId:"2",expectedDue:task.due,due,confirm:true};
const mock=async t=>{
 const root=await mkdtemp(join(tmpdir(),"sdr-plan-"));
 t.after(()=>rm(root,{force:true,recursive:true}));
 const rows=new Map([[task.id,{...task}]]);
 const calls=[];
 const crm={
  readAssociations:async(from,to,ids)=>new Map(ids.map(id=>[id,to==="tasks"?[...rows.keys()]:to==="companies"?["2"]:["1"]])),
  batchRead:async(_,ids)=>ids.map(id=>({id,properties:{hs_task_type:"CALL",hs_task_status:"NOT_STARTED"}})),
  createFollowupTaskOnce:async p=>{calls.push("create");rows.set("22",{...task,id:"22",due:p.dueAt,subject:p.title});return {id:"22"}},
  completeTaskOnce:async id=>{calls.push("complete");rows.get(id).status="COMPLETED"}
 };
 const deps={crm,get:async(o,id)=>rows.get(id),done:async(o,id)=>rows.get(id)?.status==="COMPLETED",directory:root,trialDirectory:root};
 return {deps,calls,rows};
};
test("a verified successor precedes completion, preserving logged steps and the immutable owner",async t=>{
 const {deps,calls,rows}=await mock(t);
 await recordTrial(task,{kind:"no_answer",at:1,id:"84"},deps.trialDirectory);
 await recordTrial(task,{kind:"email",at:2,id:"85"},deps.trialDirectory);
 assert.equal((await planCall(deps,"marita",input)).nextId,"22");
 assert.deepEqual(calls,["create","complete"]);
 const state=await getTrials(rows.get("22"),deps.trialDirectory);
 assert.equal(state.attempts,1);assert.ok(state.email);
 assert.match(rows.get("22").subject,/^Follow-up/);
});
test("a verified inherited contact primary can schedule a directly linked next call",async t=>{
 const {deps,calls,rows}=await mock(t);
 rows.get("21").insights=true;
 const read=deps.crm.readAssociations;
 deps.crm.confirmEmptyHistory=async(from,to,id)=>from==="tasks"&&to==="companies"&&id==="21";
 deps.crm.readAssociations=async(from,to,ids,opts)=>{
   const result=await read(from,to,ids,opts);
   if(from==="tasks"&&to==="companies")result.delete("21");
   return result;
 };
 assert.equal((await planCall(deps,"marita",input)).nextId,"22");
 assert.deepEqual(calls,["create","complete"]);
});
test("unverified creation, existing callback and stale due never close an open task",async t=>{
 const {deps,calls,rows}=await mock(t);
 await assert.rejects(planCall(deps,"marita",{...input,expectedDue:""}));
 rows.set("24",task);await assert.rejects(planCall(deps,"marita",input));rows.delete("24");
 deps.crm.createFollowupTaskOnce=async()=>{calls.push("create");throw Error("lost response")};
 await assert.rejects(planCall(deps,"marita",input));await assert.rejects(planCall(deps,"marita",input));
 assert.deepEqual(calls,["create"]);
});
test("an uncertain completion retries the same verified successor only",async t=>{
 const {deps,calls}=await mock(t);
 const complete=deps.crm.completeTaskOnce;
 deps.crm.completeTaskOnce=async()=>{throw Error("lost")};
 await assert.rejects(planCall(deps,"marita",input));
 deps.crm.completeTaskOnce=complete;
 assert.equal((await planCall(deps,"marita",input)).nextId,"22");
 assert.deepEqual(calls,["create","complete"]);
});
test("date suggestions include existing open calls and non-call work, never bump protected tasks",async()=>{
 const rows=[{id:"1",properties:{hs_timestamp:"2026-12-16T08:00:00Z",hs_task_type:"TODO"}},{id:"2",properties:{hs_timestamp:"2026-12-16T09:00:00Z",hs_task_type:"CALL"}}];
 const load=await weekLoad({searchWorkspacePage:async()=>({total:2,results:rows})},"marita","2026-12-15");
 assert.equal(load.days[0].open,2);assert.equal(load.days[0].calls,1);assert.equal(load.suggested,"2026-12-17");
});
test("recent call note and account connection stay distinct, unresolved history is not clear",async()=>{
 const crm={readAssociations:async(from,to,ids)=>new Map(ids.map(id=>[id,to==="notes"?["40"]:from==="contacts"?["30"]:["31"]])),
 batchRead:async(_,ids)=>ids.map(id=>({id,properties:{hs_timestamp:"2026-12-10T03:34:00Z",hs_call_status:"NO_ANSWER",hs_call_disposition:id==="31"?[...CONNECTED_DISPOSITIONS][0]:"",hs_call_body:"<p>Call after meeting</p>",hs_note_body:"Prefers afternoons"}}))};
 const history=await contactHistory(crm,task);
 assert.equal(history.contact,"attempted");assert.equal(history.company,"connected");
 assert.match(history.lastCall.note,/Call after meeting/);assert.equal(history.lastNote.note,"Prefers afternoons");
 crm.readAssociations=async()=>new Map();
 assert.equal((await contactHistory(crm,task)).contact,"unknown");
});
test("smart queue prioritizes promises, recent inbound and replies without starting early",()=>{
 const row=(id,opts)=>({...task,id,kind:"new",managedNew:true,...opts});
 const list=[row("1",{}),row("2",{kind:"followup"}),row("3",{recentInbound:true}),row("4",{trials:{replied:true}}),row("5",{kind:"followup",due})];
 const {ready,later}=orderQueue(list,Date.now(),true);
 assert.deepEqual(ready.map(t=>t.id),["2","3","4","1"]);assert.deepEqual(later.map(t=>t.id),["5"]);
});
test("contact-only next call verifies both records before completing the source and reuses a verified creation",async t=>{
 const {deps,calls,rows}=await mock(t);
 const noCompany={contactOnly:true,companyId:""};
 const request={...input,companyId:""};
 const source=rows.get("21");
 source.companyId="";
 await assert.rejects(planCall(deps,"marita",request));
 Object.assign(source,noCompany);
 let empty=false;
 deps.crm.confirmEmptyHistory=async(kind,target,id)=>{
   assert.deepEqual([kind,target],["tasks","companies"]);
   return id==="21"||empty;
 };
 const create=deps.crm.createFollowupTaskOnce;
 deps.crm.createFollowupTaskOnce=async payload=>{
   assert.equal(payload.contactId,task.contactId);
   assert.ok(!payload.companyId);
   const created=await create(payload);
   Object.assign(rows.get(created.id),noCompany);
   return created;
 };
 await assert.rejects(planCall(deps,"marita",request),{status:502});
 assert.deepEqual(calls,["create"]);
 assert.equal(rows.get("21").status,"NOT_STARTED");
 empty=true;
 assert.equal((await planCall(deps,"marita",request)).reused,true);
 assert.deepEqual(calls,["create","complete"]);
});
test("verify direct successor links, original phone and every related task before completing a source",async t=>{
 for(const scenario of ["successor","source","phone","unrelated"]){
  const {deps,calls,rows}=await mock(t);
  const read=deps.crm.readAssociations;
  deps.crm.readAssociations=async(from,to,ids,opts)=>{
   const links=await read(from,to,ids,opts);
   if(to==="companies"&&ids.includes("22")){
    if(scenario==="successor")links.set("22",[]);
    if(scenario==="source")links.set("21",["2","77"]);
    if(scenario==="phone")rows.get("21").phone="+966501111111";
   }
   return links;
  };
  if(scenario==="unrelated"){
   rows.set("26",task);
   deps.crm.batchRead=async()=>[{id:"27",properties:{hs_task_type:"CALL",hs_task_status:"COMPLETED"}}];
  }
  await assert.rejects(planCall(deps,"marita",input));
  assert.deepEqual(calls,scenario==="unrelated"?[]:["create"]);
 }
});
test("contact-only context leaves company history unknown and never requests an empty ID",async()=>{
 const reads=[];
 const crm={
  readAssociations:async(from,to,ids)=>{
   reads.push([from,to,ids]);
   return new Map([[task.contactId,[]]]);
  }
 };
 const result=await contactHistory(crm,{...task,companyId:""});
 assert.deepEqual(reads,[["contacts","calls",[task.contactId]],["contacts","notes",[task.contactId]]]);
 assert.equal(result.contact,"none");
 assert.equal(result.company,"unknown");
});
test("only verified empty associations count as empty, distinct note IDs and epoch times are checked",async()=>{
 const crm={readAssociations:async()=>new Map(),confirmEmptyHistory:async(type)=>type==="contacts",batchRead:async()=>[]};
 const history=await contactHistory(crm,task);
 assert.equal(history.contact,"none");assert.equal(history.company,"unknown");assert.equal(history.notesChecked,true);
 crm.readAssociations=async(from,to,ids)=>new Map(ids.map(id=>[id,to==="notes"?["1","2"]:from==="contacts"?["3"]:Array.from({length:501},(_,i)=>String(i+10))]));
 crm.batchRead=async kind=>kind==="notes"?[{id:"1",properties:{}},{id:"2",archived:true,properties:{}}]:
   [{id:"3",properties:{hs_timestamp:"1799000000000",hs_call_status:"NO_ANSWER"}}];
 const clipped=await contactHistory(crm,task);
 assert.equal(clipped.contact,"attempted");assert.equal(clipped.company,"unknown");
 assert.equal(clipped.lastCall.at,1799000000000);assert.equal(clipped.notesChecked,false);assert.equal(clipped.lastNote,null);
 const load=await weekLoad({searchWorkspacePage:async()=>({total:1,results:[
  {id:"1",properties:{hs_timestamp:String(Date.parse("2026-12-16T02:00:00Z")),hs_task_type:"CALL"}}
 ]})},"marita","2026-12-15");
 assert.equal(load.days[0].calls,1);
});
