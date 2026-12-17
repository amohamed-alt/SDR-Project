import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {mkdtemp,mkdir,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash,randomBytes} from "node:crypto";
import {NextRequest} from "next/server.js";
import {CONNECTED_CALL_DISPOSITION} from "../src/lib/config.ts";
import {SDR_OWNERS} from "../src/lib/sdr-owners.ts";
import {SESSION,issueVerifiedSession,rotateCode,setPinsPaused} from "../src/lib/workspace-auth.ts";
import {managerBrief,scheduledBrief} from "../src/lib/manager-daily-brief.ts";

const now=Date.parse("2026-12-17T14:00:00Z"),hour=3600000;
const iso=t=>new Date(t).toISOString();
const agent="Marita Chedid",phone="+966500000111";
const m=SDR_OWNERS.marita.ownerId,d=SDR_OWNERS.daniel.ownerId;
const budget={month:"2026-12",usedUsd:2.8,limitUsd:30,heldUsd:.1,availableUsd:27.2,blocked:false,secret:"secret"};
const record={callKey:"1",agentName:agent,direction:"outbound",phone,timestamp:(now-hour)/1000,state:"answered",durationSeconds:40,
  matchStatus:"matched",hubspotContactId:"101",transcription:"Please call me back next week. private-text"};
const meeting={id:"200",properties:{hs_createdate:iso(now-2000),hs_created_by_user_id:"45",hs_meeting_start_time:iso(now+hour),
  hs_internal_meeting_notes:"Booked by Marita"}};
const log={id:"500",properties:{hs_timestamp:iso(now-hour),hubspot_owner_id:m,hs_call_disposition:CONNECTED_CALL_DISPOSITION,
  hs_call_direction:"OUTBOUND",hs_call_to_number:phone}};
const hook={owner:"marita",operator:"rep",label:"secret hook",channel:"email",sent:12,replies:3,positive:2,meetings:1,held:1,noShows:0,
  unverified:0,people:10,fullWindow:12,companies:{single:12}};
const sources=()=>({
  crm:{listOwners:async()=>[{id:m,userId:"44"},{id:d,userId:"45"}],
    searchAll:async kind=>kind==="calls"?[log,log,{id:"501",properties:{...log.properties,hs_call_disposition:"no answer"}},
      {id:"502",properties:{...log.properties,hs_timestamp:iso(now-22*hour)}}]:[meeting,{...meeting,id:"201"}],
    readAssociations:async()=>new Map([["200",["101"]],["201",["101"]]])},
  calls:async()=>[record,record,{...record,callKey:"2",state:"failed",transcription:""},{...record,direction:"inbound",callKey:"3"},
    {...record,callKey:"4",timestamp:(now-22*hour)/1000}],
  status:async()=>({from:"2026-10-01",updatedAt:iso(now),caughtUp:true}),
  phones:()=>[{owner:"marita",started:now-hour-1,phone}],hooks:async()=>[hook,{...hook,operator:"manager"}],
});

test("manager and scheduled summaries separate Maqsam, CRM and matching lookups, with no untrusted text in the scheduled output",async()=>{
  const data=await managerBrief(sources(),budget,now);
  const [rep,other]=data.team;
  assert.equal(data.day,"2026-12-17");
  assert.equal(data.maqsamCurrent,true);
  assert.deepEqual([rep.dials,rep.answered,rep.logged,rep.connected,rep.booked,rep.timing],[2,1,2,1,1,1]);
  assert.equal(other.booked,0);
  assert.deepEqual(rep.lemlist,{found:1,credits:20,dialed:1,answered:1,booked:1});
  assert.equal(data.example.label,hook.label);assert.equal(data.hooks30.sent,12);
  assert.equal(data.monthly.usedUsd,2.8);
  assert.equal(data.detail[0].lemlistConnected,1);
  assert.doesNotMatch(JSON.stringify(data),/private-text|966500000111/);
  const counts=scheduledBrief({...data,extra:"secret",team:[{...rep,other:["secret"]},other]});
  assert.equal("detail" in counts,false);
  assert.doesNotMatch(JSON.stringify(counts),/secret|example|Marita|Daniel|record|phone|label/i);
  assert.throws(()=>scheduledBrief({...data,day:"secret"}));
  assert.throws(()=>scheduledBrief({...data,team:[{...rep,answered:"secret"},other]}));
});

