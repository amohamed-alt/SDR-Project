import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { monthlySnapshot, reserveMonthly } from "../src/lib/openai-monthly.ts";
import { openAIChat } from "../src/lib/openai-provider.ts";
import { outreachMemo, outreachUsage, workspaceCanResearch } from "../src/lib/commandcode-outreach.ts";
import { answerPerformance } from "../src/lib/ask-talentera.ts";

const model = "gpt-6-luna";
const input = {model,system:"system-sample",user:"user-sample",maxOutputTokens:1050};
const receipt = () => ({
  model, service_tier:"default",
  choices:[{finish_reason:"stop",message:{content:"reply-sample"}}],
  usage:{prompt_tokens:4000,completion_tokens:1000,total_tokens:5000,prompt_tokens_details:{cache_write_tokens:100}},
});

async function fixture(t, fetch=async()=>Response.json(receipt())) {
  const dir = await mkdtemp(join(tmpdir(),"sdr-monthly-"));
  const state = join(dir,"usage.json");
  const env = {OPENAI_STATE_PATH:state,OPENAI_API_KEY:"unusable-test-key",OPENAI_MODEL:model,
    OPENAI_DAILY_LIMIT:"100",OPENAI_WORKSPACE_DAILY_LIMIT:"600"};
  const old = Object.keys(env).map(name=>[name,process.env[name]]);
  t.after(async()=>{
    for(const [name,value] of old) {
      if(value===undefined)delete process.env[name];
      else process.env[name]=value;
    }
    await rm(dir,{recursive:true,force:true});
  });
  Object.assign(process.env,env);
  const mock = t.mock.method(globalThis,"fetch",fetch);
  const {month} = monthlySnapshot();
  const folder = join(state+".monthly",month);
  const file = join(folder,"usage.json");
  return {mock,month,folder,file};
}

test("all roles reserve before dispatch and settle standard tokens once without persisting content", async t=>{
  const {file} = await fixture(t, async (_url,init)=>{
    assert.equal(JSON.parse(init.body).service_tier,"default");
    const s = monthlySnapshot();
    assert.equal(s.heldUsd,0.13225);
    assert.equal(s.usedUsd,s.heldUsd);
    return Response.json(receipt());
  });
  await openAIChat(input);
  const current = outreachUsage().monthly;
  assert.equal(current.usedUsd,0.0009025);
  assert.equal(current.availableUsd,29.9990975);
  assert.equal(current.heldUsd,0);
  assert.equal(current.status,"ready");
  assert.doesNotMatch(await readFile(file,"utf8"),/sample|unusable-test-key/);
  assert.deepEqual((await import("../src/lib/openai-monthly.ts?reload")).monthlySnapshot(),current);
});

test("two simultaneous requests share the last reservation, Ask is guarded, cached work survives", async t=>{
  let done;
  const waiting = new Promise(resolve=>{done=resolve;});
  const {mock,month,folder,file} = await fixture(t,async()=>{await waiting;return Response.json(receipt());});
  await outreachMemo("workspace","already-saved",async()=>"saved");
  const spent=30_000_000_000 - 132_250_000;
  const checksum=createHash("sha256").update(JSON.stringify([1,month,spent,0])).digest("hex");
  await mkdir(folder,{recursive:true});
  await writeFile(file,JSON.stringify({month,spent,pending:0,checksum}));
  const first=openAIChat(input);
  assert.equal(monthlySnapshot().usedUsd,30);
  assert.equal(monthlySnapshot().status,"limit");
  assert.equal(workspaceCanResearch(),false);
  await assert.rejects(answerPerformance("Today?",{}),/monthly limit reached/);
  await assert.rejects(outreachMemo("workspace","fresh",async()=>openAIChat(input)),/monthly limit reached/);
  assert.deepEqual(await outreachMemo("workspace","already-saved",async()=>openAIChat(input)),{cached:true,value:"saved"});
  assert.equal(outreachUsage().workspace,1);
  assert.equal(mock.mock.callCount(),1);
  done();
  await first;
  assert.equal(monthlySnapshot().heldUsd,0);
  assert.equal(monthlySnapshot().usedUsd,29.8686525);
  assert.equal(monthlySnapshot().blocked,true);
});

