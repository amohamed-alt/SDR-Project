import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomBytes} from "node:crypto";
import {NextRequest} from "next/server.js";
import {issueSession,SESSION} from "../src/lib/workspace-auth.ts";
import {prepareGuest,guestCookie} from "../src/lib/workspace-guest.ts";
import {recordPresence,teamSnapshot} from "../src/lib/team-presence.ts";
import {checkTeamQueues} from "../src/lib/team-attention.ts";
import {balanceSelection} from "../src/lib/workspace-lead-summary.ts";

const aliases=registerHooks({resolve(id,ctx,next){
  if(id.startsWith("@/lib/"))return next("../src/"+id.slice(2)+".ts",{...ctx,parentURL:import.meta.url});
  return next(id,ctx);
}});
const {GET,POST}=await import("../src/app/api/workspace/team-presence/route.ts");
aliases.deregister();
function storage(t){
  const dir=mkdtempSync(join(tmpdir(),"team-view-"));
  const old={...process.env};
  Object.assign(process.env,{SDR_WORKSPACE_DIR:dir,DEMO_MODE:"false",GOOGLE_TOKEN_ENCRYPTION_KEY:randomBytes(32).toString("hex"),SDR_ADMIN_PASSWORD:randomBytes(20).toString("hex")});
  t.after(()=>{
    for(const key of ["SDR_WORKSPACE_DIR","DEMO_MODE","GOOGLE_TOKEN_ENCRYPTION_KEY","SDR_ADMIN_PASSWORD"]){
      if(old[key]===undefined)delete process.env[key];else process.env[key]=old[key];
    }
    rmSync(dir,{recursive:true,force:true});
  });
  return dir;
}
test("foreground intervals overlap once, age out and never expose session IDs",t=>{
  const dir=storage(t),at=Date.parse("2026-12-17T10:00:00Z");
  const who={label:"Guest A",role:"Guest",sessionId:"opaque"};
  recordPresence(who,"Simulation",0,at);
  recordPresence(who,"Simulation",30000,at+30000);
  recordPresence(who,"Simulation",30000,at+31000);
  recordPresence(who,"Simulation",30000,at+35000);
  const result=teamSnapshot(at+35000);
  assert.equal(result.visits[0].activeMs,35000);
  assert.equal(result.visits[0].visits,1);
  assert.equal(result.visits[0].last,at+35000);
  assert.equal("lastSession" in result.visits[0],false);
  assert.equal(readFileSync(join(dir,"team-view","visits"),"utf8").includes("Guest A"),false);
  recordPresence(who,"Simulation",0,at+3600000);
  assert.equal(teamSnapshot(at+3600000).visits[0].visits,2);
  assert.deepEqual(teamSnapshot(at+14*86400000).visits,[]);
});
test("presence is attributed to the signed cookie only and the report is Abdullah-only",async t=>{
  storage(t);
  const manager=SESSION+"="+issueSession("manager",process.env.SDR_ADMIN_PASSWORD);
  const guest=guestCookie+"="+prepareGuest("example@talentera.com").token;
  const req=(cookie,body,headers={})=>new NextRequest("https://example.invalid/api/workspace/team-presence",{
    method:body?"POST":"GET",headers:{cookie,"content-type":"application/json","sec-fetch-site":"same-origin",...headers},
    ...(body?{body:JSON.stringify(body)}:{})
  });
  const pulse={area:"Worklist",elapsedMs:0};
  assert.equal(GET(req("")).status,403);
  assert.equal(GET(req(guest)).status,403);
  assert.equal(GET(req(guest+"; "+manager)).status,403);
  assert.equal(GET(req(manager,null,{"x-workspace-owner":"daniel"})).status,403);
  assert.equal((await POST(req(manager,pulse,{"sec-fetch-site":"cross-site"}))).status,403);
  assert.equal((await POST(req(guest,{...pulse,actor:"manager"}))).status,400);
  assert.equal((await POST(req(guest,{...pulse,elapsedMs:900000}))).status,400);
  assert.equal((await POST(req(guest,pulse))).status,200);
  const result=await GET(req(manager)).json();
  assert.deepEqual(result.visits.map(v=>[v.label,v.area]),[["example@talentera.com","Simulation"]]);
});
test("shared companies or phones never inflate daily coverage or silently move a protected follow-up",async()=>{
  const base={type:"CALL",kind:"new",phone:"+12345678901",id:"12",companyId:"98"};
  const data={daniel:[base,{...base,id:"13",companyId:"35",phone:"+12345678903",trials:{wrong:true}}],
    marita:[{...base,id:"14",kind:"followup",phone:"+12345678902"},{...base,id:"15",companyId:"16"}]};
  const original=JSON.stringify(data);
  const result=await checkTeamQueues(async owner=>({owner,tasks:data[owner].map(t=>({...t,owner})),total:2,after:null}));
  assert.deepEqual(result.cards.map(c=>[c.owner,c.callable,c.counters.conflicts,c.counters.recovery]),[["marita",0,2,0],["daniel",0,1,1]]);
  assert.equal(JSON.stringify(data),original);
  await assert.rejects(checkTeamQueues(async owner=>({owner,tasks:[],total:1,after:null})));
});
test("balance suggests two whole groups of three ahead of a group of four that would leave a gap",()=>{
  const groups=[4,3,3,6].map((n,i)=>({id:String(i),seeds:Array(n).fill("task"),reason:i===3?"Shared":""}));
  assert.deepEqual(balanceSelection(groups,17,5),["1","2"]);
});
