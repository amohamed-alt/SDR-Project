import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {workDomain,resolveWorkCompany,linkWorkCompany} from "../src/lib/work-company.ts";
import {currentTarget,handoffContact} from "../src/lib/work-target.ts";
import {markCompanyTransition,recordTrial} from "../src/lib/workspace-trials.ts";
import {SDR_OWNERS} from "../src/lib/sdr-owners.ts";
import {repScope} from "../src/lib/workspace-delegation.ts";

async function fixture(t,owner="marita"){
  const directory=await mkdtemp(join(tmpdir(),"company-fixture-"));
  t.after(()=>rm(directory,{force:true,recursive:true}));
  const row={id:"58",properties:{name:"Orchid Labs",domain:"orchidlabs.co",country:"Egypt",sdr_owner:SDR_OWNERS[owner].ownerId}};
  const task={owner,id:"71",contactId:"43",status:"IN_PROGRESS",contactOnly:true,companyId:"",
    company:"Orchid Labs",email:"person@orchidlabs.co",phone:"",country:"Egypt",doNotContact:false};
  const x={directory,trialDirectory:directory,row,task,writes:[],searches:[],linked:false,website:"",recentDial:()=>false};
  x.lookup=async()=>x.linked ? {...task,contactOnly:undefined,companyId:row.id,insights:true,company:row.properties.name,domain:row.properties.domain} : {...task};
  x.crm={
    searchWorkspacePage:async(type,fields,[filter])=>{
      x.searches.push([type,filter.propertyName,filter.operator,filter.value]);
      return x.page??{results:[row],total:1};
    },
    batchRead:async(type)=>type==="companies"?[row]:[{id:"43",properties:{company:task.company,email:task.email,
      website:x.website,sdr_owner:SDR_OWNERS[owner].ownerId}}],
    readAssociations:async(from,to,[id])=>new Map([[id,to==="tasks"?["71"]:x.linked?["58"]:[]]]),
    confirmEmptyHistory:async()=>!x.linked,
    associateWorkCompanyOnce:async(...args)=>{x.writes.push(args);x.linked=true},
  };
  x.run=()=>linkWorkCompany(owner,"71","43",x);
  return x;
}

test("a live selection links one exact employer, verifies it and never duplicates on reopening",async t=>{
  const x=await fixture(t);
  x.task.company="";
  const hint=await resolveWorkCompany(x.task,x.crm);
  assert.deepEqual(hint,{name:"Orchid Labs",domain:"orchidlabs.co",state:"unverified"});
  assert.deepEqual(x.searches,[["companies","domain","EQ","orchidlabs.co"]]);
  assert.equal(x.writes.length,0);
  await recordTrial(x.task,{id:"96",kind:"no_answer",at:100},x.directory);
  const a=await x.run();
  assert.equal(a.state,"linked");assert.equal(a.task.companyId,"58");
  assert.equal(a.task.trials.attempts,1);
  assert.equal((await x.run()).state,"linked");
  assert.deepEqual(x.writes,[["43","58"]]);
});

test("personal addresses use company name only, with independent website evidence required to write",async t=>{
  const x=await fixture(t,"daniel");
  x.task.email="private@gmail.com";
  assert.equal((await x.run()).state,"unverified");
  assert.equal(x.writes.length,0);
  assert.deepEqual(x.searches,[["companies","name","EQ","Orchid Labs"]]);
  x.website="https://www.orchidlabs.co/";
  assert.equal((await x.run()).state,"linked");
  assert.equal(JSON.stringify(x.searches).includes("private"),false);
});

test("mail hosts, shared sites, non-public addresses and malformed domains cannot identify an employer",async()=>{
  for(const bad of ["outlook.co.uk","mail.yahoo.com","googlemail.com","proton.me","me.com","hotmail.fr","example.org",
    "x.onmicrosoft.com","foo.github.io","m.linkedin.com","talentera.com","127.0.0.1","local","evil.co?x","crm.co@other.co",
    "10.1.1.1","example.test","host.internal","co.uk","xn--host.co","site.co/private"])
    assert.equal(workDomain(bad),"",bad);
  assert.equal(workDomain("https://WWW.OrchidLabs.co/"),"orchidlabs.co");
});

