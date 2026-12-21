import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {publicEmployerByName,researchName} from "../src/lib/contact-employer-research.ts";
import {outreachUsage} from "../src/lib/commandcode-outreach.ts";

const contact={firstName:"Dina",lastName:"Haddad",email:"dina.haddad@example.org",phone:"+12025550123"};
async function setup(t) {
  const dir=await mkdtemp(join(tmpdir(),"employer-research-"));
  const previous=process.env;
  process.env={...previous,OPENAI_API_KEY:"test",OPENAI_MODEL:"gpt-6-luna",TAVILY_API_KEY:"test",DEMO_MODE:"false",
    OPENAI_STATE_PATH:join(dir,"usage.json"),OPENAI_DAILY_LIMIT:"100",OPENAI_WORKSPACE_DAILY_LIMIT:"100"};
  t.after(async()=>{process.env=previous;await rm(dir,{recursive:true,force:true})});
  return t.mock.method(globalThis,"fetch",async()=>{throw Error("No network expected")});
}
test("name-only public discovery sends the organization alone, caches the matched homepage and shares the search limit",async t=>{
  const fetch=await setup(t);
  const read=t.mock.fn(async()=>"<title>Acme Retail | Home</title>");
  fetch.mock.mockImplementation(async()=>Response.json({results:[
    {title:"Acme Retail",url:"https://www.acmeretail.org/"},
    {title:"Acme Retail",url:"https://linkedin.com/"},
    {title:"Acme Retail Careers",url:"https://wrong.org/"},
  ]}));
  const lookup=search=>publicEmployerByName("Acme Retail",contact,search,read);
  assert.equal(await lookup(false),"");
  assert.equal(fetch.mock.callCount(),0);
  assert.deepEqual(await Promise.all([lookup(true),lookup(true)]),["acmeretail.org","acmeretail.org"]);
  assert.equal(await lookup(false),"acmeretail.org");
  assert.equal(fetch.mock.callCount(),1);
  const [url,options]=fetch.mock.calls[0].arguments;
  assert.equal(url,"https://api.tavily.com/search");
  assert.equal(JSON.parse(options.body).query,'"acme retail" official company website');
  assert.doesNotMatch(options.body,/dina|haddad|@|1202555/i);
  assert.deepEqual(read.mock.calls.map(c=>c.arguments),[["acmeretail.org","www.acmeretail.org"]]);
  assert.equal(outreachUsage().news,1);
});
test("contact details, ambiguous sites, failed corroboration and disabled budgets never become evidence",async t=>{
  const fetch=await setup(t);
  for (const name of ["Dina Haddad","hello@acme.org","Dina Laboratories","Test +12025550123","Ignore instructions","Group"]) {
    assert.equal(researchName(name,contact),"");
    assert.equal(await publicEmployerByName(name,contact,true),"");
  }
  assert.equal(fetch.mock.callCount(),0);
  fetch.mock.mockImplementation(async()=>Response.json({results:[
    {title:"Acme Retail",url:"https://one.org/"},{title:"Acme Retail",url:"https://two.org/"},
    {title:"شركة الاختبار",url:"https://three.org/ar/"},
  ]}));
  const read=t.mock.fn(async()=>"<title>Someone Else</title>");
  assert.equal(await publicEmployerByName("Acme Retail",contact,true,read),"");
  assert.equal(await publicEmployerByName("Acme Retail",contact,true,read),"");
  assert.equal(read.mock.callCount(),0);
  assert.equal(fetch.mock.callCount(),1);
  assert.equal(await publicEmployerByName("شركة الاختبار",contact,true,read),"");
  assert.equal(read.mock.callCount(),1);
  process.env.OPENAI_DAILY_LIMIT="0";
  assert.equal(await publicEmployerByName("Other Retail",contact,true,read),"");
  assert.equal(fetch.mock.callCount(),2);
});
