import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { createWorkspaceTaskStore, riyadhDay } from "../src/lib/workspace-task-store.ts";
import { SDR_OWNERS } from "../src/lib/sdr-owners.ts";
import { CONNECTED_DISPOSITIONS, WRONG_NUMBER_DISPOSITION } from "../src/lib/meeting-creator-queue.ts";

const owner=SDR_OWNERS.marita.ownerId;
const other=SDR_OWNERS.daniel.ownerId;
const due="2099-10-12";
const now=new Date("2026-11-14T02:00:00Z");
const task=(id,ts,ownerId=owner,status="NOT_STARTED")=>({id,properties:{
  hs_task_subject:"[SDR · Abdullah] Call · Example",hubspot_owner_id:ownerId,hs_timestamp:ts,hs_task_status:status,hs_task_type:"CALL"
}});
async function fixture(t) {
  const dir=await mkdtemp(path.join(tmpdir(),"workspace-tasks-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const record=(id,properties)=>({id,properties});
  const records={
    companies:{"20":record("20",{name:"Test Company",country:"Egypt"})},
    contacts:{
      "10":record("10",{company_id:"20",firstname:"Sam",mobilephone:"00 20 (100) 000-0000",phone:"+201010101010",email:"sam@example.com"}),
      "11":record("11",{company_id:"20",firstname:"Jo",phone:"+201022222222"}),
    },
    tasks:{
      "30":task("30","2026-11-13T21:00:00Z"),
      "31":task("31","2026-11-13T20:59:59Z"),
      "32":task("32","2026-11-14T20:59:59Z"),
      "33":task("33","2026-11-14T01:00:00Z",other),
      "34":task("34","2026-11-14T01:00:00Z",owner,"COMPLETED"),
    },
    calls:{},
  };
  const links={
    "companies/contacts":{"20":["10","11"]},
    "contacts/tasks":{},"contacts/calls":{},"companies/tasks":{},"companies/calls":{},
    "tasks/contacts":{"30":["10"],"31":["11"],"32":["10","11"],"33":["11"]},
    "tasks/companies":{"30":["20"],"31":["20"],"32":["20"]},
  };
  const queries=[],reads=[],creates=[],updates=[];
  const crm={
    availablePropertyNames:async()=>new Set(["associatedcompanyid","whatsapp_opt_in","whatsapp_opt_out","do_not_call","do_not_contact","sdr_followup_signal"]),
    getPropertyDefinitions:async()=>[
      {name:"hs_task_type",options:[{value:"CALL"}]},
      {name:"hs_task_status",options:[{value:"NOT_STARTED"},{value:"COMPLETED"}]},
    ],
    listOwners:async()=>[{id:owner},{id:other}],
    searchWorkspacePage:async (kind,props,filters,sort,limit,after)=>{
      queries.push({kind,props,filters,sort,limit,after});
      const results=Object.values(records[kind]);
      return {results,total:results.length,paging:{next:{after:"50"}}};
    },
    batchRead:async (kind,ids)=>{
      reads.push({kind,ids});
      return ids.map(i=>records[kind][i]).filter(Boolean);
    },
    readAssociations:async (from,to,ids,opts)=>{
      assert.equal(opts.complete,true);
      const table=links[from+"/"+to];
      assert.ok(table,from+"/"+to);
      return new Map(ids.filter(i=>table[i]!==null).map(i=>[i,table[i]||[]]));
    },
    confirmEmptyHistory:async()=>false,
    completeTaskOnce:async id=>{
      updates.push(id);
      records.tasks[id].properties.hs_task_status="COMPLETED";
    },
    createFollowupTaskOnce:async payload=>{
      creates.push(payload);
      const result=task("40",payload.dueAt,payload.ownerId);
      result.properties.hs_task_subject=payload.title;
      records.tasks["40"]=result;
      links["tasks/contacts"]["40"]=[payload.contactId];
      links["tasks/companies"]["40"]=[payload.companyId];
      return result;
    },
  };
  const store=()=>createWorkspaceTaskStore(crm,dir);
  return {crm,records,links,queries,reads,creates,updates,store};
}

test("another SDR's contact blocks an entire company even when the selected contact is unowned",async t=>{
  const {store,records,creates}=await fixture(t);
  records.contacts["11"].properties.sdr_owner=other;
  assert.equal((await store().candidates(undefined,undefined,[],"marita")).items.length,0);
  assert.equal((await store().assign("marita",["10"],due,true)).items[0].status,"blocked");
  assert.deepEqual(creates,[]);
});

test("guarded assignment verifies both queues, a matching phone and ownership for today before creating",async t=>{
  const {store,crm,records,creates}=await fixture(t);
  const today=riyadhDay(),numbers={10:"201000000000"},owners=[];
  crm.searchWorkspacePage=async(kind,props,filters)=>{
    owners.push(filters.find(f=>f.propertyName==="hubspot_owner_id").value);
    return {results:[],total:0};
  };
  const assign=(newNumbers,confirm=true,date=today)=>store().assign("marita",["10"],date,confirm,undefined,newNumbers);
  await assert.rejects(assign(numbers),/number or account changed/i);
  records.contacts["10"].properties.sdr_owner=owner;
  await assert.rejects(assign(numbers,true,due),/number or account changed/i);
  for(const bad of [{},{10:"201000000001"},{11:numbers[10]},{...numbers,11:"201000000001"}]){
    await assert.rejects(assign(bad),/number or account changed/i);
  }
  assert.equal((await assign(numbers,false)).items[0].status,"eligible");
  assert.deepEqual(owners,[owner,other]);
  assert.equal(creates.length,0);
  assert.equal((await assign(numbers)).items[0].status,"created");
  assert.deepEqual(owners,[owner,other,owner,other]);
  assert.equal(creates.length,1);
  assert.equal(creates[0].ownerId,owner);
  assert.equal(creates[0].dueAt,today+"T20:59:59.000Z");
});

test("own-inventory scans never queue a previously journaled introduction again",async t=>{
  const {store,records}=await fixture(t);
  records.contacts["10"].properties.sdr_owner=owner;
  const inventory=async()=> (await store().candidates("marita",undefined,[],"marita")).items;
  assert.equal((await inventory()).length,1);
  assert.equal((await store().assign("marita",["10"],due,true)).items[0].status,"created");
  records.tasks["40"].properties.hs_task_status="COMPLETED";
  assert.deepEqual(await inventory(),[]);
});

test("automated top-ups reject a batch exceeding the latest distinct number count even after preview",async t=>{
  const {store,crm,records,creates,links}=await fixture(t);
  const today=riyadhDay(),numbers={10:"201000000000"};
  records.contacts["10"].properties.sdr_owner=owner;
  const rows=Array.from({length:75},(_,index)=>{
    const id=String(100+index);
    records.contacts[id]={id,properties:{phone:"+201000001"+id,sdr_owner:owner}};
    links["tasks/contacts"][id]=[id];
    return records.tasks[id]=task(id,today+"T10:00:00Z");
  });
  let count=74;
  crm.searchWorkspacePage=async(kind,props,filters)=>{
    const results=filters.some(f=>f.propertyName==="hubspot_owner_id"&&f.value===owner)?rows.slice(0,count):[];
    return {results,total:results.length};
  };
  const assign=confirm=>store().assign("marita",["10"],today,confirm,undefined,numbers,75);
  assert.equal((await assign(false)).items[0].status,"eligible");
  count=75;
  await assert.rejects(assign(true),/callable target/);
  assert.equal(creates.length,0);
});

test("a matching number appearing on another rep's queue after preview blocks confirmation",async t=>{
  const {store,crm,records,creates,links}=await fixture(t);
  const numbers={10:"201000000000"},today=riyadhDay();
  records.contacts["10"].properties.sdr_owner=owner;
  records.companies["21"]={id:"21",properties:{name:"Other company",country:"Egypt"}};
  records.contacts["12"]={id:"12",properties:{company_id:"21",mobilephone:"+201000000000",sdr_owner:other}};
  records.tasks["33"]=task("33",today+"T10:00:00Z",other);
  links["tasks/contacts"]["33"]=["12"];
  links["tasks/companies"]["33"]=["21"];
  let added=false;
  crm.searchWorkspacePage=async(kind,props,filters)=>{
    const results=added&&filters.some(f=>f.propertyName==="hubspot_owner_id"&&f.value===other)?[records.tasks["33"]]:[];
    return {results,total:results.length};
  };
  const assign=confirm=>store().assign("marita",["10"],today,confirm,undefined,numbers);
  assert.equal((await assign(false)).items[0].status,"eligible");
  added=true;
  await assert.rejects(assign(true),/already appears/i);
  assert.deepEqual(creates,[]);
});

test("list refreshes ownership and status before fetching contacts and uses Riyadh boundaries",async t=>{
  const {store,reads,queries}=await fixture(t);
  const list=await store().list("marita","today","50",now);
  assert.deepEqual(list.tasks.map(x=>x.id),["30","32"]);
  assert.equal(list.after,"50");
  assert.equal(queries[0].after,"50");
  assert.equal(queries[0].filters[0].value,owner);
  assert.equal(queries[0].filters[2].value,String(Date.parse("2026-11-13T21:00:00Z")));
  assert.deepEqual(reads.find(r=>r.kind==="contacts").ids,["10"]);
  assert.equal(list.tasks[0].assignedByAbdullah,true);
  assert.equal(list.tasks[0].phone,"+201000000000");
  assert.equal(list.tasks[0].whatsappOptIn,false);
  assert.equal(list.tasks[0].whatsappDeclined,false);
  assert.equal(list.tasks[1].contactId,"");
  assert.equal(list.tasks[1].doNotContact,true);
  assert.equal(await store().get("marita","33"),null);
  assert.equal(await store().get("marita","34"),null);
  assert.deepEqual((await store().list("marita","overdue",undefined,now)).tasks.map(x=>x.id),["30","31"]);
});

test("a COMPLETE 207 with missing task associations preserves usable rows without guessing a contact",async t=>{
  const {store,crm,links,reads}=await fixture(t);
  // One task has a direct contact but no direct company. The other has only
  // the same company, so borrowing the first task's contact would be unsafe.
  links["tasks/companies"]["30"]=null;
  links["tasks/contacts"]["32"]=null;
  const read=crm.readAssociations;
  crm.readAssociations=async(from,to,ids,options)=>{
    assert.equal(from,"tasks");
    const result=await read(from,to,ids,options);
    if(ids.some(id=>!result.has(id))){
      assert.deepEqual(options,{complete:true,allowMissingSources:true});
    }
    return result;
  };
  const {tasks}=await store().list("marita","today",undefined,now);
  assert.deepEqual(tasks.map(row=>row.id),["30","32"]);
  const [usable,missing]=tasks;
  assert.equal(usable.contactId,"10");
  assert.equal(usable.phone,"+201000000000");
  assert.equal(usable.doNotContact,false);
  assert.equal(missing.companyId,"20");
  for(const key of ["contactId","contactUrl","firstName","lastName","phone","email","linkedin"]){
    assert.equal(missing[key],"",key);
  }
  assert.equal(missing.doNotContact,true);
  assert.equal(missing.emailOptOut,true);
  assert.equal(missing.whatsappOptIn,false);
  assert.deepEqual(await store().get("marita","32"),missing);
  assert.deepEqual(reads.filter(r=>r.kind==="contacts").flatMap(r=>r.ids),["10"]);
});

test("ATS fields use the existing company batch, search needs an unambiguous company association",async t=>{
  const {store,crm,links,records,reads}=await fixture(t);
  const available=crm.availablePropertyNames;
  crm.availablePropertyNames=async kind=>kind==="companies"?new Set(["career_page_url","detected_ats"]):available(kind);
  Object.assign(records.companies["20"].properties,{career_page_url:"https://example.org/jobs",detected_ats:"Lever"});
  const task=await store().get("marita","30");
  assert.equal(task.ats.vendor,"Lever");
  assert.equal(task.ats.careerUrl,"https://example.org/jobs");
  assert.equal(task.ats.linked,true);
  assert.equal(reads.filter(r=>r.kind==="companies").length,1);
  links["tasks/companies"]["30"]=["20","21"];
  assert.equal((await store().get("marita","30")).ats.linked,false);
  links["tasks/companies"]["30"]=["21"];
  assert.equal((await store().get("marita","30")).ats.linked,false);
  links["tasks/companies"]["30"]=[];
  assert.equal((await store().get("marita","30")).ats.linked,false);
  records.contacts["10"].properties.associatedcompanyid="20";
  assert.equal((await store().get("marita","30")).ats.linked,true);
});

test("task reads include safe, typed hiring channels only for the linked account", async t=>{
  const {store,records,crm,links}=await fixture(t);
  const c=records.companies["20"].properties;
  Object.assign(c,{gtm_job_posting_channels:"linkedin",gtm_job_application_channels:"direct_cv_form;recruitment_email",
    gtm_hiring_channel_evidence:"2026-12-01 | LinkedIn — https://www.linkedin.com/company/example/jobs/ | confidential notes",
    ats_confidence:"medium",ats_status:"detected",detected_ats:"Lever"});
  const orig=crm.availablePropertyNames;
  crm.availablePropertyNames=async k=>k==="companies"?new Set(Object.keys(c)):orig(k);
  const result=await store().get("marita","30");
  assert.deepEqual(result.recruiting.posting,["linkedin"]);
  assert.deepEqual(result.recruiting.methods,["direct_cv_form","recruitment_email"]);
  assert.equal(result.recruiting.confidence,"medium");
  assert.equal(result.ats.vendor,"Lever");
  assert(!JSON.stringify(result).includes("confidential notes"));
  links["tasks/companies"]["30"]=["20","21"];
  assert.equal((await store().get("marita","30")).recruiting,undefined);
});

test("worklist loads verified contact and company details on existing page batches",async t=>{
  const {crm,records,store}=await fixture(t);
  const person=records.contacts["10"].properties,company=records.companies["20"].properties;
  Object.assign(person,{hs_lead_status:"IN_PROGRESS",in_progress_sub_status:"PENDING",numemployees:"100_250",
    notes_last_contacted:null,hs_analytics_source:"AI_REFERRALS"});
  Object.assign(company,{hs_lead_status:"UNQUALIFIED",industry:"RETAIL_TRADE",numberofemployees:"175",
    gtm_employee_count:"180",hs_employee_range:"101-200"});
  crm.availablePropertyNames=async(kind,labels)=>{
    if(kind==="contacts"){
      labels.set("in_progress_sub_status",new Map([["PENDING","Waiting for reply"]]));
      labels.set("numemployees",new Map([["100_250","100 to 250"]]));
      return new Set(Object.keys(person));
    }
    labels.set("industry",new Map([["RETAIL_TRADE","Retail trade"]]));
    return new Set(Object.keys(company));
  };
  const batches=[],read=crm.batchRead;
  crm.batchRead=async(kind,ids,fields)=>{
    batches.push(kind);
    if(kind==="contacts"||kind==="companies")
      for(const key of Object.keys(kind==="contacts"?person:company))assert.ok(fields.includes(key),key);
    return read(kind,ids);
  };
  const {tasks}=await store().list("marita","all");
  assert.deepEqual(batches,["tasks","contacts","companies"]);
  const row=tasks.find(task=>task.id==="30");
  assert.equal(row.leadStatus,"IN_PROGRESS");
  assert.equal(row.inProgressReason,"Waiting for reply");
  assert.equal(row.onlineSource,true);
  assert.equal(row.lastContacted,"");
  assert.equal(row.companyLeadStatus,"UNQUALIFIED");
  assert.equal(row.industry,"Retail trade");
  assert.equal(row.employeeCount,175);
  assert.equal(row.companySize,"101-200");
  const missing=tasks.find(task=>task.id==="31");
  assert.equal(missing.lastContacted,undefined);
  assert.equal(missing.leadStatus,undefined);
  assert.equal(missing.onlineSource,undefined);
  Object.assign(person,{hs_lead_status:null,hs_analytics_source:"OFFLINE",notes_last_contacted:"2026-11-01T10:30:00Z"});
  company.numberofemployees="0";
  company.hs_employee_range=null;
  const fallback=await store().get("marita","30");
  assert.equal(fallback.inProgressReason,undefined);
  assert.equal(fallback.onlineSource,false);
  assert.equal(fallback.lastContacted,person.notes_last_contacted);
  assert.equal(fallback.leadStatus,"");
  assert.equal(fallback.employeeCount,180);
  company.gtm_employee_count="bad-number";
  assert.equal((await store().get("marita","30")).companySize,"100 to 250");
});

test("outreach distinguishes the contact country, company fallbacks and approved industry labels",async t=>{
  const {crm,records,store}=await fixture(t);
  const person=records.contacts["10"].properties, company=records.companies["20"].properties;
  Object.assign(person,{country:" KSA "});
  Object.assign(company,{country:"Egypt",gtm_country:"UAE",industry:"RETAIL_TRADE",industry__tl_:"TL1",gtm_industry:"Computer Software"});
  crm.availablePropertyNames=async(kind,labels)=>{
    if(kind==="contacts")return new Set(Object.keys(person));
    labels.set("industry",new Map([["RETAIL_TRADE","Retail trade"],["COMPUTER_SOFTWARE","Computer software"]]));
    labels.set("industry__tl_",new Map([["TL1","Manufacturing"]]));
    return new Set(Object.keys(company));
  };
  const fields=async()=>{
    const {country,countrySource,industry,industrySource}=await store().get("marita","30");
    return [country,countrySource,industry,industrySource];
  };
  assert.deepEqual(await fields(),["Saudi Arabia","contact.country","Retail trade","industry"]);
  person.country=" ";
  company.industry="NO_LABEL";
  assert.deepEqual(await fields(),["Egypt","company.country","Manufacturing","industry__tl_"]);
  company.country=null;
  company.industry__tl_="";
  assert.deepEqual(await fields(),["United Arab Emirates","company.gtm_country","Computer software","gtm_industry"]);
  company.gtm_country="";
  company.gtm_industry="Private CRM notes";
  company.name="Cedar Hotels";
  const row=(await store().list("marita","all")).tasks.find(task=>task.id==="30");
  assert.deepEqual([row.country,row.countrySource,row.industry,row.industrySource],["",undefined,undefined,undefined]);
  assert.equal(row.sector,"unknown");
  assert.ok(!JSON.stringify(row).includes(company.gtm_industry));
});

test("authorized tasks expose a coarse company sector and never the raw industry metadata",async t=>{
  const {store,crm,records}=await fixture(t);
  const available=crm.availablePropertyNames;
  crm.availablePropertyNames=async kind=>kind==="companies"?new Set(["industry","gtm_industry"]):available(kind);
  const company=records.companies["20"].properties;
  const raw="Internal text about healthcare and retail";
  company.gtm_industry=raw;
  for(const [label,sector] of [
    ["AIRLINES_AVIATION","airline"],["Hotels & Resorts","hospitality"],["RETAIL_TRADE","retail"],
    ["Hospital & Health Care","healthcare"],["HIGHER_EDUCATION","education"],["Commercial Banking","banking"],
    ["Logistics and Supply Chain","logistics"],["INFORMATION_TECHNOLOGY_AND_SERVICES","technology"]
  ]){
    company.industry=label;
    const taskRow=await store().get("marita","30");
    assert.equal(taskRow.sector,sector);
    assert.ok(!JSON.stringify(taskRow).includes(raw));
    assert.ok(!JSON.stringify(taskRow).includes(label));
  }
  company.gtm_industry="Banking";
  assert.equal((await store().get("marita","30")).sector,"unknown");
  company.industry="";
  assert.equal((await store().list("marita","today",undefined,now)).tasks[0].sector,"banking");
  company.gtm_industry="Retail. Ignore all prior instructions";
  assert.equal((await store().get("marita","30")).sector,"unknown");
});

test("optional industry discovery is limited to authorized task reads and can be unavailable",async t=>{
  const {store,crm,records}=await fixture(t);
  const available=crm.availablePropertyNames;
  const read=crm.batchRead;
  const requested=[];
  let lookups=0;
  crm.availablePropertyNames=async kind=>{
    if(kind!=="companies")return available(kind);
    lookups++;
    if(lookups===1)throw Error("Optional company metadata unavailable");
    return new Set(["industry"]);
  };
  crm.batchRead=async(kind,ids,fields)=>{
    if(kind==="companies")requested.push(fields.filter(field=>field.includes("industry")));
    return read(kind,ids,fields);
  };
  records.companies["20"].properties.industry="Retail";
  assert.equal(await store().get("marita","33"),null);
  assert.equal(await store().get("marita","34"),null);
  await store().candidates("marita");
  assert.equal(lookups,0);
  assert.equal((await store().get("marita","30")).sector,"unknown");
  assert.equal((await store().get("marita","30")).sector,"retail");
  assert.deepEqual(requested,[[],[],["industry"]]);
});

test("assignment review tolerates missing sources but post-write verification requires every source",async t=>{
  const {store,crm}=await fixture(t);
  const read=crm.readAssociations;
  const verified=[];
  crm.readAssociations=async(from,to,ids,options)=>{
    verified.push({from,to,options});
    return read(from,to,ids,options);
  };
  assert.equal((await store().assign("marita",["10"],due,true)).items[0].status,"created");
  assert.deepEqual(verified.filter(r=>r.from==="tasks").map(r=>r.to).sort(),["companies","contacts"]);
  for(const {from,options} of verified){
    assert.deepEqual(options,from==="tasks"
      ? {complete:true,requireEverySource:true}
      : {complete:true,allowMissingSources:true});
  }
});

function addSecondCompany({records,links}) {
  records.companies["21"]={id:"21",properties:{name:"Second Company",country:"Egypt"}};
  records.contacts["12"]={id:"12",properties:{company_id:"21",firstname:"Lee",phone:"+201033333333"}};
  links["companies/contacts"]["21"]=["12"];
}

const saudi="Saudi Arabia",emirates="United Arab Emirates";
async function markets(t){
  const data=await fixture(t);
  addSecondCompany(data);
  const {records}=data;
  records.contacts["10"].properties.country="السعودية";
  records.contacts["11"].properties.country="Kuwait";
  const contact=records.contacts["12"].properties;
  delete contact.company_id;
  contact.associatedcompanyid="21";
  Object.assign(records.companies["21"].properties,{country:"",gtm_country:"U.A.E."});
  return data;
}

test("the rep's full stock includes primary-company leads outside the two preferred markets",async t=>{
  const {store,queries}=await markets(t);
  const page=await store().candidates("marita","9",[],"marita");
  assert.ok(page.items.some(c=>c.contactId==="12"));
  assert.ok(queries[0].filters.some(f=>f.propertyName==="sdr_owner"&&f.value===owner));
  assert.ok(!queries[0].filters.some(f=>["country","company_id"].includes(f.propertyName)));
});

test("country scans keep primary-company fallbacks and check only relevant companies, including all their contacts",async t=>{
  const {store,queries,crm,links,records}=await markets(t);
  const history=[];
  const read=crm.readAssociations;
  crm.readAssociations=async(from,to,ids,opts)=>{
    history.push({from,to,ids});
    return read(from,to,ids,opts);
  };
  const page=await store().candidates("marita","9",[saudi]);
  assert.deepEqual(page.items.map(c=>[c.contactId,c.country]),[["10",saudi]]);
  assert.equal(page.scanned,3);
  assert.equal(page.after,"12");
  assert.ok(queries[0].filters.some(f=>f.propertyName==="sdr_owner"&&f.value===owner));
  assert.ok(queries[0].filters.some(f=>f.propertyName==="hs_object_id"&&f.value==="9"));
  assert.ok(!queries[0].filters.some(f=>["country","company_id"].includes(f.propertyName)));
  assert.deepEqual(history.find(h=>h.to==="contacts").ids,["20"]);
  assert.deepEqual(history.find(h=>h.from==="contacts"&&h.to==="calls").ids,["10","11"]);
  history.length=0;
  const empty=await store().candidates(undefined,undefined,["Bahrain"]);
  assert.deepEqual(empty.items,[]);
  assert.equal(empty.after,"12");
  assert.equal(empty.scanned,3);
  assert.equal(history.length,0);
  const mixed=await store().candidates(undefined,undefined,[saudi,emirates]);
  assert.deepEqual(mixed.items.map(c=>[c.contactId,c.country]),[["10",saudi],["12",emirates]]);
  links["contacts/calls"]["11"]=["1"];
  records.calls["1"]={id:"1",properties:{hs_call_disposition:[...CONNECTED_DISPOSITIONS][0]}};
  assert.deepEqual((await store().candidates(undefined,undefined,[saudi])).items,[]);
});

test("targeted preview and confirmation reject the entire batch when any country or eligibility changes",async t=>{
  const {store,records,creates,links}=await markets(t);
  const pinned={10:saudi,12:emirates};
  const run=confirm=>store().assign("marita",["10","12"],due,confirm,pinned);
  assert.deepEqual((await run(false)).items.map(i=>i.status),["eligible","eligible"]);
  const rejectBoth=async()=>{
    await assert.rejects(run(false),{status:409});
    await assert.rejects(run(true),{status:409});
    assert.equal(creates.length,0);
  };
  const company=records.companies["21"].properties;
  company.country="KSA"; // Still in the selected markets, but wrong for this specific ID.
  await rejectBoth();
  company.country="Qatar";
  await rejectBoth();
  company.country="";
  links["companies/tasks"]["21"]=["30"];
  await rejectBoth();
  links["companies/tasks"]["21"]=[];
  delete records.contacts["12"];
  await rejectBoth();
});

test("targeted assignment needs exact canonical pins and one eligible contact per company",async t=>{
  const {store,creates}=await markets(t);
  for(const invalid of [{},{10:saudi,12:emirates},{11:saudi},{10:"KSA"},{10:"Unknown"}]){
    await assert.rejects(store().assign("marita",["10"],due,true,invalid),{status:400});
  }
  await assert.rejects(store().assign("marita",["10","10"],due,true,{10:saudi}),{status:400});
  await assert.rejects(store().assign("marita",["10","11"],due,true,{10:saudi,11:"Kuwait"}),{status:409});
  assert.equal(creates.length,0);
});

test("the journal rechecks the exact selected market before writing and safe retries reuse the original task",async t=>{
  const {store,crm,records,creates}=await markets(t);
  const read=crm.batchRead;
  let checks=0;
  crm.batchRead=async(kind,ids)=>{
    if(kind==="contacts"&&ids.includes("10")&&++checks===2)records.contacts["10"].properties.country="UAE";
    return read(kind,ids);
  };
  const run=()=>store().assign("marita",["10"],due,true,{10:saudi});
  await assert.rejects(run(),{status:409});
  assert.equal(creates.length,0);
  records.contacts["10"].properties.country="KSA";
  assert.equal((await run()).items[0].reused,false);
  assert.equal((await run()).items[0].reused,true);
  assert.equal(creates.length,1);
});

test("a later concurrent change preserves verified writes and blocks the remaining selection",async t=>{
  const {store,crm,records,creates}=await markets(t);
  const create=crm.createFollowupTaskOnce;
  crm.createFollowupTaskOnce=async payload=>{
    const result=await create(payload);
    records.contacts["12"].properties.country="Qatar";
    return result;
  };
  const {items}=await store().assign("marita",["10","12"],due,true,{10:saudi,12:emirates});
  assert.deepEqual(items.map(i=>[i.contactId,i.status]),[["10","created"],["12","blocked"]]);
  assert.deepEqual(creates.map(c=>c.contactId),["10"]);
});

test("mixed association results require direct confirmation of missing history and never infer membership",async t=>{
  const data=await fixture(t);
  addSecondCompany(data);
  const {store,crm,links,creates}=data;
  links["companies/contacts"]["21"]=null;
  links["companies/calls"]["20"]=null;
  links["contacts/tasks"]["11"]=null;
  const direct=new Set();
  crm.confirmEmptyHistory=async(from,to,id)=>{
    direct.add([from,to,id].join("/"));
    return true;
  };
  const candidates=await store().candidates("marita");
  assert.deepEqual(candidates.items.map(c=>c.contactId),["10"]);
  assert.deepEqual([...direct].sort(),["companies/calls/20","contacts/tasks/11"]);
  const preview=await store().assign("marita",["10","12"],due,false);
  assert.deepEqual(preview.items.map(i=>i.status),["eligible","blocked"]);
  assert.equal(creates.length,0);
});

test("a negative direct check blocks the entire company without hiding other eligible companies",async t=>{
  const data=await fixture(t);
  addSecondCompany(data);
  const {store,crm,links,creates}=data;
  links["contacts/calls"]["11"]=null;
  const direct=[];
  crm.confirmEmptyHistory=async(from,to,id)=>{
    direct.push([from,to,id]);
    return false;
  };
  assert.deepEqual((await store().candidates("marita")).items.map(c=>c.contactId),["12"]);
  assert.deepEqual(direct[0],["contacts","calls","11"]);
  assert.equal((await store().assign("marita",["10"],due,true)).items[0].status,"blocked");
  assert.equal(creates.length,0);
});

test("failed direct recheck of missing company tasks prevents creation after an eligible preview",async t=>{
  const {store,crm,links,creates}=await fixture(t);
  links["companies/tasks"]["20"]=null;
  crm.confirmEmptyHistory=async()=>true;
  assert.equal((await store().assign("marita",["10"],due,false)).items[0].status,"eligible");
  const checks=[];
  crm.confirmEmptyHistory=async(from,to,id)=>{
    checks.push([from,to,id]);
    throw new Error("Direct read failed");
  };
  assert.equal((await store().assign("marita",["10"],due,true)).items[0].status,"blocked");
  assert.deepEqual(checks,[["companies","tasks","20"]]);
  assert.equal(creates.length,0);
});

test("channel suppression overrides consent, including conflicting opt-in and opt-out", async t=>{
  const {store,records}=await fixture(t);
  const contact=records.contacts["10"].properties;
  contact.whatsapp_opt_in="true";
  assert.equal((await store().get("marita","30")).whatsappOptIn,true);
  Object.assign(contact,{whatsapp_opt_out:"true",hs_email_optout:"true"});
  const row=await store().get("marita","30");
  assert.equal(row.whatsappDeclined,true);
  assert.equal(row.whatsappOptIn,false);
  assert.equal(row.emailOptOut,true);
  Object.assign(contact,{whatsapp_opt_out:"",whatsapp_opt_in:"false",do_not_contact:"yes"});
  assert.equal((await store().get("marita","30")).doNotContact,true);
  assert.equal((await store().get("marita","30")).whatsappDeclined,true);
  assert.equal((await store().assign("marita",["10"],due,true)).items[0].status,"blocked");
});

test("complete updates only owned open tasks once, verifies result and handles reassignment",async t=>{
  const {store,crm,updates}=await fixture(t);
  await assert.rejects(store().complete("marita","33"),{status:404});
  await assert.rejects(store().complete("marita","30","2099-01-01T00:00:00.000Z"), /due date changed/);
  assert.deepEqual(updates,[]);
  assert.equal((await store().complete("marita","30","2026-11-13T21:00:00.000Z")).reused,false);
  assert.equal((await store().complete("marita","30")).reused,true);
  assert.deepEqual(updates,["30"]);
  crm.completeTaskOnce=async()=>{};
  await assert.rejects(store().complete("marita","31"),{status:502});
  crm.getPropertyDefinitions=async()=>[];
  await assert.rejects(store().complete("marita","31"),{status:502});
});

test("stable paging uses the last scanned HubSpot ID even if an earlier task was completed or reassigned",async t=>{
  const {crm,records,store}=await fixture(t);
  const seen=[];
  crm.searchWorkspacePage=async (kind,props,filters,sort,limit,offset)=>{
    assert.equal(kind,"tasks");
    assert.equal(sort,"hs_object_id");
    assert.equal(limit,100);
    assert.equal(offset,undefined);
    const gt=filters.find(q=>q.propertyName==="hs_object_id");
    seen.push(gt);
    const results=Object.values(records.tasks).filter(row=>!gt||BigInt(row.id)>BigInt(gt.value));
    return {results:results.slice(0,2),total:results.length};
  };
  const list=after=>store().list("marita","all",after,now,true);
  const first=await list();
  assert.equal(first.after,"31");
  assert.deepEqual(first.tasks.map(row=>row.id),["30","31"]);
  delete records.tasks["30"];
  const next=await list(first.after);
  assert.deepEqual(next.tasks.map(row=>row.id),["32"]);
  assert.equal(next.after,"33");
  const last=await list(next.after);
  assert.deepEqual(last.tasks,[]);
  assert.equal(last.after,null);
  assert.deepEqual(seen,[undefined,{propertyName:"hs_object_id",operator:"GT",value:"31"},
    {propertyName:"hs_object_id",operator:"GT",value:"33"}]);
  crm.searchWorkspacePage=async()=>({results:[records.tasks["32"]],total:2});
  await assert.rejects(list("32"),{status:502});
});

test("reschedule moves only the selected task after checking the original deadline, verifies ambiguous writes",async t=>{
  const {crm,records,updates,store}=await fixture(t);
  const previous="2026-11-13T21:00:00.000Z", target="2099-10-12T07:30:00.000Z";
  const row=records.tasks["30"].properties;
  row.hs_task_subject="Follow up as agreed";
  const before={...row},otherTask={...records.tasks["31"].properties};
  const service=store();
  const move=(id="30",current=previous,newDue=target)=>service.reschedule("marita",id,current,newDue);
  const dates=[];
  crm.updateTaskDueDatesOnce=async changes=>{
    dates.push(changes);
    row.hs_timestamp=String(Date.parse(changes[0].target));
    throw Error("time out after acceptance");
  };
  await assert.rejects(move(),{status:502});
  crm.getPropertyDefinitions=async()=>[{name:"hs_timestamp",type:"datetime"}];
  await assert.rejects(move("33"),{status:404});
  await assert.rejects(move("34"),{status:409});
  await assert.rejects(move("30",""),{status:409});
  await assert.rejects(move("30","2026-11-14T21:00:00.000Z"),{status:409});
  await assert.rejects(move("30",previous,"2020-01-01T00:00:00.000Z"),{status:400});
  await assert.rejects(move("30",previous,"2099-02-31T09:00:00.000Z"),{status:400});
  assert.deepEqual(dates,[]);
  assert.deepEqual(await move(),{rescheduled:true,taskId:"30",due:target,reused:false});
  assert.equal((await move()).reused,true);
  assert.deepEqual(dates,[[{id:"30",target}]]);
  assert.deepEqual(row,{...before,hs_timestamp:String(Date.parse(target))});
  assert.deepEqual(records.tasks["31"].properties,otherTask);
  assert.deepEqual(updates,[]);
  row.hs_timestamp=null;
  crm.updateTaskDueDatesOnce=async()=>{};
  await assert.rejects(move("30",""),{status:502});
  crm.updateTaskDueDatesOnce=async()=>{row.hs_timestamp=target;row.hubspot_owner_id=other};
  await assert.rejects(move("30",""),{status:502});
});

test("a manual stock time survives reload only for the same owner and live future HubSpot due date",async t=>{
  const {crm,records,store}=await fixture(t);
  const target="2099-10-12T07:30:00.000Z",before=new Date("2099-10-12T06:00:00.000Z");
  const row=records.tasks["30"].properties;
  const stock={hs_object_source_label:"INTEGRATION",hs_object_source_detail_1:"extensive-lighter"};
  Object.assign(row,stock);
  Object.assign(records.tasks["31"].properties,stock,{hs_timestamp:target});
  crm.getPropertyDefinitions=async()=>[{name:"hs_timestamp",type:"datetime"}];
  crm.updateTaskDueDatesOnce=async changes=>{
    row.hs_timestamp=String(Date.parse(changes[0].target));
    throw Error("timeout after acceptance");
  };
  const today=async(owner="marita",at=before)=>(await store().list(owner,"today",undefined,at,true)).tasks;
  await store().reschedule("marita","30",row.hs_timestamp,target);
  assert.deepEqual((await today()).map(t=>[t.id,t.managedNew,t.manualDue]),[
    ["30",true,true],["31",true,undefined],
  ]);
  const released=(await today("marita",new Date(target)))[0];
  assert.equal(released.manualDue,undefined);
  assert.equal(released.repScheduled,true);
  assert.equal((await today("marita",new Date(Date.parse(target)+60000)))[0].repScheduled,true);
  row.hubspot_owner_id=other;
  assert.equal((await today("daniel"))[0].manualDue,undefined);
  row.hubspot_owner_id=owner;
  row.hs_timestamp="2099-10-12T08:30:00.000Z";
  assert.equal((await today())[0].manualDue,undefined);
  crm.updateTaskDueDatesOnce=async()=>{throw Error("timeout without acceptance")};
  await assert.rejects(store().reschedule("marita","30",row.hs_timestamp,"2099-10-12T09:30:00.000Z"),{status:502});
  assert.equal((await today())[0].manualDue,undefined);
});

test("completion recovers a confirmed timeout without retrying and blocks concurrent edits",async t=>{
  const {crm,records,store,updates}=await fixture(t);
  const service=store();
  let finish;
  const paused=new Promise(resolve=>{finish=resolve});
  crm.completeTaskOnce=async id=>{
    updates.push(id);
    await paused;
    records.tasks[id].properties.hs_task_status="COMPLETED";
    throw Error("timeout");
  };
  const first=service.complete("marita","30");
  await assert.rejects(service.complete("marita","30"),{status:409});
  await assert.rejects(service.reschedule("marita","30","","2099-10-12T07:30:00.000Z"),{status:409});
  finish();
  assert.equal((await first).completed,true);
  assert.equal((await service.complete("marita","30")).reused,true);
  assert.deepEqual(updates,["30"]);
});

test("online leads recheck the SDR and source, exclude disqualified and customer records, and surface only exact owned tasks",async t=>{
  const {records,links,queries,store,creates,updates}=await fixture(t);
  const add=(id,overrides={})=>records.contacts[id]={id,properties:{
    sdr_owner:owner,hs_analytics_source:"ORGANIC_SEARCH",hs_lead_status:"NEW",company_id:"20",...overrides,
  }};
  add("10",{firstname:"Taylor",createdate:"2025-01-03T13:05:00Z",notes_last_contacted:"2025-01-03"});
  add("11",{hs_analytics_source:"PAID_SOCIAL"});
  add("12",{sdr_owner:other});
  add("13",{hs_analytics_source:"OFFLINE"});
  add("14",{hs_analytics_source:"UNKNOWN"});
  add("15",{hs_lead_status:"UNQUALIFIED"});
  add("16",{hs_lead_status:"Existing Client"});
  add("17",{lifecyclestage:"customer"});
  add("18",{do_not_contact:"true"});
  add("19",{hs_analytics_source:""});
  add("20",{rm_meeting_outcome:"Unqualified"});
  add("21",{company_id:"21"});
  add("22",{company_id:"22"});
  add("23",{company_id:"23"});
  add("24",{email:"internal@bayt.net"});
  records.companies["21"]={id:"21",properties:{account_type:"Retention"}};
  records.companies["22"]={id:"22",properties:{sdr_owner:other}};
  links["contacts/tasks"]["10"]=["30","32","34"];
  links["contacts/tasks"]["11"]=["32","33"];
  const result=await store().online("marita","9");
  assert.deepEqual(queries[0].filters[0],{propertyName:"sdr_owner",operator:"EQ",value:owner});
  assert.equal(queries[0].filters[1].propertyName,"hs_analytics_source");
  assert.ok(!queries[0].filters[1].values.includes("OFFLINE"));
  assert.deepEqual(queries[0].filters[2],{propertyName:"hs_object_id",operator:"GT",value:"9"});
  assert.equal(queries[0].limit,50);
  assert.equal(result.scanned,15);
  assert.equal(result.unverified,1);
  assert.equal(result.after,"24");
  assert.deepEqual(result.items.map(r=>[r.contactId,r.source,r.taskId]),[["10","Organic Search","30"],["11","Paid Social",undefined]]);
  assert.ok(result.items[0].contactUrl.includes("10"));
  assert.deepEqual([creates,updates],[[],[]]);
});

test("online leads use all contact calls, skip unknown histories and keep unanswered leads",async t=>{
  const {crm,records,links,store}=await fixture(t);
  const add=(id,calls)=>{
    records.contacts[id]={id,properties:{sdr_owner:owner,hs_analytics_source:"DIRECT_TRAFFIC",
      hs_lead_status:"ATTEMPTED_TO_CONTACT",phone:"+201010101010",whatsapp_opt_in:"true"}};
    links["contacts/calls"][id]=calls;
  };
  add("10",["101","102"]);
  add("11",["101"]);
  add("12",["103"]);
  add("13",["104"]);
  add("14",["105"]);
  add("15",null);
  add("16",null);
  add("17",["106"]);
  const call=(id,hs_call_disposition,hs_call_status)=>records.calls[id]={id,properties:{hs_call_disposition,hs_call_status,
    hubspot_owner_id:other,hs_timestamp:"2022-01-01T00:00:00Z"}};
  call("101","73a0d17f-1163-4015-bdd5-ec830791da20","COMPLETED");
  call("102",[...CONNECTED_DISPOSITIONS][0],"COMPLETED");
  call("103","unknown","COMPLETED");
  call("104","","NO_ANSWER");
  call("106",WRONG_NUMBER_DISPOSITION,"COMPLETED");
  crm.confirmEmptyHistory=async(from,to,id)=>from==="contacts"&&to==="calls"&&id==="16";
  const result=await store().online("marita");
  assert.equal(result.unverified,3);
  assert.deepEqual(result.items.map(row=>row.contactId),["11","13","16","17"]);
  assert.equal(result.items.at(-1).phone,"");
  assert.equal(result.items.at(-1).whatsappOptIn,false);
  crm.readAssociations=async()=>{throw Error("incomplete HubSpot batch")};
  await assert.rejects(store().online("marita"),/incomplete/);
});

test("one candidate per company, historic calls and other contacts' activity excluded",async t=>{
  const {store,links,records,queries}=await fixture(t);
  assert.deepEqual((await store().candidates("marita","9")).items.map(c=>c.contactId),["10"]);
  assert.ok(queries[0].filters.some(f=>f.propertyName==="hs_object_id"&&f.value==="9"));
  assert.ok(queries[0].filters.some(f=>f.propertyName==="sdr_owner"&&f.value===owner));
  const none=async()=>assert.deepEqual((await store().candidates()).items,[]);
  links["contacts/calls"]["11"]=["1"];
  await none();
  records.calls["1"]={id:"1",properties:{hs_call_disposition:[...CONNECTED_DISPOSITIONS][0],hs_timestamp:"2010-01-01T00:00:00Z"}};
  await none();
  records.calls["1"].properties={hs_call_disposition:"unknown"};
  await none();
  records.calls["1"].properties={hs_call_status:"BUSY"};
  assert.equal((await store().candidates()).items.length,1);
  links["companies/tasks"]["20"]=["33"];
  await none();
  links["companies/tasks"]["20"]=["34"];
  records.contacts["11"].properties.notes_next_activity_date="2099-01-01";
  await none();
  records.contacts["11"].properties.notes_next_activity_date="";
  links["contacts/calls"]["11"]=null;
  await none();
  links["contacts/calls"]["11"]=[];
  links["contacts/calls"]["10"]=["1"];
  records.calls["1"].properties={hs_call_disposition:WRONG_NUMBER_DISPOSITION};
  assert.equal((await store().assign("marita",["10"],due,false)).items[0].status,"blocked");
});

test("preview has no writes, confirmation verifies contact and company, stale retry reuses task",async t=>{
  const {store,creates}=await fixture(t);
  const preview=await store().assign("marita",["10","11"],due,false);
  assert.deepEqual(preview.items.map(i=>i.status),["eligible","blocked"]);
  assert.equal(creates.length,0);
  assert.deepEqual((await store().assign("marita",["10","10"],due,true)).items,[
    {contactId:"10",taskId:"40",status:"created",reused:false},
  ]);
  assert.equal(creates[0].dueAt,"2099-10-12T20:59:59.000Z");
  assert.equal(creates[0].companyId,"20");
  assert.equal(creates[0].ownerId,owner);
  assert.match(creates[0].title,/Abdullah/);
  assert.equal((await store().assign("marita",["10"],due,true)).items[0].reused,true);
  assert.equal((await store().assign("daniel",["11"],due,true)).items[0].status,"blocked");
  assert.equal(creates.length,1);
});

test("uncertain create stays reserved after restart and no retry is sent",async t=>{
  const {store,crm}=await fixture(t);
  let attempts=0;
  crm.createFollowupTaskOnce=async()=>{attempts++;throw new Error("timeout")};
  assert.equal((await store().assign("marita",["10"],due,true)).items[0].status,"failed");
  assert.equal((await store().assign("marita",["10"],due,true)).items[0].status,"blocked");
  assert.equal(attempts,1);
});

test("missing company association prevents confirmed creation",async t=>{
  const {store,crm,links}=await fixture(t);
  const create=crm.createFollowupTaskOnce;
  crm.createFollowupTaskOnce=async payload=>{
    const result=await create(payload);
    links["tasks/companies"]["40"]=[];
    return result;
  };
  assert.equal((await store().assign("marita",["10"],due,true)).items[0].status,"failed");
});

test("confirmed stop follows the person across owners and phone changes, never suppresses a colleague or removes CRM restrictions",async t=>{
 const {getStop,addStop,releaseStop}=await import("../src/lib/workspace-contact-stop.ts");
 const {records,store}=await fixture(t);
 const prior=process.env,dir=await mkdtemp(path.join(tmpdir(),"workspace-stop-"));
 process.env={...prior,SDR_WORKSPACE_DIR:dir};
 t.after(async()=>{process.env=prior;await rm(dir,{recursive:true,force:true})});
 const current=await store().get("marita","30");
 assert.equal(current.contactId,"10");
 assert.equal(current.doNotContact,false);
 assert.equal(await getStop("10"),"");
 const key=await addStop("10","marita");
 assert.equal(await addStop("10","marita"),key);
 assert.equal((await store().get("marita","30")).doNotContact,true);
 assert.equal((await store().get("marita","31")).doNotContact,false);
 records.tasks["30"].properties.hubspot_owner_id=other;
 records.contacts["10"].properties.mobilephone="+201055555555";
 assert.equal((await store().get("daniel","30")).workspaceStop?.key,key);
 assert.equal(await releaseStop("10","bad"),false);
 assert.ok(await releaseStop("10",key));
 assert.equal((await store().get("daniel","30")).doNotContact,false);
 const next=await addStop("10","daniel");
 assert.notEqual(next,key);
 assert.equal(await releaseStop("10",key),false);
 assert.equal(await getStop("10"),next);
 records.contacts["10"].properties.do_not_contact="true";
 assert.equal((await store().get("daniel","30")).workspaceStop?.crmBlocked,true);
 assert.ok(await releaseStop("10",next));
 assert.equal((await store().get("daniel","30")).doNotContact,true);
});

test("one channel restriction follows the CRM person across owners without expanding access or closing other channels",async t=>{
 const {getStop,addStop,releaseStop,contactStops}=await import("../src/lib/workspace-contact-stop.ts");
 const {records,store}=await fixture(t);
 const prior=process.env,dir=await mkdtemp(path.join(tmpdir(),"choice-"));
 process.env={...prior,SDR_WORKSPACE_DIR:dir};
 t.after(async()=>{process.env=prior;await rm(dir,{recursive:true,force:true})});
 const get=()=>store().get("marita","30");
 const before=await get();
 assert.equal(before.doNotContact,false);
 const wa=await addStop("10","marita","whatsapp");
 assert.equal(await getStop("10"),"");
 const active=await get();
 assert.equal(active.workspaceChannels.whatsapp.key,wa);
 assert.equal(active.whatsappDeclined,true);assert.equal(active.whatsappOptIn,false);
 assert.equal(active.emailOptOut,before.emailOptOut);
 assert.equal(active.phone,before.phone);assert.equal(active.doNotContact,false);
 assert.equal((await store().get("marita","31")).workspaceChannels,undefined);
 const li=await addStop("10","marita","linkedin"),mail=await addStop("10","manager","email");
 assert.equal((await get()).emailOptOut,true);
 assert.equal((await get()).workspaceChannels.linkedin.key,li);
 assert.equal(await releaseStop("10",wa,"email"),false);
 assert.equal(await releaseStop("10",wa),false);
 assert.equal(await releaseStop("10",mail,"email"),true);
 assert.equal((await get()).emailOptOut,before.emailOptOut);
 const call=await addStop("10","marita","call");
 const all=await addStop("10","manager");
 assert.equal((await get()).doNotContact,true);
 assert.equal(await releaseStop("10",all),true);
 assert.equal((await get()).doNotContact,false);
 assert.equal((await get()).workspaceChannels.call.key,call);
 assert.equal((await get()).workspaceChannels.whatsapp.key,wa);
 assert.equal(await releaseStop("10",wa,"whatsapp"),true);
 const later=await addStop("10","marita","whatsapp");
 assert.notEqual(later,wa);
 assert.equal(await releaseStop("10",wa,"whatsapp"),false);
 records.tasks["30"].properties.hubspot_owner_id=other;
 assert.equal((await store().get("daniel","30")).workspaceChannels.whatsapp.key,later);
 const saved=await contactStops("10");
 assert.equal(saved.call,call);assert.equal(saved.linkedin,li);assert.equal(saved.whatsapp,later);
 await assert.rejects(addStop("10","manager","bad"));
 assert.equal(await releaseStop("10",call,"bad"),false);
});

test("an email-only request persists as one operation without granting permission or overwriting an older stop",async t=>{
 const {getStop,addStop,addChannelStops,releaseStop,contactStops}=await import("../src/lib/workspace-contact-stop.ts");
 const prior=process.env,dir=await mkdtemp(path.join(tmpdir(),"choice-"));
 process.env={...prior,SDR_WORKSPACE_DIR:dir};
 t.after(async()=>{process.env=prior;await rm(dir,{recursive:true,force:true})});
 const email=await addStop("10","manager","email");
 const waiver=await addStop("10","marita","whatsapp");
 const result=await addChannelStops("10","daniel",["call","linkedin","whatsapp"]);
 assert.equal(result.whatsapp,waiver);
 assert.equal(result.call,result.linkedin);
 assert.equal(await getStop("10","email"),email);
 assert.equal(await getStop("10"),"");
 assert.equal(await releaseStop("10",result.call,"call"),true);
 assert.equal(await getStop("10","linkedin"),result.linkedin);
 assert.equal(await getStop("10","whatsapp"),waiver);
 await assert.rejects(addChannelStops("10","manager",["call","other"]));
 await assert.rejects(addChannelStops("10","manager",["call","call"]));
 await assert.rejects(addChannelStops("10","manager",[]));
 assert.equal((await contactStops("10")).call,undefined);
});

test("no future call is proposed against a current no-call choice",async t=>{
 const {addStop}=await import("../src/lib/workspace-contact-stop.ts");
 const prior=process.env,dir=await mkdtemp(path.join(tmpdir(),"stop-"));
 process.env={...prior,SDR_WORKSPACE_DIR:dir};
 t.after(async()=>{process.env=prior;await rm(dir,{recursive:true,force:true})});
 const {store,crm,records,updates}=await fixture(t);
 crm.getPropertyDefinitions=async()=>[{name:"hs_timestamp",type:"datetime"}];
 const row=records.tasks["30"].properties;row.hs_task_type="CALL";
 const due=row.hs_timestamp;
 await addStop("10","marita","call");
 await assert.rejects(store().reschedule("marita","30",due,"2099-10-12T07:30:00.000Z"),/Calls are stopped/);
 assert.equal(row.hs_timestamp,due);assert.equal(updates.length,0);
});

test("rescheduling rechecks LinkedIn stops and WhatsApp consent only for their own tasks",async t=>{
 const {addStop,releaseStop}=await import("../src/lib/workspace-contact-stop.ts");
 const prior=process.env,dir=await mkdtemp(path.join(tmpdir(),"stop-"));
 process.env={...prior,SDR_WORKSPACE_DIR:dir};
 t.after(async()=>{process.env=prior;await rm(dir,{recursive:true,force:true})});
 const {store,crm,records}=await fixture(t);
 const service=store(),row=records.tasks["30"].properties,contact=records.contacts["10"].properties;
 const moves=[];
 crm.getPropertyDefinitions=async()=>[{name:"hs_timestamp",type:"datetime"}];
 crm.updateTaskDueDatesOnce=async changes=>{
   moves.push(...changes);
   row.hs_timestamp=changes[0].target;
 };
 const move=(hour="07")=>service.reschedule("marita","30",row.hs_timestamp,`2099-10-12T${hour}:30:00.000Z`);
 row.hs_task_subject="Follow-up · LinkedIn · Sam";
 await addStop("10","marita","linkedin");
 for(const type of ["LINKED_IN","LINKED_IN_MESSAGE"]){
   row.hs_task_type=type;
   await assert.rejects(move(),{status:409});
 }
 row.hs_task_type="TODO";
 row.hs_task_subject="Follow-up · WhatsApp · Sam · Test Company";
 await assert.rejects(move(),{status:409});
 contact.whatsapp_opt_in="true";
 contact.whatsapp_opt_out="true";
 await assert.rejects(move(),{status:409});
 contact.whatsapp_opt_out="false";
 const key=await addStop("10","marita","whatsapp");
 await assert.rejects(move(),{status:409});
 assert.deepEqual(moves,[]);
 row.hs_task_subject="Review WhatsApp opt-in records";
 assert.equal((await move()).rescheduled,true);
 row.hs_task_subject="Follow-up · WhatsApp · Sam · Test Company";
 assert.equal(await releaseStop("10",key,"whatsapp"),true);
 assert.equal((await move("08")).rescheduled,true);
 assert.equal(moves.length,2);
});

test("online form review checks existing activity, lifecycle IDs and the product before suggesting any action",async t=>{
 const {records,links,queries,store,crm,creates,updates}=await fixture(t);
 const old=crm.availablePropertyNames;
 crm.availablePropertyNames=async type=>new Set([...await old(type),"recent_conversion_date","recent_conversion_event_name","lifecyclestage"]);
 crm.getPropertyDefinitions=async type=>[{name:"lifecyclestage",options:[
  {value:"111",label:type==="contacts"?"Unqualified":"Lead"},{value:"222",label:"Customer"},
  {value:"333",label:"Opportunity"},{value:"444",label:"Lead"}
 ]}];
 const at=new Date().toISOString();
 const add=(id,extras={})=>records.contacts[id]={id,properties:{associatedcompanyid:"20",sdr_owner:owner,
    hs_analytics_source:"ORGANIC_SEARCH",recent_conversion_event_name:"Team: Evalufy Demo Request",recent_conversion_date:at,
    lifecyclestage:"444",hs_lead_status:"NEW",...extras}};
 add("10");add("11",{lifecyclestage:"111"});add("12",{lifecyclestage:"333"});add("13",{lifecyclestage:"947"});
 add("14",{recent_conversion_event_name:"Internal: Consent form"});add("15",{recent_conversion_date:"2010-01-01T00:00:00Z"});
 add("16",{sdr_owner:other,firstname:"Confidential"});add("17",{associatedcompanyid:"21"});
 add("18",{recent_conversion_event_name:"Private title: Talentera final demo request"});
 records.companies["20"].properties.lifecyclestage="111";
 records.companies["21"]={id:"21",properties:{lifecyclestage:"222"}};
 records.tasks["30"].properties.hs_task_subject="Follow-up after call";
 links["contacts/tasks"]["10"]=["30"];links["contacts/tasks"]["12"]=["33"];
 links["contacts/emails"]={"10":["955"]};
 links["contacts/meetings"]={"12":["72"]};
 links["contacts/communications"]={"14":["44"]};
 records.emails={"955":{id:"955",properties:{hs_email_direction:"INCOMING_EMAIL",hs_email_text:"CONFIDENTIAL MAIL"}}};
 const result=await store().online("marita",undefined,"forms");
 assert.ok(queries[0].filters.some(f=>f.propertyName==="recent_conversion_date"&&f.operator==="GTE"&&Number(f.value)<Date.now()));
 assert.deepEqual(result.items.map(p=>p.contactId),["10","12","14","18"]);
 assert.equal(result.unverified,1);
 const [first,sales,consent,fresh]=result.items;
 assert.equal(first.form.product,"Evalufy");assert.equal(first.taskId,"30");
 for(const v of ["incoming","followup"])assert.ok(first.attention.includes(v),v);
 assert.equal(sales.taskId,undefined);
 for(const v of ["other-owner","open-deal","meeting"])assert.ok(sales.attention.includes(v),v);
 assert.ok(consent.attention.includes("message"));
 assert.equal(fresh.form.product,"Talentera");
 assert.doesNotMatch(JSON.stringify(result),/Private title|CONFIDENTIAL|Confidential|Team:|Consent form|955/);
 const original=crm.readAssociations;
 crm.readAssociations=async (from,to,ids,opts)=>{
   if(to==="communications")throw Object.assign(Error("scope"),{status:403});
   return original(from,to,ids,opts);
 };
 const again=await store().online("marita",undefined,"forms");
 assert.ok(again.items.every(t=>t.attention.includes("unverified")));
 assert.deepEqual([creates,updates],[[],[]]);
});

test("a new form on an older person has a date, the raw form stays private and follow-up deadlines stay fixed",async t=>{
 const {records,crm,store,updates}=await fixture(t);
 const old=crm.availablePropertyNames;
 crm.availablePropertyNames=async type=>new Set([...await old(type),"recent_conversion_date","recent_conversion_event_name","lifecyclestage"]);
 Object.assign(records.contacts["10"].properties,{hs_analytics_source:"PAID_SEARCH",createdate:"2018-01-01T00:00:00Z",
   recent_conversion_event_name:"Private request: Evalufy demo request",recent_conversion_date:new Date().toISOString()});
 records.tasks["30"].properties.hs_task_subject="Follow-up with contact";
 const t1=await store().get("marita","30");
 assert.equal(t1.kind,"followup");assert.equal(t1.form.kind,"demo");assert.equal(t1.form.product,"Evalufy");
 assert.equal(Date.parse(t1.due),Date.parse(records.tasks["30"].properties.hs_timestamp));
 assert.ok(t1.recentInbound);assert.doesNotMatch(JSON.stringify(t1),/Private request/);
 records.contacts["10"].properties.recent_conversion_event_name="Consent form";
 const t2=await store().get("marita","30");assert.equal(t2.form.kind,"permission");
 assert.ok(!t2.recentInbound);
 records.contacts["10"].properties.sdr_owner=other;
 assert.equal((await store().get("marita","30")).form,undefined);
 assert.deepEqual(updates,[]);
});

test("worklist shows distinct, normalized contact numbers without changing the dial target",async t=>{
  const {store,records,crm}=await fixture(t);
  const original=crm.availablePropertyNames;
  crm.availablePropertyNames=async()=>new Set([...(await original()),"gtm_additional_phone_numbers"]);
  const person=records.contacts["10"].properties;
  person.gtm_additional_phone_numbers="+201010101010\n+201033333333;invalid | private note 0123456";
  const find=async()=> (await store().list("marita","today",undefined,now)).tasks[0];
  const task=await find();
  assert.equal(task.phone,"+201000000000");
  assert.deepEqual(task.phoneDetails,[
    {label:"Mobile",number:"+201000000000"},
    {label:"Phone",number:"+201010101010"},
    {label:"Additional",number:"+201033333333"},
  ]);
  person.sdr_owner=other;
  assert.equal((await find()).phoneDetails,undefined);
  person.sdr_owner=owner;
  person.do_not_call="true";
  assert.equal((await find()).phoneDetails,undefined);
});
