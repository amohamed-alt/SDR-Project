import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {activityReadiness,logActivity,logInput} from "../src/lib/workspace-activity.ts";

const base={taskId:"11",contactId:"22",companyId:"33",confirm:true};
const message={...base,channel:"whatsapp",body:"Confirmed text",consent:true};
const call={...base,channel:"call",outcome:"no_answer"};
const time=Date.now();
async function setup(t){
 const directory=await mkdtemp(join(tmpdir(),"workspace-log-"));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const t1={...base,id:"11",owner:"marita",status:"NOT_STARTED",phone:"+966500000000",linkedin:"https://www.linkedin.com/in/demo/",type:"CALL"};
 let creates=0,record,raised=false;
 const crm={
   async getPropertyDefinitions(type,fields){return fields.map(name=>({name,type:"string"}))},
   async activityLink(type,to){return to==="contacts"?87:89},
   async activityIds(from,id,to){return to==="companies"?["33"]:[]},
   async batchRead(){return []},
   async createActivityOnce(type,properties,links){
     ++creates;
     assert.deepEqual(links,[{id:"22",typeId:87},{id:"33",typeId:89}]);
     record={id:"100",type,properties,associations:{contacts:{results:[{id:"22"}]},companies:{results:[{id:"33"}]}}};
     if(raised)throw Error("timeout");
     return record;
   },
   async readActivity(){return record},
 };
 return {crm,t1,fail:()=>{raised=true},count:()=>creates,record:()=>record,
   post:(input=message,start=null)=>logActivity("marita",logInput.parse(input),{lookup:async()=>t1,crm,directory,now:()=>time,receipt:()=>start})};
}
test("CRM readiness distinguishes unsupported fields and links without writing",async t=>{
 const x=await setup(t);
 x.crm.activityLink=async(kind,link)=>{
   if(kind==="calls"&&link==="companies")throw Error();
   return 20;
 };
 const original=x.crm.getPropertyDefinitions;
 x.crm.getPropertyDefinitions=async(kind,names)=>kind==="communications"?[]:original(kind,names);
 assert.deepEqual(await activityReadiness(x.crm),{
   calls:{fields:true,contact:true,company:false},communications:{fields:false,contact:true,company:true},
 });
 assert.equal(x.count(),0);
});
test("log only an explicit report, reject wrong task, consent, cross-owner and stale associations",async t=>{
 const x=await setup(t);
 for(const patch of [{confirm:false},{owner:"daniel"},{channel:"email"},{body:"\n "},{consent:false},{contactId:"1"},{companyId:"1"}])
  await assert.rejects(async()=>x.post({...message,...patch}));
 for(const patch of [{owner:"daniel"},{status:"COMPLETED"},{doNotContact:true},{whatsappDeclined:true}]){
   const old={...x.t1};
   Object.assign(x.t1,patch);await assert.rejects(x.post());Object.assign(x.t1,old,{doNotContact:false,whatsappDeclined:false});
 }
 x.crm.activityIds=async()=>["1","33"];
 await assert.rejects(x.post(),/associations/);
 assert.equal(x.count(),0);
});
test("read back and deduplicate WhatsApp and LinkedIn with both associations",async t=>{
 const x=await setup(t);
 for(const [channel,code] of [["whatsapp","WHATS_APP"],["linkedin","LINKEDIN_MESSAGE"]]){
   const input={...message,channel};
   const first=await x.post(input);
   assert.equal(first.logged,true);
   assert.equal(first.reused,false);
   assert.equal(x.record().properties.hs_communication_channel_type,code);
   assert.equal(x.record().properties.hs_communication_logged_from,"CRM");
   assert.equal(x.record().properties.hs_communication_body,input.body);
   assert.equal((await x.post(input)).reused,true);
   await assert.rejects(x.post({...input,body:"Second version"}));
 }
 assert.equal(x.count(),2);
});
test("reject unknown outcome or schema, create verified outbound call without assumed duration",async t=>{
 const x=await setup(t);
 assert.throws(()=>logInput.parse({...call,outcome:"invented"}));
 const original=x.crm.getPropertyDefinitions;
 x.crm.getPropertyDefinitions=async()=>[];
 await assert.rejects(x.post(call));
 x.crm.getPropertyDefinitions=original;
 await x.post(call);
 const p=x.record().properties;
 assert.equal(x.record().type,"calls");assert.equal(p.hs_call_status,"NO_ANSWER");assert.equal(p.hs_call_direction,"OUTBOUND");
 assert.equal(p.hs_call_duration,undefined);
 assert.equal(x.count(),1);
});
test("A native HubSpot entry at the start of a longer call prevents a second manual log",async t=>{
 const x=await setup(t);
 const started=time-21*60_000;
 x.crm.activityIds=async(_from,_id,to)=>to==="companies"?["33"]:["18"];
 x.crm.batchRead=async()=>[{id:"18",properties:{hs_timestamp:String(started),hs_call_direction:"OUTBOUND"}}];
 await assert.rejects(x.post(call,started),/recent/);
 assert.equal(x.count(),0);
});
test("recent activity, incomplete verification or a timeout never cause blind retry",async t=>{
 const x=await setup(t);
 x.crm.activityIds=async(_from,_id,to)=>to==="companies"?["33"]:["18"];
 x.crm.batchRead=async()=>[{id:"18",properties:{hs_timestamp:new Date(time).toISOString(),hs_call_direction:"OUTBOUND"}}];
 await assert.rejects(x.post(call),/recent/);
 assert.equal(x.count(),0);
 x.crm.activityIds=async(_from,_id,to)=>to==="companies"?["33"]:[];
 x.crm.batchRead=async()=>[];
 x.crm.readActivity=async()=>({...x.record(),associations:{}});
 await assert.rejects(x.post(call),/verify/);
 await assert.rejects(x.post(call),/verify/);
 assert.equal(x.count(),1);
 x.fail();
 await assert.rejects(x.post(),/timeout/);
 await assert.rejects(x.post(),/already attempted/);
 assert.equal(x.count(),2);
});
