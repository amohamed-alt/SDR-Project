import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createAccountTransfer } from "../src/lib/workspace-transfer.ts";
import { SDR_OWNERS } from "../src/lib/sdr-owners.ts";

const source=SDR_OWNERS.marita.ownerId,target=SDR_OWNERS.daniel.ownerId;
async function fixture(t) {
  const dir=await mkdtemp(join(tmpdir(),"sdr-transfer-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const task=()=>({hubspot_owner_id:source,hs_task_subject:"New account",hs_task_status:"NOT_STARTED",
    hs_object_source_label:"INTEGRATION",hs_object_source_detail_1:"Extensive-Lighter",hs_timestamp:"2026-12-12"});
  const db={
    companies:{1:{name:"Test",sdr_owner:source,hubspot_owner_id:"777"}},
    contacts:{2:{sdr_owner:source,associatedcompanyid:"1",country:"KSA"},3:{sdr_owner:"",associatedcompanyid:"1",country:"UAE"}},
    tasks:{4:task(),5:task(),6:{hs_task_status:"COMPLETED",hubspot_owner_id:source}}
  };
  const paths={
    "tasks/companies":{4:["1"],5:[]},
    "tasks/contacts":{4:["2"],5:["3"]},
    "contacts/companies":{2:["1"],3:["1"]},
    "companies/contacts":{1:["2","3"]},
    "companies/tasks":{1:["4","6"]},
    "contacts/tasks":{2:["4"],3:["5"]},
  };
  const writes=[];
  const crm={
    listOwners:async()=>[source,target].map(id=>({id})),
    getPropertyDefinitions:async(_kind,[name])=>[{name,type:"enumeration"}],
    readAssociations:async(from,to,ids,opts)=>{
      assert.equal(opts.complete,true);
      return new Map(ids.map(id=>[id,paths[from+"/"+to]?.[id]||[]]));
    },
    batchRead:async(kind,ids)=>ids.filter(i=>db[kind][i]).map(id=>({id,properties:{...db[kind][id]}})),
    updatePortfolioOnce:async(kind,rows)=>{
      writes.push([kind,rows]);
      for(const {id,owner} of rows)db[kind][id][kind==="tasks"?"hubspot_owner_id":"sdr_owner"]=owner;
    }
  };
  let now=100;
  const provider={attempted:async()=>false};
  const api=createAccountTransfer(crm,"secret",()=>now,dir,(ids,phones)=>provider.attempted(ids,phones));
  return {db,paths,writes,crm,api,provider,advance:()=>{now+=1200000},preview:(seeds=["4"])=>api.preview("marita","daniel",seeds,"session"),
    apply:token=>api.apply(token,"session")};
}

test("a single seed expands to every contact, direct and contact-only open tasks, with no sales owner or deadline edits",async t=>{
  const {db,writes,preview,apply}=await fixture(t);
  const plan=await preview(["4","5"]);
  assert.equal(plan.accounts.length,1);
  const {token,contacts,tasks,countries}=plan.accounts[0];
  assert.deepEqual([contacts,tasks,countries],[2,2,["Saudi Arabia","United Arab Emirates"]]);
  assert.equal(writes.length,0);
  assert.equal((await apply(token)).status,"moved");
  assert.equal(db.companies[1].hubspot_owner_id,"777");
  assert.equal(db.companies[1].sdr_owner,target);
  assert.equal(db.contacts[2].sdr_owner,target);
  assert.equal(db.contacts[3].sdr_owner,target);
  assert.equal(db.tasks[4].hubspot_owner_id,target);
  assert.equal(db.tasks[5].hubspot_owner_id,target);
  assert.equal(db.tasks[5].hs_timestamp,"2026-12-12");
  assert.equal(db.tasks[6].hubspot_owner_id,source);
  assert.equal((await apply(token)).status,"blocked");
  assert.equal(writes.length,3);
});

