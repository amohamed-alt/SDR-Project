import assert from "node:assert/strict";
import {test} from "node:test";
import {mkdtemp,rm,readdir,readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {points,basisLabel,practiceLine,reviewSummary} from "../src/lib/quality-rubric.ts";
import {reviewScope,qualityReport,qualityConversation} from "../src/lib/quality-monitor.ts";
import {saveReview,loadReviews,reviewInput} from "../src/lib/quality-ledger.ts";

const now=Date.parse("2026-11-15T21:40:00Z"),at=now-70000;
const call={callKey:"base",callId:"provider-only-id",agentName:"Daniel Beaini",direction:"outbound",state:"serviced",
  durationSeconds:25,phone:"966500000000",timestamp:at/1000,summary:"Private summary flagged negative",sentiment:"negative",
  segments:[{speaker:"Caller",content:"Personal words about hiring"},{speaker:"Customer",content:"Call me tomorrow morning"}]};
const inputs=(records=[call])=>({
 crm:{listOwners:async()=>[],readAssociations:async()=>new Map(),searchAll:async()=>[]},calls:async()=>records,
 status:async()=>({caughtUp:true,updatedAt:new Date(now).toISOString(),from:"2026-11-01"}),receipts:async()=>[],
});
const first=async(records=[call])=>(await qualityReport(1,inputs(records),now)).team[0].rows[0];
const row=await first();
const scope=reviewScope([call],1,row.id,now);
const values={reason:"met",listening:"na",next:"met",record:"unclear"};
const form={kind:"observed",source:"transcript",position:2,marks:values,flag:"none",checkedRecord:false};
const packet=(review=form,patch={})=>({days:1,id:row.id,basis:scope.basis,revision:0,confirm:true,review,...patch});
async function folder(t){
 const root=await mkdtemp(join(tmpdir(),"quality-"));
 t.after(()=>rm(root,{recursive:true,force:true}));
 return root;
}

test("a 25 second callback earns only observed points and an internal reminder is not a promise",()=>{
 assert.deepEqual(points(form),{met:2,count:2,na:1,unclear:1});
 for(const v of [undefined,{kind:"sync"},{kind:"insufficient"}])assert.equal(points(v),null);
 assert.equal(basisLabel(form),"Transcript · line 2");
 assert.equal(basisLabel({...form,source:"recording",position:62}),"Recording · 1:02");
 assert.match(practiceLine("record","en"),/reminder/i);
 assert.match(practiceLine("record","ar"),/تذكير/);
 const plain={...form,marks:{...values,reason:"coach",next:"unclear"}};
 assert.deepEqual(points(plain),{met:0,count:1,na:1,unclear:2});
 assert.equal(points({...form,marks:{reason:"na",listening:"unclear",next:"na",record:"unclear"}}),null);
});

test("only a known in-range outbound call can be reviewed, never a summary or a label as primary evidence",async t=>{
 const root=await folder(t);
 assert.equal(row.basis,scope.basis);assert.equal(scope.lines,2);assert.equal(scope.duration,25);
 assert.equal(reviewScope([call],1,row.id,now+86400000),null);
 assert.equal(reviewScope([{...call,direction:"inbound"}],1,row.id,now),null);
 assert.equal(reviewScope([{...call,agentName:"Someone else"}],1,row.id,now),null);
 assert.equal(reviewScope([{...call,agentName:"Marita Chedid"}],1,row.id,now),null);
 assert.equal(qualityConversation([call],1,row.id,now).text.split("\n").length,scope.lines);
 const missing=reviewScope([{...call,segments:[]}],1,row.id,now);
 assert.equal(missing.lines,0);
 assert.notEqual(missing.basis,scope.basis);
 for(const bad of [
   packet({...form,source:"summary"}),packet({...form,source:"crm"}),packet({...form,comment:"Private words"}),
   packet({...form,marks:{...values,record:"met"}}),packet({...form,flag:"preference"}),
   packet({...form,marks:{...values,reason:"unclear",next:"na"}}),
   packet(form,{confirm:false}),packet(form,{id:"../escape"}),packet(form,{days:6}),packet(form,{revision:-1}),
   packet(form,{rep:"marita"}),packet({kind:"sync",marks:values}),
 ]){
   assert.equal(reviewInput.safeParse(bad).success,false,JSON.stringify(bad));
 }
 assert.equal((await saveReview(missing,packet(form,{basis:missing.basis}),root,now)).status,"invalid");
 for(const review of [{...form,position:3},{...form,position:0},{...form,source:"recording",position:27}]){
  assert.equal((await saveReview(scope,packet(review),root,now)).status,"invalid");
 }
 const noAnswer=reviewScope([{...call,state:"no_answer",durationSeconds:0}],1,row.id,now);
 assert.equal((await saveReview(noAnswer,packet(form,{basis:noAnswer.basis}),root,now)).status,"invalid");
 assert.equal((await saveReview(scope,packet(form,{basis:"x".repeat(43)}),root,now)).status,"changed");
 assert.equal((await saveReview(scope,packet(form,{id:"y".repeat(43)}),root,now)).status,"changed");
 assert.equal((await saveReview(noAnswer,packet({kind:"sync"},{basis:noAnswer.basis}),root,now)).status,"saved");
});

test("private coaching receipts are atomic, retry-safe, revision-checked and pinned to current evidence",async t=>{
 const root=await folder(t);
 const empty=await loadReviews([row],root);
 assert.equal(empty.get(row.id),undefined);
 const results=await Promise.all([saveReview(scope,packet(),root,now),saveReview(scope,packet({kind:"insufficient"}),root,now)]);
 assert.deepEqual(results.map(x=>x.status).sort(),["changed","saved"]);
 const [stored]=(await loadReviews([row],root)).values();
 assert.equal(stored.revision,1);assert.ok(stored.review);
 const repeat=await saveReview(scope,packet(stored.review),root,now+5000);
 assert.equal(repeat.status,"saved");assert.equal(repeat.entry.revision,1);
 const next={...form,source:"recording",heard:true,position:8,flag:"preference",marks:{...values,next:"coach"}};
 const result=await saveReview(scope,packet(next,{revision:1}),root,now+7000);
 assert.equal(result.status,"saved");assert.equal(result.entry.revision,2);
 assert.equal((await saveReview(scope,packet(),root,now+8000)).status,"changed");
 const state=await loadReviews([row],root);
 assert.equal(state.get(row.id).review.flag,"preference");
 const summary=reviewSummary([{...row,review:state.get(row.id)},{...row,id:"other"},{...row,id:"th",review:{review:{kind:"sync"}}}]);
 assert.deepEqual(summary,{observed:1,critical:1,unscored:1,unreviewed:1,changed:0,unavailable:0});
 const different=await first([{...call,segments:[{content:"changed evidence"}]}]);
 const stale=(await loadReviews([different],root)).get(row.id);
 assert.equal(stale.revision,2);assert.equal(stale.review,undefined);assert.equal(stale.changed,true);
 for(const file of (await readdir(root,{recursive:true})).filter(f=>f.endsWith(".json"))){
  const data=await readFile(join(root,file),"utf8");
  assert.doesNotMatch(data,/Personal words|Daniel|tomorrow|966500000000|Private|provider-only-id|summary/);
 }
 const files=(await readdir(root,{recursive:true})).filter(f=>f.endsWith(".json"));
 assert.equal(files.length,2);
 for(const f of files)await writeFile(join(root,f),"{}");
 assert.equal((await loadReviews([row],root)).get(row.id).unavailable,true);
 await assert.rejects(saveReview(scope,packet(form,{revision:2}),root,now+10000));
});

test("only Abdullah outside rep mode can add, reload and correct a private review on a verified call",async t=>{
 const root=await folder(t);
 const {NextRequest}=await import("next/server.js");
 const {registerHooks}=await import("node:module");
 const {randomBytes}=await import("node:crypto");
 const {SESSION,issueVerifiedSession,rotateCode,setPinsPaused}=await import("../src/lib/workspace-auth.ts");
 const env={SDR_ADMIN_PASSWORD:randomBytes(32).toString("hex"),SDR_WORKSPACE_DIR:root,DEMO_MODE:"false",BASSAM_GOOGLE_EMAIL:"test@bayt.net"};
 const old={...process.env};
 Object.assign(process.env,env);
 t.after(()=>{for(const k of Object.keys(env)){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k]}});
 rotateCode("daniel");rotateCode("marita");setPinsPaused(true);
 const local={...call,timestamp:Math.floor(Date.now()/1000)};
 const hooks=registerHooks({resolve(id,context,next){
   if(id==="@/lib/hubspot")return {url:"data:text/javascript,export const listOwners=async()=>[],searchAll=async()=>[]",shortCircuit:true};
   if(id==="@/lib/maqsam-calls")return {url:"data:text/javascript,"+encodeURIComponent("export const listMaqsamCalls=async()=>"+JSON.stringify([local])+",maqsamHistoryStatus=async()=>null"),shortCircuit:true};
   if(id.startsWith("@/lib/"))return next("../src/"+id.slice(2)+".ts",{...context,parentURL:import.meta.url});
   return next(id,context);
 }});
 t.after(()=>hooks.deregister());
 const {GET,POST}=await import("../src/app/api/workspace/quality/route.ts");
 const request=(actor,body,headers={})=>new NextRequest("https://example.invalid/api/workspace/quality?days=7",{
   ...(body?{method:"POST",body:JSON.stringify(body)}:{}),
   headers:{cookie:SESSION+"="+issueVerifiedSession(actor),"content-type":"application/json",...headers}});
 const res=await GET(request("manager"));
 const first=(await res.json()).team[0].rows[0];
 const body=packet(form,{days:7,id:first.id,basis:first.basis});
 for(const who of ["daniel","marita","bassam"])assert.ok((await POST(request(who,body))).status>=400);
 assert.equal((await POST(request("manager",body,{"x-workspace-owner":"marita"}))).status,403);
 assert.equal((await POST(request("manager",{...body,confirm:false}))).status,400);
 assert.equal((await POST(request("manager",{...body,id:"z".repeat(43)}))).status,404);
 assert.equal((await POST(request("manager",{...body,basis:"x".repeat(43)}))).status,409);
 const saved=await POST(request("manager",body));
 assert.equal(saved.status,200);assert.match(saved.headers.get("cache-control"),/private, no-store/);
 const json=await saved.json();assert.equal(json.entry.revision,1);
 assert.doesNotMatch(JSON.stringify(json),/Personal words|tomorrow|Private summary|96650/);
 const reloaded=(await (await GET(request("manager"))).json()).team[0].rows[0];
 assert.deepEqual(reloaded.review,json.entry);
 const correction={...body,review:{kind:"insufficient"}};
 assert.equal((await POST(request("manager",correction))).status,409);
 assert.equal((await POST(request("manager",{...correction,revision:1}))).status,200);
 assert.equal((await (await GET(request("manager"))).json()).team[0].rows[0].review.revision,2);
});


