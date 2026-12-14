import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks, syncBuiltinESMExports } from "node:module";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import crypto, { createHash, randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server.js";
import { SESSION } from "../src/lib/workspace-auth.ts";
import {issueVerifiedSession} from "../src/lib/workspace-auth.ts";

// Resolve this route's two aliases for Node's TS runner, using the real
// NextRequest and NextResponse cookie implementation without a running app.
const aliases=registerHooks({resolve(id,context,next){
  if(id==="@/lib/hubspot" || id==="./hubspot.ts")return {url:"data:text/javascript,export const noop = true",shortCircuit:true};
  if(id.startsWith("@/lib/"))return next("../src/"+id.slice(2)+".ts",{...context,parentURL:import.meta.url});
  return next(id==="next/server"?"next/server.js":id,context);
}});
const {GET,POST}=await import("../src/app/api/workspace/session/route.ts");
const plan=await import("../src/app/api/workspace/plan/route.ts");
const transfer=await import("../src/app/api/workspace/transfer/route.ts");
const ats=await import("../src/app/api/workspace/ats/route.ts");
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
test("only a manager can pause and restore the same PINs while existing sessions and recovery stay usable",async t=>{
  const {dir,recovery}=setup(t);
  const env={GOOGLE_CLIENT_ID:"test-id.apps.googleusercontent.com",GOOGLE_CLIENT_SECRET:"test-secret",
    GOOGLE_REDIRECT_URI:"https://sdr.dashboardtalentera.tech/api/google/callback"};
  const previous=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  t.after(()=>{for(const [k,v] of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v}});
  Object.assign(process.env,env);
  const initial=session(await login("manager",recovery));
  const rotated=await rotate("manager",initial);
  const {code:admin}=await rotated.json(), manager=session(rotated);
  const {code:rep}=await (await rotate("marita",manager)).json();
  const {code:another}=await (await rotate("ursula",manager)).json();
  const marita=session(await login("marita",rep));
  const toggle=(cookie,paused,confirm=true)=>POST(request(cookie,{action:"pause-pins",actor:"manager",confirm,paused}));
  assert.equal((await info(null)).pinsPaused,false);
  assert.equal(issueVerifiedSession("daniel"),null);
  assert.equal((await toggle(null,true)).status,403);
  assert.equal((await toggle(marita,true)).status,403);
  assert.equal((await toggle(manager,true,false)).status,400);
  assert.equal((await toggle(manager,"true")).status,400);
  assert.equal((await toggle(manager,true)).status,409);
  const {code:daniel}=await (await rotate("daniel",manager)).json();
  process.env.GOOGLE_CLIENT_SECRET="";
  assert.equal((await toggle(manager,true)).status,409);
  process.env.GOOGLE_CLIENT_SECRET=env.GOOGLE_CLIENT_SECRET;
  assert.equal((await toggle(manager,true)).status,200);
  assert.equal((await info(null)).pinsPaused,true);
  assert.equal((await info(null)).googleReady,undefined);
  assert.equal((await info(manager)).googleReady,true);
  assert.equal((await info(marita)).actor,"marita");
  assert.equal((await login("manager",admin)).status,401);
  assert.equal((await login("daniel",daniel)).status,401);
  assert.equal((await login("marita",rep)).status,401);
  assert.equal((await login("ursula",another)).status,200);
  assert.equal((await login("manager",recovery)).status,200);
  assert.equal((await rotate("daniel",manager)).status,409);
  assert.equal((await info(issueVerifiedSession("daniel"))).actor,"daniel");
  assert.equal(issueVerifiedSession("ursula"),null);
  assert.equal(readFileSync(join(dir,"team-login-mode"),"utf8"),"google");
  assert.equal((await toggle(marita,false)).status,403);
  assert.equal((await toggle(manager,false)).status,200);
  assert.equal((await info(null)).pinsPaused,false);
  assert.equal((await login("manager",admin)).status,200);
  assert.equal((await login("danita",rep)).status,403);
  assert.equal((await login("marita",rep)).status,200);
  assert.equal((await login("daniel",daniel)).status,200);
});
test("ATS search rejects anonymous users, managers and client-supplied findings before any provider request",async t=>{
  const {recovery}=setup(t);
  const manager=session(await login("manager",recovery));
  const {code}=await (await rotate("daniel",manager)).json();
  const rep=session(await login("daniel",code));
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>{calls++;throw new Error("No external calls expected")});
  const body={action:"search",taskId:"14",companyId:"6"};
  assert.equal((await ats.POST(request(null,body))).status,401);
  assert.equal((await ats.POST(request(manager,body))).status,403);
  for(const extra of [{domain:"example.org"},{url:"https://example.org"},{detected_ats:"Lever"},{owner:"marita"},{taskId:""}]){
    assert.equal((await ats.POST(request(rep,{...body,...extra}))).status,400);
  }
  assert.equal(calls,0);
});
test("task planning requires manager auth and explicit confirmation before any update",async t=>{
  const {recovery}=setup(t);
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>{calls++;throw new Error("No CRM calls expected")});
  const manager=session(await login("manager",recovery));
  const {code}=await (await rotate("daniel",manager)).json();
  const rep=session(await login("daniel",code));
  const body={action:"apply",owner:"daniel",offset:0,token:"invalid"};
  for(const cookie of [null,rep]){
    assert.ok([401,403].includes((await plan.GET(request(cookie))).status));
    assert.ok([401,403].includes((await plan.POST(request(cookie,{...body,confirm:true}))).status));
    assert.ok([401,403].includes((await plan.POST(request(cookie,{action:"fill",owner:"marita"}))).status));
    assert.ok([401,403].includes((await transfer.POST(request(cookie,{action:"preview",from:"marita",to:"daniel",seeds:["1"]}))).status));
  }
  assert.equal((await plan.POST(request(manager,body))).status,400);
  assert.equal((await plan.POST(request(manager,{...body,confirm:true}))).status,409);
  assert.equal((await transfer.POST(request(manager,{action:"apply",token:"forged-ticket"}))).status,400);
  assert.equal((await transfer.POST(request(manager,{action:"apply",token:"forged-ticket",confirm:true}))).status,409);
  assert.equal((await transfer.POST(request(manager,{action:"preview",from:"marita",to:"daniel",seeds:["1"],companyId:"2"}))).status,400);
  assert.equal(calls,0);
});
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
  assert.ok(typeof code==="string" && /^\d{6}$/.test(code));
  const stored=readFileSync(join(dir,"manager.sha256"),"utf8");
  assert.ok(/^pin-v2\$[a-f0-9]{32}\$[a-f0-9]{64}$/.test(stored));
  assert.ok(stored!==createHash("sha256").update(code).digest("hex"));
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

