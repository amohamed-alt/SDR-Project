import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dialWorkspaceTask } from "../src/lib/maqsam-dial.ts";
import { reconcileProviderCall } from "../src/lib/workspace-provider-call.ts";
import { logVerifiedCall } from "../src/lib/workspace-activity.ts";
import { callStatus } from "../src/lib/workspace-call-status.ts";
import { getTrials } from "../src/lib/workspace-trials.ts";
import { SDR_OWNERS } from "../src/lib/sdr-owners.ts";

const task={owner:"daniel",id:"42",contactId:"23",companyId:"34",type:"CALL",status:"NOT_STARTED",
  phone:"+1 (202) 555-0123",country:"US",doNotContact:false,insights:true};
const started=1_800_000_000_000;
const row={callKey:"123",referenceId:"test-ref",agentEmail:"rep@example.test",phone:"12025550123",
  direction:"outbound",state:"completed",timestamp:started/1000+1,durationSeconds:12,
  matchStatus:"matched",hubspotContactId:task.contactId};

async function setup(t,source=task){
  const directory=await mkdtemp(join(tmpdir(),"mock-call-events-"));
  const previous=process.env;
  process.env={...previous,SDR_WORKSPACE_DIR:directory,DEMO_MODE:"false",MAQSAM_BASIC_AUTH:"synthetic",
    MAQSAM_DANIEL_AGENT_EMAIL:row.agentEmail,MAQSAM_TARGET_AGENT_EMAIL:"another@example.test",
    MAQSAM_ZEIN_AGENT_EMAIL:"",MAQSAM_URSULA_AGENT_EMAIL:""};
  t.after(async()=>{process.env=previous;await rm(directory,{recursive:true,force:true});});
  let now=started;
  t.mock.method(Date,"now",()=>now);
  const writes=[];
  const crm={
    async getPropertyDefinitions(_type,names){return names.map(name=>({name,type:"string"}));},
    async activityLink(_type,to){return to==="contacts"?7:8;},
    async activityIds(_from,_id,to){return to==="contacts"?[task.contactId]:to==="companies"&&source.companyId?[source.companyId]:[];},
    async batchRead(){return [];},
    async createActivityOnce(type,properties,links){
      const result={type,id:"999",properties,links,associations:{
        contacts:{results:[{id:task.contactId}]},...(source.companyId?{companies:{results:[{id:source.companyId}]}}:{}),
      }};
      writes.push(result);
      return result;
    },
    async readActivity(){return writes[0];},
  };
  const lookup=async(owner,id)=>{
    assert.equal(owner,task.owner);
    assert.equal(id,task.id);
    return source;
  };
  const dispatched=[];
  const log=async(owner,current,final)=>{
    dispatched.push(final);
    return logVerifiedCall(owner,current,final,{crm,lookup,directory});
  };
  async function dial(response={message:"success",call:{referenceId:row.referenceId}}){
    const result=await dialWorkspaceTask({owner:task.owner,taskId:task.id,contactId:task.contactId,companyId:source.companyId,phone:"+"+row.phone},
      {actor:()=>task.owner,lookup,fetchImpl:async()=>Response.json(response)});
    now=started+60_000;
    return result;
  }
  return {crm,writes,dispatched,dial,file:join(directory,"daniel.dial"),setTime:value=>{now=value;},
    status:events=>callStatus(task.owner,task.id,{crm,lookup,providerCalls:async()=>events}),
    reconcile:(changes={},current=source)=>reconcileProviderCall({...row,...changes},{lookup:async()=>current,log})};
}

for(const [state,durationSeconds,outcome,crmStatus] of [
  ["completed",12,"connected","COMPLETED"],["serviced",7,"connected","COMPLETED"],
  ["no_answer",0,"no_answer","NO_ANSWER"],["busy",0,"busy","BUSY"],
]){
  test("Only final "+state+" service evidence produces a verified, deduplicated call",async t=>{
    const x=await setup(t);
    assert.equal(await x.dial(),"accepted");
    const event={...row,state,durationSeconds};
    assert.deepEqual(await x.status([event]),{status:"pending",outcome});
    assert.deepEqual(await x.status([event,event]),{status:"pending"});
    assert.equal(x.writes.length,0);
    assert.equal(await x.reconcile(event),true);
    assert.deepEqual(x.dispatched,[{outcome,durationSeconds,time:row.timestamp*1000}]);
    assert.equal(await x.reconcile(event),true);
    assert.equal(x.writes.length,1);
    const [{type,properties:p,links}]=x.writes;
    assert.equal(type,"calls");
    assert.equal(p.hs_timestamp,new Date(row.timestamp*1000).toISOString());
    assert.equal(p.hs_call_status,crmStatus);
    assert.equal(p.hs_call_duration,String(durationSeconds*1000));
    assert.equal(p.hubspot_owner_id,SDR_OWNERS.daniel.ownerId);
    assert.equal(p.hs_call_to_number,"+"+row.phone);
    assert.deepEqual(links,[{id:task.contactId,typeId:7},{id:task.companyId,typeId:8}]);
  });
}

