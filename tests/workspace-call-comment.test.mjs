import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {SDR_OWNERS} from "../src/lib/sdr-owners.ts";
import {callStatus} from "../src/lib/workspace-call-status.ts";
import {saveCallComment} from "../src/lib/workspace-call-comment.ts";

async function fixture(t) {
  const directory=await mkdtemp(join(tmpdir(),"call-comment-"));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const start=Date.now()-40_000;
  const task={owner:"marita",id:"55",companyId:"333",contactId:"444",type:"CALL",status:"IN_PROGRESS",
    doNotContact:false,insights:true,phone:"+12025550123",country:"US"};
  const call={id:"99",properties:{
    hs_timestamp:new Date(start).toISOString(),hs_call_direction:"OUTBOUND",hs_call_status:"COMPLETED",
    hs_call_to_number:task.phone,hubspot_owner_id:SDR_OWNERS.marita.ownerId,hs_call_body:"<b>Existing note</b>",
  },associations:{contacts:{results:[{id:task.contactId}]},companies:{results:[{id:task.companyId}]}}};
  const input={taskId:task.id,contactId:task.contactId,companyId:task.companyId,activityId:call.id,
    comment:"كلّمني بعد الميتينج\n<test> & reply",confirm:true};
  const writes=[];
  const crm={
    async activityIds(_,id,kind){assert.equal(id,task.contactId);return kind==="companies"?["333"]:["99"]},
    async batchRead(){return [structuredClone(call)]},
    async getPropertyDefinitions(){return [{name:"hs_call_body",type:"string"}]},
    async readActivity(kind,id){assert.equal(kind,"calls");assert.equal(id,call.id);return structuredClone(call)},
    async updateCallBodyOnce(id,body){writes.push({id,body});call.properties.hs_call_body=body},
  };
  const deps={crm,directory,lookup:async()=>task,receipt:()=>start};
  const save=(patch={})=>saveCallComment("marita",{...input,...patch},deps);
  const status=()=>callStatus("marita",task.id,{...deps,includeActivityId:true});
  return {task,call,crm,deps,save,status,writes,start};
}

test("append an escaped Arabic comment to the matched call and reconcile a timed-out PATCH exactly once",async t=>{
  const {status,save,crm,writes}=await fixture(t);
  assert.deepEqual(await status(),{status:"logged",activityId:"99"});
  const update=crm.updateCallBodyOnce;
  crm.updateCallBodyOnce=async(...args)=>{await update(...args);throw Error("timeout")};
  assert.deepEqual(await save(),{saved:true});
  assert.deepEqual(await save(),{saved:true});
  assert.deepEqual(writes,[{id:"99",body:"<b>Existing note</b><br><br>SDR · كلّمني بعد الميتينج<br>&lt;test&gt; &amp; reply"}]);
});

test("a call started from a linked to-do appends once to the matched activity, never a different one",async t=>{
  const {task,status,save,writes}=await fixture(t);
  task.type="TODO";
  assert.deepEqual(await status(),{status:"logged",activityId:"99"});
  await assert.rejects(save({activityId:"98"}));
  await save({comment:"Call on Tuesday"});
  await save({comment:"Call on Tuesday"});
  assert.deepEqual(writes,[{id:"99",body:"<b>Existing note</b><br><br>SDR · Call on Tuesday"}]);
});

test("a verified companyless contact can append once to its own native call and never a company call",async t=>{
  const {task,status,save,call,crm,writes}=await fixture(t);
  Object.assign(task,{type:"EMAIL",insights:undefined,companyId:"",contactOnly:true});
  const report=()=>save({companyId:"",comment:"Try next Tuesday"});
  crm.activityIds=async(_,id,kind)=>kind==="companies"?[]:["99"];
  assert.deepEqual(await status(),{status:"logged",activityId:"99"});
  await assert.rejects(report(),/match/);
  delete call.associations.companies;
  await assert.rejects(save(),/match/);
  assert.deepEqual(await report(),{saved:true});
  assert.deepEqual(await report(),{saved:true});
  assert.equal(writes.length,1);
  assert.match(writes[0].body,/Try next Tuesday$/);
  task.contactOnly=undefined;
  await assert.rejects(report(),/match/);
});

