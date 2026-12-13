import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/hubspot.ts",import.meta.url),"utf8");
const { outputText } = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}});
const sdk = await import("data:text/javascript;base64,"+Buffer.from(outputText).toString("base64"));
process.env.HUBSPOT_PRIVATE_APP_TOKEN = "mock-only";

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