test("a rotation retries active and previous PINs, preserves leading zeros and binds the verifier to its account",async t=>{
  const {dir,recovery}=setup(t);
  const manager=session(await login("manager",recovery));
  const start=crypto.randomInt(99_997);
  const sequence=[start,start,start+1,start+1,start,start+2];
  const generator=t.mock.method(crypto,"randomInt",()=>{
    if(!sequence.length)throw Error("Unexpected extra draw");
    return sequence.shift();
  });
  syncBuiltinESMExports();
  try {
    const {code:first}=await (await rotate("daniel",manager)).json();
    const {code:other}=await (await rotate("marita",manager)).json();
    const {code:next}=await (await rotate("marita",manager)).json();
    assert.ok([first,other,next].every(value=>typeof value==="string"&&/^0\d{5}$/.test(value)));
    assert.equal(new Set([first,other,next]).size,3);
    assert.equal(sequence.length,0);
    assert.equal((await login("daniel",first)).status,200);
    assert.equal((await login("marita",next)).status,200);
    const stored=readFileSync(join(dir,"daniel.sha256"),"utf8");
    writeFileSync(join(dir,"marita.sha256"),stored);
    assert.equal((await login("marita",first)).status,401);
  } finally {
    generator.mock.restore();
    syncBuiltinESMExports();
  }
});

test("legacy codes keep working until individually replaced with a server-keyed PIN",async t=>{
  const {dir,recovery}=setup(t);
  const legacy=randomBytes(18).toString("base64url");
  writeFileSync(join(dir,"daniel.sha256"),createHash("sha256").update(legacy).digest("hex"));
  const existing=session(await login("daniel",legacy));
  const manager=session(await login("manager",recovery));
  const {code}=await (await rotate("daniel",manager)).json();
  assert.equal((await info(existing)).actor,null);
  assert.equal((await login("daniel",legacy)).status,401);
  assert.equal((await login("daniel",code)).status,200);
  process.env.SDR_ADMIN_PASSWORD=randomBytes(20).toString("hex");
  assert.equal((await login("daniel",code)).status,401);
  process.env.SDR_ADMIN_PASSWORD=recovery;
  assert.equal((await login("daniel",code)).status,200);
});

test("a cooldown is per account, expires without extension, and a manager can reset a locked account",async t=>{
  const {recovery}=setup(t);
  let now=Date.now();
  t.mock.method(Date,"now",()=>now);
  const manager=session(await login("manager",recovery));
  const {code}=await (await rotate("daniel",manager)).json();
  const wrong=()=>login("daniel",recovery);
  for(let i=0;i<5;i++){
    assert.equal((await wrong()).status,401);
    if(i<4)now+=10_000;
  }
  const blocked=await login("daniel",code);
  assert.equal(blocked.status,429);
  assert.equal(blocked.headers.get("retry-after"),"300");
  assert.match(blocked.headers.get("cache-control"),/no-store/);
  assert.equal((await login("manager",recovery)).status,200);
  now+=299_500;
  assert.equal((await wrong()).headers.get("retry-after"),"1");
  now+=500;
  assert.equal((await login("daniel",code)).status,200);
  for(let i=0;i<5;i++)assert.equal((await wrong()).status,401);
  assert.equal((await login("daniel",code)).status,429);
  const {code:next}=await (await rotate("daniel",manager)).json();
  assert.equal((await login("daniel",next)).status,200);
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
