import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { createWorkspaceRequests } from "../src/lib/workspace-requests.ts";
import { taskApi } from "../src/lib/workspace-task-api.ts";
import { issueSession, rotateCode } from "../src/lib/workspace-auth.ts";

async function temp(t) {
  const dir=await mkdtemp(path.join(tmpdir(),"sdr-workspace-"));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  return dir;
}
test("unauthenticated and wrong-role operations stop before CRM access", async t=>{
  process.env.SDR_WORKSPACE_DIR=await temp(t);
  process.env.SDR_ADMIN_PASSWORD="test-only";
  process.env.DEMO_MODE="false";
  const req=value=>({method:"GET",cookies:{get:()=>({value})}});
  const forbidden=()=>assert.fail("Unauthorized action ran");
  const member=req(issueSession("marita",rotateCode("marita")));
  const manager=req(issueSession("manager","test-only"));
  assert.equal((await taskApi(req(""),"either",forbidden)).status,401);
  assert.equal((await taskApi(member,"manager",forbidden)).status,403);
  assert.equal((await taskApi(manager,"sdr",forbidden)).status,403);
  assert.equal((await taskApi(manager,"manager",async actor=>actor)),"manager");
  assert.equal((await taskApi(member,"sdr",async actor=>actor)),"marita");
  process.env.DEMO_MODE="true";
  assert.equal((await taskApi(member,"sdr",forbidden)).status,503);
});

test("open requests persist, reject invalid counts + duplicates and isolate SDR access",async t=>{
  const dir=await temp(t), store=createWorkspaceRequests(dir);
  await assert.rejects(store.request("marita",{count:0}));
  await assert.rejects(store.request("marita",{count:501}));
  await assert.rejects(store.request("marita",{count:1.2}));
  await assert.rejects(store.request("marita",{count:1,owner:"daniel"}));
  const first=await store.request("marita",{count:5,note:"  MENA  "});
  assert.equal(first.note,"MENA");
  await assert.rejects(store.request("marita",{count:4}),{status:409});
  await store.request("daniel",{count:10});
  assert.deepEqual((await createWorkspaceRequests(dir).list("marita")).items,[first]);
  assert.equal((await store.list("manager")).items.length,2);
  assert.deepEqual((await store.list("zein")).items,[]);
  await assert.rejects(store.fulfill("daniel",first.id,1,true,()=>assert.fail()),{status:409});
  await assert.rejects(store.fulfill("marita",first.id,6,true,()=>assert.fail()),{status:409});
});

test("only newly confirmed, unique creations count once against an open request",async t=>{
  const dir=await temp(t), store=createWorkspaceRequests(dir);
  const {id}=await store.request("marita",{count:5});
  const execute=async()=>({items:[
    {status:"created",taskId:"100"},{status:"created",taskId:"100"},
    {status:"created",taskId:"110",reused:true},{status:"failed"},{status:"blocked"},
  ]});
  const progress=async()=> (await createWorkspaceRequests(dir).list("marita")).items[0]?.filled;
  await store.fulfill("marita",id,5,false,execute);
  assert.equal(await progress(),0);
  await store.fulfill("marita",id,5,true,execute);
  assert.equal(await progress(),1);
  await assert.rejects(store.fulfill("marita",id,5,true,execute),{status:409});
  await store.fulfill("marita",id,4,true,async()=>({items:["101","102","103","104"].map(taskId=>({status:"created",taskId}))}));
  assert.equal(await progress(),undefined);
  await assert.rejects(store.fulfill("marita",id,1,true,execute),{status:409});
  assert.notEqual((await store.request("marita",{count:5})).id,id);
});

test("a pending country request can be closed only by that SDR and a new request can then be submitted",async t=>{
  const store=createWorkspaceRequests(await temp(t));
  const {id}=await store.request("marita",{count:5,country:"Saudi Arabia"});
  await assert.rejects(store.cancel("daniel",id),{status:409});
  assert.deepEqual(await store.cancel("marita",id),{cancelled:true});
  assert.deepEqual((await store.list("marita")).items,[]);
  const next=await store.request("marita",{count:1,country:"United Arab Emirates"});
  assert.notEqual(next.id,id);
  await assert.rejects(store.cancel("marita",id),{status:409});
});

test("a second worker cannot assign the same request while the first is writing",async t=>{
  const dir=await temp(t), store=createWorkspaceRequests(dir);
  const {id}=await store.request("marita",{count:1});
  const active=Promise.withResolvers();
  const result=Promise.withResolvers();
  const first=store.fulfill("marita",id,1,true,async()=>{active.resolve();return result.promise});
  await active.promise;
  try {
    await assert.rejects(createWorkspaceRequests(dir).fulfill("marita",id,1,true,()=>assert.fail()),{status:409});
  } finally {
    result.resolve({items:[{status:"created",taskId:"10"}]});
    await first;
  }
  assert.deepEqual((await store.list("manager")).items,[]);
});
