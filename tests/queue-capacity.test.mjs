import assert from "node:assert/strict";
import test from "node:test";
import {queueCapacity,numberStatus} from "../src/lib/queue-capacity.ts";
import {orderQueue} from "../src/lib/workspace-queue.ts";
import {phoneCoverage} from "../src/lib/workspace-numbers.ts";

const now=Date.parse("2026-12-15T09:00:00Z");
const row=(id,n,extra={})=>({id:String(id),contactId:"1"+id,companyId:"5",owner:"marita",status:"NOT_STARTED",
 type:"CALL",due:new Date(now-60_000).toISOString(),country:"SA",phone:n?"+96650000000"+n:"",kind:"new",
 subject:"First touch",doNotContact:false,...extra});
const later={kind:"followup",subject:"Callback",due:new Date(now+60_000).toISOString()};
function state(rows,skip=[],at=now){
 const lanes=orderQueue(rows,at,true);
 return queueCapacity(lanes.ready,lanes.later,new Set(skip.map(String)),at);
}
test("8 open tasks can have 6 phones, 4 eligible for the day, and 3 to consider now",async()=>{
 const list=[row(1,1,{kind:"followup",subject:"Callback"}),row(2,2,later),
   row(3,1,{kind:"followup",phone:"00966 50 000 0001",trials:{attempts:1}}),row(4,3,{kind:"followup",trials:{attempts:1}}),
   row(5,4),row(6,0),row(7,5,{trials:{replied:true}}),row(8,6,{doNotContact:true})];
 const c=state(list);
 assert.equal(c.total,8);assert.equal(c.numbers,4);assert.equal(c.now,3);assert.equal(c.duplicates,1);
 assert.equal(c.missing,1);assert.equal(c.later,1);assert.equal(c.skipped,0);
 assert.equal(c.paused,1);assert.equal(c.review,1);assert.equal(c.callbacks,1);
 assert.deepEqual([...c.queue],["1","4","5"]);assert.deepEqual([...c.replies],["7"]);
 const covered=await phoneCoverage(async owner=>({owner,after:null,tasks:owner==="marita"?list:[],total:owner==="marita"?8:0}));
 assert.equal(covered.byOwner.marita.callable,c.numbers);
 assert.equal(c.numbers,4);assert.equal(state(list,[],now+60_000).now,4);
});
test("one person's future callback defers their other number only in the calls shortcut, even if today's stock is ready",()=>{
 const list=[row(2,1,{...later,contactId:"11"}),row(1,2,{managedNew:true}),row(3,3,{companyId:"5"}),row(4,4,{owner:"daniel",contactId:"11"})];
 const c=state(list.slice(0,3));assert.equal(c.reserved,1);assert.equal(c.now,1);assert.equal(c.later,1);
 assert.equal(c.numbers,3);assert.deepEqual([...c.queue],["3"]);
 assert.equal(numberStatus(c,"1"),"Callback later");
 const ready=state(list.slice(0,3),[],now+60_000);
 assert.equal(ready.now,2);assert.equal(ready.repeats,1);
 assert.deepEqual([...ready.queue],["2","3"]);
 assert.equal(list[1].managedNew,true);assert.equal(list[0].due,later.due);
});
test("skip never silently returns the same phone or buyer under a second task in the call shortcut",()=>{
 const list=[row(2,1),row(1,1),row(3,2,{contactId:"11"}),row(4,3)];
 const c=state(list,[1]);assert.equal(c.now,1);
 assert.deepEqual([...c.queue],["4"]);assert.equal(c.skipped,3);
 // Row 2 takes the shared number. Row 3 is a different person with their own number.
 assert.equal(c.numbers,3);assert.equal(state(list).now,3);
});
test("a call list excludes email tasks and shared restrictions, keeps the underlying records and does not leak phone keys",()=>{
 const list=[row(1,1,{type:"EMAIL"}),row(2,2,{trials:{wrong:true}}),row(3,3,{trials:{exhausted:true}}),
 row(4,4,{ownershipConflict:true}),row(5,5,{trials:{replied:true}}),row(6,6,{trials:{replied:true},contactId:"15"}),
 row(7,7),row(8,8,{due:""}),row(9,9,{doNotContact:true}),row(10,9)];
 const c=state(list);
 assert.equal(c.other,1);assert.equal(c.review,4);
 assert.equal(c.paused,2);assert.equal(c.replies.size,1);assert.equal(c.now,1);
 assert.equal(c.reserved,1);assert.equal(c.later,1);assert.equal(c.queue.has("7"),true);
 assert.doesNotMatch(JSON.stringify(c),/966500|First touch/);
});
test("the same person across companies, different people at a company and repeats across raw pages are distinct issues",()=>{
 const input=[row(1,1),row(2,2),row(3,3,{contactId:"11",companyId:"99"}),row(2,2)];
 const c=state(input);assert.equal(c.total,3);assert.equal(c.numbers,3);
 assert.equal(c.now,2);assert.equal(c.repeats,1);
});

test("a completed or moved call stays out of the shortcut during this pass, without making a CRM assertion",()=>{
 const list=[row(1,1),row(2,1),row(3,2,{contactId:"11"}),row(4,3)];
 const c=queueCapacity(list.slice(1),[],new Set(),now,[list[0]]);
 assert.equal(c.numbers,3);assert.equal(c.now,1);assert.equal(c.handled,2);
 assert.deepEqual([...c.queue],["4"]);
});
test("an explicit approved callback remains visible even when an unrelated call was handled earlier",()=>{
 const c=queueCapacity([row(7,1,{kind:"followup",subject:"Callback"})],[],new Set(),now,[row(1,1)]);
 assert.deepEqual([...c.queue],["7"]);assert.equal(c.callbacks,1);
});

test("a shared-line warning reveals no related names or numbers and never equates two CRM people",async()=>{
 const {sharedNumber}=await import("../src/lib/queue-capacity.ts");
 const a=row(1,1);
 assert.equal(sharedNumber(a,[row(2,1,{phone:"00966 500000001"})]),true);
 assert.equal(sharedNumber(a,[row(2,1,{contactId:a.contactId,companyId:"77"})]),false);
 assert.equal(sharedNumber(a,[row(2,1,{status:"COMPLETED"}),row(3,1,{owner:"daniel"})]),false);
 assert.equal(sharedNumber(row(3,0),[row(2,0)]),false);
 assert.equal(sharedNumber(a,undefined),false);
});
