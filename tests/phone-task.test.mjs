import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {mkdtemp,rm} from "node:fs/promises";
import {registerHooks} from "node:module";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {NextRequest} from "next/server.js";
import {phoneTask,phoneTaskInput} from "../src/lib/phone-task.ts";
import {SDR_OWNERS} from "../src/lib/sdr-owners.ts";
import {SESSION,issueSession,rotateCode} from "../src/lib/workspace-auth.ts";
import {addStop} from "../src/lib/workspace-contact-stop.ts";
import {withOwnershipLock} from "../src/lib/ownership-lock.ts";

const profile="https://www.linkedin.com/in/test-sam";
const input={taskId:"11",contactId:"21",companyId:"31",targetId:"22",profile,confirm:true};
const clock=()=>new Date("2026-12-23T09:15:00Z");

async function fixture(t,owner="daniel"){
  const directory=await mkdtemp(join(tmpdir(),"sdr-phone-task-"));
  const previous=process.env;
  process.env={...previous,SDR_WORKSPACE_DIR:directory};
  t.after(async()=>{process.env=previous;await rm(directory,{recursive:true,force:true});});
  const ownerId=SDR_OWNERS[owner].ownerId;
  const origin={id:"21",properties:{sdr_owner:ownerId}};
  const target={id:"22",properties:{sdr_owner:ownerId,gtm_linkedin_url:profile+"/?trk=test",phone:"+12025550130",firstname:"Sam",lastname:"Example"}};
  const company={id:"31",properties:{name:"Test Company",sdr_owner:ownerId}};
  const source={owner,id:"11",company:company.properties.name,companyId:"31",contactId:"21",status:"NOT_STARTED",doNotContact:false,ats:{linked:true}};
  const f={directory,source,company,target,origin,profiles:[],companies:["31"],history:[],empty:true,created:[],links:["22"],accounts:["31"],members:[origin,target]};
  const crm={
    async listOwners(){return [{id:ownerId}];},
    async getPropertyDefinitions(){
      return [{name:"hs_task_status",options:[{value:"NOT_STARTED"}]},{name:"hs_task_type",options:[{value:"CALL",hidden:f.disabled}]},{name:"hs_timestamp",type:"datetime"}];
    },
    async availablePropertyNames(){return new Set([...Object.keys(target.properties),"hs_linkedin_url","mobilephone","do_not_call","hs_lead_status","phone_number_status"]);},
    async searchPhoneContacts(){return f.profiles;},
    async activityIds(){return f.companies;},
    async readAssociations(from,to,ids,options){
      assert.equal(options?.complete,true);
      const links={
        "companies/contacts":f.members.map(row=>row.id),
        "contacts/tasks":f.history,
        "tasks/contacts":f.links,
        "tasks/companies":f.accounts,
      }[from+"/"+to];
      assert.ok(links);
      return new Map(ids.map(id=>[id,links]));
    },
    async confirmEmptyHistory(from,to,id){
      assert.deepEqual([from,to,id],["contacts","tasks","22"]);
      return f.empty;
    },
    async batchRead(type,ids){
      const rows={companies:[company],contacts:f.members,tasks:f.tasks}[type];
      return rows.filter(row=>ids.includes(row.id));
    },
    async createFollowupTaskOnce(data){
      f.created.push(data);
      if(f.timeout)throw Error("Ambiguous response");
      f.add("35",{hs_task_subject:data.title,hs_timestamp:data.dueAt,...f.patch});
      return {id:"35"};
    },
  };
  f.tasks=[];
  f.add=(id,properties={})=>{
    f.history.push(id);
    f.tasks.push({id,properties:{hubspot_owner_id:ownerId,hs_task_type:"CALL",hs_task_status:"NOT_STARTED",hs_timestamp:"2026-12-31T10:00:00Z",...properties}});
  };
  f.crm=crm;
  f.run=(extra={},rep=owner)=>phoneTask(rep,phoneTaskInput.parse({...input,...extra}),{
    crm,directory,clock,lookup:async (key,id,strict)=>{assert.equal(strict,true);return source;},
  });
  return f;
}

for(const owner of ["marita","daniel"])test(owner+" can add the verified LinkedIn match to today's queue once",async t=>{
  const f=await fixture(t,owner);
  f.add("23",{hs_task_status:"COMPLETED"});
  assert.deepEqual(await f.run({profile:"https://eg.linkedin.com/in/Test-Sam/?ref=demo"}),{taskId:"35",verified:true,reused:false});
  assert.equal(f.created[0].type,"CALL");
  assert.equal(f.created[0].ownerId,SDR_OWNERS[owner].ownerId);
  assert.equal(f.created[0].companyId,"31");
  assert.equal(f.created[0].contactId,"22");
  assert.match(f.created[0].title,/Sam Example/);
  assert.equal(new Date(Date.parse(f.created[0].dueAt)+10800000).toISOString().slice(0,10),"2026-12-23");
  assert.deepEqual(await f.run(),{taskId:"35",verified:true,reused:true});
  f.target.properties.do_not_call="true";
  await assert.rejects(f.run());
  assert.equal(f.created.length,1);
});

test("reuse active work unchanged, even an existing non-call follow-up",async t=>{
  const f=await fixture(t);
  f.add("34",{hs_task_type:"EMAIL",hs_task_subject:"Follow-up tomorrow",hs_task_status:"DEFERRED"});
  const before=structuredClone(f.tasks);
  assert.deepEqual(await f.run(),{taskId:"34",verified:true,reused:true});
  assert.deepEqual(f.tasks,before);
  assert.equal(f.created.length,0);
});

