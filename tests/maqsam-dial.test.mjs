import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { acceptedDialTime, acceptedDialReceipt, recentDialTask, dialWorkspaceTask, dialWorkspaceTaskDetailed } from "../src/lib/maqsam-dial.ts";
import { maqsamPhone } from "../src/lib/maqsam-phone.ts";
import { maqsamAuthorization } from "../src/lib/maqsam-agent.mjs";

const input = { owner: "marita", taskId: "42", phone: "+12025550123", contactId: "678", companyId: "29" };
const task = { owner: input.owner, id: input.taskId, type: "CALL", status: "NOT_STARTED",
  contactId: input.contactId, companyId: input.companyId, insights: true,
  country: "US", phone: "+1 (202) 555-0123", doNotContact: false };
const ok = () => Response.json({ message: "success", call: { referenceId: "synthetic-reference" } });

function mock(t, respond = ok) {
  const requests = [];
  const dir = mkdtempSync(path.join(import.meta.dirname, ".mock-maqsam-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = {
    SDR_WORKSPACE_DIR: dir, MAQSAM_ACCESS_KEY: "test", MAQSAM_ACCESS_SECRET: "example",
    MAQSAM_TARGET_AGENT_EMAIL: "first@example.test", MAQSAM_DANIEL_AGENT_EMAIL: "second@example.test",
  };
  const deps = {
    actor: () => input.owner,
    lookup: async (owner, id) => {
      assert.equal(owner, task.owner);
      assert.equal(id, task.id);
      return task;
    },
    fetchImpl: async (...args) => {
      requests.push(args);
      return respond();
    },
    env,
  };
  return { deps, env, requests };
}

test("Phone preview accepts unambiguous formats and rejects extensions or ambiguous local numbers", () => {
  assert.equal(maqsamPhone("050 123 4567", "SA"), "+966501234567");
  assert.equal(maqsamPhone("٠٥٠ ١٢٣ ٤٥٦٧", "UAE"), "+971501234567");
  assert.equal(maqsamPhone("٠٥٠ ١٢٣ ٤٥٦٧", "السعودية"), "+966501234567");
  assert.equal(maqsamPhone("00971501234567"), "+971501234567");
  assert.equal(maqsamPhone("01012345678", "Egypt"), "+201012345678");
  assert.equal(maqsamPhone("966501234567"), "+966501234567");
  assert.equal(maqsamPhone(task.phone), input.phone);
  for (const number of ["0501234567", "5551234", "+966(0)501234567", "+966111", "+1 2025550123 / +12025550122",
    "+1 2025550123 ext 9", "+1 2025550123#9", "+00 12025550123", "tel:+12025550123"]) {
    assert.equal(maqsamPhone(number), "");
  }
});

test("Maqsam receives only the authenticated SDR email and CRM destination on a single valid request", async t => {
  const { deps, env, requests } = mock(t);
  const responses = await Promise.all([dialWorkspaceTask(input, deps), dialWorkspaceTask(input, deps)]);
  assert.deepEqual(responses, ["accepted", "recent"]);
  assert.equal(await dialWorkspaceTask(input, deps), "recent");
  assert.equal(requests.length, 1);
  const [[url, opts]] = requests;
  assert.equal(url, "https://api.mq.maqsam.com/v3/calls");
  assert.equal(opts.method, "POST");
  assert.equal(opts.redirect, "error");
  assert.equal(opts.cache, "no-store");
  assert.equal(opts.headers["Content-Type"], "application/x-www-form-urlencoded");
  assert.equal(opts.headers.Authorization, "Basic " + Buffer.from("test:example").toString("base64"));
  assert.deepEqual([...new URLSearchParams(opts.body)], [["email", "first@example.test"], ["phone", "12025550123"]]);
  const record = readFileSync(path.join(env.SDR_WORKSPACE_DIR, "marita.dial"), "utf8");
  assert.doesNotMatch(record, /12025550123|example|synthetic-reference|@|Basic/);
});

test("Only an accepted dial for the same task, owner, contact and destination can be reconciled", async t => {
  const {deps,env}=mock(t);
  assert.equal(acceptedDialTime(task,env),null);
  assert.equal(await dialWorkspaceTask(input,deps),"accepted");
  const at=acceptedDialTime(task,env);
  assert.ok(Number.isSafeInteger(at));
  assert.equal(acceptedDialTime(task,env,at+30*60_000+1),null);
  for(const patch of [{id:"45"},{owner:"daniel"},{contactId:"111"},{phone:"+12025550124"}]) {
    assert.equal(acceptedDialTime({...task,...patch},env),null);
  }
  const unsure=mock(t,()=>new Response("bad"));
  assert.equal(await dialWorkspaceTask(input,unsure.deps),"uncertain");
  assert.equal(acceptedDialTime(task,unsure.env),null);
});

test("a contact-only dial requires the current verified contact, no conflicting links and no stop",async t=>{
  const {deps,env,requests}=mock(t);
  const payload={...input,companyId:""};
  const source={...task,companyId:"",insights:undefined,contactOnly:true,type:"TODO",subject:"Check in"};
  const dial=(patch={},body=payload)=>dialWorkspaceTask(body,{...deps,lookup:async()=>({...source,...patch})});
  for(const patch of [{contactOnly:undefined},{insights:true},{ownershipConflict:true},{ownershipReason:"Owner changed"},
    {contactId:"77"},{companyId:"29",insights:true,contactOnly:undefined}])assert.equal(await dial(patch),"ownership");
  assert.equal(await dial({},input),"ownership");
  for(const patch of [{subject:"Follow-up · Wrong number · Check again"},{doNotContact:true},{workspaceChannels:{call:{}}},
    {trials:{wrong:true}},{trials:{exhausted:true}},{workspaceStop:{}}])assert.equal(await dial(patch),"task");
  assert.equal(requests.length,0);
  assert.equal(await dial(),"accepted");
  assert.equal(await dial(),"recent");
  assert.equal(requests.length,1);
  assert.equal(acceptedDialReceipt(source,env)?.referenceId,"synthetic-reference");
  assert.equal(acceptedDialReceipt(task,env),null);
});

test("Cooldown reports the real remaining seconds and survives A → B → A with both exact receipts",async t=>{
  const start=Date.now();
  let now=start;
  t.mock.method(Date,"now",()=>now);
  const {deps,env,requests}=mock(t,()=>{
    now+=2100;
    return Response.json({message:"success",call:{referenceId:100+requests.length}});
  });
  const dial=(id,phone)=>dialWorkspaceTaskDetailed({...input,taskId:id,phone,contactId:id==="43"?"888":task.contactId},
    {...deps,lookup:async()=>({...task,id,phone,contactId:id==="43"?"888":task.contactId})});
  const alt="+12025550124";
  assert.deepEqual(await dial(task.id,input.phone),{code:"accepted",retryAfterSeconds:88});
  assert.deepEqual(await dial("99",input.phone),{code:"recent",prior:"same-number",retryAfterSeconds:88});
  now=start+20_000;
  assert.equal((await dial("43",alt)).code,"accepted");
  assert.deepEqual(await dial(task.id,input.phone),{code:"recent",prior:"accepted",retryAfterSeconds:68});
  assert.deepEqual(acceptedDialReceipt(task,env),{time:start,referenceId:"101"});
  assert.equal(recentDialTask("marita",alt,start+20_000,"102",env),"43");
  now=start+89_999;
  assert.deepEqual(await dial(task.id,input.phone),{code:"recent",prior:"accepted",retryAfterSeconds:1});
  assert.equal(requests.length,2);
  now=start+90_000;
  assert.equal((await dial(task.id,input.phone)).code,"accepted");
  assert.equal(requests.length,3);
  assert.equal(acceptedDialReceipt(task,env).referenceId,"103");
  assert.equal(recentDialTask("marita",input.phone,start,"101",env),task.id);
});

test("an open follow-up can dial after a connection without reusing that call or bypassing cooldown",async t=>{
  const {getTrials,recordTrial,copyTrials}=await import("../src/lib/workspace-trials.ts");
  const {callStatus}=await import("../src/lib/workspace-call-status.ts");
  const {SDR_OWNERS}=await import("../src/lib/sdr-owners.ts");
  const start=Date.now();
  let now=start;
  t.mock.method(Date,"now",()=>now);
  const {deps,env,requests}=mock(t,()=>Response.json({message:"success",call:{referenceId:"call-"+requests.length}}));
  const root=env.SDR_WORKSPACE_DIR;
  assert.equal(await dialWorkspaceTask(input,deps),"accepted");
  await recordTrial(task,{id:"900",kind:"connected",at:start},root);
  const followup={...task,id:"43",kind:"followup",status:"IN_PROGRESS",subject:"FOLLOW-UP | Test"};
  await copyTrials(task,followup.id,root);
  const lookup=async()=>({...followup,trials:await getTrials(followup,root)});
  assert.equal((await lookup()).trials.connected,true);
  const dial=()=>dialWorkspaceTaskDetailed({...input,taskId:followup.id},{...deps,lookup});
  now+=89_999;
  assert.deepEqual(await dial(),{code:"recent",prior:"same-number",retryAfterSeconds:1});
  assert.equal(acceptedDialReceipt(followup,env),null);
  now+=1;
  assert.equal((await dial()).code,"accepted");
  assert.deepEqual(acceptedDialReceipt(followup,env),{time:now,referenceId:"call-2"});
  assert.deepEqual(acceptedDialReceipt(task,env),{time:start,referenceId:"call-1"});
  const old={id:"900",properties:{hs_timestamp:String(start),hs_call_direction:"OUTBOUND",
    hs_call_to_number:input.phone,hs_call_status:"COMPLETED",hubspot_owner_id:SDR_OWNERS.marita.ownerId}};
  const crm={activityIds:async()=>["900"],batchRead:async()=>[old]};
  assert.deepEqual(await callStatus(task.owner,followup.id,{lookup,crm,receipt:row=>acceptedDialTime(row,env),
    includeActivityId:true}),{status:"pending"});
  assert.equal(requests.length,2);
});

test("a new dial on the same connected task supersedes old receipts while preserving hard stops",async t=>{
  let now=Date.now();
  t.mock.method(Date,"now",()=>now);
  const {deps,env,requests}=mock(t,()=>requests.length===1?ok():new Response(null,{status:502}));
  assert.equal(await dialWorkspaceTask(input,deps),"accepted");
  const dial=(patch={})=>dialWorkspaceTaskDetailed(input,{...deps,lookup:async()=>({
    ...task,status:"IN_PROGRESS",trials:{connected:true},...patch,
  })});
  assert.deepEqual(await dial(),{code:"recent",prior:"accepted",retryAfterSeconds:90});
  now+=90_000;
  for(const patch of [{doNotContact:true},{status:"COMPLETED"},{workspaceStop:{}},{workspaceChannels:{call:{}}},
    ...["replied","wrong","exhausted","evidenceUnavailable"].map(key=>({trials:{connected:true,[key]:true}}))]){
    assert.equal((await dial(patch)).code,"task");
  }
  assert.equal(requests.length,1);
  assert.deepEqual(await dial(),{code:"uncertain",retryAfterSeconds:90});
  assert.equal(acceptedDialReceipt(task,env),null);
  assert.deepEqual(await dial(),{code:"recent",prior:"uncertain",retryAfterSeconds:90});
  assert.equal(requests.length,2);
});

test("Blocked requests distinguish an unresolved dial for the same destination from a different number",async t=>{
  let now=Date.now();
  t.mock.method(Date,"now",()=>now);
  const {deps,requests}=mock(t,()=>{now+=12_000;throw Error("timeout");});
  assert.deepEqual(await dialWorkspaceTaskDetailed(input,deps),{code:"uncertain",retryAfterSeconds:78});
  now+=5_000;
  assert.deepEqual(await dialWorkspaceTaskDetailed(input,deps),{code:"recent",prior:"uncertain",retryAfterSeconds:73});
  const phone="+12025550124";
  assert.deepEqual(await dialWorkspaceTaskDetailed({...input,phone},{...deps,lookup:async()=>({...task,phone})}),
    {code:"recent",prior:"another-request",retryAfterSeconds:73});
  assert.equal(requests.length,1);
});

test("Only an exact, unique, authenticated provider reference can identify the original task",async t=>{
  const {deps,env}=mock(t);
  const result=await dialWorkspaceTaskDetailed(input,deps);
  const ref="synthetic-reference",file=path.join(env.SDR_WORKSPACE_DIR,"marita.dial");
  const at=acceptedDialTime(task,env);
  assert.deepEqual(Object.keys(result).sort(),["code","retryAfterSeconds"]);
  assert.deepEqual(acceptedDialReceipt(task,env),{time:at,referenceId:ref});
  assert.equal(recentDialTask(task.owner,input.phone.slice(1),at,ref,env),task.id);
  assert.equal(recentDialTask(task.owner,task.phone,at+15_000,ref,env),task.id);
  for(const [owner,phone,time,id] of [["daniel",input.phone,at,ref],["marita","+12025550124",at,ref],
    ["marita",input.phone,at+15_001,ref],["marita",input.phone,at-15_001,ref],["marita",input.phone,at,"wrong"]]){
    assert.equal(recentDialTask(owner,phone,time,id,env),null);
  }
  assert.equal(recentDialTask(task.owner,input.phone,at,ref,env,at+30*60_000+1),null);
  const row=JSON.parse(readFileSync(file,"utf8"));
  writeFileSync(file,JSON.stringify({...row,previous:[row]}));
  assert.equal(recentDialTask(task.owner,input.phone,at,ref,env),null);
  writeFileSync(file,JSON.stringify({...row,time:at-1}));
  assert.equal(acceptedDialReceipt(task,env),null);
  assert.equal(recentDialTask(task.owner,input.phone,at,ref,env),null);
  // Existing unencrypted reservations before this update can still check HubSpot
  // but cannot establish that a provider call belongs to this task.
  writeFileSync(file,JSON.stringify({...row,sealed:undefined,previous:undefined}));
  assert.deepEqual(acceptedDialReceipt(task,env),{time:at});
  assert.equal(recentDialTask(task.owner,input.phone,at,ref,env),null);
});

test("Each other SDR uses their own configured identity, never the sync target", async t => {
  const { deps, env, requests } = mock(t);
  env.MAQSAM_BASIC_AUTH = "Basic synthetic";
  env.MAQSAM_URSULA_AGENT_EMAIL = "third@example.test";
  env.MAQSAM_ZEIN_AGENT_EMAIL = "fourth@example.test";
  for (const [owner, name] of [["daniel", "second"], ["ursula", "third"], ["zein", "fourth"]]) {
    const result = await dialWorkspaceTask({ ...input, owner }, {
      ...deps, actor: () => owner, lookup: async () => ({ ...task, owner }),
    });
    assert.equal(result, "accepted");
    assert.equal(new URLSearchParams(requests.at(-1)[1].body).get("email"), name + "@example.test");
    assert.equal(requests.at(-1)[1].headers.Authorization, "Basic synthetic");
  }
  assert.equal(maqsamAuthorization("synthetic"), "Basic synthetic");
});

test("Refuse impersonation, expired sessions, demo and missing or duplicate account mappings", async t => {
  const { deps, env, requests } = mock(t);
  for (const actor of [null, "manager", "daniel", "unknown"]) {
    assert.equal(await dialWorkspaceTask(input, { ...deps, actor: () => actor }), "forbidden");
  }
  let actor = input.owner;
  assert.equal(await dialWorkspaceTask(input, { ...deps, actor: () => actor, lookup: async () => {
    actor = null;
    return task;
  } }), "forbidden");
  assert.equal(await dialWorkspaceTask(input, { ...deps, env: { ...env, DEMO_MODE: "true" } }), "demo");
  assert.equal(await dialWorkspaceTask({ ...input, owner: "ursula" }, { ...deps, actor: () => "ursula" }), "configuration");
  for (const override of [{ MAQSAM_DANIEL_AGENT_EMAIL: "FIRST@example.test" }, { MAQSAM_TARGET_AGENT_EMAIL: "wrong" },
    { MAQSAM_ACCESS_SECRET: "" }]) {
    assert.equal(await dialWorkspaceTask(input, { ...deps, env: { ...env, ...override } }), "configuration");
  }
  assert.equal(requests.length, 0);
});

test("Linked open worklist tasks use the same Maqsam receipt and cooldown as call tasks", async t => {
  for (const type of ["TODO", "EMAIL", "LINKED_IN"]) {
    const { deps, env, requests } = mock(t);
    const source = Object.freeze({ ...task, type, companyId: "29", insights: true, subject: "Find current decision maker" });
    const options = { ...deps, lookup: async () => source };
    assert.equal(await dialWorkspaceTask(input, options), "accepted");
    assert.equal(acceptedDialReceipt(source, env)?.referenceId, "synthetic-reference");
    assert.equal(await dialWorkspaceTask(input, options), "recent");
    assert.equal(requests.length, 1);
  }
});

test("A verification reminder must never redial the failed number", async t => {
  const { deps, requests } = mock(t);
  for (const reason of ["Wrong number", "All trials"]) {
    const source = { ...task, type: "TODO", companyId: "29", insights: true, subject: "Follow-up · " + reason + " · Check contact" };
    assert.equal(await dialWorkspaceTask(input, { ...deps, lookup: async () => source }), "task");
  }
  assert.equal(requests.length, 0);
});

test("Recheck ownership and displayed links even on CALL tasks whose number has not changed", async t => {
  const { deps, requests } = mock(t);
  for (const change of [null, { id: "43" }, { owner: "daniel" }, { contactId: "" }, { companyId: "" },
    { contactId: "777" }, { companyId: "999" }, { ownershipConflict: true },
    { ownershipConflict: false, ownershipReason: "Company assignment under review." },
    { insights: false }, { insights: undefined }, { type: "EMAIL", insights: false },
    { type: "EMAIL", insights: undefined }, { type: "TODO", companyId: "" }]) {
    const response = await dialWorkspaceTaskDetailed(input, { ...deps, lookup: async () => change && { ...task, ...change } });
    assert.deepEqual(response, { code: "ownership" });
  }
  for (const change of [{ contactId: undefined }, { companyId: undefined }, { contactId: "777", companyId: "999" }])
    assert.equal(await dialWorkspaceTask({ ...input, ...change }, deps), "ownership");
  assert.equal(requests.length, 0);
  // A stale row must not start the cooldown for a valid fresh selection.
  assert.equal(await dialWorkspaceTask(input, deps), "accepted");
  assert.equal(requests.length, 1);
});

test("Refuse closed or restricted tasks and changed CRM numbers", async t => {
  const { deps, requests } = mock(t);
  for (const change of [{ status: "COMPLETED" }, { status: "UNKNOWN" }, { doNotContact: true }, { doNotContact: undefined }])
    assert.equal(await dialWorkspaceTask(input, { ...deps, lookup: async () => ({ ...task, ...change }) }), "task");
  assert.equal(await dialWorkspaceTask({ ...input, taskId: "abc" }, deps), "task");
  assert.equal(await dialWorkspaceTask({ ...input, phone: "+12025550125" }, deps), "phone");
  assert.equal(await dialWorkspaceTask(input, { ...deps, lookup: async () => ({ ...task, phone: "" }) }), "phone");
  assert.equal(requests.length, 0);
});

test("Known provider rejections use bounded local codes and permit a fresh manual request", async t => {
  for (const [status, message, code] of [
    [400, "Agent is not online", "offline"], [400, "Agent is in ACW", "busy"],
    [400, "Do Not Call Registry (DNCR)", "restricted"], [400, "Phone number is invalid", "phone"],
    [401, "private provider details", "configuration"], [429, null, "throttled"], [400, "private provider details", "rejected"],
  ]) {
    const { requests, deps } = mock(t, () => requests.length === 1 ? Response.json({ error: true, message }, { status }) : ok());
    assert.equal(await dialWorkspaceTask(input, deps), code);
    assert.equal(requests.length, 1);
    assert.equal(await dialWorkspaceTask(input, deps), "accepted");
  }
});

test("Connection loss or ambiguous responses never retry, leak upstream text or claim success", async t => {
  for (const respond of [() => { throw Error("private details"); }, () => new Response("bad"),
    () => Response.json({ message: "success", call: {} }), () => new Response(null, { status: 502 })]) {
    const { deps, requests } = mock(t, respond);
    assert.equal(await dialWorkspaceTask(input, deps), "uncertain");
    assert.equal(await dialWorkspaceTask(input, deps), "recent");
    assert.equal(requests.length, 1);
  }
});

test("a second queue or a delegated manager cannot dial a second number for the same person in the active cooldown",async t=>{
 const start=Date.now();let now=start;
 t.mock.method(Date,"now",()=>now);
 const {deps,env,requests}=mock(t);
 const first={...task,companyId:"901",contactId:"5443344112233"};
 const second={...first,id:"67",phone:"+12025550124"};
 const dial=row=>dialWorkspaceTaskDetailed({owner:row.owner,taskId:row.id,contactId:row.contactId,companyId:row.companyId,
   phone:maqsamPhone(row.phone,row.country)},{...deps,lookup:async()=>row});
 assert.equal((await dial(first)).code,"accepted");
 now+=45_000;
 assert.deepEqual(await dial(second),{code:"recent",prior:"same-contact",retryAfterSeconds:45});
 assert.equal(acceptedDialReceipt(second,env),null);
 assert.ok(!readFileSync(path.join(env.SDR_WORKSPACE_DIR,"marita.dial"),"utf8").includes(first.contactId));
 assert.equal(requests.length,1);
 assert.equal((await dial({...second,contactId:"994",phone:"+12025550125"})).code,"accepted");
 now+=45_000;
 assert.equal((await dial(second)).code,"accepted");
 assert.equal(requests.length,3);
});

test("a reply recorded on another task is rechecked before a call, Gmail check or chat handoff from a stale screen",async t=>{
 const {getTrials,recordTrial}=await import("../src/lib/workspace-trials.ts");
 const {checkMailRecipient}=await import("../src/lib/workspace-verification.ts");
 const {beginHandoff}=await import("../src/lib/outreach-handoff.ts");
 const {deps,env,requests}=mock(t);
 const root=env.SDR_WORKSPACE_DIR;
 const record={...task,companyId:"29",email:"demo@example.org",phone:input.phone};
 const lookup=async()=>({...record,trials:await getTrials(record,root)});
 const m={taskId:task.id,contactId:task.contactId,companyId:record.companyId,to:record.email};
 await checkMailRecipient(task.owner,m,lookup);
 const emailTask={...record,id:"1024",phone:"",type:"EMAIL"};
 await recordTrial(emailTask,{kind:"reply",at:Date.now(),id:"replyfromanothercard"},root);
 await assert.rejects(checkMailRecipient(task.owner,m,lookup));
 const current=await lookup();
 assert.equal(current.trials.replied,true);
 assert.throws(()=>beginHandoff(task.owner,true,current,{...m,channel:"whatsapp",consent:true,destination:record.phone}),/recipient|permission/);
 assert.equal((await dialWorkspaceTaskDetailed(input,{...deps,lookup})).code,"task");
 assert.equal(requests.length,0);
});

test("a fresh call restriction blocks Maqsam even if an old card allowed the number",async t=>{
 const {deps,requests}=mock(t);
 const blocked=await dialWorkspaceTask(input,{...deps,lookup:async()=>({...task,workspaceChannels:{call:{key:"a"}}})});
 assert.equal(blocked,"task");assert.equal(requests.length,0);
 assert.equal(await dialWorkspaceTask(input,{...deps,lookup:async()=>({...task,workspaceChannels:{email:{key:"a"}}})}),"accepted");
 assert.equal(requests.length,1);
});
