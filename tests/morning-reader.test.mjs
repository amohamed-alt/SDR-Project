import assert from "node:assert/strict";
import test from "node:test";
import {randomBytes,createHash} from "node:crypto";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {registerHooks} from "node:module";
import {NextRequest} from "next/server.js";
import {issueSession,SESSION} from "../src/lib/workspace-auth.ts";

const aliases=registerHooks({resolve(id,context,next){
  if(id==="@/lib/workspace-tasks"){
    const stub="export const workspaceTasks={list:async owner=>({owner,tasks:[],total:0,after:null})}";
    return {shortCircuit:true,url:"data:text/javascript,"+encodeURIComponent(stub)};
  }
  if(id.startsWith("@/lib/"))return next("../src/"+id.slice(2)+".ts",{...context,parentURL:import.meta.url});
  return next(id,context);
}});
const {GET}=await import("../src/app/api/workspace/morning/route.ts");
aliases.deregister();

test("a dedicated read-only digest or manager session is required for any morning counts",async t=>{
  const previous=process.env;
  const dir=await mkdtemp(join(tmpdir(),"morning-reader-"));
  t.after(async()=>{process.env=previous;await rm(dir,{recursive:true,force:true});});
  const password=randomBytes(32).toString("hex"),reader=randomBytes(32).toString("hex");
  process.env={...previous,SDR_WORKSPACE_DIR:dir,SDR_ADMIN_PASSWORD:password,NODE_ENV:"production",
    NEXT_RUNTIME:"nodejs",SDR_MORNING_QUEUE:"1",DEMO_MODE:"false",HUBSPOT_PRIVATE_APP_TOKEN:"test-only"};
  const request=(headers={})=>GET(new NextRequest("https://example.invalid/api/workspace/morning?inspect=1",{headers}));
  const headers={authorization:"Bearer "+reader};
  assert.equal((await request()).status,401);
  assert.equal((await request(headers)).status,401);
  await mkdir(join(dir,"morning"));
  await writeFile(join(dir,"morning","reader.sha256"),createHash("sha256").update(reader).digest("hex"));
  assert.equal((await request({authorization:"Bearer "+password})).status,401);
  assert.equal(issueSession("manager",reader),null);
  const response=await request(headers);
  assert.match(response.headers.get("Cache-Control"),/no-store/);
  const data=await response.json();
  assert.equal(data.enabled,true);
  assert.equal(data.report,null);
  assert.deepEqual(data.observed,{marita:{open:0,callable:0},daniel:{open:0,callable:0}});
  assert.equal((await request({cookie:SESSION+"="+issueSession("manager",password)})).status,200);
  assert.ok(!JSON.stringify(data).includes(reader));
});
