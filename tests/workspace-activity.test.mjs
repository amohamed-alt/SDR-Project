import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {activityReadiness,logActivity,logInput,logVerifiedCall} from "../src/lib/workspace-activity.ts";
import {copyTrials,getTrials,recordTrial} from "../src/lib/workspace-trials.ts";
import {dialWorkspaceTask} from "../src/lib/maqsam-dial.ts";

const base={taskId:"11",contactId:"22",companyId:"33",confirm:true};
const message={...base,channel:"whatsapp",body:"Confirmed text",consent:true};
const call={...base,channel:"call",outcome:"no_answer"};
const time=Date.now();
const accepted=time-24*60_000;
const final={time:accepted+5_000,outcome:"connected",durationSeconds:32.5};
async function setup(t){
 const directory=await mkdtemp(join(tmpdir(),"workspace-log-"));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const t1={...base,id:"11",owner:"marita",status:"NOT_STARTED",phone:"+966500000000",country:"Saudi Arabia",doNotContact:false,
   linkedin:"https://www.linkedin.com/in/demo/",type:"CALL"};
 let creates=0,record,raised=false;
 const crm={
   async getPropertyDefinitions(type,fields){return fields.map(name=>({name,type:"string"}))},
   async activityLink(type,to){return to==="contacts"?87:89},
   async activityIds(from,id,to){return to==="companies"?["33"]:to==="contacts"?["22"]:[]},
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
 return {crm,t1,directory,fail:()=>{raised=true},count:()=>creates,record:()=>record,
   reconcile:(result=final,task={...t1},extra={})=>logVerifiedCall("marita",task,result,
     {lookup:async()=>t1,crm,directory,now:()=>time,receipt:()=>accepted,...extra}),
   post:(input=message,start=null)=>logActivity("marita",logInput.parse(input),{lookup:async()=>t1,crm,directory,now:()=>time,receipt:()=>start})};
}
test("each successive call needs new evidence and the third unsuccessful call marks all trials",async t=>{
 const x=await setup(t),records=[];
 const create=x.crm.createActivityOnce;
 x.crm.createActivityOnce=async(...args)=>{
   const row=await create(...args);
   row.id=String(101+records.length);
   records.push(row);
   return row;
 };
 x.crm.readActivity=async(type,id)=>records.find(r=>r.id===id);
 let now=time;
 const post=(attempt,stamp)=>logActivity("marita",logInput.parse({...call,attempt}),{
   lookup:async()=>({...x.t1,trials:await getTrials(x.t1,x.directory)}),crm:x.crm,directory:x.directory,now:()=>now,receipt:()=>stamp
 });
 await assert.rejects(post(2,time),/new call/);
 for(let i=1;i<=3;i++){
   if(i>1)await assert.rejects(post(i,null),/new call/);
   assert.equal((await post(i,now-4000)).reused,false);
   assert.equal((await post(i,now-4000)).reused,true);
   assert.equal((await getTrials(x.t1,x.directory)).attempts,i);
   now+=3600000;
 }
 assert.equal(x.count(),3);
 assert.match(records.at(-1).properties.hs_call_title,/All trials done/);
 assert.equal((await getTrials(x.t1,x.directory)).exhausted,true);
});
test("each confirmed callback gets its own activity, even inside the recent window, and retries stay idempotent",async t=>{
 const x=await setup(t),records=[];
 const create=x.crm.createActivityOnce,ids=x.crm.activityIds;
 x.crm.createActivityOnce=async(...args)=>{
   const row=await create(...args);
   row.id=String(301+records.length);
   records.push(row);
   return row;
 };
 x.crm.activityIds=async(from,id,to)=>to==="calls"?records.map(r=>r.id):ids(from,id,to);
 x.crm.batchRead=async()=>records;
 x.crm.readActivity=async(type,id)=>records.find(r=>r.id===id);
 let now=time;
 const lookup=async()=>({...x.t1,trials:await getTrials(x.t1,x.directory)});
 const submit=(input,dial)=>logActivity("marita",logInput.parse(input),{
   lookup,crm:x.crm,directory:x.directory,now:()=>now,receipt:()=>dial,
 });
 const first={...call,outcome:"connected",comment:"Call back after lunch"};
 await submit(first,now-5000);
 assert.equal((await submit(first,now-5000)).reused,true);
 now+=120000;
 await assert.rejects(submit(first,now-5000),/history changed/);
 await assert.rejects(submit({...call,attempt:2},null),/new call/);
 await assert.rejects(submit({...call,attempt:2},time-5000),/new call/);
 await assert.rejects(submit({...call,attempt:4},now-5000),/new call/);
 const unknown={...records[0],id:"999"};
 records.push(unknown);
 await assert.rejects(submit({...call,attempt:2},now-5000),/recent activity/);
 records.pop();
 for(const [i,outcome] of ["busy","no_answer","voicemail","connected"].entries()){
   const attempt=i+2,comment="Callback "+attempt;
   const input={...call,outcome,attempt,comment};
   assert.equal((await submit(input,now-5000)).reused,false);
   assert.equal((await submit(input,now-5000)).reused,true);
   const {trials}=await lookup();
   assert.equal(trials.callCount,attempt);
   assert.equal(trials.lastCallAt,now);
   assert.equal(trials.attempts,Math.min(i+1,3));
   assert.equal(trials.exhausted,false);
   assert.equal(records.at(-1).properties.hs_call_body,comment);
   assert.doesNotMatch(records.at(-1).properties.hs_call_title,/All trials/);
   now+=120000;
 }
 assert.equal(records[0].properties.hs_call_body,first.comment);
 assert.equal(x.count(),5);
});
test("a copied connection cannot be re-logged, but a provider-confirmed callback can be reconciled exactly once",async t=>{
 const x=await setup(t);
 const original={...x.t1,id:"555"};
 await recordTrial(original,{id:"999",kind:"connected",at:accepted-86400000},x.directory);
 await copyTrials(original,x.t1.id,x.directory);
 const lookup=async()=>({...x.t1,trials:await getTrials(x.t1,x.directory)});
 await assert.rejects(logActivity("marita",call,{crm:x.crm,lookup,directory:x.directory,receipt:()=>null}),/already in the timeline/);
 assert.equal(x.count(),0);
 const next=()=>x.reconcile(final,undefined,{lookup});
 assert.equal((await next()).reused,false);
 assert.equal((await next()).reused,true);
 assert.equal(x.count(),1);
 assert.equal((await lookup()).trials.callCount,2);
});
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
test("only verified contact-only tasks can log a call and confirmed messages without company links",async t=>{
 const x=await setup(t);
 Object.assign(x.t1,{type:"CALL",companyId:""});
 const submitted={...call,companyId:"",comment:"No response",outcome:"wrong_number"};
 await assert.rejects(x.post(submitted),/Refresh the queue/);
 x.t1.contactOnly=true;
 await assert.rejects(x.post(call),/Refresh the queue/);
 await assert.rejects(x.post(submitted),/associations/);
 const written=[];
 x.crm.activityLink=async(_,to)=>{assert.equal(to,"contacts");return 87};
 x.crm.activityIds=async(from,id,to)=>to==="contacts"?["22","99"]:[];
 await assert.rejects(x.post(submitted),/associations/);
 x.crm.activityIds=async(from,id,to)=>to==="contacts"?["22"]:from==="contacts"&&to==="companies"?["99"]:[];
 x.crm.createActivityOnce=async(type,properties,links)=>{
   assert.deepEqual(links,[{id:"22",typeId:87}]);
   const row={id:String(101+written.length),properties,associations:{contacts:{results:[{id:"22"}]}}};
   written.push(row);
   return row;
 };
 x.crm.readActivity=async(_,id)=>written.find(r=>r.id===id);
 for(const input of [{...message,companyId:""},{...message,companyId:"",channel:"linkedin"},submitted]){
   assert.equal((await x.post(input)).reused,false);
   assert.equal((await x.post(input)).reused,true);
 }
 assert.equal(written.length,3);
 assert.equal(written.at(-1).properties.hs_call_body,submitted.comment);
 assert.equal((await getTrials(x.t1,x.directory)).wrong,true);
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
test("a rep can attach a plain text comment to the same verified call without leaking a script or duplicating it",async t=>{
 const x=await setup(t);
 const input={...call,outcome:"connected",comment:"  كلّمني بعد الميتينج\r\n3 < 4 & 5 > 1  "};
 assert.equal((await x.post(input)).logged,true);
 assert.equal(x.record().properties.hs_call_body,"كلّمني بعد الميتينج<br>3 &lt; 4 &amp; 5 &gt; 1");
 assert.equal((await x.post(input)).reused,true);
 await assert.rejects(x.post({...input,comment:"Changed after logging"}));
 assert.equal(x.count(),1);
 assert.equal(x.record().properties.hs_call_status,"COMPLETED");
 assert.throws(()=>logInput.parse({...message,comment:"not a call"}));
 for(const comment of ["   ","a".repeat(2001),"hello\0world",32])assert.throws(()=>logInput.parse({...call,comment}));
});
test("manual call on an email task preserves its type, comment and one confirmed trial across retries",async t=>{
 const x=await setup(t);
 Object.assign(x.t1,{type:"EMAIL",insights:true,subject:"Reply to the hiring team"});
 const input={...call,comment:"No answer on the direct line"};
 assert.equal((await x.post(input,accepted)).reused,false);
 assert.equal((await x.post(input,accepted)).reused,true);
 await assert.rejects(x.reconcile({...final,outcome:"no_answer",durationSeconds:0}));
 assert.equal(x.count(),1);
 assert.equal(x.record().type,"calls");
 assert.equal(x.record().properties.hs_call_body,input.comment);
 assert.equal((await getTrials(x.t1,x.directory)).attempts,1);
 assert.equal(x.t1.type,"EMAIL");
});
test("a non-call task cannot authorize a manual call after a restriction or reassignment",async t=>{
 const x=await setup(t);
 const source={...x.t1,type:"TODO",insights:true};
 for(const patch of [{insights:false},{owner:"daniel"},{doNotContact:true},{workspaceChannels:{call:{key:"paused"}}},
   {subject:"Follow-up · Wrong number · Verify alternate before calling"}]){
   await assert.rejects(logActivity("marita",call,{crm:x.crm,directory:x.directory,lookup:async()=>({...source,...patch})}),/Refresh the queue/);
 }
 assert.equal(x.count(),0);
});
test("a missing or unreadable call comment field never causes silent loss",async t=>{
 const x=await setup(t);
 x.crm.getPropertyDefinitions=async(_,fields)=>fields.filter(f=>f!=="hs_call_body").map(name=>({name,type:"string"}));
 await assert.rejects(x.post({...call,comment:"Tomorrow morning"}),/cannot accept/);
 assert.equal(x.count(),0);
 await x.post(call);
 assert.equal(x.record().properties.hs_call_body,undefined);
 const y=await setup(t);
 const read=y.crm.readActivity;
 y.crm.readActivity=async()=>{const r=await read();return {...r,properties:{...r.properties,hs_call_body:""}}};
 await assert.rejects(y.post({...call,comment:"Preserve this"}),/verify/);
 assert.equal(y.count(),1);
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

test("verified calls preserve the actual provider start, duration and canonical dial destination",async t=>{
 for(const [outcome,status,duration] of [["connected","COMPLETED",32.5],["busy","BUSY",0],["no_answer","NO_ANSWER",0]]) {
   const x=await setup(t);
   const result={...final,outcome,durationSeconds:duration};
   const snapshot={...x.t1,phone:"+966 50 000 0000"};
   assert.equal((await x.reconcile(result,snapshot)).reused,false);
   const p=x.record().properties;
   assert.equal(p.hs_timestamp,new Date(final.time).toISOString());
   assert.equal(p.hs_call_duration,String(duration*1000));
   assert.equal(p.hs_call_to_number,"+966500000000");
   assert.equal(p.hs_call_status,status);
   assert.equal(p.hubspot_owner_id,"31644369");
   assert.equal((await x.reconcile(result)).reused,true);
   await assert.rejects(x.post({...call,outcome}));
   assert.equal(x.count(),1);
 }
});

test("manual and verified logging share the same journal and never accept a public timestamp",async t=>{
 for (const patch of [{time:accepted},{durationSeconds:1},{hs_timestamp:accepted},{verified:true}]) {
   assert.throws(()=>logInput.parse({...call,...patch}));
 }
 const x=await setup(t);
 await x.post(call);
 await assert.rejects(x.reconcile({...final,outcome:"no_answer",durationSeconds:0}));
 assert.equal(x.count(),1);
 const y=await setup(t);
 await Promise.allSettled([y.post(call),y.reconcile()]);
 assert.equal(y.count(),1);
});

test("production reconciliation requires the original sealed provider receipt throughout the write",async t=>{
 const x=await setup(t);
 const saved=process.env;
 t.after(()=>{process.env=saved;});
 process.env={...saved,SDR_WORKSPACE_DIR:x.directory,DEMO_MODE:"false",MAQSAM_ACCESS_KEY:"mock",
   MAQSAM_ACCESS_SECRET:"mock",MAQSAM_BASIC_AUTH:"",MAQSAM_TARGET_AGENT_EMAIL:"mock@example.invalid"};
 t.mock.method(Date,"now",()=>time);
 const fetchImpl=async()=>Response.json({message:"success",call:{referenceId:"test-call"}});
 const {owner,id:taskId,phone,contactId,companyId}=x.t1;
 assert.equal(await dialWorkspaceTask({owner,taskId,phone,contactId,companyId},
   {lookup:async()=>({...x.t1,insights:true}),actor:()=>owner,fetchImpl}),"accepted");
 const path=join(x.directory,"marita.dial");
 const original=await readFile(path,"utf8");
 const legacy=JSON.parse(original);
 delete legacy.sealed;
 const reconcile=extra=>x.reconcile({time,outcome:"busy",durationSeconds:0},undefined,{receipt:undefined,...extra});
 await writeFile(path,JSON.stringify(legacy));
 await assert.rejects(reconcile(),/verified call/);
 await writeFile(path,original);
 await assert.rejects(reconcile({lookup:async()=>{await writeFile(path,JSON.stringify(legacy));return x.t1;}}),/verified call/);
 assert.equal(x.count(),0);
 await writeFile(path,original);
 assert.equal((await reconcile()).logged,true);
 assert.equal(x.count(),1);
});

test("reject missing or stale dial evidence, unsupported outcomes, ambiguity and provider mismatches",async t=>{
 const x=await setup(t);
 for(const patch of [{outcome:"voicemail"},{outcome:"unknown"},{durationSeconds:-1},{durationSeconds:Infinity},
   {durationSeconds:1800},{time:time+1000},{time:accepted-1_001},{time:accepted+15_001},{time:time-31*60_000},
   {phone:"+966500000001"}]) await assert.rejects(x.reconcile({...final,...patch}));
 for(const receipt of [null,accepted-99_000,time+1,time-31*60_000]) {
   await assert.rejects(x.reconcile(final,undefined,{receipt:()=>receipt}));
 }
 let current=accepted;
 await assert.rejects(x.reconcile(final,undefined,{receipt:()=>current,lookup:async()=>{current+=1000;return x.t1;}}));
 for(const patch of [{phone:"+966500000001"},{phone:"+966500000000 x222"},{doNotContact:undefined},
   {ownershipConflict:true},{owner:"daniel"},{contactId:"99"},{companyId:"99"},{type:"EMAIL"},
   {status:"COMPLETED"},{id:"12"}]){
   await assert.rejects(x.reconcile(final,{...x.t1,...patch}));
   await assert.rejects(x.reconcile(final,undefined,{lookup:async()=>({...x.t1,...patch})}));
 }
 let lookups=0;
 await assert.rejects(x.reconcile(final,undefined,{lookup:async()=>++lookups===1?x.t1:{...x.t1,ownershipConflict:true}}));
 assert.equal(x.count(),0);
});

test("verified calls block conflicting links, incomplete history, overlapping native calls or late CRM import",async t=>{
 const x=await setup(t);
 const original=x.crm.activityIds;
 for(const contacts of [[],["999"],["22","99"]]){
   x.crm.activityIds=async(from,id,to)=>to==="contacts"?contacts:original(from,id,to);
   await assert.rejects(x.reconcile(),/associations/);
 }
 x.crm.activityIds=async(from,id,to)=>to==="companies"?(from==="tasks"?[]:["33","44"]):original(from,id,to);
 await assert.rejects(x.reconcile(),/associations/);
 x.crm.activityIds=async(from,id,to)=>to==="calls"?["18"]:original(from,id,to);
 for(const row of [
   {id:"18",properties:{hs_timestamp:String(accepted-120_000),hs_call_duration:"140000",hs_call_direction:"OUTBOUND"}},
   {id:"18",properties:{hs_timestamp:String(accepted+4000),hs_call_direction:"OUTBOUND"}},
   {id:"18",properties:{hs_timestamp:"invalid",hs_call_direction:"OUTBOUND"}},
   {id:"17",properties:{hs_timestamp:String(accepted-120_000),hs_call_direction:"INBOUND"}},
 ]){
   x.crm.batchRead=async()=>[row];
   await assert.rejects(x.reconcile(),/recent|incomplete/);
 }
 let histories=0;
 x.crm.batchRead=async()=>[];
 x.crm.activityIds=async(from,id,to)=>to==="calls"&&++histories===2?["99"]:original(from,id,to);
 await assert.rejects(x.reconcile(),/history changed/);
 assert.equal(x.count(),0);
});

test("verify stored call timestamp and duration, with no retry after an uncertain create",async t=>{
 for(const patch of [{hs_timestamp:String(time)},{hs_call_duration:"0"}]){
   const x=await setup(t);
   x.crm.readActivity=async()=>({...x.record(),properties:{...x.record().properties,...patch}});
   await assert.rejects(x.reconcile(),/verify/);
   await assert.rejects(x.reconcile(),/verify/);
   assert.equal(x.count(),1);
 }
 const y=await setup(t);
 y.fail();
 await assert.rejects(y.reconcile(),/timeout/);
 await assert.rejects(y.reconcile(),/already attempted/);
 assert.equal(y.count(),1);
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
