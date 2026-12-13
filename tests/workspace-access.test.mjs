import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server.js";
import { SESSION } from "../src/lib/workspace-auth.ts";

// Resolve this route's two aliases for Node's TS runner, using the real
// NextRequest and NextResponse cookie implementation without a running app.
const aliases=registerHooks({resolve(id,context,next){
  if(id.startsWith("@/lib/"))return next("../src/"+id.slice(2)+".ts",{...context,parentURL:import.meta.url});
  return next(id==="next/server"?"next/server.js":id,context);
}});
const {GET,POST}=await import("../src/app/api/workspace/session/route.ts");
aliases.deregister();

function setup(t) {
  const dir=mkdtempSync(join(tmpdir(),"sdr-access-"));
  const recovery=randomBytes(20).toString("hex");
  const config={SDR_WORKSPACE_DIR:dir,SDR_ADMIN_PASSWORD:recovery,DEMO_MODE:"false",OPENAI_API_KEY:""};
  const previous=Object.keys(config).map(key=>[key,process.env[key]]);
  Object.assign(process.env,config);
  t.after(()=>{
    for(const [key,value] of previous){
      if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
    rmSync(dir,{recursive:true,force:true});
  });
  return {dir,recovery};
}
function request(cookie,body) {
  const headers=new Headers({"content-type":"application/json"});
  if(cookie)headers.set("cookie",SESSION+"="+cookie);
  return new NextRequest("https://example.invalid/api/workspace/session",{
    headers,...(body?{method:"POST",body:JSON.stringify(body)}:{})
  });
}
const login=(actor,code)=>POST(request(null,{action:"login",actor,code}));
const rotate=(actor,cookie,confirm=true)=>POST(request(cookie,{action:"rotate",actor,confirm}));
const info=cookie=>GET(request(cookie)).json();
function session(response) {
  assert.equal(response.status,200);
  assert.match(response.headers.get("cache-control"),/private, no-store/);
  const cookie=response.cookies.get(SESSION);
  assert.ok(cookie?.httpOnly && cookie.secure && cookie.sameSite==="strict");
  assert.equal(cookie.maxAge,28800);
  return cookie.value;
}

test("manager self-rotation refreshes only the initiating session and keeps private recovery working",async t=>{
  const {dir,recovery}=setup(t);
  const initial=session(await login("manager",recovery));
  assert.equal((await info(initial)).access.manager,false);
  const issued=await rotate("manager",initial);
  const fresh=session(issued);
  const {code,access}=await issued.json();
  assert.equal(access.manager,true);
  assert.ok(/^[a-zA-Z0-9_-]{24}$/.test(code));
  assert.ok(readFileSync(join(dir,"manager.sha256"),"utf8")===createHash("sha256").update(code).digest("hex"));
  assert.equal((await info(initial)).actor,null);
  assert.equal((await info(fresh)).actor,"manager");
  const recovered=session(await login("manager",recovery));
  const direct=session(await login("manager",code));
  const next=session(await rotate("manager",direct));
  for(const old of [fresh,recovered,direct])assert.equal((await info(old)).actor,null);
  assert.equal((await info(next)).actor,"manager");
  assert.equal((await login("manager",code)).status,401);
  assert.equal((await login("manager",recovery)).status,200);
});

test("only a manager sees issuance flags, and confirmed SDR replacements are isolated",async t=>{
  const {recovery}=setup(t);
  const manager=session(await login("manager",recovery));
  assert.ok(!("access" in await info(null)));
  assert.equal((await rotate("daniel",null)).status,403);
  assert.equal((await rotate("marita",manager,false)).status,400);
  assert.equal((await rotate("manager",manager,"true")).status,400);
  const {code:daniel}=await (await rotate("daniel",manager)).json();
  const {code:marita}=await (await rotate("marita",manager)).json();
  const state=await info(manager);
  assert.deepEqual(state.access,{manager:false,daniel:true,marita:true,zein:false,ursula:false});
  assert.ok(!JSON.stringify(state).includes(daniel));
  const signed=await login("daniel",daniel);
  const rep=session(signed);
  const other=session(await login("marita",marita));
  assert.ok(!("access" in await signed.json()));
  assert.ok(!("access" in await info(rep)));
  assert.equal((await rotate("manager",rep)).status,403);
  assert.equal((await rotate("marita",rep)).status,403);
  assert.equal((await login("manager",daniel)).status,401);
  assert.equal((await login("daniel",marita)).status,401);
  assert.equal((await login("marita",recovery)).status,401);
  await rotate("daniel",manager);
  assert.equal((await info(rep)).actor,null);
  assert.equal((await info(other)).actor,"marita");
  assert.equal((await info(manager)).actor,"manager");
  process.env.DEMO_MODE="true";
  assert.ok(!("access" in await info(manager)));
  assert.equal((await rotate("manager",manager)).status,403);
  assert.equal((await login("manager",recovery)).status,403);
});
