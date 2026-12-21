import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {mkdtemp,rm} from "node:fs/promises";
import {registerHooks} from "node:module";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {NextRequest} from "next/server.js";
import {SESSION,issueSession,issueVerifiedSession,rotateCode,setPinsPaused,workspaceActor} from "../src/lib/workspace-auth.ts";

// Run the real route authorization, signed session, request store and dial
// guards. No CRM, model, Google or telephony connection is used here.
const fake={
  "ownership-lock": 'import { OwnershipBusy, withOwnershipLock as lock } from "' +
    new URL("../src/lib/ownership-lock.ts",import.meta.url).href +
    '"; export { OwnershipBusy }; export const withOwnershipLock=(id,run)=>lock(id,run,process.env.SDR_WORKSPACE_DIR);',
  "workspace-tasks": 'export const workspaceTasks={list:async owner=>({owner,tasks:[],total:0,after:null}),complete:async(owner,id)=>({owner,id}),'+
    'reschedule:async(owner,taskId,expectedDue,due)=>({owner,taskId,expectedDue,due}),online:async(owner,after)=>({owner,after})};'+
    'export const getWorkspaceTask=async(owner,id,beforeDial)=>({owner:id==="2"?"marita":owner,id,company:"Example",'+
    'contactId:"3",...(id==="213"?{companyId:"",contactOnly:beforeDial===true}:{companyId:"8",insights:beforeDial===true}),'+
    'type:id==="9"?"EMAIL":"CALL",trials:id==="10"?{replied:true}:undefined,status:"NOT_STARTED",phone:"+12025550125",email:"",doNotContact:false});',
  "hubspot":"export const activityIds=async()=>[];",
  "worklist-status":"export const readWorklistStatus=async(owner,taskId)=>({owner,taskId}),updateWorklistStatus=async(owner,taskId)=>({owner,taskId});",
  "worklist-note":"export const saveWorklistNote=async(owner,input)=>({owner,taskId:input.taskId});",
  "maqsam-calls":"export const listMaqsamCalls=async()=>[];",
  "personalize-evidence":"export const personalizeEvidence=async()=>({evidence:{}});",
  "workspace-copy-ai":"export const personalizeNews=async()=>({source:null});export const draftTask=async task=>({owner:task.owner});",
  "workspace-hooks":"export const trackTouch=async()=>{},trackOutcome=async()=>false; export const records=[]; export const rememberDraft=async(task,lang,result)=>records.push([task.id,task.owner,lang,result]);",
  "trial-recovery":"export const recoverTrial=async()=>({});",
  "workspace-ats":"export const checkWorkspaceAts=async(owner,id,company,lookup,crm,search,preview)=>({owner,preview});",
  "workspace-activity":"export const activityReadiness=async()=>({}),logInput={parse:x=>x},logActivity=async owner=>({owner});",
  "workspace-requests":'import {createWorkspaceRequests,requestInput} from "' +
    new URL("../src/lib/workspace-requests.ts",import.meta.url).href +
    '"; export {requestInput}; export const workspaceRequests=new Proxy({},{get:(_,key)=>createWorkspaceRequests()[key]});',
};
const aliases=registerHooks({resolve(id,context,next){
  if(id.startsWith("@/lib/")){
    const stub=fake[id.slice(6)];
    if(stub)return {url:"data:text/javascript,"+encodeURIComponent(stub),shortCircuit:true};
    return next("../src/"+id.slice(2)+".ts",{...context,parentURL:import.meta.url});
  }
  return next(id==="next/server"?"next/server.js":id,context);
}});
const routes={};
const {records}=await import("@/lib/workspace-hooks");
for(const name of ["tasks","activity","ats","draft","requests","call","trials"]){
  routes[name]=await import("../src/app/api/workspace/"+name+"/route.ts");
}
const stopApi=await import("../src/app/api/workspace/contact-stop/route.ts");
const feedbackApi=await import("../src/app/api/workspace/meeting-reviews/route.ts");
const phoneAdmin=await import("../src/app/api/workspace/phones/settings/route.ts");
const online=await import("../src/app/api/workspace/online-leads/route.ts");
const phones=await import("../src/app/api/workspace/phones/route.ts");
const handoff=await import("../src/app/api/workspace/handoff/route.ts");
const statusApi=await import("../src/app/api/workspace/worklist/status/route.ts");
const noteApi=await import("../src/app/api/workspace/worklist/note/route.ts");
aliases.deregister();

