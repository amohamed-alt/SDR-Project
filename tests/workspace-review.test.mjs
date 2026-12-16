import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {registerHooks} from "node:module";
import {NextRequest} from "next/server.js";
import {createInventoryReview} from "../src/lib/workspace-review.ts";
import {dialIndex} from "../src/lib/workspace-review-dial.ts";
import {SDR_OWNERS} from "../src/lib/sdr-owners.ts";
import {issueSession,rotateCode,SESSION} from "../src/lib/workspace-auth.ts";
const owner=key=>SDR_OWNERS[key].ownerId;
async function fixture(t){
  const dir=await mkdtemp(path.join(tmpdir(),"review-open-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const db={tasks:{},companies:{},contacts:{},calls:{}};
  const edges=new Map(),missing=new Set(),scans=[];
  function record(object,id,properties){db[object][id]={id,properties}}
  function link(a,id,b,target){
    for(const key of [[a,id,b,target],[b,target,a,id]]){
      const name=key.slice(0,3).join("/");
      edges.set(name,[...new Set([...(edges.get(name)||[]),key[3]])]);
    }
  }
  function add(id,cid,person,{rep="marita",subject="Call person",managed=false}={}){
    record("tasks",id,{hubspot_owner_id:owner(rep),hs_task_status:"NOT_STARTED",hs_task_type:"CALL",
      hs_task_subject:subject,hs_task_body:"do not persist these notes",
      ...(managed?{hs_object_source_label:"INTEGRATION",hs_object_source_detail_1:"extensive-lighter"}:{})});
    if(!cid)return;
    record("companies",cid,{name:"Company "+cid});
    record("contacts",person,{associatedcompanyid:cid,mobilephone:"+966508888888"});
    link("companies",cid,"contacts",person);
    link("tasks",id,"contacts",person);
    link("tasks",id,"companies",cid);
  }
  const crm={
    searchWorkspacePage:async(kind,props,filters,sort,limit,after)=>{
      assert.equal(kind,"tasks");assert.equal(sort,"hs_object_id");assert.equal(limit,200);assert.equal(after,undefined);
      const cursor=filters.find(f=>f.propertyName==="hs_object_id")?.value||0;
      const rep=filters.find(f=>f.propertyName==="hubspot_owner_id").value;
      const matches=Object.values(db.tasks).filter(t=>t.properties.hubspot_owner_id===rep&&
        t.properties.hs_task_status!=="COMPLETED"&&Number(t.id)>Number(cursor));
      return {results:matches.slice(0,limit),total:matches.length};
    },
    batchRead:async(kind,ids,fields)=>{
      if(kind==="companies"&&fields.includes("name"))scans.push(...ids);
      return ids.map(id=>db[kind][id]).filter(Boolean);
    },
    readAssociations:async(from,to,ids,opts)=>{
      assert.ok(opts.complete);assert.ok(opts.allowMissingSources);
      return new Map(ids.filter(id=>!missing.has([from,id,to].join("/"))).map(id=>[id,edges.get([from,id,to].join("/"))||[]]));
    },
    confirmEmptyHistory:async()=>false,
  };
  const fresh=(lookup=()=>"clear")=>createInventoryReview(crm,dir,async()=>lookup);
  const finish=async(lookup)=>{
    let state=await fresh(lookup).step("start");
    for(let i=0;state.progress&&i<100;i++)state=await fresh(lookup).step("continue");
    assert.equal(state.progress,null);return state.latest;
  };
  return {dir,db,crm,missing,scans,add,record,link,fresh,finish};
}

test("whole account evidence includes every sibling, unconnected attempts, notes, prior activity and protected work",async t=>{
  const {dir,add,link,record,finish,missing}=await fixture(t);
  add("1","101","201");
  add("2","101","202",{rep:"daniel",subject:"Follow up tomorrow"});
  record("contacts","203",{associatedcompanyid:"101"});
  link("companies","101","contacts","203");
  record("calls","801",{hs_call_disposition:"f240bbac-87c9-4f6e-bf70-924b57d47db7"});
  link("contacts","203","calls","801");
  add("3","102","204");
  link("companies","102","calls","802");
  record("calls","802",{hs_call_disposition:"73a0d17f-1163-4015-bdd5-ec830791da20"});
  add("4","103","205");link("contacts","205","notes","901");
  add("5","104","206");link("companies","104","emails","902");
  add("6","105","207");link("contacts","207","calls","803");
  record("calls","803",{hs_call_disposition:"unknown"});
  add("7","106","208",{subject:"First call",managed:true});
  add("8","107","209",{subject:"Follow up as agreed"});
  add("9","108","210");missing.add("companies/108/calls");
  add("10");add("11","109","211");
  add("12","110","212");missing.add("contacts/212/meetings");
  const report=await finish(ids=>ids.includes("211")?"unknown":"clear");
  const row=id=>report.rows.find(g=>g.companyId===id);
  assert.equal(report.team.tasks,12);
  assert.equal(report.team.followups,2);assert.equal(report.team.newTasks,1);
  assert.equal(report.team.unclassified,9);assert.equal(report.team.companies,10);
  assert.equal(report.team.missingLinks,1);assert.equal(report.team.eligible,1);
  assert.equal(report.team.strict,1);assert.equal(report.team.noConnected,6);
  assert.equal(report.team.notesOnly,1);assert.equal(report.team.attempted,1);
  assert.equal(report.team.connected,1);assert.equal(report.team.incompleteCalls,3);
  assert.equal(report.byOwner.marita.companies,10);assert.equal(report.byOwner.daniel.companies,1);
  assert.equal(row("101").verdict,"connected");assert.equal(row("101").followup,true);assert.equal(row("101").conflict,true);
  assert.equal(row("102").companyCalls,"attempt");assert.equal(row("102").strict,false);
  assert.equal(row("103").verdict,"notes");assert.equal(row("104").verdict,"activity");
  assert.equal(row("105").verdict,"unknown");assert.equal(row("106").eligible,true);
  assert.equal(row("107").verdict,"followup");assert.equal(row("108").noConnected,false);
  assert.equal(row("109").noConnected,false);assert.equal(row("110").noConnected,true);assert.equal(row("110").strict,false);
  const raw=await readFile(path.join(dir,"snapshot.json"),"utf8");
  assert.doesNotMatch(raw,/do not persist|966508888888|hs_task_body/);
});

test("resume from disk across 2,517 tasks, classify 1,162 unknowns, scan every company only once",async t=>{
  const {add,finish,scans}=await fixture(t);
  for(let i=1;i<=2517;i++)add(String(i),String(10000+i%850),String(20000+i),{
    rep:i>1800?"daniel":"marita",subject:i<=1162?"Call contact":"New account",
  });
  const report=await finish();
  assert.equal(report.team.tasks,2517);assert.equal(report.team.unclassified,1162);
  assert.equal(report.byOwner.marita.tasks,1800);assert.equal(report.byOwner.daniel.tasks,717);
  assert.equal(report.team.companies,850);assert.equal(report.team.noConnected,850);
  assert.equal(scans.length,850);assert.equal(new Set(scans).size,850);
  assert.equal(Object.values(report.team.unclassifiedByResult).reduce((n,m)=>n+m,0),1162);
});

test("prior complete snapshot remains available through a failed batch and continuation",async t=>{
  const {add,crm,finish,fresh}=await fixture(t);
  add("1","101","201");
  const report=await finish();
  add("2","102","202");
  await fresh().step("restart");
  const read=crm.searchWorkspacePage;
  crm.searchWorkspacePage=async()=>{throw Error("offline")};
  await assert.rejects(fresh().step("continue"),/offline/);
  const {latest,progress}=await fresh().get();
  assert.deepEqual(latest,report);assert.equal(progress.scanned,2);
  crm.searchWorkspacePage=read;
  const complete=await finish();
  assert.equal(complete.team.tasks,2);assert.equal(complete.team.strict,2);
  assert.equal(complete.team.eligible,0);
});

test("missing task edges and a paused optional activity scope cannot certify untouched accounts",async t=>{
  const {add,missing,crm,finish}=await fixture(t);
  add("1","101","201",{subject:"First call",managed:true});
  add("2","102","202",{subject:"First call",managed:true});
  missing.add("contacts/201/tasks");
  const read=crm.readAssociations;
  crm.readAssociations=async(from,to,...args)=>{
    if(to==="notes")throw Object.assign(Error("Forbidden"),{status:403});
    return read(from,to,...args);
  };
  const report=await finish();
  assert.equal(report.team.strict,0);assert.equal(report.team.eligible,0);
  assert.equal(report.team.incompleteCalls,1);assert.equal(report.team.noConnected,1);
  assert.equal(report.rows[0].verdict,"unknown");
  assert.ok(report.rows[1].reasons.includes("Channel history incomplete"));
});

test("Maqsam requires positive, matched final evidence and never infers a clean result from an empty store",()=>{
  const lookup=dialIndex([
    {matchStatus:"matched",hubspotContactId:"1",state:"completed",durationSeconds:10,phone:"201000000000"},
    {matchStatus:"matched",hubspotContactId:"2",state:"no_answer",durationSeconds:0},
    {matchStatus:"ambiguous",hubspotContactId:"3",state:"completed",durationSeconds:10,phone:"201123456789"},
  ],phones=>phones.includes("+201666666666"));
  assert.equal(lookup(["1"],[]),"connected");assert.equal(lookup(["2"],[]),"attempt");
  assert.equal(lookup(["3"],["+201123456789"]),"unknown");assert.equal(lookup(["4"],["+201000000000"]),"unknown");
  assert.equal(lookup(["4"],["+201666666666"]),"unknown");assert.equal(lookup(["4"],[]),"clear");
  assert.equal(dialIndex([])(["4"],[]),"unknown");
});

test("manager-only review rejects reps, delegated headers, unknown input and unauthenticated reads",async t=>{
  const {dir}=await fixture(t);
  const prev=process.env;
  process.env={...prev,SDR_WORKSPACE_DIR:dir,SDR_ADMIN_PASSWORD:"review-test-only",DEMO_MODE:"false"};
  t.after(()=>{process.env=prev});
  const aliases=registerHooks({resolve(id,context,next){
    if(id==="@/lib/hubspot")return {url:"data:text/javascript,export%20default%20null",shortCircuit:true};
    if(id.startsWith("@/lib/"))return next("../src/"+id.slice(2)+".ts",{...context,parentURL:import.meta.url});
    return next(id==="next/server"?"next/server.js":id,context);
  }});
  const route=await import("../src/app/api/workspace/review/route.ts");
  aliases.deregister();
  const manager=issueSession("manager","review-test-only");
  const rep=issueSession("daniel",rotateCode("daniel"));
  const request=(actor,extra={},body)=>new NextRequest("https://example.invalid/api/workspace/review",{
    headers:{"content-type":"application/json",...(actor?{cookie:SESSION+"="+actor}:{}),...extra},
    ...(body?{method:"POST",body:JSON.stringify(body)}:{}),
  });
  assert.equal((await route.GET(request())).status,401);
  assert.equal((await route.GET(request(rep))).status,403);
  assert.equal((await route.POST(request(rep,{}, {action:"continue"}))).status,403);
  assert.equal((await route.GET(request(manager,{"x-workspace-owner":"marita"}))).status,403);
  assert.equal((await route.POST(request(manager,{}, {action:"start",owner:"marita"}))).status,400);
  assert.deepEqual(await (await route.GET(request(manager))).json(),{latest:null,progress:null});
});
test("sparse 207 associations resume in bounded batches without publishing pending rows or rescanning companies",async t=>{
  const {add,crm,missing,scans,fresh}=await fixture(t);
  for(let i=1;i<=50;i++){
    add(String(i),String(100+i),String(200+i),{subject:"First call",managed:true});
    missing.add("companies/"+(100+i)+"/calls");
    missing.add("contacts/"+(200+i)+"/notes");
  }
  const checks=[];
  crm.confirmEmptyHistory=async(from,to,id)=>{checks.push([from,to,id]);return id!=="249"};
  await fresh().step("start");
  await fresh().step("continue");
  let progress=await fresh().step("continue");
  assert.equal(progress.latest,null);assert.equal(progress.progress.verifying,100);
  assert.equal(progress.progress.checked,0);
  while(progress.progress){
    const count=checks.length;
    progress=await fresh().step("continue");
    assert.ok(checks.length-count<=32);
  }
  assert.equal(checks.length,100);assert.equal(scans.length,50);
  assert.equal(progress.latest.team.eligible,49);assert.equal(progress.latest.team.noConnected,50);
  assert.equal(progress.latest.rows.find(r=>r.companyId==="149").verdict,"unknown");
});
test("managed legacy briefs follow direct contact and primary company ownership like the worklist",async t=>{
  const {db,add,finish}=await fixture(t);
  for(let i=1;i<=4;i++){
    add(String(i),String(100+i),String(200+i),{managed:true,subject:"Call Redwood"});
    db.tasks[i].properties.hs_task_body="AI SDR BRIEF for new projects";
  }
  db.contacts["201"].properties.sdr_owner=owner("daniel");
  db.companies["102"].properties.sdr_owner=owner("daniel");
  db.companies["103"].properties.sdr_owner=owner("daniel");
  db.contacts["203"].properties.associatedcompanyid="104";
  const report=await finish();
  assert.equal(report.team.unclassified,2);
  assert.equal(report.team.newTasks,2);
  assert.deepEqual(report.rows.map(row=>row.tasks[0].managed),[false,false,true,true]);
  assert.equal(report.rows[0].conflict,true);
});
test("legacy in-flight review checks labels then resumes the original pending checks without repeating company reads",async t=>{
  const {dir,db,missing,crm,add,fresh,scans}=await fixture(t);
  add("1","101","201",{managed:true,subject:"Call Redwood"});
  db.tasks["1"].properties.hs_task_body="AI SDR BRIEF";
  db.contacts["201"].properties.sdr_owner=owner("daniel");
  missing.add("companies/101/calls");
  crm.confirmEmptyHistory=async()=>true;
  await fresh().step("start");
  await fresh().step("continue");
  await fresh().step("continue");
  const file=path.join(dir,"snapshot.json");
  const saved=JSON.parse(await readFile(file,"utf8"));
  delete saved.classifier;
  saved.active.progress.unclassified=0;
  for(const row of [...saved.active.groups,...saved.active.pending.provisional]){
    Object.assign(row.tasks[0],{managed:true,kind:"new"});
  }
  await writeFile(file,JSON.stringify(saved));
  assert.equal((await fresh().get()).progress.refreshing,true);
  await fresh().step("continue");
  const current=await fresh().step("continue");
  assert.equal(current.progress.verifying,1);assert.equal(current.progress.unclassified,1);
  const report=(await fresh().step("continue")).latest;
  assert.equal(report.team.unclassified,1);
  assert.equal(report.rows[0].tasks[0].kind,"unknown");
  assert.deepEqual(scans,["101"]);
});
test("legacy completed reports remain intact when owner or membership changed",async t=>{
  const {dir,add,finish,fresh,db}=await fixture(t);
  add("1","101","201");
  const report=await finish();
  await writeFile(path.join(dir,"snapshot.json"),JSON.stringify({version:1,latest:report}));
  db.tasks["1"].properties.hubspot_owner_id=owner("daniel");
  await fresh().step("continue");
  const result=await fresh().step("continue");
  assert.equal(result.progress.mismatch,true);assert.equal(result.latest.outdated,true);
  assert.deepEqual(result.latest.team,report.team);
  assert.equal((await fresh().step("restart")).progress.stage,"daniel");
});

test("a lifecycle value is decoded by object, and unresolved stages never clear an account for transfer",async t=>{
 const {add,db,crm,finish}=await fixture(t);
 for(const n of [1,2,3,4,5])add(String(n),String(100+n),String(200+n),{managed:true,subject:"First call"});
 crm.getPropertyDefinitions=async type=>[{name:"lifecyclestage",options:[
   {value:"91",label:type==="contacts"?"Unqualified":"Lead"},{value:"92",label:"Customer"}]}];
 db.contacts[201].properties.lifecyclestage="91";
 db.companies[102].properties.lifecyclestage="91";
 db.companies[103].properties.lifecyclestage="92";
 db.companies[104].properties.lifecyclestage="988";
 Object.assign(db.contacts[205].properties,{recent_conversion_event_name:"Evalufy demo request",recent_conversion_date:new Date().toISOString()});
 const report=await finish();
 const ok=id=>report.rows.find(g=>g.companyId===id).eligible;
 assert.equal(ok("102"),true);for(const key of ["101","103","104","105"])assert.equal(ok(key),false,key);
});
