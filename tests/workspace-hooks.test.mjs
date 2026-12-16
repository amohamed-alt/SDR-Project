import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {rememberDraft,trackTouch,trackOutcome,hookReport} from "../src/lib/workspace-hooks.ts";

test("only confirmed sends earn credit, same contact, channel and owner, latest touch, unique outcome",async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),"hook-test-"));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const task={owner:"marita",id:"3",contactId:"4",country:"Egypt",sector:"education"};
 const draft={email:"Interview\nMarita\nTalentera",subject:"sample",linkedin:"bulletin",whatsapp:"hello",call:"hi"};
 await rememberDraft(task,"en",{angle:1,draft,localChannels:["whatsapp"]},dir);
 assert.equal((await hookReport(dir)).length,0);
 const send={taskId:"3",contactId:"4",channel:"email",body:"Interview\nAbdullah\nTalentera",subject:"sample"};
 await trackTouch(task.owner,send,dir);
 await trackTouch(task.owner,send,dir);
 await trackTouch(task.owner,{...send,channel:"whatsapp",body:"hello"},dir);
 assert.equal(await trackOutcome("daniel","4","positive","email",dir),false);
 assert.equal(await trackOutcome("marita","5","positive","email",dir),false);
 assert.equal(await trackOutcome("marita","4","positive","email",dir),true);
 await trackOutcome("marita","4","reply","email",dir);
 await trackOutcome("marita","4","meeting","email",dir);
 const rows=await hookReport(dir);
 const email=rows.find(r=>r.channel==="email");
 assert.deepEqual([email.sent,email.replies,email.positive,email.meetings,email.label],[1,1,1,1,"A strong runner-up"]);
 assert.equal(rows.find(r=>r.channel==="whatsapp").label,"Edited or local");
 assert.equal(rows.find(r=>r.channel==="whatsapp").replies,0);
 assert.doesNotMatch(JSON.stringify(rows),/Interview|hello|sample|Abdullah|contactId/);
});

test("edited subject cannot be credited to an AI variant and scheduling does not invent a reply",async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),"hook-test-"));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const task={owner:"daniel",id:"3",contactId:"4",country:"Qatar"};
 const draft={email:"Body",subject:"Original",call:"Call",linkedin:"post",whatsapp:"message"};
 await rememberDraft(task,"en",{draft,angle:0},dir);
 await trackTouch("daniel",{taskId:"3",contactId:"4",channel:"email",body:"Body",subject:"Edited"},dir);
 await trackOutcome("daniel","4","meeting",undefined,dir);
 const [s]=await hookReport(dir);
 assert.deepEqual([s.label,s.replies,s.meetings],["Edited or local",0,1]);
});

