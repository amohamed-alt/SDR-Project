import test from "node:test";
import assert from "node:assert/strict";
import { inventoryPage } from "../src/lib/workspace-lead-inventory.ts";
import { summarizeInventory,balanceSelection } from "../src/lib/workspace-lead-summary.ts";
import { SDR_OWNERS } from "../src/lib/sdr-owners.ts";
import { hasRecentDial } from "../src/lib/maqsam-dial.ts";
import { createHmac } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const owner=SDR_OWNERS.marita.ownerId;
const task=(id,subject="New account")=>({id,properties:{hs_task_subject:subject,hs_task_body:"Private description",
  hs_task_status:"NOT_STARTED",hubspot_owner_id:owner,hs_object_source_label:"INTEGRATION",hs_object_source_detail_1:"Extensive-Lighter"}});
function setup(){
  const data={
    "tasks/companies":{1:["20"],3:["21"],4:["25"],5:["26"]},
    "tasks/contacts":{2:["10"],3:["11"]},
    "contacts/companies":{10:["20"],11:["21"]},
    "companies/calls":{25:["900"]},
    "contacts/calls":{11:["901"]},
  };
  const tasks=[task("1"),task("2"),task("3"),task("4"),task("5","Follow up tomorrow"),task("6")];
  const crm={
    searchWorkspacePage:async(type,fields,filters,sort,limit)=>{
      assert.equal(type,"tasks");assert.equal(sort,"hs_object_id");assert.equal(limit,200);
      assert.equal(filters[0].value,owner);
      return {total:tasks.length,results:tasks};
    },
    readAssociations:async(from,to,ids,opts)=>{
      assert.equal(opts.complete,true);
      return new Map(ids.map(id=>[id,data[from+"/"+to][id]||[]]));
    },
    batchRead:async(type,ids)=>ids.map(id=>({id,properties:{sdr_owner:owner,country:"KSA",name:"Test "+id}})),
  };
  return {tasks,crm};
}

test("inventory screens calls on the account or linked contact and hides direct contact details",async()=>{
  const {crm,tasks}=setup();
  const page=await inventoryPage(crm,"marita");
  assert.deepEqual(page.rows.map(row=>row.bucket),["candidate","candidate","held","held","followup","held"]);
  assert.equal(page.rows[1].companyId,"20");
  assert.equal(page.rows[1].country,"Saudi Arabia");
  assert.equal(JSON.stringify(page).includes("Private description"),false);
  const totals=summarizeInventory({marita:page.rows,daniel:[]}).marita;
  assert.deepEqual([totals.total,totals.followups,totals.netNew,totals.held,totals.candidates.length],[6,1,2,3,1]);
  assert.deepEqual(totals.candidates[0].seeds,["1","2"]);
  tasks[0].properties.hubspot_owner_id=SDR_OWNERS.daniel.ownerId;
  await assert.rejects(inventoryPage(crm,"marita"),/Inventory changed/);
});

test("a later follow-up, prior attempt or competing owner protects every task of its company",async()=>{
  const {crm}=setup();
  const {rows}=await inventoryPage(crm,"marita");
  for(const bucket of ["followup","held"]){
    const result=summarizeInventory({marita:[...rows,{...rows[0],id:"77",bucket}],daniel:[]});
    assert.equal(result.marita.netNew,0);
  }
  const both=summarizeInventory({marita:rows,daniel:[{...rows[1],id:"101"}]});
  assert.equal(both.marita.netNew,0);
  assert.equal(both.daniel.netNew,0);
});

test("suggestions only pick whole companies within the task gap, excluding held rows",()=>{
  const groups=[3,9,1,1].map((n,i)=>({id:String(i),seeds:Array(n).fill("1"),reason:i===2?"protected":""}));
  assert.deepEqual(balanceSelection(groups,20,12),["0","3"]);
  assert.deepEqual(balanceSelection(groups,10,12),[]);
  assert.equal(balanceSelection(Array.from({length:40},(_,i)=>({...groups[3],id:String(i)})),500,0).length,25);
});

test("a recent pending dial blocks redistribution even before the activity sync",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"sdr-pending-transfer-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const env={SDR_WORKSPACE_DIR:dir,MAQSAM_BASIC_AUTH:"Basic local-test"};
  const phone="+971500001233",time=Date.now();
  const fingerprint=createHmac("sha256",env.MAQSAM_BASIC_AUTH).update(phone).digest("hex");
  await writeFile(join(dir,"daniel.dial"),JSON.stringify({time,fingerprint}));
  assert.equal(hasRecentDial([phone],env,time),true);
  assert.equal(hasRecentDial(["+971500001234"],env,time),false);
  assert.equal(hasRecentDial([phone],env,time+31*60000),false);
});

test("a workspace restriction keeps the affected person out of untouched inventory",async t=>{
 const {addStop}=await import("../src/lib/workspace-contact-stop.ts");
 const prior=process.env,dir=await mkdtemp(join(tmpdir(),"stop-"));
 process.env={...prior,SDR_WORKSPACE_DIR:dir};
 t.after(async()=>{process.env=prior;await rm(dir,{recursive:true,force:true})});
 const {crm}=setup();
 await addStop("10","marita","linkedin");
 const page=await inventoryPage(crm,"marita");
 assert.equal(page.rows[1].bucket,"held");
 assert.equal(page.rows[4].bucket,"followup");
});

test("new stock is held if a contact or its company has a protected lifecycle or an active demo",async()=>{
 const {crm}=setup();
 const read=crm.batchRead;
 crm.getPropertyDefinitions=async()=>[{name:"lifecyclestage",options:[{value:"71",label:"Unqualified"},{value:"79",label:"Lead"}]}];
 crm.batchRead=async(kind,ids,props)=>(await read(kind,ids,props)).map(entry=>({...entry,
  properties:{...entry.properties,lifecyclestage:kind==="contacts"?"71":"79"}}));
 const page=await inventoryPage(crm,"marita");
 // A company-only row and a contact-only row can arrive on separate pages.
 // Eligibility is determined across all rows, never by an individual page.
 assert.equal(page.rows[1].reason,"Protected lifecycle or account");
 const result=summarizeInventory({marita:page.rows,daniel:[]}).marita;
 assert.equal(result.candidates.length,0);
 assert.equal(result.netNew,0);
 assert.equal(result.followups,1);
 for(const sample of [
  {kind:"companies",values:{lifecyclestage:"71"},index:0},
  {kind:"contacts",values:{recent_conversion_event_name:"Evalufy Demo Request",recent_conversion_date:new Date().toISOString()},index:1},
 ]){
  crm.batchRead=async(kind,ids,props)=>(await read(kind,ids,props)).map(entry=>({...entry,
   properties:{...entry.properties,...(sample.kind===kind?sample.values:{})}}));
  const {rows}=await inventoryPage(crm,"marita");
  assert.equal(rows[sample.index].bucket,"held");
  assert.equal(summarizeInventory({marita:rows,daniel:[]}).marita.candidates.length,0);
  assert.equal(rows[4].bucket,"followup");
 }
});
