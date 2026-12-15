import test from "node:test";
import assert from "node:assert/strict";
import * as queue from "../src/lib/workspace-queue.ts";

test("moving or replacing a task on its current Riyadh date does not add a phantom call",()=>{
  const planned={date:"2026-12-17",open:75,calls:54};
  const task={due:"2026-12-16T21:15:00Z",type:"CALL"};
  assert.equal(typeof queue.projectedLoad,"function");
  assert.deepEqual(queue.projectedLoad(planned,task),{open:75,calls:54,heavy:true,adds:false});
  assert.deepEqual(queue.projectedLoad({...planned,date:"2026-12-18"},task),{open:76,calls:55,heavy:true,adds:true});
  assert.deepEqual(queue.projectedLoad({date:"2026-12-18",open:12,calls:8},{...task,type:"TODO"}),
    {open:13,calls:8,heavy:false,adds:true});
  assert.equal(queue.projectedLoad(undefined,task),null);
});

test("a managed task with a manual time cannot enter the ready list early even if sorted as stock",()=>{
 const a={id:"1",managedNew:true,kind:"new",due:"2026-12-15T08:00:00Z",manualDue:true,phone:"+966111111111"};
 const b={...a,id:"2",manualDue:false};
 const t=Date.parse(a.due);
 assert.deepEqual(queue.orderQueue([a,b],t-1,true).ready.map(x=>x.id),["2"]);
 assert.deepEqual(queue.orderQueue([b,a],t,true).ready.map(x=>x.id),["1","2"]);
});

test("promised times and replies are distinct from no-answer retries, without changing any CRM dates",()=>{
 const at="2026-12-15T10:00:00Z", now=Date.parse(at);
 const row=(id,opts={})=>({id,phone:"1",kind:"followup",due:at,...opts});
 const rows=[row("retry",{trials:{attempts:1}}),row("new",{recentInbound:true,kind:"new"}),
  row("promised",{subject:"Client requested a callback",trials:{attempts:1}}),
  row("response",{trials:{replied:true,attempts:1},recentInbound:true}),
  row("unsafe",{doNotContact:true,recentInbound:true}),row("future",{due:"2026-12-15T16:00:00Z"})];
 const before=JSON.stringify(rows);
 assert.match(queue.priorityReason(rows[0]),/retry/i);
 assert.match(queue.priorityReason(rows[2]),/callback/i);
 assert.match(queue.priorityReason(rows[3]),/reply/i);
 assert.match(queue.priorityReason(rows[4]),/review/i);
 const result=queue.orderQueue(rows,now,true);
 assert.deepEqual(result.ready.map(x=>x.id),["promised","new","response","retry","unsafe"]);
 assert.deepEqual(result.later.map(x=>x.id),["future"]);
 assert.equal(JSON.stringify(rows),before);
});
test("local-time helper handles daylight saving, midnight, country aliases, and missing markets without guessing",async()=>{
 const {marketTime,slotTime}=await import("../src/lib/market-time.ts");
 assert.equal(marketTime("",Date.now()),null);
 assert.equal(marketTime("US",Date.now()),null);
 assert.equal(marketTime("Egypt",NaN),null);
 assert.match(slotTime("UAE","2026-12-15","23:30","Asia/Riyadh"),/Dubai.*16 Dec.*00:30/);
 assert.match(slotTime("EG","2026-12-16","10:00","Asia/Riyadh"),/Cairo.*16 Dec.*09:00/);
 assert.match(slotTime("مصر","2026-07-12","10:00","Asia/Riyadh"),/Cairo.*12 Jul.*10:00/);
 assert.match(slotTime("Saudi Arabia","2026-12-16","10:00","Africa/Cairo"),/Riyadh.*16 Dec.*11:00/);
 assert.equal(slotTime("EG","", "","Asia/Riyadh"),null);
 assert.equal(slotTime("EG","2026-12-16","25:00","Asia/Riyadh"),null);
});

test("review linked tasks across numbers without creating, reassigning, merging or overwriting them",()=>{
 const now=Date.parse("2026-12-18T10:00:00Z");
 const t={id:"1",kind:"new",owner:"daniel",companyId:"9",contactId:"1",phone:"550",due:"2026-12-18T05:00:00Z"};
 const a={...t,id:"2",kind:"followup",phone:"551",due:"2026-12-18T11:00:00Z"};
 const other={...a,id:"3",contactId:"2"};
 const b={...a,id:"4",due:"2026-12-18T10:12:00Z",trials:{email:true}};
 const tasks=[a,t,other,b,{...b,id:"5",owner:"marita"},{...b,id:"6",companyId:"555"},{...b,id:"7",status:"COMPLETED"}];
 const before=JSON.stringify(tasks);
 assert.deepEqual(queue.relatedTasks(t,tasks,now),{count:2,emailed:true,scheduled:b.due});
 assert.deepEqual(queue.relatedTasks(t,tasks,now+900000),{count:2,emailed:true,scheduled:a.due});
 assert.equal(queue.relatedTasks(other,tasks,now),null);
 assert.equal(queue.relatedTasks({...t,contactId:""},tasks,now),null);
 assert.equal(JSON.stringify(tasks),before);
});