test("Maqsam reconciliation on a linked to-do records one verified call and trial",async t=>{
  const source=Object.freeze({...task,type:"TODO",insights:true,subject:"Find current decision maker"});
  const x=await setup(t,source);
  assert.equal(await x.dial(),"accepted");
  assert.deepEqual(await x.status([row]),{status:"pending",outcome:"connected"});
  assert.equal(x.writes.length,0);
  assert.equal(await x.reconcile(),true);
  assert.equal(await x.reconcile(),true);
  assert.equal(x.writes.length,1);
  assert.equal(x.writes[0].type,"calls");
  assert.equal((await getTrials(source)).connected,true);
});

test("contact-only dial, provider match and trial survive duplicate delivery without a company association",async t=>{
  const source={...task,companyId:"",contactOnly:true,insights:undefined,type:"EMAIL"};
  const x=await setup(t,source);
  assert.equal(await x.dial(),"accepted");
  assert.deepEqual(await x.status([row]),{status:"pending",outcome:"connected"});
  assert.equal(await x.reconcile({},task),false);
  assert.equal(await x.reconcile(),true);
  assert.equal(await x.reconcile(),true);
  assert.deepEqual(x.writes.map(w=>w.links),[[{id:source.contactId,typeId:7}]]);
  assert.equal((await getTrials(source)).connected,true);
});

test("a native wrong-number outcome on a contact-only task holds repeat calls even after a status refresh",async t=>{
  const source={...task,companyId:"",contactOnly:true,insights:undefined};
  const x=await setup(t,source);
  assert.equal(await x.dial(),"accepted");
  x.crm.activityIds=async()=>["801"];
  x.crm.batchRead=async()=>[{id:"801",properties:{hs_timestamp:String(started),hs_call_direction:"OUTBOUND",
    hs_call_status:"COMPLETED",hs_call_to_number:task.phone,hubspot_owner_id:SDR_OWNERS.daniel.ownerId,
    hs_call_disposition:"17b47fee-58de-441e-a44c-c6300d46f273"}}];
  for(let i=0;i<2;i++)assert.deepEqual(await x.status([]),{status:"logged",outcome:"wrong_number"});
  source.trials=await getTrials(source);
  assert.equal(source.trials.wrong,true);
  x.setTime(started+120_000);
  assert.equal(await x.dial(),"task");
  assert.equal(x.writes.length,0);
});

test("Reject ambiguous outcomes, inconsistent duration, stale task associations and mismatched IDs",async t=>{
  const x=await setup(t);
  assert.equal(await x.dial(),"accepted");
  for(const patch of [
    {state:"ringing"},{state:"connected"},{state:"busy"},{state:"no_answer"},{state:"failed"},{state:""},
    {durationSeconds:0},{durationSeconds:-1},{durationSeconds:undefined},{durationSeconds:NaN},{durationSeconds:80},
    {matchStatus:"ambiguous"},{matchStatus:"unmatched"},{direction:"inbound"},{hubspotContactId:"99"},
    {timestamp:started/1000-2},{timestamp:started/1000+16},{timestamp:started/1000+65},{timestamp:null},
    {referenceId:"incorrect"},{referenceId:null},{agentEmail:"another@example.test"},{agentEmail:""},
    {phone:"+12025550124"},{phone:""},
  ]) assert.equal(await x.reconcile(patch),false);
  for(const patch of [{id:"99"},{contactId:"99"},{owner:"marita"},{phone:"+12025550124"},{companyId:""},
    {ownershipConflict:true},{doNotContact:true},{type:"EMAIL",insights:undefined}]){
    assert.equal(await x.reconcile({}, {...task,...patch}),false);
  }
  assert.equal(await x.reconcile({},null),false);
  process.env.DEMO_MODE="true";
  assert.equal(await x.reconcile(),false);
  assert.deepEqual(x.dispatched,[]);
  assert.deepEqual(x.writes,[]);
});

test("Absent, expired, duplicate, altered and legacy receipts never trigger a CRM call",async t=>{
  const x=await setup(t);
  x.setTime(started+60_000);
  assert.equal(await x.reconcile(),false);
  x.setTime(started);
  assert.equal(await x.dial(),"accepted");
  const receipt=JSON.parse(await readFile(x.file,"utf8"));
  x.setTime(started+30*60_000+500);
  assert.equal(await x.reconcile(),false);
  x.setTime(started+60_000);
  for(const patch of [{previous:[receipt]},{time:started-1},{sealed:undefined},{accepted:false}]){
    await writeFile(x.file,JSON.stringify({...receipt,...patch}));
    assert.equal(await x.reconcile(),false);
  }
  assert.deepEqual(x.dispatched,[]);
  assert.deepEqual(x.writes,[]);
});

test("Uncertain dial responses cannot establish an outcome",async t=>{
  const x=await setup(t);
  assert.equal(await x.dial({message:"success",call:{}}),"uncertain");
  assert.equal(await x.reconcile(),false);
  assert.deepEqual(x.dispatched,[]);
  assert.deepEqual(x.writes,[]);
});