async function setup(t){
  const previous=process.env;
  const dir=await mkdtemp(join(tmpdir(),"rep-delegation-"));
  const password=randomBytes(20).toString("hex");
  process.env={...previous,SDR_WORKSPACE_DIR:dir,SDR_ADMIN_PASSWORD:password,DEMO_MODE:"false",
    MAQSAM_BASIC_AUTH:"synthetic",MAQSAM_DANIEL_AGENT_EMAIL:"rep@example.org"};
  t.after(async()=>{process.env=previous;await rm(dir,{recursive:true,force:true});});
  const manager=issueSession("manager",password),rep=issueSession("daniel",rotateCode("daniel"));
  const logs=[],calls=[];
  t.mock.method(console,"info",(...args)=>logs.push(args));
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    calls.push(new URLSearchParams(options.body));
    return Response.json({message:"success",call:{referenceId:"example"}});
  });
  return {manager,rep,logs,calls};
}
const scope=(mode,owner="daniel")=>({"x-workspace-mode":mode,"x-workspace-owner":owner});
const live=scope("live"),sim=scope("simulate"),dial={...live,"x-workspace-confirm":"dial"};
const bodies={
  tasks:{taskId:"1",action:"complete",confirm:true},
  activity:{taskId:"1",companyId:"8",contactId:"3",channel:"call",confirm:true,outcome:"busy"},
  requests:{count:5}, ats:{taskId:"1",companyId:"8",action:"search"},
  draft:{taskId:"1",lang:"en",research:false},
  call:{owner:"daniel",taskId:"1",contactId:"3",companyId:"8",phone:"+12025550125"},
};
function request(cookie,headers={},body,query=""){
  return new NextRequest("https://example.invalid/api/workspace/test"+query,{
    headers:{"content-type":"application/json",...(cookie?{cookie:SESSION+"="+cookie}:{}),...headers},
    ...(body?{method:"POST",body:JSON.stringify(body)}:{}),
  });
}
const post=(name,cookie,headers,body=bodies[name])=>routes[name].POST(request(cookie,headers,body));

test("contact notes require explicit confirmation and an authenticated live rep scope",async t=>{
  const {manager,rep,logs}=await setup(t);
  const note={taskId:"1",contactId:"3",companyId:"8",body:"Call after the meeting",confirm:true};
  const save=(cookie,headers,input={})=>noteApi.POST(request(cookie,headers,{...note,...input}));
  assert.equal((await save(null,live)).status,401);
  assert.equal((await save(rep,live)).status,403);
  assert.equal((await save(manager,sim)).status,403);
  assert.equal((await save(manager,{})).status,403);
  for (const bad of [{owner:"marita"},{confirm:false},{body:" "},{body:"a".repeat(4001)},{companyId:"0"},{companyId:undefined},{contactOnly:true},{contactId:"01"}])
    assert.equal((await save(rep,{},bad)).status,400);
  assert.deepEqual(await (await save(rep,{})).json(),{owner:"daniel",taskId:"1"});
  assert.deepEqual(await (await save(rep,{},{companyId:""})).json(),{owner:"daniel",taskId:"1"});
  assert.deepEqual(await (await save(manager,scope("live","marita"))).json(),{owner:"marita",taskId:"1"});
  assert.ok(logs.some(([,entry])=>entry.owner==="marita"&&entry.mode==="live"&&entry.action==="note"));
  assert.ok(!JSON.stringify(logs).includes(note.body));
});