test("recording reviews confirm hearing and a concern needs a related coaching point",()=>{
 const audio={...form,source:"recording",position:4,heard:true};
 const mark=(key,flag)=>({...audio,flag,marks:{...values,[key]:"coach"},checkedRecord:key==="record"});
 const accepted=v=>reviewInput.safeParse(packet(v)).success;
 assert.ok(accepted(audio));
 assert.ok(accepted(mark("next","preference")));
 assert.ok(accepted(mark("listening","preference")));
 assert.ok(accepted(mark("record","commitment")));
 assert.ok(accepted(mark("reason","privacy")));
 for(const one of [{...audio,heard:undefined},{...audio,heard:false},{...form,heard:true},
   {...mark("next","preference"),source:"transcript",heard:undefined},
   mark("reason","preference"),mark("listening","commitment")])assert.equal(accepted(one),false);
});

test("a role-appropriate spoken example is different for each product and language",()=>{
 for(const lang of ["ar","en"]){
  const excerpt=rep=>practiceLine("reason",lang,rep);
  assert.notEqual(excerpt("daniel"),excerpt("marita"));
  assert.match(excerpt("daniel"),lang==="en"?/candidate|applicant/i:/متقدم|مرشح/);
  assert.match(excerpt("marita"),lang==="en"?/interviewer|manager/i:/مقابل|مدير/);
 }
});
