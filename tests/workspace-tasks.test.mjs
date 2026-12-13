import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { createWorkspaceTaskStore } from "../src/lib/workspace-task-store.ts";
import { SDR_OWNERS } from "../src/lib/sdr-owners.ts";
import { CONNECTED_DISPOSITIONS, WRONG_NUMBER_DISPOSITION } from "../src/lib/meeting-creator-queue.ts";

const owner=SDR_OWNERS.marita.ownerId;
const other=SDR_OWNERS.daniel.ownerId;
const due="2099-10-12";
const now=new Date("2026-11-14T02:00:00Z");
const task=(id,ts,ownerId=owner,status="NOT_STARTED")=>({id,properties:{
  hs_task_subject:"[SDR · Abdullah] Call · Example",hubspot_owner_id:ownerId,hs_timestamp:ts,hs_task_status:status,hs_task_type:"CALL"
}});
async function fixture(t) {
  const dir=await mkdtemp(path.join(tmpdir(),"workspace-tasks-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const record=(id,properties)=>({id,properties});
  const records={
    companies:{"20":record("20",{name:"Test Company",country:"Egypt"})},
    contacts:{
      "10":record("10",{company_id:"20",firstname:"Sam",mobilephone:"00 20 (100) 000-0000",phone:"+201010101010",email:"sam@example.com"}),
      "11":record("11",{company_id:"20",firstname:"Jo",phone:"+201022222222"}),
    },
    tasks:{
      "30":task("30","2026-11-13T21:00:00Z"),
      "31":task("31","2026-11-13T20:59:59Z"),
      "32":task("32","2026-11-14T20:59:59Z"),
      "33":task("33","2026-11-14T01:00:00Z",other),
      "34":task("34","2026-11-14T01:00:00Z",owner,"COMPLETED"),
    },
    calls:{},
  };
  const links={
    "companies/contacts":{"20":["10","11"]},
    "contacts/tasks":{},"contacts/calls":{},"companies/tasks":{},"companies/calls":{},
    "tasks/contacts":{"30":["10"],"31":["11"],"32":["10","11"],"33":["11"]},
    "tasks/companies":{"30":["20"],"31":["20"],"32":["20"]},
  };
  const queries=[],reads=[],creates=[],updates=[];
  const crm={
    availablePropertyNames:async()=>new Set(["associatedcompanyid","whatsapp_opt_in","whatsapp_opt_out","do_not_call","do_not_contact","sdr_followup_signal"]),
    getPropertyDefinitions:async()=>[
      {name:"hs_task_type",options:[{value:"CALL"}]},
      {name:"hs_task_status",options:[{value:"NOT_STARTED"},{value:"COMPLETED"}]},
    ],
    listOwners:async()=>[{id:owner},{id:other}],
    searchWorkspacePage:async (kind,props,filters,sort,limit,after)=>{
      queries.push({kind,props,filters,sort,limit,after});
      const results=Object.values(records[kind]);
      return {results,total:results.length,paging:{next:{after:"50"}}};
    },
    batchRead:async (kind,ids)=>{
      reads.push({kind,ids});
      return ids.map(i=>records[kind][i]).filter(Boolean);
    },
    readAssociations:async (from,to,ids,opts)=>{
      assert.equal(opts.complete,true);
      const table=links[from+"/"+to];
      assert.ok(table,from+"/"+to);
      return new Map(ids.filter(i=>table[i]!==null).map(i=>[i,table[i]||[]]));
    },
    completeTaskOnce:async id=>{
      updates.push(id);
      records.tasks[id].properties.hs_task_status="COMPLETED";
    },
    createFollowupTaskOnce:async payload=>{
      creates.push(payload);
      const result=task("40",payload.dueAt,payload.ownerId);
      result.properties.hs_task_subject=payload.title;
      records.tasks["40"]=result;
      links["tasks/contacts"]["40"]=[payload.contactId];
      links["tasks/companies"]["40"]=[payload.companyId];
      return result;
    },
  };
  const store=()=>createWorkspaceTaskStore(crm,dir);
  return {crm,records,links,queries,reads,creates,updates,store};
}

test("list refreshes ownership and status before fetching contacts and uses Riyadh boundaries",async t=>{
  const {store,reads,queries}=await fixture(t);
  const list=await store().list("marita","today","50",now);
  assert.deepEqual(list.tasks.map(x=>x.id),["30","32"]);
  assert.equal(list.after,"50");
  assert.equal(queries[0].after,"50");
  assert.equal(queries[0].filters[0].value,owner);
  assert.equal(queries[0].filters[2].value,String(Date.parse("2026-11-13T21:00:00Z")));
  assert.deepEqual(reads.find(r=>r.kind==="contacts").ids,["10"]);
  assert.equal(list.tasks[0].assignedByAbdullah,true);
  assert.equal(list.tasks[0].phone,"+201000000000");
  assert.equal(list.tasks[0].whatsappOptIn,false);
  assert.equal(list.tasks[0].whatsappDeclined,false);
  assert.equal(list.tasks[1].contactId,"");
  assert.equal(list.tasks[1].doNotContact,true);
  assert.equal(await store().get("marita","33"),null);
  assert.equal(await store().get("marita","34"),null);
  assert.deepEqual((await store().list("marita","overdue",undefined,now)).tasks.map(x=>x.id),["30","31"]);
});

test("channel suppression overrides consent, including conflicting opt-in and opt-out", async t=>{
  const {store,records}=await fixture(t);
  const contact=records.contacts["10"].properties;
  contact.whatsapp_opt_in="true";
  assert.equal((await store().get("marita","30")).whatsappOptIn,true);
  Object.assign(contact,{whatsapp_opt_out:"true",hs_email_optout:"true"});
  const row=await store().get("marita","30");
  assert.equal(row.whatsappDeclined,true);
  assert.equal(row.whatsappOptIn,false);
  assert.equal(row.emailOptOut,true);
  Object.assign(contact,{whatsapp_opt_out:"",whatsapp_opt_in:"false",do_not_contact:"yes"});
  assert.equal((await store().get("marita","30")).doNotContact,true);
  assert.equal((await store().get("marita","30")).whatsappDeclined,true);
  assert.equal((await store().assign("marita",["10"],due,true)).items[0].status,"blocked");
});

test("complete updates only owned open tasks once, verifies result and handles reassignment",async t=>{
  const {store,crm,updates}=await fixture(t);
  await assert.rejects(store().complete("marita","33"),{status:404});
  assert.equal((await store().complete("marita","30")).reused,false);
  assert.equal((await store().complete("marita","30")).reused,true);
  assert.deepEqual(updates,["30"]);
  crm.completeTaskOnce=async()=>{};
  await assert.rejects(store().complete("marita","31"),{status:502});
  crm.getPropertyDefinitions=async()=>[];
  await assert.rejects(store().complete("marita","31"),{status:502});
});

test("one candidate per company, historic calls and other contacts' activity excluded",async t=>{
  const {store,links,records,queries}=await fixture(t);
  assert.deepEqual((await store().candidates("marita","9")).items.map(c=>c.contactId),["10"]);
  assert.ok(queries[0].filters.some(f=>f.propertyName==="hs_object_id"&&f.value==="9"));
  assert.ok(queries[0].filters.some(f=>f.propertyName==="sdr_owner"&&f.value===owner));
  const none=async()=>assert.deepEqual((await store().candidates()).items,[]);
  links["contacts/calls"]["11"]=["1"];
  await none();
  records.calls["1"]={id:"1",properties:{hs_call_disposition:[...CONNECTED_DISPOSITIONS][0],hs_timestamp:"2010-01-01T00:00:00Z"}};
  await none();
  records.calls["1"].properties={hs_call_disposition:"unknown"};
  await none();
  records.calls["1"].properties={hs_call_status:"BUSY"};
  assert.equal((await store().candidates()).items.length,1);
  links["companies/tasks"]["20"]=["33"];
  await none();
  links["companies/tasks"]["20"]=["34"];
  records.contacts["11"].properties.notes_next_activity_date="2099-01-01";
  await none();
  records.contacts["11"].properties.notes_next_activity_date="";
  links["contacts/calls"]["11"]=null;
  await none();
  links["contacts/calls"]["11"]=[];
  links["contacts/calls"]["10"]=["1"];
  records.calls["1"].properties={hs_call_disposition:WRONG_NUMBER_DISPOSITION};
  assert.equal((await store().assign("marita",["10"],due,false)).items[0].status,"blocked");
});

test("preview has no writes, confirmation verifies contact and company, stale retry reuses task",async t=>{
  const {store,creates}=await fixture(t);
  const preview=await store().assign("marita",["10","11"],due,false);
  assert.deepEqual(preview.items.map(i=>i.status),["eligible","blocked"]);
  assert.equal(creates.length,0);
  assert.deepEqual((await store().assign("marita",["10","10"],due,true)).items,[
    {contactId:"10",taskId:"40",status:"created",reused:false},
  ]);
  assert.equal(creates[0].dueAt,"2099-10-12T20:59:59.000Z");
  assert.equal(creates[0].companyId,"20");
  assert.equal(creates[0].ownerId,owner);
  assert.match(creates[0].title,/Abdullah/);
  assert.equal((await store().assign("marita",["10"],due,true)).items[0].reused,true);
  assert.equal((await store().assign("daniel",["11"],due,true)).items[0].status,"blocked");
  assert.equal(creates.length,1);
});

test("uncertain create stays reserved after restart and no retry is sent",async t=>{
  const {store,crm}=await fixture(t);
  let attempts=0;
  crm.createFollowupTaskOnce=async()=>{attempts++;throw new Error("timeout")};
  assert.equal((await store().assign("marita",["10"],due,true)).items[0].status,"failed");
  assert.equal((await store().assign("marita",["10"],due,true)).items[0].status,"blocked");
  assert.equal(attempts,1);
});

test("missing company association prevents confirmed creation",async t=>{
  const {store,crm,links}=await fixture(t);
  const create=crm.createFollowupTaskOnce;
  crm.createFollowupTaskOnce=async payload=>{
    const result=await create(payload);
    links["tasks/companies"]["40"]=[];
    return result;
  };
  assert.equal((await store().assign("marita",["10"],due,true)).items[0].status,"failed");
});
