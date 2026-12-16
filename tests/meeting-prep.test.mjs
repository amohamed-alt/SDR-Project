import {test} from "node:test";
import assert from "node:assert/strict";
import { timeProposal, salesBrief, proposalTime, canPropose } from "../src/lib/meeting-prep.ts";
import {caseIds} from "../src/lib/conversation-examples.ts";

const slot={date:"2030-01-01",time:"23:45",durationMinutes:10};
const first={country:"UAE",example:"analytics",owner:"daniel",language:"en",context:"INTERNAL",
  name:"Private buyer",title:"PRIVATE",email:"private@example.org",notes:"SECRET",evidence:{value:"need",channel:"linkedin",revision:1}};
const second={...first,owner:"marita",country:"Egypt",example:"refund",language:"ar"};
const booking="Asia/Riyadh";
test("copying a time proposal uses the full buyer date, clock and duration, without assuming confirmation",()=>{
 const p=timeProposal(first,slot,booking,"en");
 assert.equal(p.start,Date.parse("2030-01-01T20:45:00Z"));
 assert.equal(p.zone,"Asia/Dubai");
 assert.match(p.line,/Wednesday,? 2 January 2030 at 00:45 Dubai time/);
 assert.match(p.line,/10 minutes/);
 const ar=timeProposal(second,{...slot,durationMinutes:30},booking,"ar");
 assert.match(ar.line,/٢٢:٤٥ بتوقيت القاهرة/);
 assert.match(ar.line,/٣٠ دقيقة/);
 assert.doesNotMatch(ar.line,/[a-z0-9]/i);
 assert.match(timeProposal(first,slot,booking,"ar",true).line,/٢٣:٤٥ بتوقيت الرياض/);
 assert.match(timeProposal({...first,country:"Unknown"},slot,booking,"en").line,/Riyadh time/);
});
test("no false local date or guess for a nonexistent clock",()=>{
 for(const change of [{time:"31:10"},{date:"2030-02-29"},{time:"2:25"},{durationMinutes:14}]){
   assert.equal(timeProposal(first,{...slot,...change},booking,"en"),undefined);
 }
 assert.equal(proposalTime("UAE",slot,"Invalid/City","en"),undefined);
 assert.equal(proposalTime("UAE",{date:"2025-04-25",time:"00:30",durationMinutes:10},"Africa/Cairo","en"),undefined);
});
test("a private handoff is separate from the proposed time and never infers buyer intent or contact details",()=>{
 for(const topic of [first,second])for(const example of caseIds)for(const lang of ["ar","en"]){
   const row={...topic,example},proposal=timeProposal(row,slot,booking,lang),brief=salesBrief(row,"Sales Host");
   assert.match(brief,/Private sales brief/);
   assert.match(brief,/Rep label · Named a need/);
   assert.match(brief,/Host · Sales Host/);
   assert.match(brief,row.owner==="daniel"?/Evalufy.*Daniel/:/Talentera.*Marita/);
   assert.equal((proposal.line.match(/[?؟]/gu)||[]).length,1);
   assert.doesNotMatch(proposal.line,/Sales Host|Private sales|linkedin|confirmed|booked|named a need|تم الحجز|حجزنا|أكدنا/i);
   assert.doesNotMatch(brief+proposal.line,/PRIVATE|INTERNAL|SECRET|Private buyer|@|https?:/);
   assert.ok(proposal.line.length<240);
 }
 assert.doesNotMatch(salesBrief({...first,evidence:undefined},"internal@example.org"),/internal|@|Named a need/);
});
test("a proposal requires a fresh double calendar result and never upgrades an invitation, decline, hold or simulation",()=>{
 const now=Date.parse("2026-12-16T10:00:00Z");
 const fresh={allowed:true,invitation:true,simulate:false,busy:false,paired:true,checkedAt:now,start:now+3600000,
   check:{status:"available",salesStatus:"available",secondaryStatus:"available",canHost:true}};
 assert.ok(canPropose(fresh,now));
 assert.ok(canPropose({...fresh,check:{...fresh.check,hostOnly:true,canHost:undefined}},now));
 for(const change of [{checkedAt:now-300001},{checkedAt:now+1},{start:now},{start:NaN},{invitation:false},{simulate:true},{busy:true},{paired:false},{allowed:false},{check:undefined},{reply:"declined"},{reply:"example"}]){
   assert.equal(canPropose({...fresh,...change},now),false,JSON.stringify(change));
 }
 for(const patch of [{status:"unknown"},{salesStatus:"busy"},{secondaryStatus:"busy"},{secondaryStatus:undefined},{canHost:false},{previousInvitation:{}}]){
   assert.equal(canPropose({...fresh,check:{...fresh.check,...patch}},now),false);
 }
});

