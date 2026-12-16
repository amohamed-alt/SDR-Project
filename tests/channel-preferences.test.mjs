import {test} from "node:test";
import assert from "node:assert/strict";
import {channelBlocked,reflectChannelStop,availableSteps} from "../src/lib/channel-preferences.ts";
import {callableNumber} from "../src/lib/workspace-numbers.ts";
import {queueCapacity} from "../src/lib/queue-capacity.ts";

const row={id:"99",owner:"daniel",type:"CALL",status:"IN_PROGRESS",contactId:"123",companyId:"432",phone:"+201000000000",
   doNotContact:false,whatsappOptIn:true,whatsappDeclined:false,emailOptOut:false,linkedin:"https://www.linkedin.com/in/example"};
const all=["call","email","whatsapp","linkedin"];
const apply=(tasks,ch)=>reflectChannelStop(tasks,"123",ch,"f".repeat(32));

test("only explicitly blocked channels are removed across loaded tasks for one CRM contact",()=>{
 for(const stopped of all){
  const other={...row,id:"101",contactId:"987"};
  const list=apply([row,{...row,id:"100",companyId:"222",owner:"marita"},other],stopped);
  for(const task of list.slice(0,2)){
   for(const key of all)assert.equal(channelBlocked(task,key),key===stopped,key);
   assert.deepEqual(availableSteps(task,all),all.filter(k=>k!==stopped));
   assert.equal(task.emailOptOut,stopped==="email");
   assert.equal(task.whatsappDeclined,stopped==="whatsapp");
   assert.equal(task.whatsappOptIn,stopped!=="whatsapp");
   assert.equal(task.doNotContact,false);
   assert.equal(task.phone,row.phone);
   assert.equal(task.status,row.status);
  }
  assert.equal(list[2],other);
 }
 assert.deepEqual(availableSteps(row,all),all);
});

test("manual restrictions can never reverse CRM restrictions, a pause or a team block",()=>{
 const [crm]=apply([{...row,emailOptOut:true,whatsappDeclined:true,trials:{replied:true}}],"linkedin");
 assert.deepEqual(availableSteps(crm,all),["call"]);assert.equal(crm.trials.replied,true);
 const [stop]=apply([{...crm,doNotContact:true}],"call");
 assert.deepEqual(availableSteps(stop,all),[]);
 assert.deepEqual(availableSteps({...row,ownershipConflict:true},all),[]);
 const [multiple]=apply(apply([row],"call"),"whatsapp");
 assert.deepEqual(availableSteps(multiple,all),["email","linkedin"]);
 assert.equal(channelBlocked(multiple,"call"),true);
});

test("a no-call request excludes the number from callable coverage and protects a shared line in the shortcut",()=>{
 const [blocked]=apply([row],"call");
 assert.equal(callableNumber(blocked),"");
 const c=queueCapacity([blocked,{...row,id:"101",contactId:"987"}],[],new Set(),Date.now());
 assert.equal(c.numbers,1);assert.equal(c.now,0);
 assert.equal(c.review,1);assert.equal(c.reserved,1);
 assert.equal(callableNumber(apply([row],"email")[0]),"201000000000");
});