test("a protected task on a colleague, a split owner or ambiguous linked companies block the entire transfer",async t=>{
  for(const edit of [
    ({db})=>db.tasks[5].hs_task_body="Next step: follow-up",
    ({db})=>db.tasks[5].hs_created_by_user_id=source,
    ({db})=>db.contacts[3].sdr_owner=target,
    ({db})=>db.contacts[3].sdr_followup_signal="called_back",
    ({db})=>db.contacts[3].rm_next_followup_date="2026-12-19",
    ({db})=>db.contacts[3].do_not_call="true",
    ({db})=>db.contacts[3].hs_lead_status="UNQUALIFIED",
    ({paths})=>paths["contacts/companies"][3]=["1","99"],
    ({paths})=>paths["tasks/contacts"][5]=["2","3"],
    ({db})=>delete db.tasks[6],
  ]){
    const f=await fixture(t);
    const {token}=(await f.preview()).accounts[0];
    edit(f);
    assert.equal((await f.preview()).accounts.length,0);
    assert.equal((await f.apply(token)).status,"blocked");
    assert.equal(f.writes.length,0);
  }
});

test("even a single attempt elsewhere at the company disqualifies it before any write",async t=>{
  for(const edit of [
    ({paths})=>paths["contacts/calls"]={3:["900"]},
    ({paths})=>paths["companies/calls"]={1:["901"]},
    ({paths})=>paths["contacts/emails"]={3:["902"]},
    ({paths})=>paths["companies/communications"]={1:["903"]},
    ({paths})=>paths["contacts/meetings"]={2:["904"]},
    ({db})=>db.contacts[3].sdr_outreach_outcome="NO_ANSWER",
    ({db})=>db.contacts[3].hs_lead_status="ATTEMPTED_TO_CONTACT",
    ({db})=>db.companies[1].notes_last_contacted="2026-10-01",
    ({db})=>db.tasks[5].hs_task_body="No answer",
    ({db})=>db.tasks[6].hs_task_type="CALL",
    ({provider})=>provider.attempted=async ids=>ids.includes("3"),
    ({provider})=>provider.attempted=async()=>{throw Error("sync is behind")},
    ({crm})=>{const read=crm.readAssociations;crm.readAssociations=(from,to,...args)=>to==="calls"?new Map():read(from,to,...args)},
  ]){
    const f=await fixture(t);
    const {token}=(await f.preview()).accounts[0];
    edit(f);
    assert.equal((await f.preview()).accounts.length,0);
    assert.equal((await f.apply(token)).status,"blocked");
    assert.equal(f.writes.length,0);
  }
});

test("a pending dial on a sibling phone blocks the move, even if HubSpot has no call yet",async t=>{
  const f=await fixture(t);
  f.db.contacts[3].mobilephone="+971500000111";
  const {token}=(await f.preview()).accounts[0];
  f.provider.attempted=async(ids,phones)=>phones.includes("+971500000111");
  assert.equal((await f.apply(token)).status,"blocked");
  assert.equal(f.writes.length,0);
});

test("attempt between the company and task writes triggers rollback instead of splitting a company",async t=>{
  const f=await fixture(t);
  const {token}=(await f.preview()).accounts[0];
  const write=f.crm.updatePortfolioOnce;
  f.crm.updatePortfolioOnce=async(kind,rows)=>{
    await write(kind,rows);
    if(kind==="companies")f.paths["contacts/calls"]={3:["999"]};
  };
  assert.notEqual((await f.apply(token)).status,"moved");
  assert.equal(f.writes.some(([kind])=>kind==="tasks"),false);
  assert.equal(f.db.companies[1].sdr_owner,source);
});

test("signed account previews expire, are session-bound and reject tampering",async t=>{
  const {preview,api,apply,advance,writes}=await fixture(t);
  const {token}=(await preview()).accounts[0];
  await assert.rejects(api.apply(token,"other"),{status:409});
  await assert.rejects(apply(token+"x"),{status:409});
  advance();
  await assert.rejects(apply(token),{status:409});
  assert.equal(writes.length,0);
});

