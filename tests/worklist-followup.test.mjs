import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { NextRequest } from "next/server.js";
import { SESSION, issueSession, rotateCode } from "../src/lib/workspace-auth.ts";
import { createWorklistFollowup } from "../src/lib/worklist-followup.ts";
import { SDR_OWNERS } from "../src/lib/sdr-owners.ts";
import { taskKind } from "../src/lib/workspace-task-kind.ts";
import { channelFor } from "../src/app/worklist/queue.ts";

// Exercise the actual request schema and session checks. The route fixture can
// only return a missing task and has no CRM methods, even with real env vars.
const aliases = registerHooks({resolve(id, context, next) {
  if (id === "@/lib/hubspot") return {url:"data:text/javascript,export {};",shortCircuit:true};
  if (id === "@/lib/workspace-tasks") return {
    url:"data:text/javascript,export const reads=[];export const getWorkspaceTask=async(...args)=>{reads.push(args);return null}",
    shortCircuit:true
  };
  if (id.startsWith("@/lib/")) return next("../src/"+id.slice(2)+".ts",{...context,parentURL:import.meta.url});
  return next(id,context);
}});
const { POST } = await import("../src/app/api/workspace/worklist/route.ts");
const { reads } = await import("@/lib/workspace-tasks");
aliases.deregister();