test("only confirmed, elapsed, associated meetings count as held and late or missing outcomes stay visible",async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),"hook-status-"));
 const env={GOOGLE_TOKEN_ENCRYPTION_KEY:process.env.GOOGLE_TOKEN_ENCRYPTION_KEY,DEMO_MODE:process.env.DEMO_MODE};
 Object.assign(process.env,{GOOGLE_TOKEN_ENCRYPTION_KEY:"3".repeat(64),DEMO_MODE:"false"});
 t.after(async()=>{for(const [k,v] of Object.entries(env))if(v===undefined)delete process.env[k];else process.env[k]=v;
   await rm(dir,{recursive:true,force:true})});
 const reportTime=Date.now(),then=reportTime-3600000;
 t.mock.method(Date,"now",()=>reportTime-86400000);
 const codes=["COMPLETED","SCHEDULED","NO_SHOW","COMPLETED","SCHEDULED","CANCELED","RESCHEDULED","COMPLETED","COMPLETED"];
 const meetings=codes.map((status,i)=>({id:"912345670"+i,properties:{hs_meeting_outcome:status,
  hs_meeting_end_time:new Date([3,4].includes(i)?reportTime+86400000:then).toISOString(),
  hubspot_owner_id:i===7?"100":"900"}}));
 const crm={
  batchRead:async (kind,ids,fields)=>{
   assert.equal(kind,"meetings");assert.equal(ids.length,9);
   assert.ok(!fields.some(s=>s.includes("body")||s.includes("notes")));
   return meetings.filter(m=>ids.includes(m.id));
  },
  readAssociations:async (kind,to,ids)=>{
    assert.equal(kind,"meetings");assert.equal(to,"contacts");
    return new Map(ids.map(id=>[id,[id.endsWith("8")?"999":"71"+id.at(-1)]]));
  }
 };
 for(const [i,row] of meetings.entries()){
    const contactId="71"+i;
    await trackTouch("marita",{taskId:"90"+i,contactId,body:"Private text",channel:"email",subject:"Sample"},dir);
    for(let j=0;j<2;j++)assert.ok(await trackOutcome("marita",contactId,"meeting",undefined,dir,{id:row.id,ownerId:"900"}));
 }
 Date.now.mock.mockImplementation(()=>reportTime);
 const [report]=await hookReport(dir,crm);
 assert.equal(report.meetings,9);
 assert.equal(report.replies,0);
 assert.deepEqual([report.held,report.upcoming,report.noShows,report.changed,report.unverified],[1,1,1,2,4]);
 const {readFile,readdir}=await import("node:fs/promises");
 const folder=path.join(dir,"hooks-v1","outcomes");
 for(const f of await readdir(folder))assert.doesNotMatch(f+await readFile(path.join(folder,f),"utf8"),/912345670|Private text/);
 assert.doesNotMatch(JSON.stringify(report),/912345670|Private text/);
 const [missing]=await hookReport(dir,{...crm,batchRead:async()=>{throw Error("timeout")}});
 assert.deepEqual([missing.held,missing.unverified,missing.meetings],[0,9,9]);
 assert.deepEqual(await hookReport(dir,crm,true),[]);
});

test("duplicate acknowledgments cannot bump a previous message above a later touch or claim a stale reply",async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),"hook-latest-"));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 t.mock.method(Date,"now",()=>1790000000000);
 const send={contactId:"17",taskId:"202",channel:"email",body:"First",subject:"My sample"};
 await trackTouch("daniel",send,dir);
 Date.now.mock.mockImplementation(()=>1790000002000);
 const current={...send,taskId:"203",body:"Second"};
 await rememberDraft({id:"203",contactId:"17",owner:"daniel",country:"Egypt"},"en",{angle:1,draft:{...current,email:current.body,call:"",whatsapp:"",linkedin:""}},dir);
 await trackTouch("daniel",current,dir);
 await trackTouch("daniel",send,dir);
 assert.ok(await trackOutcome("daniel","17","positive","email",dir));
 const rows=await hookReport(dir);
 assert.equal(rows.find(r=>r.label==="Edited or local").positive,0);
 assert.equal(rows.find(r=>r.label!=="Edited or local").positive,1);
 Date.now.mock.mockImplementation(()=>1790000002000+15*86400000);
 assert.equal(await trackOutcome("daniel","17","meeting","email",dir),false);
 assert.equal((await hookReport(dir,undefined,true)).length,2);
});

test("separate confirmed reply-first and meeting asks including a manager signature, with no text saved",async t=>{
 const {replyDraft}=await import("../src/lib/draft-asks.ts");
 const {templates,withSender}=await import("../src/lib/outreach-copy.ts");
 const dir=await mkdtemp(path.join(os.tmpdir(),"hook-intent-"));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const task={owner:"marita",id:"30",contactId:"40",company:"Brisk Company",firstName:"Zahra",country:"Saudi Arabia",sector:"retail"};
 const draft=templates(task,"en"),cold=replyDraft(task,"en",draft);
 await rememberDraft(task,"en",{angle:2,draft},dir);
 for(const d of [cold,draft]){
   const email=withSender(d,task.owner,"en","abdullah").email;
   await trackTouch(task.owner,{taskId:"30",contactId:"40",channel:"email",body:email,subject:d.subject},dir);
 }
 const rows=await hookReport(dir);
 assert.deepEqual(rows.map(row=>row.label).sort(),["One invitation · Meeting","One invitation · Reply"]);
 assert.doesNotMatch(JSON.stringify(rows),/Brisk|Zahra|Abdullah/);
});