test("partial writes restore previous SDR owner values including unassigned contacts",async t=>{
  const {preview,apply,db,crm}=await fixture(t);
  const initial=structuredClone(db);
  const {token}=(await preview()).accounts[0];
  const write=crm.updatePortfolioOnce;
  crm.updatePortfolioOnce=async(k,rows)=>{
    if(k==="tasks"&&rows[0].owner===target){
      await write(k,rows.slice(0,1));
      throw Error("timeout");
    }
    return write(k,rows);
  };
  assert.equal((await apply(token)).status,"reverted");
  assert.deepEqual(db,initial);
});

test("a commitment added during account updates is never moved",async t=>{
  const {preview,apply,db,crm,writes}=await fixture(t);
  const {token}=(await preview()).accounts[0];
  const write=crm.updatePortfolioOnce;
  crm.updatePortfolioOnce=async(kind,rows)=>{
    await write(kind,rows);
    if(kind==="companies")db.tasks[4].hs_task_body="Follow up tomorrow";
  };
  assert.notEqual((await apply(token)).status,"moved");
  assert.equal(writes.some(([kind])=>kind==="tasks"),false);
  assert.equal(db.companies[1].sdr_owner,source);
  assert.equal(db.contacts[2].sdr_owner,source);
  assert.equal(db.contacts[3].sdr_owner,"");
});

test("if rollback cannot be verified the company is locked and immediate review is required",async t=>{
  const {preview,apply,crm}=await fixture(t);
  const {token}=(await preview()).accounts[0];
  const write=crm.updatePortfolioOnce;
  crm.updatePortfolioOnce=async(k,rows)=>{
    if(k==="companies"||rows[0].owner!==target)throw Error("unavailable");
    return write(k,rows);
  };
  assert.equal((await apply(token)).status,"unconfirmed");
  await assert.rejects(apply(token),{status:409});
});

test("a channel stop on a sibling invalidates a company transfer preview without touching the account",async t=>{
 const {addStop}=await import("../src/lib/workspace-contact-stop.ts");
 const prior=process.env,dir=await mkdtemp(join(tmpdir(),"stop-"));
 process.env={...prior,SDR_WORKSPACE_DIR:dir};
 t.after(async()=>{process.env=prior;await rm(dir,{recursive:true,force:true})});
 const f=await fixture(t);
 const {token}=(await f.preview()).accounts[0];
 await addStop("3","marita","whatsapp");
 assert.equal((await f.preview()).accounts.length,0);
 assert.equal((await f.apply(token)).status,"blocked");
 assert.equal(f.writes.length,0);
});

test("numeric account status, another product request or unresolved stage on any sibling protects the entire portfolio",async t=>{
 for(const edit of [
   ({db})=>db.companies[1].lifecyclestage="210",
   ({db})=>db.contacts[3].lifecyclestage="290",
   ({db})=>db.contacts[3].lifecyclestage="106",
   ({db})=>db.companies[1].account_type="Retention",
   ({db})=>Object.assign(db.contacts[2],{recent_conversion_event_name:"Evalufy demo request",recent_conversion_date:new Date().toISOString()}),
 ]){
   const f=await fixture(t);
   const read=f.crm.getPropertyDefinitions;
   f.crm.getPropertyDefinitions=async(kind,props)=>props.includes("lifecyclestage")?
     [{name:"lifecyclestage",options:[{value:"210",label:"Customer"},{value:"290",label:"Unqualified"}]}]:
     read(kind,props);
   const {token}=(await f.preview()).accounts[0];
   edit(f);
   assert.equal((await f.preview()).accounts.length,0);
   assert.equal((await f.apply(token)).status,"blocked");
   assert.equal(f.writes.length,0);
 }
});