test("contact status needs a signed rep or explicit live delegation, with read-only simulation",async t=>{
  const {manager,rep,logs}=await setup(t);
  const change={taskId:"1",contactId:"3",expectedStatus:"",status:"NEW",confirm:true};
  const save=(cookie,headers,input={})=>statusApi.POST(request(cookie,headers,{...change,...input}));
  assert.equal((await save(null,live)).status,401);
  assert.equal((await save(rep,live)).status,403);
  assert.equal((await save(manager,sim)).status,403);
  assert.equal((await save(manager,{})).status,403);
  for (const bad of [{owner:"marita"},{confirm:false},{expectedStatus:undefined},{status:""},{taskId:"01"}])
    assert.equal((await save(rep,{},bad)).status,400);
  assert.equal((await statusApi.GET(request(manager,sim,null,"?taskId=1"))).status,200);
  assert.equal((await statusApi.GET(request(null,sim,null,"?taskId=1"))).status,401);
  assert.equal((await statusApi.GET(request(rep,{},null,"?taskId=invalid"))).status,400);
  assert.equal((await save(rep,{})).status,200);
  assert.deepEqual(await (await save(manager,scope("live","marita"))).json(),{owner:"marita",taskId:"1"});
  assert.ok(logs.some(([,entry])=>entry.owner==="marita"&&entry.mode==="live"&&entry.action==="leadStatus"));
});

test("manager headers cannot replace a session or elevate a rep, and manager scope is explicit",async t=>{
  const {manager,rep,calls}=await setup(t);
  for(const name of Object.keys(routes)){
    assert.equal((await post(name,null,dial)).status,401);
    assert.equal((await post(name,manager+"x",dial)).status,401);
    for(const invalid of [{},{"x-workspace-owner":"daniel"},{"x-workspace-mode":"live"},scope("live","manager"),
      scope("unknown"),scope("live","__proto__"),scope("live","daniel, marita")]){
      assert.equal((await post(name,manager,invalid)).status,403);
    }
    for(const invalid of [dial,sim,scope("live","marita")]){
      assert.equal((await post(name,rep,invalid)).status,403);
    }
  }
  assert.equal((await routes.tasks.GET(request(rep,live))).status,403);
  assert.equal((await routes.requests.GET(request(rep,sim))).status,403);
  assert.equal(calls.length,0);
});

test("only live draft requests register a hook, and invalid angle values never reach the composer",async t=>{
  const {manager,rep}=await setup(t);
  const before=records.length;
  assert.equal((await post("draft",manager,sim)).status,200);
  for(const angle of [-1,0.4,6,100,"2"]){
    assert.equal((await post("draft",manager,live,{...bodies.draft,angle})).status,400);
  }
  assert.equal(records.length,before);
  assert.equal((await post("draft",rep,{}, {...bodies.draft,lang:"ar",angle:5})).status,200);
  assert.deepEqual(records.slice(before),[["1","daniel","ar",{owner:"daniel"}]]);
});

test("simulation allows owner-specific reads, ATS preview and draft only",async t=>{
  const {manager,calls}=await setup(t);
  for(const name of ["activity","requests","tasks","call"]){
    const headers={...sim,"x-workspace-confirm":"dial"};
    assert.equal((await post(name,manager,headers)).status,403);
  }
  for(const owner of ["daniel","marita","ursula","zein"]){
    const headers=scope("simulate",owner);
    assert.deepEqual(await (await post("ats",manager,headers)).json(),{owner,preview:true});
    assert.deepEqual(await (await post("draft",manager,headers)).json(),{owner});
    assert.deepEqual(await (await routes.tasks.GET(request(manager,headers))).json(),{owner,tasks:[],total:0,after:null});
  }
  assert.equal((await routes.tasks.GET(request(manager,sim,null,"?owner=marita"))).status,403);
  assert.equal((await post("draft",manager,sim,{...bodies.draft,taskId:"2"})).status,422);
  assert.equal(workspaceActor(request(manager,sim)),"manager");
  assert.equal(calls.length,0);
});