test("an unknown source remains unknown and meetings before the call never count toward lookup yield",async()=>{
  const broken=async()=>{throw Error("private")};
  const fixture=sources();
  const missing=await managerBrief({...fixture,status:broken,calls:broken,crm:{...fixture.crm,searchAll:broken},hooks:broken,
    phones:()=>null},undefined,now);
  assert.equal(missing.maqsamCurrent,false);
  for(const field of ["answered","logged","connected","booked","lemlist","bestHour"])assert.equal(missing.team[0][field],null);
  assert.equal(missing.monthly,null);assert.equal(missing.hooks30,null);
  const early=await managerBrief({...fixture,calls:async()=>[{...record,timestamp:(now-1000)/1000}]},budget,now);
  assert.equal(early.team[0].booked,1);
  assert.equal(early.team[0].lemlist.booked,0);
  const late=await managerBrief({...fixture,phones:()=>[{owner:"marita",started:now-100,phone}]},budget,now);
  assert.equal(late.team[0].lemlist.dialed,0);
});

test("hour recommendations require independent numbers, multiple dates, a current checkpoint and a real comparison",async()=>{
  const fixture=sources();
  const group=(delta,answered)=>Array.from({length:20},(_,i)=>({...record,callKey:delta+"/"+i,
    timestamp:(now-(24*(1+i%4)+delta)*hour)/1000,phone:"+966500000"+String(i).padStart(3,"0"),state:i<answered?"answered":"failed"}));
  const check=async calls=>(await managerBrief({...fixture,calls:async()=>calls},budget,now)).team[0].bestHour;
  assert.equal(await check(group(6,17)),null);
  assert.equal(await check([...group(6,17),...group(5,17)]),null);
  const calls=[...group(6,17),...group(5,6)];
  assert.deepEqual(await check(calls),{hour:11,dials:20,answered:17});
  const brief=await managerBrief({...fixture,calls:async()=>calls},budget,now);
  assert.deepEqual(brief.detail[0].markets,[{market:"Saudi Arabia",hour:11,dials:20,answered:17}]);
  assert.equal((await managerBrief({...fixture,calls:async()=>calls,status:async()=>null},budget,now)).team[0].bestHour,null);
});

test("brief endpoint checks session or aggregate reader on every request including warm cache",async t=>{
  const folder=await mkdtemp(join(tmpdir(),"sdr-brief-"));
  const env={SDR_WORKSPACE_DIR:folder,SDR_ADMIN_PASSWORD:randomBytes(32).toString("hex"),DEMO_MODE:"false",BASSAM_GOOGLE_EMAIL:"viewer@example.invalid"};
  const previous={...process.env};
  Object.assign(process.env,env);
  t.after(async()=>{
    for(const k of Object.keys(env)){if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k]}
    await rm(folder,{recursive:true,force:true});
  });
  const token=randomBytes(32).toString("hex");
  await mkdir(join(folder,"morning"));
  await writeFile(join(folder,"morning","reader.sha256"),createHash("sha256").update(token).digest("hex"));
  rotateCode("daniel");rotateCode("marita");setPinsPaused(true);
  const hooks=registerHooks({resolve(id,context,next){
    const mock={
      "@/lib/hubspot":"export const searchAll=async()=>[]",
      "@/lib/maqsam-calls":"export const listMaqsamCalls=async()=>[],maqsamHistoryStatus=async()=>null",
      "@/lib/workspace-hooks":"export const hookReport=async()=>[]",
      "@/lib/commandcode-outreach":"export const outreachUsage=()=>({monthly:null})",
    };
    if(mock[id])return {url:"data:text/javascript,"+encodeURIComponent(mock[id]),shortCircuit:true};
    if(id.startsWith("@/lib/"))return next("../src/"+id.slice(2)+".ts",{...context,parentURL:import.meta.url});
    return next(id,context);
  }});
  t.after(()=>hooks.deregister());
  const {GET}=await import("../src/app/api/workspace/daily-brief/route.ts");
  const request=(headers={},params="")=>GET(new NextRequest("https://example.invalid/api/workspace/daily-brief"+params,{headers}));
  const cookie=actor=>({cookie:SESSION+"="+issueVerifiedSession(actor)});
  const auth={authorization:"Bearer "+token};
  for(const role of ["marita","daniel","bassam"])assert.equal((await request(cookie(role))).status,403);
  assert.equal((await request()).status,403);
  const signed=await request(cookie("manager"));
  assert.equal(signed.status,200);assert.ok("example" in await signed.json());
  const read=await request(auth);
  assert.equal(read.status,200);assert.match(read.headers.get("Cache-Control"),/no-store/);
  assert.equal("example" in await read.json(),false);
  assert.equal((await request({authorization:"Bearer "+"0".repeat(64)})).status,403);
  assert.equal((await request({...auth,...cookie("manager")})).status,403);
  assert.equal((await request({...auth,"x-workspace-owner":"marita"})).status,403);
  assert.equal((await request(auth,"?detail=1")).status,400);
});