test("ambiguous, incomplete, conflicting and transient results never permit an association",async t=>{
  for(const patch of [
    x=>x.page={total:2,results:[x.row,x.row]},x=>x.page={total:1,results:[x.row],paging:{next:{after:"2"}}},
    x=>x.row.properties.name="Other",x=>x.row.properties.domain="parent.orchidlabs.co",
    x=>x.row.properties.sdr_owner=SDR_OWNERS.daniel.ownerId,x=>x.row.properties.hs_lead_status="UNQUALIFIED",
    x=>x.crm.searchWorkspacePage=async()=>{throw Error("unavailable")},x=>x.crm.confirmEmptyHistory=async()=>false,
    x=>x.website="other.co",x=>x.task.contactOnly=false,x=>x.task.contactId="88",x=>x.task.owner="daniel",
    x=>x.task.ownershipConflict=true,x=>x.task.status="COMPLETED",x=>x.task.doNotContact=true,
    x=>x.task.trials={replied:true},x=>x.task.context="Do not contact",x=>x.recentDial=()=>true,
  ]){
    const x=await fixture(t);patch(x);assert.notEqual((await x.run()).state,"linked");assert.deepEqual(x.writes,[]);
  }
});

test("an active sibling task for a different company or a prior different auto-link prevents reassociation",async t=>{
  const x=await fixture(t);
  const read=x.crm.batchRead;
  x.crm.batchRead=async(type,...rest)=>type==="tasks"?[{id:"82",properties:{hs_task_status:"WAITING"}}]:read(type,...rest);
  x.crm.readAssociations=async(from,to,[id])=>new Map([[id,to==="tasks"?["71","82"]:["72"]]]);
  assert.equal((await x.run()).state,"conflict");assert.equal(x.writes.length,0);
  const y=await fixture(t);
  await markCompanyTransition({...y.task,companyId:"75"},y.directory);
  assert.equal((await y.run()).state,"conflict");assert.equal(y.writes.length,0);
});

test("late changes block writing, lost replies are verified and unconfirmed writes are never reported linked",async t=>{
  const x=await fixture(t);
  const original=x.lookup;let n=0;
  x.lookup=async()=>++n===1?original():{...x.task,email:"other@other.co"};
  assert.equal((await x.run()).state,"conflict");assert.equal(x.writes.length,0);
  for(const accepted of [true,false]){
    const y=await fixture(t);
    y.crm.associateWorkCompanyOnce=async(...args)=>{y.writes.push(args);y.linked=accepted;throw Error("lost response")};
    assert.equal((await y.run()).state,accepted?"linked":"unavailable");
    assert.equal(y.writes.length,1);
  }
});

test("a successful association survives a temporary primary read failure without false UI confirmation",async t=>{
  const x=await fixture(t);
  const original=x.crm.readAssociations;
  x.crm.readAssociations=async (from,to,...args)=>{
    if(to==="companies") throw Error("read timeout");
    return original(from,to,...args);
  };
  assert.equal((await x.run()).state,"unavailable");
  const input={taskId:"71",contactId:"43",companyId:""};
  assert.equal((await currentTarget("marita",input,x.lookup,x.directory)).companyId,"58");
  assert.equal((await x.run()).state,"linked");
  assert.equal(x.writes.length,1);
});

test("simultaneous opens serialize and only our verified transition can upgrade a pinned editor",async t=>{
  const x=await fixture(t);
  const target={taskId:"71",contactId:"43",companyId:""};
  const run=await Promise.all([x.run(),x.run()]);
  assert.ok(run.some(r=>r.state==="linked"));assert.equal(x.writes.length,1);
  assert.equal((await currentTarget("marita",target,x.lookup,x.directory)).companyId,"58");
  const projected=await handoffContact("marita",target,await x.lookup(),x.directory);
  assert.ok(projected.contactOnly);assert.equal(projected.companyId,"");
  for (const patch of [{companyId:"24"},{owner:"daniel"},{id:"34"},{contactId:"35"},{ownershipConflict:true}]){
    const lookup=async()=>({...await x.lookup(),...patch});
    assert.equal(await currentTarget("marita",target,lookup,x.directory),target);
  }
});

test("manager previews cannot launch association writes",()=>{
  const req={headers:new Headers({"x-workspace-mode":"simulate","x-workspace-owner":"marita"})};
  assert.equal(repScope(req,"manager","resolveCompany"),null);
  req.headers.set("x-workspace-mode","live");
  assert.equal(repScope(req,"manager","resolveCompany").owner,"marita");
});