const sourceId="31", contactId="11", companyId="23", createdId="89";
const owner="marita", ownerId=SDR_OWNERS[owner].ownerId;
const plan = (type="Call") => ({
  taskId:sourceId, contactId, companyId, type, urgent:false,
  expectedDue:"2026-10-12T09:30:00.000Z",
  due:new Date(Date.now()+86400000).toISOString(),
});
async function temp(t) {
  const dir=await mkdtemp(join(tmpdir(),"worklist-followup-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}

test("route requires a live signed role, owner isolation and explicit confirmation before lookup",async t=>{
  const dir=await temp(t);
  const env={SDR_ADMIN_PASSWORD:randomBytes(32).toString("hex"),SDR_WORKSPACE_DIR:dir,DEMO_MODE:"false"};
  const before={...process.env};
  Object.assign(process.env,env);
  t.after(()=>{for (const key of Object.keys(env)) {
    if (before[key]===undefined) delete process.env[key];
    else process.env[key]=before[key];
  }});
  const rep=issueSession(owner,rotateCode(owner));
  const manager=issueSession("manager",env.SDR_ADMIN_PASSWORD);
  const live={"x-workspace-owner":owner,"x-workspace-mode":"live"};
  const send=async (token,headers={},fields={})=>{
    const response=await POST(new NextRequest("https://example.invalid/api/workspace/worklist",{
      method:"POST",headers:{"content-type":"application/json",...(token?{cookie:SESSION+"="+token}:{}),...headers},
      body:JSON.stringify({...plan(),confirm:true,...fields})
    }));
    assert.match(response.headers.get("cache-control"),/no-store/);
    return response.status;
  };
  assert.equal(await send(null),401);
  assert.equal(await send("invalid",live),401);
  assert.equal(await send(rep,live),403);
  assert.equal(await send(manager),403);
  assert.equal(await send(manager,{...live,"x-workspace-mode":"simulate"}),403);
  for(const bad of [{confirm:false},{confirm:undefined},{type:"sms"},{owner:"daniel"},{contactId:""},{companyId:"0"},{companyId:undefined},{contactOnly:true},{note:"A".repeat(501)}]){
    assert.equal(await send(rep,{},bad),400);
  }
  process.env.DEMO_MODE="true";
  assert.equal(await send(rep),503);
  process.env.DEMO_MODE="false";
  assert.deepEqual(reads,[]);
  assert.equal(await send(rep),409);
  assert.equal(await send(manager,{...live,"x-workspace-owner":"daniel"}),409);
  assert.equal(await send(rep,{},{companyId:""}),409);
  assert.deepEqual(reads,[[owner,sourceId],["daniel",sourceId],[owner,sourceId]]);
});

async function fixture(t,type){
  const directory=await temp(t), input=plan(type);
  const task={insights:true,id:sourceId,owner,companyId,contactId,due:input.expectedDue,status:"NOT_STARTED",
    firstName:"Sam",lastName:"Lee",company:"Example",doNotContact:false,
    email:"sam@example.invalid",phone:"+12025550120",linkedin:"https://www.linkedin.com/in/example",whatsappOptIn:true};
  const history=[sourceId], records={
    [sourceId]:{id:sourceId,properties:{hs_task_type:"CALL",hs_task_status:"NOT_STARTED",hubspot_owner_id:ownerId,hs_timestamp:task.due}}
  };
  const links={"contacts/tasks":history,"tasks/contacts":[contactId],"tasks/companies":[companyId]};
  const creates=[],lookups=[];
  const lookup=async (rep,id)=>{
    lookups.push([rep,id]);
    return {...task};
  };
  const crm={
    getPropertyDefinitions:async ()=>Object.entries({
      hs_task_type:["CALL","EMAIL","TODO","LINKED_IN"],hs_task_priority:["HIGH"],hs_task_status:["NOT_STARTED"]
    }).map(([name,values])=>({name,options:values.map(value=>({value,hidden:false}))})),
    readAssociations:async (from,to,ids,options)=>{
      assert.equal(options.complete,true);
      assert.equal(options.requireEverySource,true);
      assert.deepEqual(ids,[from==="contacts"?contactId:createdId]);
      return new Map([[ids[0],links[from+"/"+to]]]);
    },
    batchRead:async (kind,ids,keys)=>{
      assert.equal(kind,"tasks");
      return ids.map(id=>records[id]).filter(Boolean).map(r=>({...r,
        properties:Object.fromEntries(keys.map(k=>[k,r.properties[k]]))}));
    },
    createFollowupTaskOnce:async payload=>{
      creates.push(payload);
      history.push(createdId);
      records[createdId]={id:createdId,properties:{hs_timestamp:String(Date.parse(payload.dueAt)),
        hs_task_type:payload.type,hs_task_subject:payload.title,hs_task_status:"NOT_STARTED",
        hs_task_body:payload.body,hs_task_priority:payload.priority,hubspot_owner_id:payload.ownerId}};
      return {id:createdId};
    }
  };
  const run=(changes={},read=lookup)=>createWorklistFollowup(owner,{...input,...changes},crm,read,directory);
  return {input,task,history,records,links,creates,lookups,crm,run};
}

for(const [type,hubspot] of Object.entries({Call:"CALL",Email:"EMAIL",LinkedIn:"LINKED_IN",WhatsApp:"TODO"})){
  test(type+" follow-up round trips to the correct channel, with verified owner and associations",async t=>{
    const {input,run,creates,lookups}=await fixture(t,type);
    const urgent=type==="WhatsApp";
    const result=await run({urgent,note:"Discuss <scope> & team\nThursday"});
    assert.deepEqual(result,{created:true,taskId:createdId,reused:false});
    assert.deepEqual(lookups,[[owner,sourceId],[owner,sourceId]]);
    assert.equal(creates.length,1);
    const [payload]=creates;
    assert.equal(payload.type,hubspot);
    assert.equal(payload.ownerId,ownerId);
    assert.equal(payload.contactId,contactId);
    assert.equal(payload.companyId,companyId);
    assert.equal(payload.dealId,"");
    assert.equal(payload.dueAt,input.due);
    assert.equal(payload.priority,urgent?"HIGH":undefined);
    assert.equal(payload.body,"Discuss &lt;scope&gt; &amp; team<br>Thursday");
    assert.equal(taskKind(payload.title),"followup");
    assert.equal(channelFor({subject:payload.title,type:payload.type}),type);
  });
}

test("a contact-only follow-up links the person and confirms the absence of a company before a retry",async t=>{
  const {run,task,creates,crm,links}=await fixture(t);
  const input={companyId:""};
  Object.assign(task,{companyId:"",insights:undefined});
  await assert.rejects(run(input),{status:409});
  task.contactOnly=true;
  await assert.rejects(run(input,async()=>({...task,doNotContact:true})),{status:409});
  await assert.rejects(run(input,async()=>({...task,ownershipReason:"Conflict"})),{status:409});
  await assert.rejects(run(),{status:409});
  assert.equal(creates.length,0);
  let empty=false;
  crm.confirmEmptyHistory=async(kind,target,id)=>{
    assert.deepEqual([kind,target,id],["tasks","companies",createdId]);
    return empty;
  };
  await assert.rejects(run(input),{status:502});
  empty=true;
  links["tasks/contacts"]=[contactId,"77"];
  await assert.rejects(run(input),{status:502});
  links["tasks/contacts"]=[contactId];
  assert.equal((await run(input)).reused,true);
  assert.equal(creates.length,1);
  assert.equal(creates[0].contactId,contactId);
  assert.ok(!creates[0].companyId);
});

test("bad timing, stale identity, ownership changes and contact holds never reach a write",async t=>{
  const {run,creates,task}=await fixture(t);
  for(const due of ["not-a-day",new Date(Date.now()-60000).toISOString(),new Date(Date.now()+367*86400000).toISOString()]){
    await assert.rejects(run({due}),{status:400});
  }
  for (const change of [{insights:undefined},{leadStatus:"UNQUALIFIED"},{companyLeadStatus:"Unqualified"},{trials:{evidenceUnavailable:true}},{id:"77"},{owner:"daniel"},{companyId:"20"},{contactId:"7"},{due:""},
    {status:"COMPLETED"},{doNotContact:true},{doNotContact:undefined},{ownershipConflict:true},
    {trials:{wrong:true}},{trials:{exhausted:true}},{trials:{replied:true}}]) {
    await assert.rejects(run({},async()=>({...task,...change})),{status:409});
  }
  let calls=0;
  await assert.rejects(run({},async()=>({...task,doNotContact:++calls===2})),{status:409});
  assert.equal(calls,2);
  assert.equal(creates.length,0);
});

test("missing destinations, missing WhatsApp consent and channel-specific stops are enforced",async t=>{
  const {run,task,creates}=await fixture(t);
  for(const [type,field] of Object.entries({Call:"phone",Email:"email",LinkedIn:"linkedin",WhatsApp:"phone"})){
    const block={workspaceChannels:{[type.toLowerCase()]:{key:"stop",crmBlocked:false}}};
    for(const restrictions of [{[field]:""},block]){
      await assert.rejects(run({type},async()=>({...task,...restrictions})),{status:409});
    }
  }
  for (const [type,restriction] of [["WhatsApp",{whatsappOptIn:false}],["WhatsApp",{whatsappDeclined:true}],["Email",{emailOptOut:true}]]) {
    await assert.rejects(run({type},async()=>({...task,...restriction})),{status:409});
  }
  assert.equal(creates.length,0);
});

test("missing associations, partial history and open duplicates fail before creation",async t=>{
  const {history,records,run,creates,input}=await fixture(t);
  history.splice(0);
  await assert.rejects(run(),{status:409});
  history.push(sourceId,"78");
  await assert.rejects(run(),{status:409});
  records["78"]={id:"78",properties:{...records[sourceId].properties,hs_timestamp:input.due}};
  await assert.rejects(run(),/already exists/);
  records["78"].properties.hs_timestamp=String(Date.parse(input.due));
  await assert.rejects(run(),/already exists/);
  assert.equal(creates.length,0);
  records["78"].properties.hs_task_status="COMPLETED";
  await run();
  assert.equal(creates.length,1);
});

test("a duplicated or substituted history row is rejected even if the result count matches",async t=>{
  const {history,records,crm,run,creates}=await fixture(t);
  history.push("77");
  records["77"]={...records[sourceId],id:"77"};
  const original=crm.batchRead;
  for(const id of [sourceId,"999"]){
    crm.batchRead=async (...args)=>{
      const result=await original(...args);
      if(result.length===2)result[1].id=id;
      return result;
    };
    await assert.rejects(run(),/Incomplete task history/);
  }
  assert.equal(creates.length,0);
  crm.batchRead=async (...args)=>(await original(...args)).reverse();
  assert.equal((await run()).reused,false);
});

test("task type, status and high priority must be available before the write intent is persisted",async t=>{
  const {crm,run,creates}=await fixture(t,"LinkedIn");
  const options=crm.getPropertyDefinitions;
  for(const name of ["hs_task_type","hs_task_status","hs_task_priority"]){
    crm.getPropertyDefinitions=async (kind,names)=>{
      assert.equal(kind,"tasks");
      assert.ok(names.includes(name));
      const fields=await options();
      for(const opt of fields.find(f=>f.name===name).options)opt.hidden=true;
      return fields;
    };
    await assert.rejects(run({urgent:true}),{status:502,message:/HubSpot task options/});
  }
  crm.getPropertyDefinitions=async()=>{throw new Error("Unable to load schema")};
  await assert.rejects(run({urgent:true}),{status:502,message:/HubSpot task options/});
  assert.equal(creates.length,0);
  crm.getPropertyDefinitions=async (kind,names)=>{
    assert.ok(!names.includes("hs_task_priority"));
    return (await options()).filter(f=>f.name!=="hs_task_priority");
  };
  assert.equal((await run()).reused,false);
  assert.equal(creates.length,1);
});

test("partial post-write verification cannot trigger a second create after a retry",async t=>{
  const {links,records,creates,run}=await fixture(t);
  const submit=()=>run({urgent:true});
  links["tasks/contacts"]=["777"];
  await assert.rejects(submit(),{status:502});
  links["tasks/contacts"]=[contactId];
  links["tasks/companies"]=[];
  await assert.rejects(submit(),{status:502});
  links["tasks/companies"]=[companyId];
  const row=records[createdId];
  for(const [key,bad] of Object.entries({hs_task_type:"EMAIL",hs_task_priority:"MEDIUM",
    hs_timestamp:"0",hs_task_subject:"Different",hs_task_status:"COMPLETED",hubspot_owner_id:"12"})){
    const prior=row.properties[key];
    row.properties[key]=bad;
    await assert.rejects(submit(),{status:502});
    row.properties[key]=prior;
  }
  assert.deepEqual(await submit(),{created:true,taskId:createdId,reused:true});
  await assert.rejects(run({urgent:true,note:"Different intent"}),{status:409});
  assert.equal(creates.length,1);
});

test("an uncertain create stays journaled and is never resent",async t=>{
  const {crm,run}=await fixture(t);
  let attempts=0;
  crm.createFollowupTaskOnce=async()=>{attempts++;throw new Error("transport timeout")};
  await assert.rejects(run(),/transport timeout/);
  await assert.rejects(run(),{status:409});
  assert.equal(attempts,1);
});