test("live delegation preserves caller identity, requires confirmation and audits the selected rep separately",async t=>{
  const {manager,rep,logs}=await setup(t);
  assert.equal((await post("tasks",manager,live,{...bodies.tasks,confirm:false})).status,400);
  assert.equal((await post("tasks",manager,live,{...bodies.tasks,owner:"marita"})).status,400);
  const marita=scope("live","marita");
  for(const name of ["tasks","draft","activity","ats"]){
    const result=await post(name,manager,marita);
    assert.equal(result.status,200);
    assert.equal(result.headers.get("set-cookie"),null);
    assert.equal((await result.json()).owner,"marita");
    assert.equal((await (await post(name,rep)).json()).owner,"daniel");
  }
  assert.equal((await (await post("ats",manager,live)).json()).preview,false);
  assert.ok(logs.some(([,entry])=>entry.actor==="manager"&&entry.owner==="marita"&&entry.action==="complete"&&entry.mode==="live"));
  assert.ok(logs.every(([,entry])=>entry.manager==="Abdullah" &&
    Object.keys(entry).sort().join(",")==="action,actor,manager,mode,owner"));
  assert.equal(workspaceActor(request(manager,marita)),"manager");
  process.env.DEMO_MODE="true";
  assert.equal((await post("tasks",manager,live)).status,503);
});

test("reschedule is explicit and scoped to the rep or a live manager, never a simulation",async t=>{
  const {manager,rep,logs}=await setup(t);
  const body={action:"reschedule",taskId:"20",expectedDue:"",due:"2099-12-20T09:30:00.000Z",confirm:true};
  for(const [cookie,headers,status] of [[null,live,401],[manager,{},403],[manager,sim,403],[rep,live,403]]) {
    assert.equal((await post("tasks",cookie,headers,body)).status,status);
  }
  for(const bad of [{due:"2099-01-02"},{due:"2099-02-31T09:00:00.000Z"},{expectedDue:undefined},
    {confirm:false},{owner:"marita"},{taskId:"0"}]){
    assert.equal((await post("tasks",manager,live,{...body,...bad})).status,400);
  }
  const result=await post("tasks",manager,scope("live","marita"),body);
  assert.deepEqual(await result.json(),{owner:"marita",taskId:"20",expectedDue:"",due:body.due});
  assert.equal((await (await post("tasks",rep,{},body)).json()).owner,"daniel");
  assert.ok(logs.some(([,d])=>d.action==="reschedule"&&d.manager==="Abdullah"&&d.owner==="marita"));
});

test("online pages and stable task reads refuse cross-owner queries or impersonation headers",async t=>{
  const {manager,rep}=await setup(t);
  for(const read of [online.GET,routes.tasks.GET]){
    assert.equal((await read(request(null,{},null,"?owner=daniel"))).status,401);
    assert.equal((await read(request(rep,{},null,"?owner=marita"))).status,403);
    assert.equal((await read(request(rep,live))).status,403);
    assert.equal((await read(request(manager,live,null,"?owner=marita"))).status,403);
    assert.equal((await read(request(rep,{},null,"?owner=marita&owner=daniel"))).status,403);
    assert.equal((await read(request(manager,{},null,"?owner=daniel&after=invalid"))).status,400);
    assert.equal((await read(request(manager,{},null,"?owner=daniel"))).status,200);
  }
  const page=await online.GET(request(manager,sim,null,"?owner=daniel&after=456"));
  assert.deepEqual(await page.json(),{owner:"daniel",after:"456"});
  assert.equal(page.headers.get("Cache-Control"),"private, no-store");
  const own=await routes.tasks.GET(request(rep,{},null,"?scope=all&paging=stable"));
  assert.equal(own.status,200);
  assert.deepEqual(await own.json(),{owner:"daniel",tasks:[],total:0,after:null});
});