test("a booking retry cannot jump to a later touch or claim a phone-first meeting retroactively",async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),"booking-retry-"));t.after(()=>rm(dir,{recursive:true,force:true}));
 let now=Date.now();t.mock.method(Date,"now",()=>now);
 const book=(id,contact)=>trackOutcome("marita",contact,"meeting",undefined,dir,{id,ownerId:"1601"});
 const touch=(contact,channel)=>trackTouch("marita",{channel,contactId:contact,taskId:"123",body:"private test"},dir);
 await touch("50","email");
 assert.equal(await book("8000100","50"),true);
 assert.equal(await book("8000101","51"),false);
 now+=20*60000;
 await touch("50","linkedin");await touch("51","whatsapp");
 await book("8000100","50");await book("8000101","51");
 const rows=await hookReport(dir);
 assert.equal(rows.find(x=>x.channel==="email").meetings,1);
 assert.equal(rows.find(x=>x.channel==="linkedin").meetings,0);
 assert.equal(rows.find(x=>x.channel==="whatsapp").meetings,0);
});
test("group by known example and operator, distinguish repeated sends from distinct people without content",async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),"hook-authorship-"));t.after(()=>rm(dir,{recursive:true,force:true}));
 const {exampleDraft}=await import("../src/lib/example-draft.ts");
 const base={owner:"daniel",country:"Egypt",firstName:"Omar",company:"Unknown business",sector:"unknown"};
 for(const [id,cid,caseId,delegated] of [["50","31","refund",false],["51","31","refund",false],["52","32","refund",false],
    ["53","31","transfer",false],["54","32","transfer",true]]){
   const task={...base,id,contactId:cid};
   const draft=exampleDraft(task,caseId,"en");
   await rememberDraft(task,"en",{angle:0,caseId,draft},dir);
   await trackTouch("daniel",{contactId:cid,taskId:id,channel:"email",subject:draft.subject,body:draft.email},dir,delegated);
 }
 const rows=await hookReport(dir);
 assert.equal(rows.length,3);
 const a=rows.find(r=>r.example==="refund");
 assert.equal(a.sent,3);assert.equal(a.people,2);
 assert.equal(rows.filter(r=>r.operator==="manager").length,1);
 assert.doesNotMatch(JSON.stringify(rows),/Omar|Unknown business|bank|رسالة|@[a-z]/);
});

test("a reply with no channel cannot credit the last message and unlinked contacts are counted once on each list",async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),"unmatched-reply-"));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const start=Date.now();t.mock.method(Date,"now",()=>start);
 const {unmatchedReplies}=await import("../src/lib/workspace-hooks.ts");
 await trackTouch("daniel",{taskId:"3",contactId:"100",channel:"email",body:"Test message"},dir);
 const unknown=()=>trackOutcome("daniel","100","positive",undefined,dir);
 assert.equal(await unknown(),false);assert.equal(await unknown(),false);
 assert.equal(await trackOutcome("daniel","100","reply","whatsapp",dir),false);
 assert.equal(await trackOutcome("marita","200","reply","linkedin",dir),false);
 assert.deepEqual(await unmatchedReplies(dir),{unknown:1,noSend:1,people:2});
 assert.equal((await hookReport(dir))[0].positive,0);
 assert.equal((await hookReport(dir))[0].replies,0);
 assert.equal(await trackOutcome("daniel","100","reply","email",dir),true);
 assert.equal((await hookReport(dir))[0].replies,1);
 Date.now.mock.mockImplementation(()=>start+31*86400000);
 assert.deepEqual(await unmatchedReplies(dir),{unknown:0,noSend:0,people:0});
});

