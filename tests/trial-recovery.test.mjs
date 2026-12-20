import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTrialRecovery } from "../src/lib/trial-recovery.ts";
import { recoverySuggestion } from "../src/lib/recovery-role.ts";
import { SDR_OWNERS } from "../src/lib/sdr-owners.ts";
import { taskKind } from "../src/lib/workspace-task-kind.ts";

const ownerId=SDR_OWNERS.daniel.ownerId;
async function fixture(t){
  const folder=await mkdtemp(join(tmpdir(),"sdr-trial-"));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const task={id:"4",type:"CALL",status:"NOT_STARTED",owner:"daniel",doNotContact:false,
    companyId:"1",contactId:"2",phone:"+971500000222"};
  const db={
    companies:{1:{name:"Example",country:"UAE",sdr_owner:ownerId}},
    contacts:{
      2:{firstname:"Original",jobtitle:"HR director",associatedcompanyid:"1",mobilephone:task.phone,sdr_owner:ownerId},
      3:{firstname:"Alternate",jobtitle:"Talent acquisition",associatedcompanyid:"1",mobilephone:"+971500000333",sdr_owner:ownerId},
    },
    tasks:{4:{hubspot_owner_id:ownerId,hs_task_type:"CALL",hs_task_status:"NOT_STARTED"}},
  };
  const edges={
    "companies/contacts":{1:["2","3"]},"companies/tasks":{1:["4"]},
    "contacts/companies":{2:["1"],3:["1"]},"contacts/tasks":{2:["4"],3:[]},
    "tasks/contacts":{4:["2"]},"tasks/companies":{4:["1"]},"contacts/calls":{3:[]},
  };
  const writes=[];
  const crm={
    listOwners:async()=>[{id:ownerId}],
    batchRead:async(kind,ids)=>ids.filter(id=>db[kind][id]).map(id=>({id,properties:{...db[kind][id]}})),
    readAssociations:async(from,to,ids,opts)=>{
      assert.equal(opts.complete,true);
      return new Map(ids.filter(id=>edges[from+"/"+to]?.[id]).map(id=>[id,[...edges[from+"/"+to][id]]]));
    },
    confirmEmptyHistory:async()=>false,
    getPropertyDefinitions:async()=>[
      {name:"hs_task_type",options:[{value:"CALL"},{value:"TODO"}]},
      {name:"hs_task_status",options:[{value:"NOT_STARTED"}]},
      {name:"hs_timestamp",type:"datetime"},
    ],
    createFollowupTaskOnce:async input=>{
      writes.push(input);
      db.tasks[5]={hubspot_owner_id:input.ownerId,hs_task_type:input.type,hs_task_status:"NOT_STARTED",
        hs_task_subject:input.title,hs_timestamp:input.dueAt};
      edges["contacts/tasks"][input.contactId].push("5");
      edges["companies/tasks"][1].push("5");
      edges["tasks/contacts"][5]=[input.contactId];
      edges["tasks/companies"][5]=[input.companyId];
      return {id:"5",properties:db.tasks[5]};
    },
  };
  const recover=createTrialRecovery(crm,folder,()=>new Date("2026-12-14T15:00:00Z"));
  return {task,db,edges,crm,writes,find:(wrong=false)=>recover(task,wrong),create:(choice,wrong=false)=>recover(task,wrong,choice)};
}

test("rank eligible hiring contacts before the five-choice cutoff without unblocking old outreach",async t=>{
  const f=await fixture(t);
  f.db.contacts[3].jobtitle="HR assistant";
  for (const [id,title] of Object.entries({11:"HR officer",12:"HR analyst",13:"HR manager",14:"Recruiter",
    15:"Talent Assessment",16:"مدير التوظيف",17:"Head of Talent Acquisition",18:"Sales Director"})) {
    f.db.contacts[id]={...f.db.contacts[3],firstname:"Person "+id,jobtitle:title,mobilephone:"+9715000000"+id};
    f.edges["companies/contacts"][1].push(id);
    f.edges["contacts/companies"][id]=["1"];
    f.edges["contacts/tasks"][id]=[];
    f.edges["contacts/calls"][id]=id==="17"?["91"]:[];
  }
  const {options}=await f.find();
  assert.deepEqual(options.map(row=>row.label),["Person 16","Person 15","Person 14","Person 13","Alternate"]);
  assert.match(recoverySuggestion(options[0].detail,"daniel").why,/screening criteria/);
  assert.match(recoverySuggestion(options[0].detail,"marita").why,/shortlist to interview/);
  assert.equal(recoverySuggestion("HR systems · +971500000333","marita").role,"Hiring systems");
  assert.equal(recoverySuggestion("No eligible alternative in HubSpot · Research task only","daniel"),null);
  assert.equal(f.writes.length,0);
  f.edges["contacts/calls"][16]=["92"];
  await assert.rejects(f.create(options[0].id),{status:409});
  assert.equal(f.writes.length,0);
});