test("corrupt, missing and locked data and unknown rates cannot open new spend",async t=>{
  const {folder,file,mock} = await fixture(t);
  assert.equal(monthlySnapshot("other-model").status,"unpriced");
  await assert.rejects(openAIChat({...input,model:"other-model"}),/budget unavailable/);
  await mkdir(folder+".lock",{recursive:true});
  await assert.rejects(openAIChat(input),/budget unavailable/);
  await mkdir(folder,{recursive:true});
  await rm(folder+".lock",{recursive:true});
  await assert.rejects(openAIChat(input),/budget unavailable/);
  for (const invalid of ["{}", "not JSON", '{"spent":0,"pending":0,"checksum":"bad"}']) {
    await writeFile(file,invalid);
    assert.equal(monthlySnapshot().status,"storage");
    assert.equal(workspaceCanResearch(),false);
    await assert.rejects(openAIChat(input),/budget unavailable/);
  }
  assert.equal(mock.mock.callCount(),0);
});

test("multi-byte text cannot enter long-context pricing",async t=>{
  let requests=0;
  await fixture(t,async()=>{requests++;return Response.json(receipt())});
  await assert.rejects(openAIChat({model,system:"sample",user:"合".repeat(85000),maxOutputTokens:45}),/exceeds allowed limits/);
  assert.equal(requests,0);
  assert.equal(monthlySnapshot().usedUsd,0);
});
test("no refunds on unknown tokens, contradictory receipts, failures or duplicate settlements",async t=>{
  await fixture(t,async()=>{ throw new Error("timeout"); });
  await assert.rejects(openAIChat(input),/did not complete/);
  const {usage} = receipt();
  const held=monthlySnapshot().heldUsd;
  for (const payload of [null, {usage}, {...receipt(),model:"other-model"}, {...receipt(),service_tier:"priority"},
    {...receipt(),usage:{...usage,total_tokens:4900}},
    {...receipt(),usage:{...usage,prompt_tokens_details:{cache_write_tokens:4500}}}]) {
    const before=monthlySnapshot().usedUsd;
    const settle=reserveMonthly(model,1050);
    settle(payload);
    settle(receipt());
    assert.ok(Math.abs(monthlySnapshot().usedUsd-before-held)<1e-9);
  }
});

test("settling across the Riyadh month boundary never refunds the next month",async t=>{
  await fixture(t);
  const then=Date.parse("2026-12-31T20:59:59.999Z"),later=then+1;
  const previous=reserveMonthly(model,1050,then);
  reserveMonthly(model,1050,later);
  previous(receipt());
  previous(receipt());
  assert.equal(monthlySnapshot(model,then).month,"2026-12");
  assert.equal(monthlySnapshot(model,later).month,"2027-01");
  assert.equal(monthlySnapshot(model,then).usedUsd,0.0009025);
  assert.equal(monthlySnapshot(model,later).usedUsd,0.13225);
});

test("deployment skips only a confirmed monthly pause and still checks the protected handler", async t=>{
  const oldExit = process.exitCode;
  const keys = ["OPENAI_PROVIDER_ONLY","OPENAI_STATE_PATH","OPENAI_GATEWAY_STATE_PATH","ACQUISITION_OWNER_TOKEN"];
  const old = keys.map(name=>[name,process.env[name]]);
  t.after(()=>{
    process.exitCode=oldExit;
    for(const [name,value] of old) {
      if(value===undefined)delete process.env[name];
      else process.env[name]=value;
    }
  });
  process.env.OPENAI_PROVIDER_ONLY="false";
  process.env.ACQUISITION_OWNER_TOKEN="test-only";
  const pause={provider:"openai",skipped:true,verified:false,error:"monthly_limit"};
  const log=t.mock.method(console,"log",()=>{});
  t.mock.method(console,"error",()=>{});
  let probe,protectedCode=400,checks=0;
  t.mock.method(globalThis,"fetch",async url=>{
    if (url.endsWith("/workspace/ai-check")) return probe;
    assert.ok(url.endsWith("/ai/task-message"));
    checks++;
    return Response.json({},{status:protectedCode});
  });
  const run=async (name,status,answer)=>{
    process.exitCode=0;
    probe=Response.json(answer,{status});
    await import("../scripts/commandcode-live-smoke.mjs?case="+name);
    return process.exitCode;
  };
  assert.equal(await run("capped",429,pause),0);
  assert.equal(checks,1);
  assert.match(log.mock.calls[0].arguments[0],/skipped.*Provider not verified/);
  assert.equal(await run("provider",429,{...pause,error:"limit"}),1);
  assert.equal(await run("storage",503,pause),1);
  assert.equal(await run("unverified",200,pause),1);
  assert.equal(await run("missing",429,{error:"monthly_limit"}),1);
  assert.equal(checks,1);
  protectedCode=403;
  assert.equal(await run("badProtected",429,pause),1);
  assert.equal(checks,2);
});