test("rep-specific requests keep the manager-wide inbox intact",async t=>{
  const {manager,rep}=await setup(t);
  const created=await (await post("requests",manager,live)).json();
  assert.equal(created.owner,"daniel");
  const marita=scope("live","marita");
  assert.equal((await post("requests",manager,marita)).status,201);
  assert.equal((await (await routes.requests.GET(request(manager))).json()).items.length,2);
  for(const req of [request(manager,sim),request(rep)]){
    const {items}=await (await routes.requests.GET(req)).json();
    assert.deepEqual(items.map(r=>r.id),[created.id]);
  }
  const cancel={action:"cancel",id:created.id};
  assert.equal((await post("requests",manager,sim,cancel)).status,403);
  assert.equal((await post("requests",manager,marita,cancel)).status,409);
  assert.equal((await post("requests",manager,live,cancel)).status,200);
  assert.equal((await (await routes.requests.GET(request(manager))).json()).items.length,1);
});

test("a live manager call needs the explicit dial confirmation and an exact current task match",async t=>{
  const {manager,calls}=await setup(t);
  assert.equal((await post("call",manager,live)).status,403);
  assert.equal((await post("call",manager,{...live,"x-workspace-confirm":"yes"})).status,403);
  assert.equal((await post("call",manager,dial,{...bodies.call,owner:"marita"})).status,403);
  assert.equal((await post("call",manager,dial,{...bodies.call,taskId:"2"})).status,409);
  assert.equal((await post("call",manager,dial,{...bodies.call,phone:"+12025550126"})).status,409);
  assert.equal(calls.length,0);
  for(const patch of [{contactId:"4"},{companyId:"7"},{contactId:undefined,companyId:undefined}]){
    const refusal=await post("call",manager,dial,{...bodies.call,...patch});
    assert.equal(refusal.status,409);
    assert.equal((await refusal.json()).code,patch.contactId || patch.companyId?"ownership":"task");
  }
  assert.equal(calls.length,0);
  const accepted=await post("call",manager,dial);
  assert.equal(accepted.status,200);
  const first=await accepted.json();
  assert.equal(first.code,"accepted");
  assert.ok(first.retryAfterSeconds>0&&first.retryAfterSeconds<=90);
  const recent=await post("call",manager,dial);
  const blocked=await recent.json();
  assert.equal(recent.status,429);
  assert.equal(recent.headers.get("Retry-After"),String(blocked.retryAfterSeconds));
  assert.equal(blocked.prior,"accepted");
  assert.equal(blocked.code,"recent");
  assert.ok(blocked.retryAfterSeconds>0&&blocked.retryAfterSeconds<=first.retryAfterSeconds);
  assert.equal(calls.length,1);
  assert.equal(calls[0].get("email"),"rep@example.org");
  assert.equal(calls[0].get("phone"),"12025550125");
});

test("contact-only dispatch is bound to the server's current task, contact and session",async t=>{
  const {manager,calls}=await setup(t);
  const input={...bodies.call,taskId:"213",companyId:""};
  for(const patch of [{contactId:"5"},{companyId:"8"},{taskId:"1"},{companyId:undefined}])
    assert.equal((await post("call",manager,dial,{...input,...patch})).status,409);
  assert.equal((await post("call",manager,dial,{...input,contactOnly:true})).status,400);
  assert.equal(calls.length,0);
  assert.equal((await post("call",manager,dial,input)).status,200);
  assert.equal((await post("call",manager,dial,input)).status,429);
  assert.equal(calls.length,1);
});

test("Only live sessions can check accepted calls, scoped to a rep without dialing again",async t=>{
  const {manager,rep,calls}=await setup(t);
  const check=(actor,headers,id="1")=>routes.call.GET(request(actor,headers,null,"?taskId="+id));
  assert.equal((await check(null,live)).status,401);
  assert.equal((await check(manager,sim)).status,403);
  assert.equal((await check(rep,live)).status,403);
  assert.equal((await check(manager,live,"2")).status,403);
  assert.equal((await check(manager,live,"bad")).status,400);
  assert.deepEqual(await (await check(manager,live)).json(),{status:"unknown"});
  assert.equal((await post("call",manager,dial)).status,200);
  assert.deepEqual(await (await check(manager,live)).json(),{status:"pending"});
  assert.deepEqual(await (await check(rep)).json(),{status:"pending"});
  assert.deepEqual(await (await check(manager,scope("live","marita"))).json(),{status:"unknown"});
  assert.equal(calls.length,1);
});