test("only the confirmed body with its generated ask earns that angle, including a suggested talk track",async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),"hook-asked-"));t.after(()=>rm(dir,{recursive:true,force:true}));
 const {exampleDraft}=await import("../src/lib/example-draft.ts"),{replyDraft}=await import("../src/lib/draft-asks.ts");
 const task={id:"151",contactId:"92",owner:"daniel",firstName:"Omar",country:"United Arab Emirates"};
 const draft=exampleDraft(task,"analytics","en"),questions={email:"Which figure should the graduate check first?"};
 const sender={taskId:task.id,contactId:task.contactId,channel:"email",subject:draft.subject};
 const reply=replyDraft(task,"en",draft,questions,"analytics");
 await rememberDraft(task,"en",{draft,angle:2,questions,suggestedExample:"analytics",source:{kind:"graduates"},newsChannels:["whatsapp"]},dir);
 for(const body of [reply.email,reply.email.replace("figure","report")])await trackTouch(task.owner,{...sender,body},dir);
 await trackTouch(task.owner,{...sender,channel:"whatsapp",body:reply.whatsapp},dir);
 const report=await hookReport(dir);
 const matched=report.find(r=>r.example==="analytics"&&r.channel==="email");
 assert.ok(matched);assert.equal(matched.sent,1);assert.match(matched.label,/Reply/);assert.equal(matched.news,true);
 assert.equal(report.filter(r=>r.label==="Edited or local").length,2);
 assert.doesNotMatch(JSON.stringify(report),/Omar|graduate check|Which figure/);
});

test("one recorded send uses all companies before filtering rows, with no identity or text in the report",async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),"hook-coverage-"));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const {readFile,readdir}=await import("node:fs/promises");
 const day=86_400_000,now=Date.parse("2026-12-16T10:00:00Z");
 let at=now;
 t.mock.method(Date,"now",()=>at);
 const send=async(days,owner,contactId,companyId,channel="email",delegate=false)=>{
   at=now-day*days;
   const taskId="33"+contactId;
   const m={taskId,contactId,companyId,channel,subject:"Private billing question",body:"Private hiring text"};
   await trackTouch(owner,m,dir,delegate);
   await trackTouch(owner,m,dir,delegate);
 };
 await send(75,"daniel","11101","980654300");
 await send(33,"marita","11102","980654301","whatsapp");
 await send(28,"daniel","11103","980654301");
 await send(25,"daniel","11104","980654302");
 assert.equal(await trackOutcome("daniel","11104","positive","email",dir,undefined,{companyId:"980654302",at}),true);
 await send(19,"daniel","11105","980654303");
 await send(19,"daniel","11106","980654303");
 await send(16,"daniel","11107","980654304");
 await send(7,"marita","11108","980654304","linkedin",true);
 await send(6,"daniel","11109","980654305");
 at=now;
 const crm={batchRead:async()=>{throw Error("No contact lookup")},readAssociations:async()=>{throw Error("No contact lookup")}};
 const mature=await hookReport(dir,crm,true);
 assert.equal(mature.length,1);
 assert.deepEqual(mature[0].companies,{known:4,single:1,overlap:4,unknown:0,incomplete:0});
 assert.equal(mature[0].sent,5);
 const all=await hookReport(dir,crm);
 assert.deepEqual(all.find(x=>x.owner==="daniel").companies,{known:5,single:1,overlap:4,unknown:0,incomplete:1});
 assert.equal(all.find(x=>x.operator==="manager").companies.overlap,1);
 const solo=await hookReport(dir,crm,false,true);
 assert.equal(solo.length,1);
 assert.deepEqual([solo[0].sent,solo[0].fullWindow,solo[0].people,solo[0].replies,solo[0].positive],[1,1,1,1,1]);
 assert.doesNotMatch(JSON.stringify({all,mature,solo}),/9806543|1110|Private|account|firm|[a-f\d]{64}/u);
 const folder=path.join(dir,"hooks-v1","sent");
 for(const file of await readdir(folder)){
   assert.doesNotMatch(await readFile(path.join(folder,file),"utf8"),/9806543\d\d|Private|contactId|companyId/);
 }
 await send(22,"marita","11110",undefined,"whatsapp");
 at=now;
 const unknown=await hookReport(dir);
 assert.equal(unknown.find(x=>x.owner==="daniel").companies.unknown,2);
 assert.equal(unknown.find(x=>x.channel==="whatsapp").companies.unknown,1);
 assert.deepEqual(await hookReport(dir,undefined,false,true),[]);
});
