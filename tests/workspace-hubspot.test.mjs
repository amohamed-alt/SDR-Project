import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/hubspot.ts",import.meta.url),"utf8");
const { outputText } = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}});
const sdk = await import("data:text/javascript;base64,"+Buffer.from(outputText).toString("base64"));
process.env.HUBSPOT_PRIVATE_APP_TOKEN = "mock-only";

test("status writes target one contact property without retries and revalidate the current definition",async t=>{
  const requests=[];
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    const path=new URL(url).pathname;
    requests.push([path,init.method??"GET",init.body&&JSON.parse(init.body)]);
    if(init.method==="PATCH")throw Error("timeout");
    return Response.json({name:"hs_lead_status",type:"enumeration",options:[]});
  });
  await sdk.contactLeadStatusDefinition();
  await sdk.contactLeadStatusDefinition();
  await assert.rejects(sdk.setContactLeadStatusOnce("10/20","NEW"));
  await assert.rejects(sdk.setContactLeadStatusOnce("10",""));
  await assert.rejects(sdk.setContactLeadStatusOnce("10","NEW"));
  assert.deepEqual(requests,[
    ["/crm/v3/properties/contacts/hs_lead_status","GET",undefined],
    ["/crm/v3/properties/contacts/hs_lead_status","GET",undefined],
    ["/crm/v3/objects/contacts/10","PATCH",{properties:{hs_lead_status:"NEW"}}],
  ]);
});

test("property discovery provides reusable enum labels on the same network read",async t=>{
  let requests=0;
  t.mock.method(globalThis,"fetch",async()=>{
    requests++;
    return Response.json({results:[{name:"industry",options:[{value:"FOOD",label:"Food manufacturing"}]}]});
  });
  const labels=new Map();
  assert.ok((await sdk.availablePropertyNames("companies")).has("industry"));
  await sdk.availablePropertyNames("companies",labels);
  assert.equal(requests,1);
  assert.equal(labels.get("industry").get("FOOD"),"Food manufacturing");
});

test("resolve external call dispositions from active calling outcomes and cache them",async t=>{
  const paths=[];
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    assert.equal(init.method??"GET","GET");
    const p=new URL(url).pathname;
    paths.push(p);
    if(p==="/calling/v1/dispositions")return Response.json([
      {id:"active",label:"Connected",deleted:false},{id:"inactive",label:"Expired",deleted:true},
    ]);
    return Response.json({name:"hs_call_disposition",type:"enumeration",externalOptions:true,options:[]});
  });
  const read=()=>sdk.getPropertyDefinitions("calls",["hs_call_disposition"]);
  const [record]=await read();
  assert.deepEqual(record.options,[{label:"Connected",value:"active",hidden:false}]);
  await read();
  assert.deepEqual(paths,["/crm/v3/properties/calls/hs_call_disposition","/calling/v1/dispositions"]);
});

test("ATS write-back targets a single company with whitelisted nonempty fields and no retry", async t => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    requests.push({ url, method: init.method, payload: JSON.parse(init.body) });
    throw Error("timeout");
  });
  const properties = { detected_ats: "Lever", career_page_url: "https://example.org/careers" };
  await assert.rejects(sdk.updateWorkspaceAtsOnce("17", { ...properties, hubspot_owner_id: "9" }));
  await assert.rejects(sdk.updateWorkspaceAtsOnce("17", { ...properties, detected_ats: "" }));
  await assert.rejects(sdk.updateWorkspaceAtsOnce("17", properties));
  assert.deepEqual(requests, [{ url: "https://api.hubapi.com/crm/v3/objects/companies/17", method: "PATCH", payload: { properties } }]);
});

test("assignment links both records in one create, completion never retries failed writes",async t=>{
  const writes=[];
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    if(url.endsWith("/labels")) return Response.json({results:[
      {category:"HUBSPOT_DEFINED",typeId:url.includes("/companies/")?500:400,label:null},
    ]});
    writes.push({url,method:init.method,body:JSON.parse(init.body)});
    if(init.method==="PATCH")throw Error("timeout");
    return Response.json({id:"30"});
  });
  const task=await sdk.createFollowupTaskOnce({contactId:"10",companyId:"20",ownerId:"90",dealId:"",title:"Call",type:"CALL",dueAt:"2099-02-10T20:59:59Z"});
  assert.equal(task.id,"30");
  assert.deepEqual(writes[0].body.associations.map(a=>[a.to.id,a.types[0].associationTypeId]),[["10",400],["20",500]]);
  await assert.rejects(sdk.completeTaskOnce("30"));
  assert.equal(writes.length,2);
  assert.deepEqual(writes[1].body,{properties:{hs_task_status:"COMPLETED"}});
  assert.match(writes[1].url,/tasks\/30$/);
});