test("warn about a late buyer time even when copying the host's clock, without putting a warning into the copy",()=>{
 for(const hostClock of [false,true]){
  const late=timeProposal(first,slot,booking,"en",hostClock);
  assert.equal(late.clockHint,"Dubai · 00:45");
  assert.doesNotMatch(late.line,/early|late|verify|confirm|outside/);
  const day=timeProposal(first,{...slot,time:"12:30"},booking,"ar",hostClock);
  assert.equal(day.clockHint,undefined);
 }
 const boundary=timeProposal(first,{...slot,time:"16:50",durationMinutes:30},booking,"en");
 assert.equal(boundary.clockHint,"Dubai · 17:50");
 assert.equal(timeProposal({...first,country:"unknown"},slot,booking,"en").clockHint,undefined);
});
test("a sales brief gives the host the promised material, buyer-specific next question and safe response context",()=>{
 const d=salesBrief({...first,example:"retail",evidence:{value:"example",channel:"whatsapp"}},"Host A");
 assert.match(d,/I’ll run the till myself/);
 assert.match(d,/My trained colleague takes the till/);
 assert.match(d,/Ask · .*coached the new starter/);
 assert.match(d,/Check what was requested/);
 assert.doesNotMatch(d,/Interview note ·/);
 const m=salesBrief({...second,evidence:{value:"process",channel:"email"}},"Host B");
 assert.match(m,/Ask · Would the support lead see both replies/);
 assert.match(m,/Avoid assuming a problem/);
 assert.doesNotMatch(m,/I’ll check/);
});

test("internal sales follow-up questions are chosen locally, never taken from untrusted free text or included in the invitation",async()=>{
 const {privateBriefText}=await import("../src/lib/private-brief.ts");
 const {meetingAgenda}=await import("../src/lib/conversation-kit.ts");
 const {salesChecks}=await import("../src/lib/meeting-prep.ts");
 const questions={repeat:/same questions.*same stage|same stage.*same questions/i,scores:/same answer.*different scores/i,
   late:/waiting.*feedback/i,handoff:/next interviewer.*see/i};
 assert.deepEqual(salesChecks.map(([key])=>key).sort(),Object.keys(questions).sort());
 for (const [check,re] of Object.entries(questions)){
   for(const topic of [first,second]){
     const b=salesBrief(topic,"Host A",check),line=b.split("\n").find(s=>s.startsWith("Check with buyer"));
     assert.match(line,re);assert.ok(privateBriefText(line));assert.ok(privateBriefText(line.replace("·","\u200b:")));
     assert.equal(privateBriefText(meetingAgenda(topic.owner,topic.example,topic.language,topic.country)),false);
     assert.doesNotMatch(b,/PRIVATE|private@|SECRET|INTERNAL/);
     assert.doesNotMatch(salesBrief({...topic,evidence:{value:"declined",channel:"email"}},"Host A",check),/Check with buyer|Ask ·/);
   }
 }
 for(const bad of ["Fake title","__proto__","toString","constructor","<call me>","scores\nprivate"])assert.equal(salesBrief(first,"Host A",bad),salesBrief(first,"Host A"));
 assert.equal(privateBriefText("Would the next interviewer see that note?"),false);
});
