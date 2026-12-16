import test from "node:test";
import assert from "node:assert/strict";
import {caseIds} from "../src/lib/conversation-examples.ts";
import {exampleDraft} from "../src/lib/example-draft.ts";
import {firstTouchIssue,echoesAnswer} from "../src/lib/draft-context.ts";
import {applyCopy} from "../src/lib/workspace-copy-ai.ts";

test("all example subjects identify a hiring decision rather than an incident in all markets",()=>{
 for(const [country,lang] of [["AE","en"],["SA","ar"],["QA","ar"],["EG","ar"]]){
   const seen=new Set();
   for(const id of caseIds)for(const owner of ["daniel","marita"]){
     const {subject}=exampleDraft({owner,country},id,lang);
     const hiring=lang==="en"?/\b(?:applicants?|candidate(?:s)?|interview(?:ers?|s)?|assess(?:ment|ing)|screening|shortlists?|hiring|recruiters?|hiring|work sample)\b/i:
        /مرشّ?ح|متقدّ?م|مقابل|توظيف|تقييم|فرز|ترشيح/;
     assert.match(subject,hiring,id+" "+subject);
     assert.ok(subject.length<=64&&subject.split(/\s+/).length<=8,id+" "+subject);
     assert.doesNotMatch(subject,/[?؟\r\n!:؛]|^(re|fwd):/i);
     assert.equal(firstTouchIssue("subject",subject,id),undefined,id+" "+subject);
     assert.ok(!seen.has(subject),subject);
     seen.add(subject);
   }
 }
});
test("a plausible internal subject is rejected without losing the rest of a work sample",()=>{
 for(const [scenario,bad,good] of [
   ["analytics","Friday’s missing count","A hiring exercise for graduate analysts"],
   ["retail","تغطية الصندوق وقت الافتتاح","إجابة مرشح عن تغطية الصندوق"],
   ["service","تأكيد استلام السيارة","المشوار الثاني في ملاحظة المقابلة"],
   ["billing","The unexpected fee","One billing interview question"],
   ["technology","The second password reset","A support candidate’s second step"],
   ["graduates","Single invitation owner","One graduate on two shortlists"]
 ]){
   assert.equal(firstTouchIssue("subject",bad,scenario),"quality");
   assert.equal(firstTouchIssue("subject",good,scenario),undefined);
 }
});
test("a repeated phrase adds no decision when the same event and action fill the question",()=>{
 assert.equal(echoesAnswer("The support lead checks if the candidate sets an expectation for today when the bank stays silent.",
   "What detail would help clarify the customer’s expectation while the bank stays silent?"),true);
 assert.equal(echoesAnswer("Checking Friday’s count first means one applicant waits for a complete report.",
   "When would you look for the reasoning behind waiting for Friday’s count?"),true);
 assert.equal(echoesAnswer("مشرف الدعم يراجع الوعد إذا البنك ما رد اليوم.","وش يهمكم في الوعد إذا البنك ما رد اليوم؟"),true);
 for(const [body,q] of [
   ["One graduate shares a subtotal. Another waits.","Who reads the subtotal answer first?"],
   ["The applicant offers a call when the bank confirms.","Who sees the answer before the interview?"],
   ["The candidate checks whether the customer accepts a second visit.","Would you ask about a second visit during screening or at the interview?"],
   ["مشرف الدعم يراجع وعد المرشح عن الاسترداد.","تعليقات المشرفين الاتنين بتوصل لنفس الشخص؟"]
 ])assert.equal(echoesAnswer(body,q),false,q);
});
test("a sourced announcement and an invented exercise stay separate when the generated setting lacks a marker",()=>{
 const src={kind:"graduates",publisher:"company",date:"2026-11-17",title:"Etihad announces Bedayati",
  topics:["HR","analytics"],url:"https://www.etihad.com/en-ae/news/sample"};
 const task={country:"AE",owner:"marita",firstName:"Salem",company:"Etihad Airways"};
 const base={call:"Would the graduate recruiter see both teams?",subject:"A graduate on two shortlists",
  email:"Two teams shortlist one graduate for an interview.\n\n“HR sent the invitation. The other team has not seen it.”",
  whatsapp:"Both teams shortlist one graduate for an interview.",linkedin:"The recruiter can record who will invite a graduate."};
 const text=applyCopy(task,"en",base,src).email;
 assert.match(text,/Bedayati.*HR and data analytics\.\n\nImagine two teams shortlist one graduate/);
 assert.ok(text.includes("“HR sent the invitation. The other team has not seen it.”"));
 const existing=applyCopy(task,"en",{...base,email:"Imagine two teams shortlist one graduate for an interview."},src).email;
 assert.equal((existing.match(/Imagine/gi)||[]).length,1);
 assert.ok(!/imagine imagine/i.test(existing));
});

