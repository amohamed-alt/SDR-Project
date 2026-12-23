import {test} from "node:test";
import assert from "node:assert/strict";
import {apolloMatch,signalStart} from "../src/lib/phone-providers.ts";

const profile = "https://www.linkedin.com/in/logan-example";
const alias = "https://eg.linkedin.com/in/Logan-Example/en/?trk=source";
const other = profile+"-other";
const identity = {person:{firstName:"Logan",lastName:"Example",title:"HR Manager"},company:"Northwind",domain:"northwind.test"};
const apollo = {linkedin_url:alias,first_name:"Logan",last_name:"Example",title:"HR Manager",
  email:"redacted@example.org",phone_numbers:[{raw_number:"+12025550188"}],
  organization:{name:"Northwind",primary_domain:"northwind.test",phone:"+12025550189"}};
const candidate = {fullName:"Logan Example",headLine:"Previous title",social:[{type:"li",link:alias}],
  experience:[{current:false,company:"Prior Co"},{current:true,company:"Northwind",position:"HR Manager",website:"https://www.northwind.test/about"}],
  contacts:[{type:"email",value:"redacted@example.org"},{type:"phone",subType:"work_phone",value:"+12025550181",rating:90},
    {type:"phone",subType:"mobile",value:"+1 202 555 0182",rating:98},{type:"phone",subType:"mobile",value:"+12025550183",rating:50}]};
const success = {item:profile,status:"success",candidate};

function fixture(t, response) {
  for(const [key,value] of Object.entries({DEMO_MODE:"false",SIGNALHIRE_API_KEY:"mock-signal",APOLLO_API_KEY:"mock-apollo"})){
    const old = process.env[key];
    process.env[key] = value;
    t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
  }
  const requests=[];
  t.mock.method(globalThis,"fetch",async (url,opts)=>{
    requests.push({url:new URL(url),...opts});
    return response();
  });
  return requests;
}

test("only canonical profiles with enabled provider credentials can start a request",async t=>{
  const requests=fixture(t,()=>Response.json([]));
  async function blocked(input) {
    assert.equal(await apolloMatch(input),null);
    assert.deepEqual(await signalStart(input),{status:"rejected"});
  }
  for(const input of ["",alias,"https://www.linkedin.com/company/other","https://linkedin.com.invalid/in/person"])await blocked(input);
  process.env.DEMO_MODE="true";
  await blocked(profile);
  process.env.DEMO_MODE="false";
  delete process.env.SIGNALHIRE_API_KEY;
  delete process.env.APOLLO_API_KEY;
  await blocked(profile);
  assert.equal(requests.length,0);
});

test("Apollo matches one LinkedIn identity with no phone, personal email, waterfall or raw data exposed",async t=>{
  const requests=fixture(t,()=>Response.json({person:apollo,match_confidence:"high"}));
  assert.deepEqual(await apolloMatch(profile),identity);
  assert.equal(requests.length,1);
  const [{url,headers,method,cache,redirect,signal}]=requests;
  assert.equal(url.origin+url.pathname,"https://api.apollo.io/api/v1/people/match");
  assert.deepEqual(Object.fromEntries(url.searchParams),{linkedin_url:profile,reveal_personal_emails:"false",reveal_phone_number:"false"});
  assert.equal(new Headers(headers).get("x-api-key"),"mock-apollo");
  assert.deepEqual([method,cache,redirect],["POST","no-store","error"]);
  assert.ok(signal instanceof AbortSignal);
});

test("Apollo declines ambiguous, mismatched or missing records and does not retry",async t=>{
  const cases=[{person:null},{person:{...apollo,linkedin_url:other}},{person:{...apollo,linkedin_url:null}},
    {person:apollo,match_confidence:"low"},{person:{...apollo,match_confidence:"none"}}];
  const requests=fixture(t,()=>Response.json(cases[requests.length-1]));
  for(let i=0;i<cases.length;i++)assert.equal(await apolloMatch(profile),null);
  assert.equal(requests.length,cases.length);
});

