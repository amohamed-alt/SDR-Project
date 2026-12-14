import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {registerHooks} from "node:module";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {NextRequest} from "next/server.js";
import {issueSession,SESSION} from "../src/lib/workspace-auth.ts";

// Execute the real handlers and their auth/validation, with an argument echo
// in place of the CRM implementation. No HubSpot client is loaded.
const echo="export const workspaceTasks={candidates:async(...args)=>args,assign:async(...args)=>args}";
const aliases=registerHooks({resolve(id,context,next){
  if(id==="@/lib/workspace-tasks")return {shortCircuit:true,url:"data:text/javascript,"+encodeURIComponent(echo)};
  if(id.startsWith("@/lib/"))return next("../src/"+id.slice(2)+".ts",{...context,parentURL:import.meta.url});
  return next(id,context);
}});
const {GET}=await import("../src/app/api/workspace/candidates/route.ts");
const {POST}=await import("../src/app/api/workspace/assign/route.ts");
aliases.deregister();

async function manager(t){
  const dir=await mkdtemp(join(tmpdir(),"assignment-country-"));
  const config={SDR_WORKSPACE_DIR:dir,SDR_ADMIN_PASSWORD:randomBytes(24).toString("hex"),DEMO_MODE:"false"};
  const original=Object.keys(config).map(key=>[key,process.env[key]]);
  Object.assign(process.env,config);
  t.after(async()=>{
    for(const [key,value] of original){
      if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
    await rm(dir,{recursive:true,force:true});
  });
  const cookie=SESSION+"="+issueSession("manager",config.SDR_ADMIN_PASSWORD);
  const request=(path,body)=>new NextRequest("https://example.invalid/api/workspace/"+path,{
    headers:{cookie,"content-type":"application/json"},
    ...(body?{method:"POST",body:JSON.stringify(body)}:{})
  });
  return {
    get:query=>GET(request("candidates?"+query)),
    post:body=>POST(request("assign",body)),
  };
}

test("candidate queries preserve repeated canonical countries and validate their count and spelling",async t=>{
  const {get}=await manager(t);
  const query="owner=marita&after=91&countries=Saudi%20Arabia&countries=United%20Arab%20Emirates";
  assert.deepEqual(await (await get(query+"&target=daniel")).json(),["marita","91",["Saudi Arabia","United Arab Emirates"],"daniel"]);
  assert.deepEqual(await (await get("")).json(),[null,null,[],null]);
  for(const invalid of [query+"&countries=Kuwait","countries=","countries=KSA","countries=Unknown","unexpected=1"]){
    assert.equal((await get(invalid)).status,400);
  }
});

test("assignment accepts exact country maps on preview and confirmation while retaining ordinary assignments",async t=>{
  const {post}=await manager(t);
  const body={owner:"daniel",contactIds:["10","20"],due:"2099-02-05",confirm:false};
  const countries={10:"Saudi Arabia",20:"United Arab Emirates"};
  for(const confirm of [false,true]){
    const response=await post({...body,confirm,countries});
    assert.deepEqual(await response.json(),[body.owner,body.contactIds,body.due,confirm,countries]);
  }
  assert.equal((await post(body)).status,200);
  for(const invalid of [{},{10:"Saudi Arabia"},{...countries,20:"UAE"},{...countries,30:"Oman"},
    {10:"Saudi Arabia",30:"United Arab Emirates"},["Saudi Arabia","United Arab Emirates"]]){
    assert.equal((await post({...body,countries:invalid})).status,400);
  }
  assert.equal((await post({...body,contactIds:["10","10"],countries})).status,400);
  assert.equal((await post({...body,countries,extra:true})).status,400);
});

test("guarded assignments pass the contact-to-number map intact and reject malformed values",async t=>{
  const {post}=await manager(t);
  const body={owner:"daniel",contactIds:["10"],due:"2026-12-14",countries:{10:"Saudi Arabia"}};
  const newNumbers={10:"966500000001"};
  for(const confirm of [false,true]){
    const response=await post({...body,confirm,newNumbers});
    assert.deepEqual(await response.json(),[body.owner,body.contactIds,body.due,confirm,body.countries,newNumbers]);
  }
  for(const invalid of [{10:123456789},{10:"1234567"},{10:"1234567890123456"},{10:"+966500000001"},{ten:"966500000001"}]){
    assert.equal((await post({...body,confirm:true,newNumbers:invalid})).status,400);
  }
});