test("only Abdullah can configure phone lookup, rep sessions can read only their own budget",async t=>{
  const {manager,rep,calls}=await setup(t);
  process.env.GOOGLE_REDIRECT_URI="https://example.invalid/api/google/callback";
  process.env.GOOGLE_TOKEN_ENCRYPTION_KEY=randomBytes(32).toString("hex");
  const headers={origin:"https://example.invalid"};
  const limits={action:"limits",limits:{daniel:60,marita:100}};
  for(const [cookie,delegated,expected] of [[null,{},401],[rep,{},403],[manager,live,403],[manager,sim,403]]){
    assert.equal((await phoneAdmin.GET(request(cookie,delegated))).status,expected);
    assert.equal((await phoneAdmin.POST(request(cookie,{...headers,...delegated},limits))).status,expected);
  }
  assert.equal((await phoneAdmin.POST(request(manager,{origin:"https://other.invalid"},limits))).status,403);
  assert.equal((await phoneAdmin.POST(request(manager,headers,limits))).status,200);
  const status=await (await phoneAdmin.GET(request(manager))).json();
  assert.equal(status.usage.daniel.limit,60);assert.equal(status.usage.marita.limit,100);
  assert.equal(JSON.stringify(status).includes("key"),false);
  assert.deepEqual(await (await phones.GET(request(rep))).json(),status.usage.daniel);
  assert.equal((await phones.GET(request(manager,sim))).status,403);
  assert.equal((await phones.GET(request(manager,scope("live","zein")))).status,403);
  assert.equal((await phones.GET(request(rep,scope("live","marita")))).status,403);
  assert.equal((await phones.POST(request(manager,sim,{}))).status,403);
  assert.equal((await handoff.POST(request(manager,sim,{}))).status,403);
  assert.equal(calls.length,0);
});

test("Bassam's reporting session cannot initiate a dial or act as a rep",async t=>{
  const {calls,logs}=await setup(t);
  process.env.BASSAM_GOOGLE_EMAIL="second-manager@bayt.net";
  setPinsPaused(true);
  const token=issueVerifiedSession("bassam");
  assert.ok(token);
  assert.equal((await online.GET(request(token,live))).status,401);
  assert.equal((await phoneAdmin.GET(request(token))).status,401);
  assert.equal((await feedbackApi.GET(request(token))).status,401);
  assert.equal((await feedbackApi.POST(request(token,{},{}))).status,401);
  assert.equal((await phones.GET(request(token,live))).status,401);
  assert.equal((await handoff.POST(request(token,live,{}))).status,401);
  for (const headers of [live,dial,sim]) assert.equal((await post("call",token,headers)).status,401);
  assert.equal(calls.length,0);
  assert.equal(logs.length,0);
});

test("reply pause works for email, recovery needs a verified source and stale reviews cannot resume over another reply",async t=>{
 const {manager,rep}=await setup(t);
 const ids={companyId:"8",contactId:"3",taskId:"9"};
 assert.equal((await post("trials",manager,sim,{action:"reply",...ids})).status,403);
 assert.equal((await post("trials",rep,{},{action:"find",...ids})).status,403);
 const result=await post("trials",rep,{},{action:"reply",...ids,channel:"email",outcome:"positive"});
 assert.equal(result.status,200);
 const first=(await result.json()).trials;
 assert.ok(first.replyAt&&first.replied);
 const resume={...ids,taskId:"1",action:"resume",reviewedAt:first.replyAt};
 assert.equal((await post("trials",manager,live,{...resume,reviewedAt:first.replyAt-1})).status,409);
 assert.equal((await post("trials",manager,live,{...resume,contactId:"7"})).status,403);
 assert.equal((await post("draft",rep,{}, {...bodies.draft,taskId:"10"})).status,422);
 const refreshed=await post("trials",manager,live,resume);
 assert.equal(refreshed.status,200);
 assert.equal((await refreshed.json()).trials.replied,false);
});

