import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomBytes} from "node:crypto";
import {createPhoneLedger} from "../src/lib/phone-ledger.ts";
import {lemlistPhone} from "../src/lib/lemlist-phone.ts";
import {personProfile} from "../src/lib/phone-lookup.ts";
const key="mock-phone-service-credential";
const profile=personProfile("https://uk.linkedin.com/in/Some-Profile/en/?trk=123");
const config={action:"connect",key,price:20,limits:{marita:100,daniel:100}};
const subject=(i,owner="daniel")=>({owner,profile:profile+"-"+i,companyId:"45"});
async function linked(t){
  const {dir,mock,state}=await fixture(t);
  for(const k of ["APOLLO_API_KEY","SIGNALHIRE_API_KEY"]){
    const prior=process.env[k];process.env[k]="test-only";
    t.after(()=>{if(prior===undefined)delete process.env[k];else process.env[k]=prior;});
  }
  const identity={person:result.person,company:"Demo",domain:"example.org"};
  const calls=[];
  const providers={
    apolloMatch:async()=>{calls.push("Apollo");return identity;},
    signalStart:async()=>{calls.push("SignalHire");return {...identity,...result};},
  };
  const open=()=>createPhoneLedger(dir,mock,()=>state.time,providers);
  return {calls,ledger:open(),open,providers,state,mock};
}
test("Apollo and SignalHire are explicit, encrypted, scoped and once-only across tabs and providers",async t=>{
  const {calls,ledger,open,state}=await linked(t),s=subject(65);
  assert.equal(ledger.options(s).apollo.remaining,5);
  assert.deepEqual(calls,[]);
  await Promise.all([ledger.enrich(s,"Apollo"),open().enrich(s,"Apollo")]);
  assert.equal(open().options(s).apollo.match.person.firstName,"Sam");
  assert.equal(ledger.cached(s),undefined);
  await Promise.all([ledger.enrich(s,"SignalHire"),open().enrich(s,"SignalHire")]);
  assert.equal((await ledger.start(s)).phone,result.phone);
  assert.equal(state.starts,0);
  assert.deepEqual(calls,["Apollo","SignalHire"]);
  assert.throws(()=>open().options({...s,owner:"marita"}));
  assert.throws(()=>ledger.cached({...s,companyId:"100"}));
  assert.equal(open().options(s).signalHire.remaining,4);
  assert.equal(ledger.budget(s.owner).used,0);
  assert.deepEqual(ledger.briefMatches(),[]);
});
test("SignalHire shares the phone cap with lemlist and keeps no-phone results without automatic fallback",async t=>{
  const {ledger,calls,providers,state}=await linked(t);
  providers.signalStart=async()=>{calls.push("empty");return {status:"empty"};};
  const s=subject(0);
  await ledger.enrich(s,"SignalHire");await ledger.enrich(s,"SignalHire");
  assert.equal(ledger.cached(s).status,"empty");
  assert.deepEqual(calls,["empty"]);assert.equal(state.starts,0);
  await ledger.start(s);await ledger.poll(s);
  assert.equal(ledger.cached(s).phone,result.phone);
  assert.equal(ledger.options(s).signalHire.remaining,3);
  for(let i=1;i<=3;i++)await ledger.enrich(subject(i),"SignalHire");
  await assert.rejects(ledger.start(subject(9)),/Daily/);
  await assert.rejects(ledger.enrich(subject(9),"SignalHire"),/Daily/);
  assert.equal(ledger.options(subject(9,"marita")).signalHire.remaining,5);
});
test("ambiguous charges stay reserved, without fallback even on a new worker",async t=>{
  const {ledger,calls,open,providers,state}=await linked(t),s=subject(82);
  providers.signalStart=async()=>{calls.push("signal");throw Error("lost");};
  await ledger.enrich(s,"SignalHire");
  assert.equal((await open().start(s)).status,"review");
  await ledger.enrich(s,"SignalHire");
  assert.deepEqual(calls,["signal"]);assert.equal(state.starts,0);
});
const result={status:"found",phone:"+966500000000",person:{firstName:"Sam",lastName:"Tester",title:"HR"},overPrice:false};
const env=(t)=>{
  for(const [k,v] of Object.entries({DEMO_MODE:"false",GOOGLE_TOKEN_ENCRYPTION_KEY:randomBytes(32).toString("hex")})){
    const old=process.env[k];process.env[k]=v;
    t.after(()=>{if(old===undefined)delete process.env[k];else process.env[k]=old;});
  }
};
async function fixture(t){
  env(t);
  const dir=await mkdtemp(join(tmpdir(),"sdr-phone-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const state={time:Date.parse("2026-12-15T17:00:00Z"),starts:0,result,credits:500};
  const mock={balance:async()=>state.credits,start:async()=>({status:"pending",job:"enr_"+(++state.starts)}),result:async()=>state.result};
  const open=()=>createPhoneLedger(dir,mock,()=>state.time);
  const ledger=open();await ledger.configure(config);
  return {state,mock,ledger,open,dir};
}
test("only normalized public person URLs can reach the vendor",()=>{
  assert.equal(profile,"https://www.linkedin.com/in/some-profile");
  for(const s of ["https://www.linkedin.com/company/example","linkedin.com/in/bob/../../in/other","linkedin.com/in/bob%2Fname",
    "linkedin.com/sales/lead/123","https://linkedin.com@bad.example/in/person","https://www.linkedin.com:8888/in/sample",
    "https://linkedin.com/in/person%252fredirect","https://linkedin.com.evil.example/in/name","not a link"]){
    assert.equal(personProfile(s),"");
  }
});
test("the only billable call asks solely for phone by LinkedIn, then polls the same ID",async t=>{
  env(t);let requests=0;
  const job="enr_mocktest";
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    const address=new URL(url);
    assert.equal(address.origin,"https://api.lemlist.com");
    assert.equal(options.redirect,"error");
    assert.equal(options.headers.Authorization,"Basic "+Buffer.from(":"+key).toString("base64"));
    assert.ok(!url.includes(key));
    if(requests++===0){
      assert.equal(address.pathname,"/api/enrich");assert.equal(options.method,"POST");
      assert.deepEqual(Object.fromEntries(address.searchParams),{linkedinUrl:profile,findPhone:"true"});
      return Response.json({id:job});
    }
    assert.equal(address.pathname,"/api/enrich/"+job);
    const row={enrichmentId:job,enrichmentStatus:"done",input:{linkedinUrl:profile}};
    if(requests===2)return Response.json({...row,enrichmentStatus:"in-progress"},{status:202});
    if(requests===3)return Response.json({...row,data:{phone:{phone:result.phone,notFound:false}}});
    if(requests===4)return Response.json({...row,data:{phone:{notFound:true}}});
    return Response.json({...row,enrichmentId:"enr_else",data:{phone:{phone:result.phone,notFound:false}}});
  });
  assert.deepEqual(await lemlistPhone.start(key,profile),{status:"pending",job});
  for(const expected of ["pending","found","empty","review"])assert.equal((await lemlistPhone.result(key,job,profile)).status,expected);
  assert.equal(requests,5);
});
test("concurrent tabs and restarts share a 100 credit, five number cap per rep",async t=>{
  const {state,ledger,open,dir}=await fixture(t);
  await Promise.allSettled(Array.from({length:10},(_,i)=>open().start(subject(i))));
  assert.equal(state.starts,5);
  assert.deepEqual(ledger.budget("daniel"),{enabled:true,limit:100,used:0,reserved:100,remaining:0});
  await assert.rejects(ledger.start(subject(19)),{status:429});
  for(let i=0;i<5;i++)await open().poll(subject(i));
  assert.equal(open().budget("daniel").used,100);
  assert.equal((await open().start(subject(0))).phone,result.phone);
  await assert.rejects(ledger.start(subject(0,"marita")));
  await assert.rejects(ledger.start({...subject(0),companyId:"77"}));
  await open().start(subject(20,"marita"));assert.equal(state.starts,6);
  state.time=Date.parse("2026-12-15T21:00:00Z");
  assert.equal(ledger.budget("daniel").remaining,100);
  await ledger.start(subject(0));assert.equal(state.starts,6);
  const path=join(dir,"state.enc"),raw=await readFile(path,"utf8");
  for(const value of [key,profile,result.phone,result.person.lastName])assert.ok(!raw.includes(value));
  await writeFile(path,"invalid");
  await assert.rejects(ledger.start(subject(99)),{status:503});
  assert.equal(state.starts,6);
});
test("parallel repeated requests, an empty result and an ambiguous send cannot burn another lookup",async t=>{
  const {state,ledger,mock,open}=await fixture(t);
  await Promise.allSettled(Array.from({length:6},()=>open().start(subject(1))));
  assert.equal(state.starts,1);
  state.result={status:"empty"};
  assert.equal((await ledger.poll(subject(1))).status,"empty");
  assert.equal(ledger.budget("daniel").remaining,100);
  await ledger.start(subject(1));assert.equal(state.starts,1);
  mock.start=async()=>{state.starts++;throw Error("timeout")};
  await ledger.start(subject(2));assert.equal(ledger.budget("daniel").reserved,20);
  assert.equal((await open().start(subject(2))).status,"review");assert.equal(state.starts,2);
  mock.start=async()=>({status:"rejected"});
  await assert.rejects(ledger.start(subject(3)));
  assert.equal(ledger.budget("daniel").reserved,20);
});
test("credentials stay encrypted, configuration is bounded and a higher cost stops future paid searches",async t=>{
  const {ledger,state}=await fixture(t);
  for(const input of [{...config,price:25},{...config,limits:{daniel:120,marita:100}},
      {...config,limits:{daniel:30,marita:20}},{...config,passthroughUrl:"https://example.invalid"}])await assert.rejects(ledger.configure(input));
  assert.equal(JSON.stringify(await ledger.settings(true)).includes(key),false);
  state.credits=10;await assert.rejects(ledger.start(subject(0)));assert.equal(state.starts,0);
  state.credits=100;await ledger.start(subject(1));state.credits=75;
  await ledger.poll(subject(1));assert.equal((await ledger.settings()).paused,true);
  await assert.rejects(ledger.start(subject(2)),{status:403});
  await ledger.configure({action:"disconnect",confirm:true});
  assert.equal((await ledger.settings()).connected,false);
  assert.equal(ledger.cached(subject(1)).phone,result.phone);
  assert.equal(state.starts,1);
});
