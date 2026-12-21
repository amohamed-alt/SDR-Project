import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { scanOwnership } from "../src/lib/ownership-scan.ts";
import { withOwnershipLock } from "../src/lib/ownership-lock.ts";
import { SDR_OWNERS } from "../src/lib/sdr-owners.ts";
import { createWorkspaceTaskStore } from "../src/lib/workspace-task-store.ts";
import { hasWorkContact } from "../src/lib/work-contact.ts";
import { getTrials, recordTrial, openReply, reviewedResume } from "../src/lib/workspace-trials.ts";

const m=SDR_OWNERS.marita.ownerId,d=SDR_OWNERS.daniel.ownerId;
const task=(owner=m)=>({hubspot_owner_id:owner,hs_task_status:"NOT_STARTED",hs_task_subject:"New account",
  hs_task_type:"CALL",hs_task_body:"Private test data",hs_timestamp:"2099-01-01T00:00:00Z",
  hs_object_source_label:"INTEGRATION",hs_object_source_detail_1:"Extensive-Lighter"});
async function fixture(t) {
  const dir=await mkdtemp(path.join(tmpdir(),"queue-ownership-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const rows={
    tasks:{10:task(),11:task(),12:{...task(),hs_task_status:"COMPLETED"}},
    contacts:{21:{sdr_owner:d,company_id:"999",phone:"+12025550101"},22:{sdr_owner:d}},
    companies:{30:{name:"Example",sdr_owner:d,hubspot_owner_id:"9999"}},
  };
  const edges={
    "tasks/contacts":{10:["21"],11:["22"]},"tasks/companies":{10:["30"]},
    "contacts/companies":{21:["30"],22:["30"]},"companies/contacts":{30:["21","22"]},
    "companies/tasks":{30:["10","12"]},"contacts/tasks":{21:["10"],22:["11"]},
  };
  const writes=[],pages=[];
  const crm={
    async searchWorkspacePage(type,properties,filters,sort,limit){
      assert.equal(type,"tasks"); assert.equal(sort,"hs_object_id");
      assert.deepEqual(filters[0].values,[m,d]);
      assert.ok(["DEFERRED","NOT_STARTED","IN_PROGRESS","WAITING"].every(k=>filters[1].values.includes(k)));
      const after=filters[2]?.value??"0";
      pages.push(after);
      const keys=Object.keys(rows.tasks).filter(key=>Number(key)>Number(after));
      return {results:keys.slice(0,limit).map(id=>({id})),total:keys.length};
    },
    async readAssociations(from,to,ids,options) {
      assert.ok(options.complete);
      if(from==="contacts" && to==="companies")assert.equal(options.hubspotDefinedTypeId,1);
      return new Map(ids.map(id=>[id,[...(edges[from+"/"+to]?.[id]??[])]]));
    },
    async batchRead(kind,ids){
      return ids.filter(id=>rows[kind][id]).map(id=>({id,properties:{...rows[kind][id]}}));
    },
    async availablePropertyNames(){return new Set(["associatedcompanyid"])},
    async listOwners(){return [{id:m},{id:d}]},
    async getPropertyDefinitions(){return [{name:"hubspot_owner_id",type:"enumeration"}]},
    async updatePortfolioOnce(kind,changes){
      assert.equal(kind,"tasks");
      writes.push(changes);
      for(const row of changes)rows.tasks[row.id].hubspot_owner_id=row.owner;
    },
  };
  const run=(mode="automatic",check=async()=>{})=>scanOwnership(crm,mode,check,dir);
  return {dir,rows,crm,edges,writes,pages,run};
}

async function unlinked(t,rep="marita"){
  const f=await fixture(t);
  f.rows.tasks[10]={...task(SDR_OWNERS[rep].ownerId),hs_task_type:"TODO"};
  f.edges["contacts/companies"][21]=[];
  f.edges["tasks/companies"][10]=[];
  f.rows.contacts[21]={sdr_owner:SDR_OWNERS[rep].ownerId,company_id:"30",phone:"+12025550101"};
  f.crm.searchWorkspacePage=async()=>({results:[{id:"10"}],total:1});
  return {...f,store:createWorkspaceTaskStore(f.crm,f.dir,true)};
}
test("one verified person works without a company in both queues, even with a stale custom ID",async t=>{
  for(const rep of ["marita","daniel"]){
    const {store,rows,writes}=await unlinked(t,rep);
    const page=await store.list(rep,"all");
    for(const row of [page.tasks[0],await store.get(rep,"10"),await store.get(rep,"10",true)]){
      assert.equal(row.contactOnly,true);
      assert.equal(row.insights,undefined);
      assert.equal(row.companyId,"");
      assert.equal(row.ownershipReason,undefined);
      assert.equal(row.contactId,"21");
      assert.equal(row.phoneDetails[0].number,"+12025550101");
      assert.equal(hasWorkContact(row),true);
      assert.equal(hasWorkContact({...row,contactOnly:undefined}),false);
      assert.equal(hasWorkContact({...row,companyId:"30"}),false);
    }
    rows.contacts[21].sdr_owner=null;
    assert.equal((await store.get(rep,"10",true)).contactOnly,true);
    rows.contacts[21].do_not_contact="true";
    assert.equal((await store.get(rep,"10",true)).doNotContact,true);
    assert.deepEqual(writes,[]);
  }
});

test("unlinked task checks contact owner, other active queues and current links on every action",async t=>{
  const {store,rows,edges,crm}=await unlinked(t);
  const get=()=>store.get("marita","10",true);
  rows.contacts[21].sdr_owner=d;
  assert.equal((await get()).ownershipConflict,true);
  Object.assign(rows.contacts[21],{sdr_owner:"",hubspot_owner_id:d});
  assert.equal(hasWorkContact(await get()),false);
  rows.contacts[21].hubspot_owner_id=m;
  rows.tasks[11]=task(d);
  edges["contacts/tasks"][21]=["10","11"];
  assert.equal((await store.get("marita","10")).ownershipConflict,true);
  rows.tasks[11].hs_task_status="COMPLETED";
  assert.equal(hasWorkContact(await get()),true);
  edges["contacts/tasks"][21]=["11"];
  assert.equal(hasWorkContact(await get()),false);
  edges["contacts/tasks"][21]=["10"];
  edges["tasks/contacts"][10]=["21","22"];
  assert.equal(hasWorkContact(await get()),false);
  edges["tasks/contacts"][10]=["21"];
  edges["contacts/companies"][21]=["30","31"];
  assert.equal(hasWorkContact(await get()),false);
  edges["contacts/companies"][21]=["31"];
  assert.equal(hasWorkContact(await get()),false);
  edges["contacts/companies"][21]=["30"];
  rows.companies[30].sdr_owner=m;
  const linked=await get();
  assert.equal(linked.companyId,"30");
  assert.equal(linked.contactOnly,undefined);
  assert.equal(hasWorkContact(linked),true);
  const read=crm.readAssociations;
  crm.readAssociations=async(a,b,...rest)=>b==="companies"?new Map():read(a,b,...rest);
  crm.confirmEmptyHistory=async()=>false;
  assert.equal(hasWorkContact(await get()),false);
  rows.tasks[10].hubspot_owner_id=d;
  assert.equal(await get(),null);
});

test("unlinked call attempts and reply holds persist without crossing contacts, owners or company links",async t=>{
  const {store,dir}=await unlinked(t);
  const row=await store.get("marita","10");
  const event={kind:"no_answer",at:Date.now()-1000,id:"121"};
  await recordTrial(row,event,dir);
  await recordTrial(row,event,dir);
  assert.equal((await getTrials(row,dir)).attempts,1);
  const at=await openReply(row,dir);
  assert.ok(at);
  assert.equal((await getTrials({...row,id:"20"},dir)).replied,true);
  for(const change of [{contactId:"22"},{companyId:"30",contactOnly:undefined},{owner:"daniel"}]){
    const trials=await getTrials({...row,...change},dir);
    assert.equal(trials.replied,false);
    assert.equal(trials.attempts,0);
  }
  assert.equal(await reviewedResume(row,{reviewedAt:at},"rep",dir),true);
  assert.equal((await getTrials(row,dir)).replied,false);
});

test("a read-only scan follows contact primary even without a task company and never exports personal fields",async t=>{
  const f=await fixture(t);
  const report=await f.run("scan");
  assert.equal(report.total.open,2);
  assert.equal(report.total.affected,2);
  assert.equal(report.total.linkGaps,0);
  assert.ok(report.issues.every(i=>i.target==="daniel" && i.result==="pending"));
  assert.doesNotMatch(JSON.stringify(report),/Private test|12025550101/);
  assert.deepEqual(f.writes,[]);
});
test("verified repair moves only both open tasks in one batch, preserves due dates and never replays",async t=>{
  const f=await fixture(t);
  const expected=structuredClone(f.rows);
  expected.tasks[10].hubspot_owner_id=d;
  expected.tasks[11].hubspot_owner_id=d;
  const r=await f.run();
  assert.deepEqual(f.writes,[[{id:"10",owner:d},{id:"11",owner:d}]]);
  assert.deepEqual(f.rows,expected);
  assert.equal(r.total.repaired,2);
  assert.equal(r.lastRepair.count,2);
  assert.equal((await f.run()).total.affected,0);
  assert.equal(f.writes.length,1);
});
test("a protected sibling, another owner, a split primary or ambiguous authority stops the whole move",async t=>{
  for(const mutate of [
    f=>f.rows.tasks[11].hs_task_subject="Follow up",
    f=>f.rows.tasks[11].hs_task_status="DEFERRED",
    f=>f.rows.tasks[11].hs_updated_by_user_id="789",
    f=>f.rows.contacts[22].sdr_owner="500",
    f=>f.rows.contacts[22].hs_lead_status="IN_PROGRESS",
    f=>f.rows.contacts[22].do_not_call="true",
    f=>f.edges["contacts/calls"]={21:["5"]},
    f=>f.edges["tasks/contacts"][11]=["21","22"],
    f=>f.edges["contacts/companies"][21]=[],
    f=>{f.rows.companies[31]={};f.edges["tasks/companies"][10]=["31"]},
    f=>{f.rows.tasks[13]=task("900");f.edges["companies/tasks"][30].push("13")},
    f=>f.crm.listOwners=async()=>[{id:m}],
    f=>{const fn=f.crm.listOwners;f.crm.listOwners=async()=>{f.rows.tasks[10].hs_timestamp="2030-01-01";return fn()}},
  ]){
    const f=await fixture(t);
    mutate(f);
    const result=await f.run();
    assert.equal(result.total.repaired,0,String(mutate));
    assert.equal(f.writes.length,0,String(mutate));
  }
});
test("split queues and missing links are separate and each task counts once",async t=>{
  const f=await fixture(t);
  f.rows.tasks[11]=task(d);
  f.rows.tasks[13]={...task(d),hs_task_status:"WAITING"};
  f.rows.tasks[14]={...task(),hs_task_status:"IN_PROGRESS"};
  f.rows.companies[30].sdr_owner="";
  f.rows.contacts[21].sdr_owner=m;
  const r=await f.run();
  assert.deepEqual(r.total,{open:4,affected:4,outstanding:4,repaired:0,linkGaps:2});
  assert.equal(new Set(r.issues.map(i=>i.id)).size,4);
  assert.equal(r.byRep.marita.affected,2);
  assert.equal(r.byRep.daniel.affected,2);
  assert.equal(f.writes.length,0);
});
test("full ID paging scans 3726 open tasks once, including non-call and future tasks",async t=>{
  const f=await fixture(t);
  for(let i=0;i<3724;i++)f.rows.tasks[100+i]={...task(i<2741?m:d),hs_task_type:"TODO"};
  const r=await f.run("scan");
  assert.equal(r.total.open,3726);
  assert.equal(r.byRep.marita.open,2743);
  assert.equal(r.byRep.daniel.open,983);
  assert.equal(f.pages.length,19);
  assert.equal(new Set(r.issues.map(i=>i.id)).size,3726);
});
test("lease loss, another worker and incomplete CRM reads cannot authorize writes",async t=>{
  const f=await fixture(t);
  await withOwnershipLock("30",async()=>assert.ok((await f.run()).issues.every(i=>i.result==="pending")),f.dir);
  await assert.rejects(f.run("automatic",async()=>{throw Error("fenced")}),/fenced/);
  delete f.rows.contacts[22];
  await assert.rejects(f.run(),/Incomplete/);
  assert.equal(f.writes.length,0);
});
test("read back each task on a lost response without reissuing the write",async t=>{
  const f=await fixture(t);
  const write=f.crm.updatePortfolioOnce;
  f.crm.updatePortfolioOnce=async(k,v)=>{await write(k,[v[0]]);throw Error("lost response")};
  const result=await f.run();
  assert.equal(f.writes.length,1);
  assert.equal(result.total.repaired,1);
  assert.equal(result.total.outstanding,1);
  assert.equal(result.issues[1].result,"failed");
});
test("fresh pre-dial lookup catches sibling task without direct company and permits the matching SDR",async t=>{
  const f=await fixture(t);
  const store=createWorkspaceTaskStore(f.crm,f.dir,true);
  f.rows.tasks[11]=task(d);
  f.rows.companies[30].sdr_owner="";
  f.rows.contacts[21].sdr_owner=m;
  const before=await store.get("marita","10",true);
  assert.match(before.ownershipReason,/Both queues/);
  assert.equal(before.ownershipConflict,true);
  f.rows.companies[30].sdr_owner=m;
  const allowed=await store.get("marita","10",true);
  assert.equal(allowed.insights,true);
  assert.equal(allowed.ownershipReason,undefined);
  assert.equal(allowed.companyId,"30");
  assert.equal((await store.get("daniel","11",true)).ownershipConflict,true);
  f.rows.tasks[10].hubspot_owner_id=d;
  assert.equal(await store.get("marita","10",true),null);
});
