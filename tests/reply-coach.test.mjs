import {test} from "node:test";
import assert from "node:assert/strict";
import {choices,proposeLine} from "../src/lib/reply-coach.ts";
import {invitationHeld,reviewHold} from "../src/lib/reply-options.ts";
import {canInvite} from "../src/lib/workspace-scheduler.ts";

test("rehearsal follows the rep label. A price request, decline or request for one example is never a meeting",()=>{
 const task={status:"NOT_STARTED",owner:"marita",contactId:"33",email:"sales@example.invalid",doNotContact:false};
 for(const value of ["example","price","declined"]){
  assert.equal(invitationHeld(value),true);
  assert.equal(canInvite({...task,trials:{replied:true,evidence:{value}}},"marita","33",task.email),false);
 }
 assert.equal(canInvite({...task,trials:{replied:true,evidence:{value:"meeting"}}},"marita","33",task.email),true);
 assert.equal(canInvite({...task,trials:{replied:true,evidenceUnavailable:true}},"marita","33",task.email),false);
 assert.equal(reviewHold("price"),true);assert.equal(reviewHold("declined"),true);
 for(const k of ["example","need","process","meeting","unknown"])assert.equal(reviewHold(k),false);
 for(const status of ["price","declined","example","unknown","meeting",undefined]){
  assert.equal(proposeLine("daniel",status,"workflow","en","Egypt","refund"),null);
 }
});

test("an existing workflow is a fact, not a gap or an invitation",()=>{
 for(const owner of ["marita","daniel"])for(const lang of ["ar","en"])for(const market of ["Egypt","UAE","Saudi Arabia","Qatar"]){
  for(const {id} of choices(owner)){
   const a=proposeLine(owner,"process",id,lang,market,"refund");
   const b=proposeLine(owner,"need",id,lang,market,"refund");
   for(const v of [a,b]){
    assert.ok(v?.length>16&&v.length<=270,v);
    assert.doesNotMatch(v,/https?:|@|best in|already work|our clients|verified|guarantee|مضمون|نضمن|بتاع عميل|integrat|pass.fai|SAP|HubSpot|سعر|quote|\d/iu);
    assert.doesNotMatch(v,lang==="ar"?/[a-z]/i:/[\u0600-\u06ff]/u);
   }
   assert.doesNotMatch(a,/[?؟]|ten minutes|demo|call you|invite|نتقابل|دقايق|اجتماع/iu);
   assert.equal(b.match(/[?؟]/gu)?.length,1);
   assert.match(b,/ten minutes|عشر دقايق|عشر دقائق/i);
   assert.notEqual(a,b);
  }
 }
 assert.match(proposeLine("daniel","need","handover","ar","Egypt","refund"),/الشيفت/);
 assert.match(proposeLine("marita","need","workflow","en","Saudi Arabia","retail"),/screen|interview|branch/i);
 assert.notEqual(proposeLine("marita","need","workflow","en","UAE","retail"),proposeLine("marita","need","workflow","en","UAE","analytics"));
 assert.equal(proposeLine("daniel","need","bad","ar","UAE","refund"),null);
});

test("handover replies separate an acknowledgement from an offer tied to a concrete problem",()=>{
 for(const owner of ["daniel","marita"]){
  const say=(sig,lang="en",country="Egypt")=>proposeLine(owner,sig,"handover",lang,country,"refund");
  assert.doesNotMatch(say("process"),/you.r[ea] covered|you already|could get|gap|missing|recommend|should/i);
  assert.match(say("process"),/thanks|thank you/i);
  assert.match(say("need"),owner==="daniel"?/time.*shift|shift.*time/i:/three lines|three-line/i);
  assert.notEqual(say("need","ar","Egypt"),say("need","ar","Saudi Arabia"));
  assert.notEqual(say("need","ar","Qatar"),say("need","ar","Egypt"));
  assert.notEqual(say("need","ar","Jordan"),say("need","ar","Saudi Arabia"));
  assert.match(say("process","ar","Egypt"),/شكر/);
  assert.doesNotMatch(say("process","ar","Egypt"),/متغطيين|عندكم مشكلة|عندكم فجوة/);
 }
});
