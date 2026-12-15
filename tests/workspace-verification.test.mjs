import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerHooks } from "node:module";
import { NextRequest } from "next/server.js";
import { SESSION, issueVerifiedSession, rotateCode, setPinsPaused } from "../src/lib/workspace-auth.ts";
import { requireVerifiedMailbox, verifyMailbox } from "../src/lib/workspace-verification.ts";

const email = "test+recipient@example.invalid";
async function fixture(t) {
  const prior = process.env;
  const dir = await mkdtemp(join(tmpdir(), "work-verification-"));
  const key = "mock-metered-server-only";
  process.env = { ...prior, SDR_WORKSPACE_DIR:dir, MILLIONVERIFIER_API_KEY:key, DEMO_MODE:"false" };
  t.after(async()=>{
    process.env = prior;
    await rm(dir,{recursive:true,force:true});
  });
  const api={count:0,value:{email,result:"ok",quality:"good",livemode:true,error:""},error:false};
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    api.count++;
    assert.equal(url.origin+url.pathname,"https://api.millionverifier.com/api/v3/");
    assert.equal(url.searchParams.get("api"),key);
    assert.equal(url.searchParams.get("email"),email);
    assert.equal(init.redirect,"error");
    assert.equal(init.cache,"no-store");
    if (api.error) throw Error(url.href);
    return Response.json(api.value);
  });
  return {api,dir:join(dir,"millionverifier"),key};
}

test("only live, matching, high-quality checks unlock Gmail",async t=>{
  const {api,key}=await fixture(t);
  const good=api.value;
  const start=Date.now();
  let now=start;
  t.mock.method(Date,"now",()=>now);
  for (const change of [
    {email:"different@example.invalid"}, {quality:"risky"}, {result:"unknown"}, {result:"catch_all"},
    {result:"disposable"}, {result:"invalid"}, {result:"other"}, {error:"out of credits"}, {livemode:false},
    {livemode:undefined}, {quality:undefined}, {email:null},
  ]) {
    api.value={...good,...change};
    await assert.rejects(requireVerifiedMailbox(email),/No email sent/);
    now+=2*86400_000;
  }
  api.error=true;
  await assert.rejects(requireVerifiedMailbox(email),error=>!error.message.includes(key)&&!error.message.includes(email));
  now+=3600_000;
  const n=api.count;
  process.env.MILLIONVERIFIER_API_KEY="API_KEY_FOR_OK";
  await assert.rejects(requireVerifiedMailbox(email),/unavailable/);
  process.env.MILLIONVERIFIER_API_KEY=key;
  process.env.DEMO_MODE="true";
  await assert.rejects(requireVerifiedMailbox(email),/unavailable/);
  assert.equal(api.count,n);
});

test("parallel verification reuses a persistent address-specific result, with no email or key in the record",async t=>{
  const {api,dir,key}=await fixture(t);
  const [first,second]=await Promise.all([verifyMailbox(email),requireVerifiedMailbox(email.toUpperCase())]);
  assert.deepEqual(first,second);
  assert.equal(first.result,"ok");
  assert.equal(api.count,1);
  const [name]=await readdir(dir);
  const entry=await readFile(join(dir,name),"utf8");
  for(const value of [email,key]) assert.ok(!entry.includes(value) && !name.includes(value));
  assert.deepEqual(await requireVerifiedMailbox(email),first);
  assert.equal(api.count,1);
  const after=first.expiresAt+1;
  t.mock.method(Date,"now",()=>after);
  api.value.result="invalid";
  await assert.rejects(requireVerifiedMailbox(email),/invalid/);
  assert.equal(api.count,2);
  await assert.rejects(requireVerifiedMailbox(email),/invalid/);
  assert.equal(api.count,2);
});

test("verification preflight accepts only a live owner's current CRM recipient and does not send",async t=>{
  const {api}=await fixture(t);
  const origin="https://example.invalid";
  Object.assign(process.env,{
    GOOGLE_REDIRECT_URI:origin+"/api/google/callback",GOOGLE_CLIENT_ID:"test",GOOGLE_CLIENT_SECRET:"mock",
    GOOGLE_TOKEN_ENCRYPTION_KEY:"ab".repeat(32),SDR_ADMIN_PASSWORD:"mock",
    DANIEL_GOOGLE_EMAIL:"mock-daniel@bayt.net",BASSAM_GOOGLE_EMAIL:"report@talentera.com",
  });
  rotateCode("daniel");
  setPinsPaused(true);
  const task={id:"12",contactId:"123",companyId:"456",email,status:"NOT_STARTED",owner:"daniel"};
  const hooks=registerHooks({resolve(id,context,next) {
    if (id==="@/lib/hubspot") return {url:"data:text/javascript,export default {}",shortCircuit:true};
    if (id==="@/lib/workspace-tasks") return {
      url:"data:text/javascript,export const getWorkspaceTask=async()=>("+encodeURIComponent(JSON.stringify(task))+")",
      shortCircuit:true,
    };
    if (id.startsWith("@/lib/")) return next("../src/"+id.slice(2)+".ts",{...context,parentURL:import.meta.url});
    return next(id,context);
  }});
  t.after(()=>hooks.deregister());
  const {POST}=await import("../src/app/api/google/gmail/route.ts");
  const request=(change={},extra={},actor="daniel")=>POST(new NextRequest(origin+"/api/google/gmail?organizer=daniel",{
    method:"POST",headers:{origin,cookie:SESSION+"="+issueVerifiedSession(actor),...extra},
    body:JSON.stringify({action:"verify",to:email,taskId:task.id,contactId:task.contactId,companyId:task.companyId,...change}),
  }));
  for (const change of [{to:"other@example.invalid"},{taskId:"16"},{companyId:"7"},{confirm:true},{contactId:"3"}]) {
    assert.ok((await request(change)).status>=400);
  }
  assert.equal((await request({},{origin:"https://other.example.invalid"})).status,403);
  const headers={"x-workspace-owner":"daniel","x-workspace-mode":"live"};
  assert.equal((await request({},headers,"bassam")).status,401);
  // A live manager can verify CRM data without gaining Gmail send access.
  assert.equal((await request({},{...headers,"x-workspace-mode":"simulate"},"manager")).status,403);
  assert.equal(api.count,0);
  const preview=await request({},headers,"manager");
  assert.equal(preview.status,200);
  assert.equal((await preview.json()).sync,"unconfirmed"); // no CRM write support in this fixture
  const response=await request();
  assert.equal((await response.json()).result,"ok");
  assert.match(response.headers.get("cache-control"),/no-store/);
  assert.equal(api.count,1);
});
