import test from "node:test";
import assert from "node:assert/strict";
import {callStatus} from "../src/lib/workspace-call-status.ts";
import {SDR_OWNERS} from "../src/lib/sdr-owners.ts";

const task={owner:"marita",id:"42",type:"CALL",status:"NOT_STARTED",contactId:"678",
  country:"US",phone:"+1 (202) 555-0123",doNotContact:false};
const started=Date.now()-10_000;
const properties={hs_timestamp:new Date(started).toISOString(),hs_call_direction:"OUTBOUND",
  hs_call_status:"COMPLETED",hubspot_owner_id:SDR_OWNERS.marita.ownerId,hs_call_to_number:"+12025550123"};
const record={id:"99",properties};
function check(rows,overrides={}) {
  return callStatus(task.owner,task.id,{
    lookup:async()=>task,receipt:()=>started,
    crm:{
      async activityIds(...args){assert.deepEqual(args,["contacts",task.contactId,"calls"]);return ["99"];},
      async batchRead(kind,ids){assert.equal(kind,"calls");assert.deepEqual(ids,["99"]);return rows;},
    },...overrides,
  });
}
test("A completed contact call for this rep, destination and start time is confirmed without writes",async()=>{
  assert.deepEqual(await check([record]),{status:"logged"});
  for(const patch of [{hs_timestamp:String(started),hs_call_status:"BUSY"},{hs_call_status:"NO_ANSWER"}]){
    assert.deepEqual(await check([{...record,properties:{...properties,...patch}}]),{status:"logged"});
  }
});
test("A linked email task can match a native call only with an accepted receipt",async()=>{
  const lookup=async()=>({...task,type:"EMAIL",insights:true,companyId:"29"});
  const options={lookup,includeActivityId:true};
  assert.deepEqual(await check([record],options),{status:"logged",activityId:record.id});
  assert.deepEqual(await check([record],{...options,receipt:()=>null,crm:{}}),{status:"unknown"});
});
test("Wrong number, time, owner, direction or incomplete call cannot count",async()=>{
  for(const patch of [{hs_call_to_number:"+12025550124"},{hs_call_status:"IN_PROGRESS"},
    {hs_call_direction:"INBOUND"},{hubspot_owner_id:SDR_OWNERS.daniel.ownerId},
    {hs_timestamp:"bad"},{hs_timestamp:String(started-5_000)},{hs_timestamp:String(Date.now()+30_000)}]){
    assert.deepEqual(await check([{...record,properties:{...properties,...patch}}]),{status:"pending"});
  }
  for(const rows of [[],[{...record,archived:true}],[{...record,id:"123"}]]){
    assert.deepEqual(await check(rows),{status:"unknown"});
  }
});
test("No call history is requested without an active eligible task and accepted receipt",async()=>{
  assert.deepEqual(await check([],{receipt:()=>null,crm:{}}),{status:"unknown"});
  for(const patch of [{doNotContact:true},{owner:"daniel"},{status:"COMPLETED"},{type:"EMAIL"},{contactId:""}]){
    await assert.rejects(check([],{lookup:async()=>({...task,...patch}),crm:{}}),/Refresh the queue/);
  }
});
