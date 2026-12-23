import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {phoneInput,phoneRequest} from "../src/lib/phone-records.ts";
import {SDR_OWNERS} from "../src/lib/sdr-owners.ts";

const profile="https://www.linkedin.com/in/test-sam";
const owner=SDR_OWNERS.daniel.ownerId;
const base={profile,taskId:"11",contactId:"21",companyId:"31"};
const phone="+966500000000";
const sdr={firstName:"Sam",lastName:"Tester",title:"People manager"};
test("profile matching and phone enrichment require distinct confirmations, CRM wins over either provider",async t=>{
  assert.equal(phoneInput.safeParse({...base,action:"apollo"}).success,false);
  assert.equal(phoneInput.safeParse({...base,action:"signal",confirmCost:20}).success,false);
  const x=await fixture(t);
  Object.assign(x.person.properties,{gtm_linkedin_url:profile,phone});
  assert.equal((await x.do("signal",{confirmCost:1})).status,"existing");
  assert.equal((await x.do("apollo",{confirmProfileCredit:true})).status,"existing");
  assert.equal(x.starts,0);
});
async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),"sdr-company-contacts-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const x={
    task:{owner:"daniel",id:"11",company:"North Demo",companyId:"31",contactId:"21",status:"NOT_STARTED",doNotContact:false,ats:{linked:true}},
    starts:0,creates:0,patches:0,person:{id:"21",properties:{firstname:"Lou",lastname:"Demo",sdr_owner:owner}},
    others:[],refs:["21"],global:[],fail:false,
  };
  const service={
    cached:()=>x.cache,budget:()=>({enabled:true,limit:100,remaining:100,used:0,reserved:0}),
    start:()=>{x.starts++;x.cache={status:"pending",id:randomUUID()};return x.cache;},
    poll:()=>{x.cache={...x.cache,phone,status:"found",person:sdr};return x.cache;},
  };
  const crm={
    async availablePropertyNames(){return new Set(["gtm_linkedin_url","firstname","lastname","sdr_owner","phone","mobilephone","do_not_call","country","jobtitle","hs_lead_status","phone_number_status"]);},
    async activityIds(kind,id,to){assert.equal(kind,"contacts");assert.equal(to,"companies");return x.links??["31"];},
    async readAssociations(a,b,ids){
      assert.equal(a,"companies");assert.equal(b,"contacts");assert.deepEqual(ids,["31"]);
      return new Map([["31",x.refs]]);
    },
    async batchRead(kind,ids){
      if(kind==="companies")return [{id:"31",properties:{name:x.task.company,sdr_owner:owner}}];
      assert.equal(kind,"contacts");
      return [x.person,...x.others].filter(r=>ids.includes(r.id));
    },
    async searchPhoneContacts(filters){
      return filters[0].propertyName==="phone"?x.global:x.profiles??[];
    },
    async primaryContactCompanyType(){return 1;},
    async getPropertyDefinitions(kind,names){
      return names.map(name=>({name,type:name==="sdr_owner"?"enumeration":"string",
        options:[{value:owner},{value:SDR_OWNERS.marita.ownerId}]}));
    },
    async createPhoneContactOnce(values,companyId,typeId){
      assert.equal(companyId,"31");assert.equal(typeId,1);
      x.creates++;x.values=values;
      if(x.fail)throw Error("Lost write response");
      x.others.push({id:"77",properties:{...values}});x.refs.push("77");
      return {id:"77"};
    },
    async fillPhoneOnce(id,value){assert.equal(id,"21");x.patches++;x.person.properties.phone=value;},
  };
  const ctx={ledger:service,crm,lookup:async()=>x.task,directory:dir};
  x.crm=crm;
  x.do=(action,extra={},rep="daniel")=>phoneRequest(rep,phoneInput.parse({...base,action,...extra}),ctx);
  x.find=()=>x.do("find",{confirmCost:20});
  x.create=()=>x.do("create",{lookupId:x.cache.id,confirm:true,...sdr});
  return x;
}
test("check is free, poll is idempotent, only the final explicit create associates the contact and the SDR",async t=>{
  const x=await fixture(t);
  assert.equal((await x.do("check")).status,"ready");
  assert.equal(x.starts,0);
  await x.find();await x.find();
  assert.equal(x.starts,1);
  const res=await x.do("poll");
  assert.equal(res.status,"found");assert.equal(res.phone,phone);assert.equal(x.creates,0);
  await assert.rejects(x.do("create",{lookupId:randomUUID(),confirm:true,...sdr}));
  assert.equal((await x.create()).status,"created");
  assert.deepEqual(x.values,{firstname:sdr.firstName,lastname:sdr.lastName,jobtitle:sdr.title,company:x.task.company,
    gtm_linkedin_url:profile,sdr_owner:owner,phone});
  assert.equal((await x.create()).status,"existing");
  assert.equal((await x.do("check")).contactId,"77");
  assert.equal(x.creates,1);assert.equal(x.patches,0);
});
test("a HubSpot external OWNER field uses the active directory before billing and again before writing",async t=>{
  const x=await fixture(t);
  const definitions=x.crm.getPropertyDefinitions;
  let override={externalOptions:true,referencedObjectType:"OWNER",options:[]};
  x.crm.getPropertyDefinitions=async(...args)=>(await definitions(...args)).map(d=>d.name==="sdr_owner"?{...d,...override}:d);
  let active=[{id:owner}];
  x.crm.listOwners=async()=>active;
  await assert.rejects(x.find(),{status:503});
  active.push({id:SDR_OWNERS.marita.ownerId});
  for(const invalid of [
    {referencedObjectType:"TEAM"},{referencedObjectType:undefined},{type:"string"},
    {archived:true},{calculated:true},{modificationMetadata:{readOnlyValue:true}},
    {externalOptions:false,options:[{value:owner},{value:SDR_OWNERS.marita.ownerId,hidden:true}]},
  ]){
    const original=override;override={...original,...invalid};
    await assert.rejects(x.find(),{status:503});override=original;
  }
  assert.equal(x.starts,0);
  assert.equal((await x.find()).status,"pending");
  await x.do("poll");assert.equal(x.starts,1);
  active=active.slice(1);
  await assert.rejects(x.create(),{status:503});assert.equal(x.creates,0);
  active.push({id:owner});
  assert.equal((await x.create()).status,"created");assert.equal(x.creates,1);
});
test("an existing profile in another LinkedIn field is read back when adding the missing phone",async t=>{
  const x=await fixture(t);
  x.person.properties.hs_linkedin_url=profile;
  const names=x.crm.availablePropertyNames;
  x.crm.availablePropertyNames=async()=>(await names()).add("hs_linkedin_url");
  const read=x.crm.batchRead;
  x.crm.batchRead=async(kind,ids,fields)=>(await read(kind,ids)).map(row=>({...row,
    properties:Object.fromEntries(Object.entries(row.properties).filter(([k])=>fields.includes(k)))}));
  await x.find();
  assert.equal((await x.do("poll")).canFill,true);
  const answer=await x.do("fill",{lookupId:x.cache.id,confirm:true,existingId:"21"});
  assert.equal(answer.status,"updated");assert.equal(x.patches,1);assert.equal(x.creates,0);
});
test("an exact existing number bypasses paid enrichment, a missing number requires explicit fill",async t=>{
  const x=await fixture(t);
  Object.assign(x.person.properties,{gtm_linkedin_url:profile+"/?tracking=1",phone});
  assert.equal((await x.find()).status,"existing");assert.equal(x.starts,0);
  x.person.properties.phone="";
  await x.find();
  assert.equal((await x.do("poll")).canFill,true);
  await assert.rejects(x.create());
  assert.equal(x.creates,0);
  const confirm={lookupId:x.cache.id,confirm:true};
  await assert.rejects(x.do("fill",{...confirm,existingId:"88"}));
  assert.equal(x.patches,0);
  assert.equal((await x.do("fill",{...confirm,existingId:"21"})).status,"updated");assert.equal(x.patches,1);
});
test("a wrong number is never overwritten, and a duplicate phone or conflicting portfolio cannot be saved",async t=>{
  const x=await fixture(t);
  x.person.properties={...x.person.properties,phone:"+966500000001",gtm_linkedin_url:profile,phone_number_status:"Wrong Number"};
  await x.find();
  assert.equal((await x.do("poll")).canFill,false);
  await assert.rejects(x.do("fill",{lookupId:x.cache.id,confirm:true,existingId:"21"}));
  assert.equal(x.patches,0);
  delete x.person.properties.gtm_linkedin_url;
  x.others.push({id:"22",properties:{phone}});x.global.push("22");
  await assert.rejects(x.create());x.global=[];
  x.person.properties.sdr_owner=SDR_OWNERS.marita.ownerId;
  await assert.rejects(x.create());assert.equal(x.creates,0);
});
test("a timed out contact create is never submitted twice, even before indexing",async t=>{
  const x=await fixture(t);x.fail=true;
  await x.find();await x.do("poll");
  await assert.rejects(x.create());await assert.rejects(x.create());assert.equal(x.creates,1);
});
test("new lookup is blocked when ownership, consent, scope or profile verification is weak",async t=>{
  const x=await fixture(t);
  assert.throws(()=>x.do("find",{confirmCost:25}));
  assert.throws(()=>x.do("find",{confirmCost:20,phone}));
  assert.throws(()=>x.do("check",{profile:"linkedin.com/company/example"}));
  for(const rep of ["zein","ursula","manager","marita"])await assert.rejects(x.do("check",{},rep),{status:403});
  const original=x.task;
  for(const patch of [{ats:{linked:false}},{id:"5"},{status:"COMPLETED"},{ownershipConflict:true},{doNotContact:true},{trials:{replied:true}}]){
    x.task={...original,...patch};await assert.rejects(x.find(),{status:403});
  }
  x.task=original;
  x.person.properties={...x.person.properties,gtm_linkedin_url:profile,do_not_call:"true"};
  await assert.rejects(x.find(),{status:403});
  x.person.properties.do_not_call="false";
  x.links=["31","99"];
  await assert.rejects(x.find());
  x.links=["31"];x.refs.push("800");
  await assert.rejects(x.find());
  assert.equal(x.starts,0);assert.equal(x.patches+x.creates,0);
});
