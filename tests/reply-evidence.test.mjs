import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readdir,readFile} from "node:fs/promises";
import path from "node:path";
import {tmpdir} from "node:os";
import {hookReport,trackTouch,trackOutcome} from "../src/lib/workspace-hooks.ts";
import {recordTrial,getTrials,updateReplyEvidence} from "../src/lib/workspace-trials.ts";

async function setup(t){
 const root=await mkdtemp(path.join(tmpdir(),"signal-test-"));
 t.after(()=>rm(root,{force:true,recursive:true}));
 const task={owner:"marita",id:"1000",companyId:"6000195941",contactId:"9000366560",phone:"+966500000000"};
 let at=Date.now()-50000;
 t.mock.method(Date,"now",()=>at);
 const send=async(channel="email",body="private synthetic text")=>trackTouch(task.owner,{taskId:task.id,companyId:task.companyId,contactId:task.contactId,body,channel},root);
 const bind=async(channel="email",outcome="reply")=>{
  at+=350;
  const event={companyId:task.companyId,at};
  await recordTrial(task,{id:"reply"+at,kind:"reply",at},root);
  return trackOutcome(task.owner,task.contactId,outcome,channel||undefined,root,undefined,event);
 };
 const set=(value,revision=0,actor="rep",t=task,when=at)=>updateReplyEvidence(t,{value,revision,reviewedAt:when},actor,root);
 return {task,root,send,bind,set,advance:(m)=>{at+=m}};
}
test("a matched reply starts unlabelled, keeps later edits separate from booking and makes no authorization change",async t=>{
 const {task,root,bind,send,set}=await setup(t);
 await send();assert.equal(await bind(),true);
 const initial=await getTrials(task,root);
 assert.deepEqual(initial.evidence,{channel:"email",value:"unknown",revision:0});
 assert.equal((await hookReport(root))[0].evidence.unknown,1);
 assert.equal(await set("example"),true);
 assert.equal(await set("process",0),false);
 assert.equal(await set("process",1,"manager"),true);
 const state=await getTrials({...task,id:"earlier",phone:"+971500000000"},root);
 assert.equal(state.evidence.value,"process");assert.equal(state.replied,true);
 assert.equal(state.evidence.revision,2);
 const [a]=await hookReport(root);
 assert.equal(a.meetings,0);assert.equal(a.positive,0);assert.equal(a.qualified,0);assert.equal(a.replies,1);
 assert.equal(a.evidence.process,1);assert.equal(a.evidence.example,0);assert.equal(a.evidence.unknown,0);
 assert.equal(await set("meeting",2),true);
 assert.equal((await hookReport(root))[0].meetings,0);
 assert.equal(await set("unknown",3),true);
 assert.equal((await getTrials(task,root)).replied,true);
 const dir=path.join(root,"hooks-v1","reply-signals");
 const files=await readdir(dir,{recursive:true,withFileTypes:true});
 const values=await Promise.all(files.filter(d=>d.isFile()).map(d=>readFile(path.join(d.parentPath,d.name),"utf8")));
 assert.match(values.join(""),/manager/);
 assert.doesNotMatch(JSON.stringify([files.map(d=>d.name),values]),/9000366560|6000195941|966500000000|private synthetic/);
});
test("an unknown channel, wrong list, wrong company or stale pause cannot label a later receipt",async t=>{
 const {task,root,bind,send,set,advance}=await setup(t);
 await send();
 assert.equal(await bind(""),false);assert.equal(await set("meeting"),false);
 assert.equal(await bind("whatsapp"),false);assert.equal(await set("process"),false);
 assert.equal(await bind(),true);
 const replyAt=(await getTrials(task,root)).replyAt;
 for(const override of [{owner:"daniel"},{contactId:"111"},{companyId:"44"}]){
   assert.equal(await set("need",0,"rep",{...task,...override}),false);
 }
 assert.equal(await set("not a label"),false);
 advance(1200);await send("email","another message");
 assert.equal(await set("need",0,"rep",task,replyAt),true);
 assert.equal(await bind("email"),true);
 assert.equal(await set("meeting",1,"rep",task,replyAt),false);
 assert.equal(await set("declined"),true);
 const [a]=await hookReport(root);
 assert.equal(a.sent,2);assert.equal(a.replies,2);
 assert.equal(a.evidence.need,1);assert.equal(a.evidence.declined,1);assert.equal(a.evidence.meeting,0);
});
test("only one tab can change a label, old replies cannot be edited after resume, and reporting is optional",async t=>{
 const {task,root,bind,send,set}=await setup(t);
 await send("whatsapp");await bind("whatsapp");
 const results=await Promise.all([set("process"),set("meeting")]);
 assert.equal(results.filter(Boolean).length,1);
 const state=await getTrials(task,root);
 await recordTrial(task,{id:"resume",kind:"resume",at:state.replyAt+1},root);
 assert.equal(await set("declined",1),false);
 const resumed=await getTrials(task,root);
 assert.equal(resumed.evidence,undefined);assert.equal(resumed.replied,false);
 const [a]=await hookReport(root);assert.equal(a.replies,1);
 assert.equal(Object.values(a.evidence).reduce((n,x)=>n+x,0),1);
});