test("accept a person-only native call when the company is unique, and preserve later appends",async t=>{
  const {save,call,writes}=await fixture(t);
  delete call.associations.companies;
  call.properties.hs_call_body=null;
  await save({comment:"One"});
  await save({comment:"Two"});
  await save({comment:"One"});
  assert.deepEqual(writes.map(w=>w.body),["One","One<br><br>SDR · Two"]);
});

test("reject stale or incomplete associations, private IDs, unconfirmed saves and unsupported text",async t=>{
  const {save,task,call,crm,deps,writes,start}=await fixture(t);
  for(const patch of [{activityId:"88"},{taskId:"9"},{contactId:"8"},{companyId:"8"},{confirm:false},
    {activityId:"../9"},{comment:" "},{comment:"x".repeat(2001)},{comment:"a\0b"},{extra:"unexpected"}])
    await assert.rejects(save(patch));
  for(const patch of [{ownershipConflict:true},{insights:false},{doNotContact:true},{status:"COMPLETED"},{owner:"daniel"}]){
    deps.lookup=async()=>({...task,...patch});
    await assert.rejects(save());
  }
  deps.lookup=async()=>task;
  for(const stamp of [null,start-31*60_000,Date.now()+60000]){
    deps.receipt=()=>stamp;
    await assert.rejects(save());
  }
  deps.receipt=()=>start;
  for(const patch of [{hs_call_to_number:"+12025550124"},{hubspot_owner_id:"111"},{hs_call_direction:"INBOUND"},
    {hs_call_status:"IN_PROGRESS"},{hs_call_body:undefined}]){
    const props=call.properties;
    call.properties={...props,...patch};
    await assert.rejects(save());
    call.properties=props;
  }
  const links=call.associations;
  for(const invalid of [{contacts:{results:[]}},{contacts:{results:[{id:"444"},{id:"555"}]}},
    {companies:{results:[{id:"111"}]}}]){
    call.associations={...links,...invalid};
    await assert.rejects(save());
  }
  call.associations=links;
  crm.getPropertyDefinitions=async()=>[{name:"hs_call_body",modificationMetadata:{readOnlyValue:true}}];
  await assert.rejects(save());
  assert.deepEqual(writes,[]);
});

test("an ambiguous or partial timeline never grants a comment target",async t=>{
  const {status,save,crm,writes,call}=await fixture(t);
  crm.activityIds=async()=>["99","100"];
  assert.equal((await status()).activityId,undefined);
  await assert.rejects(save());
  crm.batchRead=async()=>[call,{...call,id:"100"}];
  assert.equal((await status()).activityId,undefined);
  await assert.rejects(save());
  assert.deepEqual(writes,[]);
});

test("detect a changed call body, reassignment or dial and never retry a failed write blindly",async t=>{
  const {save,crm,task,deps,call,start,writes}=await fixture(t);
  let n=0;
  deps.lookup=async()=>++n===1?task:{...task,contactId:"123"};
  await assert.rejects(save());
  deps.lookup=async()=>task;
  n=0;
  deps.receipt=()=>++n>2?start+100:start;
  await assert.rejects(save());
  deps.receipt=()=>start;
  const read=crm.readActivity;
  n=0;
  crm.readActivity=async(...args)=>{
    if(++n===2)call.properties.hs_call_body="Someone else wrote a note";
    return read(...args);
  };
  await assert.rejects(save());
  assert.deepEqual(writes,[]);
  crm.updateCallBodyOnce=async()=>{writes.push("attempt");throw Error("offline")};
  await assert.rejects(save(),/verify the comment/);
  assert.deepEqual(writes,["attempt"]);
});

test("two concurrent edits cannot replace each other",async t=>{
  const {save,writes}=await fixture(t);
  const results=await Promise.allSettled([save(),save()]);
  assert.ok(results.some(r=>r.status==="fulfilled"));
  assert.equal(writes.length,1);
});
