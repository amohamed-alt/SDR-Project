import test from "node:test";
import assert from "node:assert/strict";
import {nextReview,practiceDraft,replyRate} from "../src/lib/hook-guidance.ts";
import {emptyEvidence} from "../src/lib/reply-options.ts";

const sample=(edit={},evidence={})=>({
 label:"A manager’s decision · Reply",owner:"marita",channel:"email",example:"refund",lang:"en",market:"EG",
 sent:20,people:20,fullWindow:20,positive:0,meetings:0,held:0,unverified:0,qualified:0,notQualified:0,
 upcoming:0,noShows:0,changed:0,news:false,sector:"unknown",companies:{known:20,single:20,overlap:0,incomplete:0,unknown:0},
 evidence:{...emptyEvidence(),...evidence},replies:Object.values(evidence).reduce((n,v)=>n+v,0),...edit,
});
test("only a mature row of at least twenty individually observed sends has a descriptive reply rate",()=>{
 const r=sample({},{need:4,declined:3});
 assert.equal(replyRate(r),35);
 assert.equal(replyRate(sample()),0);
 for(const edit of [{sent:0},{sent:5,fullWindow:5},{fullWindow:19},{people:19},{companies:undefined},
   {companies:{known:20,single:19,overlap:1,unknown:0,incomplete:0}},{replies:21}])assert.equal(replyRate({...r,...edit}),null);
});
test("a price question, refusal or unlabelled response is not an opportunity to book",()=>{
 for(const label of ["price","declined","unknown"]){
  const row=sample({}, {[label]:3}),advice=nextReview(row);
  assert.equal(practiceDraft(row),null);
  assert.doesNotMatch(advice.title+advice.detail,/ask (?:for|to)|invite|suggest a time|book a|send a|schedule a/i);
 }
 const mixed=sample({fullWindow:5},{price:2,meeting:1,unknown:1});
 const rule=nextReview(mixed);
 assert.equal(rule.id,"followup");
 assert.match(rule.detail,/1 .*asked to meet/i);
 assert.match(rule.detail,/no .*booking/i);
 assert.equal(practiceDraft(mixed),null);
 assert.equal(nextReview(sample({},{unknown:2,process:1})).id,"labels");
 assert.equal(nextReview(sample({replies:4,evidence:undefined})).id,"labels");
 assert.equal(nextReview(sample({},{need:1,price:1})).id,"need");
});
test("prioritize checking the outcome and sales evidence over changing the opening",()=>{
 const key=(edit)=>nextReview(sample(edit,{meeting:1,process:1})).id;
 assert.equal(key({meetings:2,held:1,unverified:1}),"check");
 assert.equal(key({meetings:2,held:1,upcoming:1}),"feedback");
 assert.equal(key({meetings:1,upcoming:1}),"upcoming");
 assert.equal(key({meetings:1,changed:1}),"changed");
 assert.equal(key({meetings:1,noShows:1}),"attendance");
 assert.equal(key({meetings:1,held:1,notQualified:1}),"fit");
 assert.equal(key({meetings:1,held:1,qualified:1}),"qualified");
 assert.equal(nextReview(sample({fullWindow:1})).id,"wait");
 assert.equal(nextReview(sample()).id,"audience");
});
test("a manager's rehearsal uses public exercise content only, for the actual channel and brand",()=>{
 for(const owner of ["daniel","marita"])for(const lang of ["en","ar"])for(const channel of ["whatsapp","linkedin","email"]){
  const row=sample({owner,lang,channel,operator:"manager",news:true,label:"Edited label with private words",sector:"internal",market:"EG"},{example:2,process:1});
  assert.equal(nextReview(row).id,"exercise");
  const rehearsal=practiceDraft(row);
  assert.ok(rehearsal);
  assert.doesNotMatch(rehearsal.text,/Edited label|private words|internal|exampl[e.]\.org|news|10 minutes|عشر دقايق|عبدالله|Abdullah/);
  assert.match(rehearsal.text,lang==="en"?(owner==="daniel"?/Evalufy/:/Talentera/):(owner==="daniel"?/إيفاليوفاي/:/تالنتيرا/));
  assert.equal(Boolean(rehearsal.subject),channel==="email");
  assert.match(rehearsal.text,lang==="en"?/refund/i:/استرجاع|استرداد|البنك/);
 }
 for(const edit of [{example:undefined},{example:"unverified"},{owner:"outsider"},{lang:"?"},{channel:"call"},{label:"Edited or local"}]){
  assert.equal(practiceDraft(sample(edit,{example:1})),null);
 }
});