test("a matched send restores the specific agreed example and language without copying contact data",async t=>{
 const {task,root,bind,set,advance}=await setup(t);
 const {rememberDraft}=await import("../src/lib/workspace-hooks.ts");
 const {exampleDraft}=await import("../src/lib/example-draft.ts");
 const sendPack=async(example,lang,companyId,subjectSuffix="")=>{
  const card={...task,companyId,country:"Egypt",company:"Synthetic Retail",firstName:"First"};
  const draft=exampleDraft(card,example,lang);
  await rememberDraft(card,lang,{draft,caseId:example},root);
  await trackTouch(card.owner,{taskId:card.id,companyId:card.companyId,contactId:card.contactId,channel:"email",body:draft.email,subject:draft.subject+subjectSuffix},root);
 };
 await sendPack("retail","ar",task.companyId);
 advance(20);
 await sendPack("refund","en","455553333");
 assert.equal(await bind(),true);
 assert.equal(await set("example"),true);
 const original=await getTrials(task,root);
 assert.deepEqual(original.evidence,{channel:"email",value:"example",revision:1,pack:{example:"retail",language:"ar"}});
 assert.equal((await hookReport(root)).find(r=>r.example==="retail").replies,1);
 assert.equal((await hookReport(root)).find(r=>r.example==="refund").replies,0);
 advance(100);
 await sendPack("site","en",task.companyId," edited");
 assert.deepEqual((await getTrials(task,root)).evidence.pack,original.evidence.pack);
 assert.equal(await bind(),true);
 assert.equal((await getTrials(task,root)).evidence.pack,undefined);
 const dir=path.join(root,"hooks-v1");
 const files=await readdir(dir,{recursive:true,withFileTypes:true});
 const values=await Promise.all(files.filter(d=>d.isFile()).map(d=>readFile(path.join(d.parentPath,d.name),"utf8")));
 assert.doesNotMatch(JSON.stringify([files.map(d=>d.name),values]),/9000366560|6000195941|455553333|966500000000|Synthetic Retail|First|edited"/);
});
test("a reply and meeting for another company cannot borrow a contact's latest send",async t=>{
 const {task,root,bind}=await setup(t);
 const msg={taskId:task.id,companyId:"6677",contactId:task.contactId,channel:"linkedin",body:"Other company only"};
 await trackTouch(task.owner,msg,root);
 assert.equal(await bind("linkedin"),false);
 assert.equal((await getTrials(task,root)).evidence,undefined);
 assert.equal(await trackOutcome(task.owner,task.contactId,"meeting",undefined,root,{id:"567",ownerId:"111",companyId:task.companyId}),false);
 const [r]=await hookReport(root);
 assert.equal(r.meetings,0);assert.equal(r.replies,0);
 assert.equal(await trackOutcome(task.owner,task.contactId,"meeting",undefined,root,{id:"568",ownerId:"111",companyId:"6677"}),true);
});
test("an unscoped legacy message never supplies a fresh company-specific match", async t=>{
 const {task,root,bind}=await setup(t);
 await trackTouch(task.owner,{taskId:task.id,contactId:task.contactId,channel:"email",body:"Legacy"},root);
 assert.equal(await bind(),false);
 assert.equal((await getTrials(task,root)).evidence,undefined);
});


test("a different task cannot unpause an updated label, an explicit decline or a price-only request",async t=>{
 const {reviewedResume}=await import("../src/lib/workspace-trials.ts");
 const {task,root,send,bind,set}=await setup(t);
 await send();assert.equal(await bind(),true);
 const original=await getTrials(task,root);
 const other={...task,id:"9200",phone:"+971500000011"};
 const resume=revision=>reviewedResume(other,{reviewedAt:original.replyAt,revision},"manager",root);
 assert.equal(await set("price"),true);
 for(const index of [0,undefined,1])assert.equal(await resume(index),false);
 assert.equal((await getTrials(task,root)).replied,true);
 assert.equal(await set("declined",1),true);
 assert.equal(await resume(2),false);
 assert.equal(await set("meeting",2),true);
 assert.equal(await resume(0),false);assert.equal(await resume(2),false);
 assert.equal(await resume(3),true);
 assert.equal((await getTrials(task,root)).replied,false);
 assert.equal((await getTrials(other,root)).replied,false);
 const [r]=await hookReport(root);
 assert.equal(r.evidence.meeting,1);
 assert.equal(r.evidence.price,0);assert.equal(r.meetings,0);
});

test("only one of two competing updates can resume or reclassify the same pause",async t=>{
 const {reviewedResume}=await import("../src/lib/workspace-trials.ts");
 const {task,root,send,bind,set}=await setup(t);
 await send();await bind();
 const {replyAt}=await getTrials(task,root);
 const [label,resume]=await Promise.all([set("declined"),reviewedResume(task,{reviewedAt:replyAt,revision:0},"rep",root)]);
 assert.notEqual(label,resume);
 const current=await getTrials(task,root);
 assert.equal(current.replied,label);
 if(label)assert.equal(current.evidence.value,"declined");
});

test("an unreadable reply stays paused and cannot be treated like an unlabelled reply",async t=>{
 const {reviewedResume}=await import("../src/lib/workspace-trials.ts");
 const {writeFile}=await import("node:fs/promises");
 const {task,root,send,bind,set}=await setup(t);
 await send();await bind();await set("price");
 const dir=path.join(root,"hooks-v1","reply-signals","labels");
 const receipt=(await readdir(dir))[0];
 await writeFile(path.join(dir,receipt,"000001"),"{}");
 const value=await getTrials(task,root);
 assert.equal(value.replied,true);assert.equal(value.evidenceUnavailable,true);
 assert.equal(await reviewedResume(task,{reviewedAt:value.replyAt},"manager",root),false);
 assert.equal((await getTrials(task,root)).replied,true);
});

test("two task tabs create one shared pause and a stale report cannot replace a reviewed restriction",async t=>{
 const {openReply,reviewedResume}=await import("../src/lib/workspace-trials.ts");
 const {task,root,send,advance}=await setup(t);
 await send();
 const other={...task,id:"9400",phone:"+96555000001"};
 advance(250);
 const starts=await Promise.all([openReply(task,root),openReply(other,root),openReply(task,root)]);
 assert.equal(starts.filter(Boolean).length,1);
 const at=starts.find(Boolean);
 assert.equal((await getTrials(other,root)).replyAt,at);
 await trackOutcome(task.owner,task.contactId,"reply","email",root,undefined,{companyId:task.companyId,at});
 assert.equal(await updateReplyEvidence(task,{reviewedAt:at,revision:0,value:"price"},"rep",root),true);
 advance(1500);
 assert.equal(await openReply(other,root),undefined);
 const r=await getTrials(other,root);assert.equal(r.replyAt,at);
 assert.equal(r.evidence.value,"price");
 assert.equal(await updateReplyEvidence(task,{reviewedAt:at,revision:1,value:"process"},"rep",root),true);
 assert.equal(await reviewedResume(other,{reviewedAt:at,revision:2},"manager",root),true);
 const latest=await openReply(task,root);
 assert.equal(latest>at,true);assert.equal((await getTrials(other,root)).replyAt,latest);
 assert.equal(await reviewedResume(other,{reviewedAt:at,revision:2},"manager",root),false);
 assert.equal((await getTrials(other,root)).replied,true);
 assert.equal(await reviewedResume(task,{reviewedAt:latest},"rep",root),true);
 // Two consecutive actions within a single clock tick are still distinct.
 assert.equal((await openReply(task,root))>latest,true);
});