test("strict review distinguishes empty history from partial results",async t=>{
  let results=[{from:{id:"20"},to:[]}];
  t.mock.method(globalThis,"fetch",async()=>Response.json({status:"COMPLETE",results}));
  const read=()=>sdk.readAssociations("companies","calls",["20"],{complete:true,requireEverySource:true});
  assert.deepEqual((await read()).get("20"),[]);
  results=[];
  await assert.rejects(read(),/Unconfirmed/);
});

test("worklist keeps valid links on a fully accounted 207 and rejects ambiguous failures",async t=>{
  const results=[{from:{id:"10"},to:[{toObjectId:42}]}];
  const missing={status:"error",category:"OBJECT_NOT_FOUND",context:{fromObjectId:["11"]}};
  let error=missing;
  t.mock.method(globalThis,"fetch",async()=>Response.json({
    status:"COMPLETE",results,numErrors:1,errors:[error]
  },{status:207}));
  const read=()=>sdk.readAssociations("tasks","contacts",["10","11"],{complete:true,allowMissingSources:true});
  assert.deepEqual([...(await read())],[["10",["42"]]]);
  await assert.rejects(sdk.readAssociations("tasks","contacts",["10","11"],{complete:true,requireEverySource:true}));
  error={...missing,category:"MISSING_SCOPES"};
  await assert.rejects(read());
  error={...missing,context:{fromObjectId:["10"]}};
  await assert.rejects(read());
});

test("only explicit, unpaginated empty history confirms zero linked activity",async t=>{
  let response={results:[]};
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    assert.ok(url.endsWith("/crm/v4/objects/contacts/12/associations/calls?limit=1"));
    assert.equal(init.method??"GET","GET");
    return Response.json(response);
  });
  const check=()=>sdk.confirmEmptyHistory("contacts","calls","12");
  assert.equal(await check(),true);
  for(response of [{},{results:[{toObjectId:9}]},{results:[],paging:{next:{}}},{results:[],numErrors:1}]){
    assert.equal(await check(),false);
  }
});

test("planner can only send due dates to existing tasks, with no automatic retry",async t=>{
  const sent=[];
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    sent.push({url,method:init.method,body:JSON.parse(init.body)});
    throw new Error("connection lost");
  });
  const target="2099-12-14T20:59:59.000Z";
  await assert.rejects(sdk.updateTaskDueDatesOnce([{id:"17",target},{id:"17",target}]));
  await assert.rejects(sdk.updateTaskDueDatesOnce([{id:"17",target,subject:"never send",owner:"other"}]));
  assert.equal(sent.length,1);
  assert.equal(sent[0].method,"POST");
  assert.match(sent[0].url,/\/crm\/v3\/objects\/tasks\/batch\/update$/);
  assert.deepEqual(sent[0].body,{inputs:[{id:"17",properties:{hs_timestamp:target}}]});
});

test("portfolio batches send only the relevant owner field without retries or unrelated CRM writes",async t=>{
  const sent=[];
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    sent.push({url,method:init.method,body:JSON.parse(init.body)});
    throw new Error("unconfirmed");
  });
  for(const kind of ["companies","contacts","tasks"]) {
    await assert.rejects(sdk.updatePortfolioOnce(kind,[{id:"15",owner:"23",timestamp:"never",company:"ignore"}]));
    assert.ok(sent.at(-1).url.endsWith("/crm/v3/objects/"+kind+"/batch/update"));
    assert.deepEqual(sent.at(-1).body,{inputs:[{id:"15",properties:{[kind==="tasks"?"hubspot_owner_id":"sdr_owner"]:"23"}}]});
  }
  assert.equal(sent.length,3);
});