test("service adviser copy cannot assume a customer committed to another trip",()=>{
 for(const x of ["اتفقوا على موعد تسليم السيارة","العميل وافق يرجع بكرة للتلميع.","يتحقق المقابل التالي من كيف عرف المرشح إن رجعة العميل تناسبه.",
  "The customer agreed to come back tomorrow.","تم تأكيد رجعة العميل بكرة."]){
   assert.equal(firstTouchIssue("linkedin",x,"service"),"quality",x);
 }
 for(const x of ["يسأل المرشح إذا العميل وافق يرجع بكرة.","لو العميل وافق يرجع للتلميع، متى يثبت الموعد؟",
   "The applicant checks whether the customer agreed to come back tomorrow."]){
   assert.equal(firstTouchIssue("linkedin",x,"service"),undefined,x);
 }
});

test("the Gulf question uses local language without modifying quoted candidate responses or Egyptian wording",async()=>{
 const {localQuestion}=await import("../src/lib/draft-context.ts");
 const q="إمتى تعرضون رد المرشح على مدير الخدمة؟";
 assert.equal(localQuestion(q,"QA"),"متى تعرضون رد المرشح على مدير الخدمة؟");
 assert.equal(localQuestion(q,"EG"),q);
 assert.equal(localQuestion("وش يسأل المتقدّم قبل تأكيد المشوار؟","QA"),"شنو يسأل المتقدّم قبل تأكيد المشوار؟");
 const quote="إمتى تراجعون عبارة «إمتى يناسبك»؟";
 assert.equal(localQuestion(quote,"QA"),"متى تراجعون عبارة «إمتى يناسبك»؟");
 assert.equal(localQuestion("What did the applicant confirm?","QA"),"What did the applicant confirm?");
});
test("a reader must not confuse a made-up hiring decision with a sourced employer fact",()=>{
 const src={kind:"graduates",publisher:"company",date:"2026-11-17",title:"Etihad announces Bedayati",
    topics:["HR","analytics"],url:"https://www.etihad.com/en-ae/news/sample"};
 const task={country:"AE",owner:"marita",firstName:"سالم",company:"Etihad Airways"};
 const base={call:"مين يشوف ملاحظة المقابلة؟",subject:"ترشيح خريج عند فريقين",
  email:"فريقان اختارا نفس الخريج للمقابلة.\n\n«أرسل مسؤول التوظيف الدعوة.»",
  whatsapp:"فريقان اختارا نفس الخريج للمقابلة.",linkedin:"فريقان اختارا نفس الخريج للمقابلة."};
 const text=applyCopy(task,"ar",base,src).email;
 assert.match(text,/بدايتي.*\.\n\n(?:تخيّ?ل|في مثال)/);
 assert.ok(text.includes("«أرسل مسؤول التوظيف الدعوة.»"));
 assert.doesNotMatch(text,/تخيل تخيل/);
});

test("a contrast in a cold call identifies the applicants and gives the customer a say",()=>{
  assert.equal(firstTouchIssue("call","لوظيفة مستشار خدمة سيارات، واحد يختار استلام الخامسة والثاني مشوار بكرة. يبان الفرق وقت الفرز؟","service"),"context");
  assert.equal(firstTouchIssue("call","لوظيفة الإشراف على الفرع، واحد يفتح الصندوق والثاني يواصل تدريب الموظف الجديد. يبان لكم الفرق وقت الفرز؟","retail"),"context");
  assert.equal(firstTouchIssue("call","في ملاحظة المقابلة، المرشح نقل الزميل للصندوق. وش التفصيلة اللي تهم المقابل التالي؟","retail"),"context");
  assert.equal(firstTouchIssue("call","المرشح سأل العميل لو يناسبه يرجع للتلميع. شنو يهمكم في هالسؤال؟","service"),undefined);
  assert.equal(firstTouchIssue("call","مرشح يغطي الصندوق والثاني يواصل تدريب الموظف الجديد. وش يهمكم في المقابلة؟","retail"),undefined);
  assert.equal(firstTouchIssue("call","واحد من المرشحين يفتح الصندوق والثاني يدرّب الموظف الجديد. وش تسمعون في الرد؟","retail"),undefined);
});