test("after all trials a reviewed new HR contact gets one verified protected follow-up",async t=>{
  const f=await fixture(t);
  const [{id,label,detail}]=(await f.find()).options;
  assert.match(id,/^[a-f0-9]{32}$/);
  assert.equal(label,"Alternate");
  assert.match(detail,/Talent acquisition/);
  assert.equal(f.writes.length,0);
  assert.equal((await f.create(id)).createdId,"5");
  assert.equal((await f.create(id)).createdId,"5");
  assert.equal(f.writes.length,1);
  const item=f.writes[0];
  assert.equal(item.type,"CALL");
  assert.equal(item.contactId,"3");
  assert.equal(item.companyId,"1");
  assert.equal(item.ownerId,ownerId);
  assert.equal(item.dueAt,"2026-12-14T20:59:59.000Z");
  assert.equal(taskKind(item.title),"followup");
  assert.match(item.title,/All trials/);
  assert.equal(f.db.tasks[4].hs_task_status,"NOT_STARTED");
});

test("wrong number offers a same-person alternate for manual verification only",async t=>{
  const f=await fixture(t);
  f.db.contacts[2].phone="+971500000444";
  const {options}=await f.find(true);
  assert.equal(options.length,1);
  assert.match(options[0].detail,/444/);
  assert.equal(recoverySuggestion(options[0].detail,"daniel"),null);
  await assert.rejects(f.create(options[0].id,false),{status:409});
  const result=await f.create(options[0].id,true);
  assert.equal(result.createdId,"5");
  assert.equal(f.writes.length,1);
  assert.equal(f.writes[0].type,"TODO");
  assert.equal(f.writes[0].contactId,"2");
  assert.match(f.writes[0].title,/Wrong number · Verify alternate \+971500000444/);
});

test("invalid, suppressed, attempted and non-HR alternatives stay hidden",async t=>{
  for(const edit of [
    f=>f.db.contacts[3].jobtitle="Operations",
    f=>f.db.contacts[3].do_not_call="true",
    f=>f.db.contacts[3].sdr_followup_signal="callback",
    f=>f.db.contacts[3].mobilephone=f.task.phone,
    f=>f.db.contacts[3].phone_number_status="wrong_number",
    f=>f.edges["contacts/calls"][3]=["15"],
    f=>{f.edges["contacts/tasks"][3]=["9"];f.db.tasks[9]={...f.db.tasks[4]}},
  ]){
    const f=await fixture(t);
    edit(f);
    const {options}=await f.find();
    assert.equal(options.length,1);
    assert.match(options[0].detail,/Research task only/);
    assert.equal(options[0].detail.includes("333"),false);
    await f.create(options[0].id);
    assert.equal(f.writes[0].type,"TODO");
    assert.equal(f.writes[0].contactId,"2");
  }
});

test("changed identity, phone, ownership, links, suppression, duplicates and incomplete data block confirmation",async t=>{
  for(const edit of [
    f=>f.db.contacts[3].firstname="Changed",
    f=>f.db.contacts[3].mobilephone="+971500009999",
    f=>f.db.contacts[2].mobilephone="+971500009999",
    f=>f.db.contacts[2].do_not_contact="yes",
    f=>f.db.contacts[3].sdr_owner="other",
    f=>f.db.companies[1].sdr_owner="other",
    f=>f.db.tasks[4].hubspot_owner_id="other",
    f=>f.db.tasks[4].hs_task_status="COMPLETED",
    f=>f.edges["contacts/companies"][3].push("8"),
    f=>f.edges["tasks/companies"][4]=["8"],
    f=>f.edges["tasks/contacts"][4]=["3"],
    f=>delete f.edges["contacts/tasks"][3],
    f=>{f.edges["contacts/tasks"][3]=["9"];f.db.tasks[9]={...f.db.tasks[4]}},
    f=>f.crm.listOwners=async()=>[],
  ]){
    const f=await fixture(t);
    const [{id}]=(await f.find()).options;
    edit(f);
    await assert.rejects(f.create(id),{status:409});
    assert.equal(f.writes.length,0);
  }
});

test("uncertain HubSpot delivery never replays the task create",async t=>{
  const f=await fixture(t);
  const [{id}]=(await f.find()).options;
  const write=f.crm.createFollowupTaskOnce;
  f.crm.createFollowupTaskOnce=async item=>{await write(item);throw Error("lost response")};
  await assert.rejects(f.create(id),/lost response/);
  await assert.rejects(f.create(id),{status:409});
  assert.equal(f.writes.length,1);
});

test("wrong post-write association is not success",async t=>{
  const f=await fixture(t);
  const [{id}]=(await f.find()).options;
  const write=f.crm.createFollowupTaskOnce;
  f.crm.createFollowupTaskOnce=async item=>{const task=await write(item);f.edges["tasks/companies"][5]=["8"];return task};
  await assert.rejects(f.create(id),{status:502});
  assert.equal(f.writes.length,1);
});

test("verified to-do attempts can recover another person without changing the source task", async t => {
  const f = await fixture(t);
  Object.assign(f.task, {type:"TODO", subject:"Find current decision maker", insights:true});
  f.db.tasks[4].hs_task_type = "TODO";
  const [{id}] = (await f.find()).options;
  assert.ok(id);
  assert.equal(f.writes.length, 0);
  f.db.tasks[4].hs_task_type = "EMAIL";
  await assert.rejects(f.create(id), {status:409});
  assert.equal(f.writes.length, 0);
});