test("a selected situation accepts only known examples and cannot be mixed with web claims",async t=>{
 const {rep}=await setup(t);
 const choose=(caseId,research=false)=>post("draft",rep,{},{...bodies.draft,caseId,research});
 assert.equal((await choose("refund")).status,200);
 for(const value of ["__proto__","their confidential note","",{},null])assert.equal((await choose(value)).status,400);
 assert.equal((await choose("retail",true)).status,400);
});

test("feedback is manager-only outside delegated worklists and rejects malformed or unconfirmed writes",async t=>{
 const {manager,rep}=await setup(t);
 const api=feedbackApi;
 const body={key:"a".repeat(64),end:Date.now(),revision:0,decision:"qualified",confirm:true};
 for(const [cookie,headers,status] of [[null,{},401],[rep,{},403],[manager,live,403],[manager,sim,403]]){
   assert.equal((await api.GET(request(cookie,headers))).status,status);
   assert.equal((await api.POST(request(cookie,headers,body))).status,status);
 }
 const read=await api.GET(request(manager,{}));
 assert.equal(read.status,200);
 assert.match(read.headers.get("Cache-Control"),/no-store/);
 assert.deepEqual(await read.json(),{rows:[],unverified:0});
 assert.equal((await api.POST(request(manager,{},body))).status,409);
 for(const fields of [{confirm:false},{decision:"booked"},{owner:"marita"},{revision:-1},{key:"../private"}])
   assert.equal((await api.POST(request(manager,{},{...body,...fields}))).status,400);
});

test("contact stop requires an explicit choice, only the live lead can release the exact current hold",async t=>{
 const {manager,rep,calls}=await setup(t);
 const stop={taskId:"1",contactId:"3",companyId:"8",action:"stop",confirm:true};
 const call=(a,h,p)=>stopApi.POST(request(a,h,p));
 assert.equal((await call(manager,sim,stop)).status,403);
 assert.equal((await call(rep,{}, {...stop,confirm:false})).status,400);
 assert.equal((await call(rep,{}, {...stop,contactId:"88"})).status,403);
 const r=await call(rep,{},stop);
 assert.equal(r.status,200);
 const {key}=await r.json();
 assert.match(key,/^[a-f0-9]{32}$/);
 const release={...stop,action:"release",key,permissionVerified:true};
 assert.equal((await call(rep,{},release)).status,403);
 assert.equal((await call(manager,live,{...release,permissionVerified:false})).status,400);
 assert.equal((await call(manager,live,{...release,key:"1".repeat(32)})).status,409);
 assert.equal((await call(manager,live,release)).status,200);
 assert.equal((await call(manager,live,release)).status,409);
 assert.equal(calls.length,0);
});

test("one team preference change can only add restrictions and the lead can review them one at a time",async t=>{
 const {manager,rep,calls}=await setup(t);
 const stop={taskId:"1",contactId:"3",companyId:"8",action:"restrict",confirm:true,channels:["call","whatsapp","linkedin"]};
 const call=(a,h,p)=>stopApi.POST(request(a,h,p));
 assert.equal((await call(manager,sim,stop)).status,403);
 for (const channels of [["call","other"],["call","call"],[],[...stop.channels,"email"],["all"],["../"]])
   assert.equal((await call(rep,{}, {...stop,channels})).status,400);
 assert.equal((await call(rep,{}, {...stop,contactId:"88"})).status,403);
 const r=await call(rep,{},stop);
 assert.equal(r.status,200);
 const {keys}=await r.json();assert.deepEqual(Object.keys(keys).sort(),stop.channels.sort());
 const release={taskId:"1",contactId:"3",companyId:"8",action:"release",key:keys.call,confirm:true,channel:"call",permissionVerified:true};
 assert.equal((await call(rep,{},release)).status,403);
 assert.equal((await call(manager,live,{...release,channel:"email"})).status,409);
 assert.equal((await call(manager,live,{...release,permissionVerified:false})).status,400);
 assert.equal((await call(manager,live,release)).status,200);
 assert.equal((await call(manager,live,release)).status,409);
 assert.equal((await call(manager,live,{...release,channel:"linkedin"})).status,200);
 assert.equal(calls.length,0);
});