test("the matched person can be the original contact, without duplicating that task",async t=>{
  const f=await fixture(t);
  f.members=[f.origin];
  Object.assign(f.origin.properties,f.target.properties);
  f.links=["21"];
  f.add("11");
  assert.deepEqual(await f.run({targetId:"21"}),{taskId:"11",verified:true,reused:true});
  assert.equal(f.created.length,0);
});

test("refuse stale scope, other owners, multiple identities and suppressed or unusable destinations",async t=>{
  const f=await fixture(t);
  for(const rep of ["marita","ursula","manager"])await assert.rejects(f.run({},rep));
  for(const extra of [{contactId:"7"},{taskId:"7"},{companyId:"7"},{targetId:"7"},{profile:profile+"-other"}])await assert.rejects(f.run(extra));
  for(const [item,changes] of [
    [f.source,[{status:"COMPLETED"},{ats:{linked:false}},{ownershipConflict:true},{trials:{replied:true}},{workspaceChannels:{call:true}}]],
    [f.company.properties,[{do_not_call:"true"},{hs_lead_status:"UNQUALIFIED"},{sdr_owner:"99"}]],
    [f.target.properties,[{phone:""},{phone_number_status:"Wrong Number"},{sdr_owner:""},{sdr_owner:"99"},{do_not_call:"true"},
      {hs_lead_status:"UNQUALIFIED"},{hs_linkedin_url:profile+"-other"},{associatedcompanyid:"77"}]],
    [f,[{companies:["31","32"]},{disabled:true},{empty:false},{history:["90"]},{members:[...f.members,{id:"55",properties:{gtm_linkedin_url:profile}}]}]],
  ]){
    for(const change of changes){
      const old={...item};
      Object.assign(item,change);
      await assert.rejects(f.run(),JSON.stringify(change));
      for(const key of Object.keys(change))delete item[key];
      Object.assign(item,old);
    }
  }
  await addStop("22","manager","call");
  await assert.rejects(f.run());
  assert.equal(f.created.length,0);
});

test("do not reuse another owner's or ambiguously linked task, or create a competing one",async t=>{
  const f=await fixture(t);
  f.add("81",{hubspot_owner_id:SDR_OWNERS.marita.ownerId});
  await assert.rejects(f.run());
  f.tasks[0].properties.hubspot_owner_id=SDR_OWNERS.daniel.ownerId;
  f.links=["22","23"];
  await assert.rejects(f.run());
  f.links=["22"];f.accounts=["32"];
  await assert.rejects(f.run());
  assert.equal(f.created.length,0);
});

test("an uncertain POST is not repeated, and can be reconciled after indexing",async t=>{
  const f=await fixture(t);
  f.timeout=true;
  await assert.rejects(f.run());
  await assert.rejects(f.run());
  f.add("37",{hs_task_subject:f.created[0].title,hs_timestamp:f.created[0].dueAt});
  assert.deepEqual(await f.run(),{taskId:"37",verified:true,reused:true});
  assert.equal(f.created.length,1);
});

test("the company lock and CRM readback protect writes across requests",async t=>{
  const f=await fixture(t);
  await withOwnershipLock("31",()=>assert.rejects(f.run()),f.directory);
  assert.equal(f.created.length,0);
  f.accounts=["31","32"];
  await assert.rejects(f.run());
  await assert.rejects(f.run());
  assert.equal(f.created.length,1);
});

test("owner and consent changes during preflight stop the POST",async t=>{
  const f=await fixture(t);
  const initial={...f.target.properties};
  const read=f.crm.listOwners;
  for(const change of [{sdr_owner:"99"},{do_not_call:"true"},{gtm_linkedin_url:profile+"-changed"},{phone:""}]){
    f.target.properties={...initial};
    f.crm.listOwners=async()=>{
      f.target.properties={...initial,...change};
      return read();
    };
    await assert.rejects(f.run());
  }
  assert.equal(f.created.length,0);
});

test("the route requires a live session, explicit confirmation and same-origin JSON",async t=>{
  const aliases=registerHooks({resolve(id,context,next){
    if(id==="@/lib/hubspot"||id==="@/lib/workspace-tasks")
      return {url:"data:text/javascript,export const getWorkspaceTask=async()=>null",shortCircuit:true};
    if(id.startsWith("@/lib/"))return next("../src/"+id.slice(2)+".ts",{...context,parentURL:import.meta.url});
    return next(id,context);
  }});
  const {POST}=await import("../src/app/api/workspace/phones/task/route.ts");
  aliases.deregister();
  await fixture(t);
  const password=randomBytes(32).toString("hex");
  const origin="https://sdr.example.org";
  Object.assign(process.env,{SDR_ADMIN_PASSWORD:password,DEMO_MODE:"false",GOOGLE_REDIRECT_URI:origin+"/callback"});
  const rep=issueSession("daniel",rotateCode("daniel"));
  const manager=issueSession("manager",password);
  const request=async(cookie,headers={},patch={})=>{
    const response=await POST(new NextRequest(origin+"/api/workspace/phones/task",{method:"POST",
      headers:{...(cookie?{cookie:SESSION+"="+cookie}:{}),origin,"content-type":"application/json",...headers},body:JSON.stringify({...input,...patch})}));
    assert.ok((await response.json()).error);
    return response.status;
  };
  assert.equal(await request(null),401);
  assert.equal(await request(manager,{"x-workspace-mode":"simulate","x-workspace-owner":"marita"}),403);
  assert.equal(await request(rep,{"x-workspace-owner":"daniel"}),403);
  assert.equal(await request(rep,{origin:"https://other.example.org"}),403);
  assert.equal(await request(rep,{"content-type":"text/plain"}),403);
  for(const extra of [{confirm:false},{targetId:"01"},{phone:"123"},{owner:"marita"},{profile:"https://linkedin.com/company/test"}])
    assert.equal(await request(rep,{},extra),400);
});