test("Apollo outages and malformed results retain the reservation without exposing service data",async t=>{
  const replies=[()=>{throw Error("do not leak")},()=>new Response("provider detail",{status:503}),()=>Response.json({})];
  const requests=fixture(t,()=>replies[requests.length-1]());
  for(let i=0;i<replies.length;i++)await assert.rejects(apolloMatch(profile),{message:"Apollo lookup unavailable"});
  assert.equal(requests.length,replies.length);
});

test("SignalHire requests one synchronous profile and prefers a work phone to a higher-rated mobile",async t=>{
  const requests=fixture(t,()=>Response.json([success]));
  assert.deepEqual(await signalStart(profile),{status:"found",phone:"+12025550181",...identity,overPrice:false});
  assert.equal(requests.length,1);
  const [{url,headers,method,cache,redirect,signal,body}]=requests;
  assert.equal(url.href,"https://www.signalhire.com/api/v1/candidate/search");
  assert.deepEqual(JSON.parse(body),{items:[profile],withoutWaterfall:true});
  assert.equal(new Headers(headers).get("apikey"),"mock-signal");
  assert.deepEqual([method,cache,redirect],["POST","no-store","error"]);
  assert.ok(signal instanceof AbortSignal);
});

test("SignalHire uses the highest rated valid mobile if no valid work number exists",async t=>{
  const contacts=[{type:"phone",subType:"work_phone",value:"invalid"},...candidate.contacts.slice(2)];
  fixture(t,()=>Response.json([{...success,candidate:{...candidate,contacts}}]));
  assert.deepEqual(await signalStart(profile),{status:"found",phone:"+12025550182",...identity,overPrice:false});
});

test("SignalHire refuses mismatched or ambiguous results and malformed phones without re-submitting",async t=>{
  const rows=[[success,success],[{...success,item:other}],[],{requestId:"unexpected"},
    ...[{social:[]},{social:[{type:"li",link:other}]},{social:[...candidate.social,{type:"li",link:other}]},
      {contacts:[{type:"phone",value:"+12025550101 ext. 45"}]}].map(fields=>[{...success,candidate:{...candidate,...fields}}])];
  const requests=fixture(t,()=>Response.json(rows[requests.length-1]));
  for(let i=0;i<rows.length;i++)assert.deepEqual(await signalStart(profile),{status:"review"});
  assert.equal(requests.length,rows.length);
});

test("SignalHire keeps uncertain billing separate from explicit rejections and missing numbers",async t=>{
  const cases=[
    [()=>Response.json([{...success,candidate:{...candidate,contacts:[candidate.contacts[0]]}}]),"empty"],
    [()=>Response.json([{item:profile,status:"failed"}]),"empty"],
    [()=>Response.json([{item:profile,status:"credits_are_over"}]),"rejected"],
    [()=>Response.json([{item:profile,status:"duplicate_query"}]),"review"],
    [()=>new Response("provider detail",{status:429}),"rejected"],
    [()=>new Response("provider detail",{status:503}),"review"],
    [()=>new Response("malformed JSON"),"review"],
    [()=>{throw Error("provider timeout") },"review"],
  ];
  const requests=fixture(t,()=>cases[requests.length-1][0]());
  for(const [,status] of cases)assert.deepEqual(await signalStart(profile),{status});
  assert.equal(requests.length,cases.length);
});

test("discard embedded contact details, invalid domains and previous employers",async t=>{
  const bodies=[...["linkedin.com","gmail.com","https://user:pwd@northwind.test","127.0.0.1"].map(primary_domain=>({
    person:{...apollo,title:"Contact me at redacted@example.org",organization:{name:"Northwind",primary_domain}}})),
    [{...success,candidate:{...candidate,experience:[candidate.experience[0]],headLine:"Call +1 202 555 0188"}}]];
  fixture(t,()=>Response.json(bodies.shift()));
  for(let i=0;i<4;i++){
    const result=await apolloMatch(profile);
    assert.equal(result.domain,"");
    assert.equal(result.person.title,"");
  }
  const result=await signalStart(profile);
  assert.equal(result.company,"");
  assert.equal(result.person.title,"");
});
