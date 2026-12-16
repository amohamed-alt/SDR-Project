import assert from "node:assert/strict";
import { test } from "node:test";
import { mapQueue } from "../src/app/worklist/queue.ts";
import {
  blankFilters, filterCount, filterError, filterOptions, matchesFilters, sizeLabel, unknown,
} from "../src/app/worklist/filters.ts";

const raw={
  subject:"First call", kind:"new", status:"NOT_STARTED", priority:"LOW", type:"CALL",
  contactId:"1", company:"Atlas Labs", industry:"Technology", employeeCount:250,
  leadStatus:"NEW", due:"2026-12-15T21:00:00.000Z",
};
const {tasks}=mapQueue([
  {...raw,id:"1"},
  {...raw,id:"2",company:"Atlas Group",employeeCount:500,industry:"Education",
    kind:"followup",leadStatus:"IN_PROGRESS",due:"2026-12-16T20:59:59.999Z"},
  {...raw,id:"3",company:"Horizon",employeeCount:1001,companySize:"Enterprise",due:"2026-12-16T21:00:00Z"},
  {...raw,id:"4",company:"",industry:undefined,employeeCount:undefined,leadStatus:"",due:""},
]);
const options=filterOptions(tasks);
const ids=(filters)=>tasks.filter(t=>matchesFilters(t,{...blankFilters,...filters})).map(t=>t.id);

test("filter options use task-level company data, CRM sizes and explicit missing values",()=>{
  assert.deepEqual(ids({}),["1","2","3","4"]);
  assert.deepEqual(options.company,["Atlas Group","Atlas Labs","Horizon",unknown]);
  assert.deepEqual(options.industry,["Education","Technology",unknown]);
  assert.deepEqual(options.size,["250–1,000","Enterprise",unknown]);
  assert.deepEqual(options.reason,["Follow-up","New account"]);
  assert.equal(sizeLabel({employeeCount:1000}),"250–1,000");
  assert.equal(sizeLabel({employeeCount:1001}),"1,001–5,000");
  assert.deepEqual(ids({industry:[unknown],company:[unknown],size:[unknown],status:[unknown]}),["4"]);
});

test("company search and distinct fields combine, choices within each field are alternatives",()=>{
  assert.deepEqual(ids({companySearch:" aTLas "}),["1","2"]);
  assert.deepEqual(ids({companySearch:"a",industry:["Technology","Education"],company:["Atlas Group"]}),["2"]);
  assert.deepEqual(ids({status:["In progress"],reason:["Follow-up"]}),["2"]);
  assert.deepEqual(ids({status:["In progress"],reason:["New account"]}),[]);
  assert.deepEqual(ids({size:["Enterprise"]}),["3"]);
  assert.equal(filterCount(blankFilters),0);
  assert.equal(filterCount({...blankFilters,company:["A","B"],min:"200",max:"500",undated:true}),3);
});

test("Riyadh day bounds include both ends and preserve a separate undated choice",()=>{
  assert.deepEqual(ids({from:"2026-12-16",to:"2026-12-16"}),["1","2"]);
  assert.deepEqual(ids({from:"2026-12-17"}),["3"]);
  assert.deepEqual(ids({to:"2026-12-16"}),["1","2"]);
  assert.deepEqual(ids({undated:true,from:"2026-12-17"}),["4"]);
});

test("employee bounds use exact verified counts only and reject invalid ranges",()=>{
  assert.deepEqual(ids({min:"250",max:"500"}),["1","2"]);
  assert.deepEqual(ids({min:"500",max:"500"}),["2"]);
  assert.deepEqual(ids({max:"1001"}),["1","2","3"]);
  assert.equal(matchesFilters({...tasks[3],raw:{companySize:"250–1,000"}},{...blankFilters,min:"250"}),false);
  for(const input of [
    {from:"2026-02-29"},{to:"2026-01-00"},{from:"2026-12-17",to:"2026-12-16"},
    {min:"501",max:"500"},{min:"-1"},{max:"10.5"},{min:"1e3"},
  ]) assert.ok(filterError({...blankFilters,...input}));
  assert.equal(filterError({...blankFilters,min:"0",max:"0",from:"2028-02-29"}),"");
});
