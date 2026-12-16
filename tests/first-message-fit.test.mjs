import test from "node:test";
import assert from "node:assert/strict";
import {caseIds} from "../src/lib/conversation-examples.ts";
import {workLines} from "../src/lib/conversation-lines.ts";
import {exampleDraft} from "../src/lib/example-draft.ts";
import {choices,proposeLine} from "../src/lib/reply-coach.ts";
import {firstTouchIssue} from "../src/lib/draft-context.ts";
import {applyCopy} from "../src/lib/workspace-copy-ai.ts";
import {replyDraft} from "../src/lib/draft-asks.ts";

test("a quoted observation has a hiring context before the opening quotation on first contact",()=>{
 for(const country of ["EG","SA","QA","AE"])for(const lang of ["ar","en"])for(const id of caseIds){
   const lead=workLines(id,lang,country).handOver;
   assert.doesNotMatch(lead,/^[«“"]/u,id+" "+lead);
   if(lead.includes("«")||lead.includes("“"))assert.match(lead,lang==="en"?/interview|handover|recruiter|manager|note/i:/مقابل|ملاحظ|مرشّ?ح/u,id+" "+lead);
   const t={owner:"marita",country,firstName:"Saud"};
   const draft=replyDraft(t,lang,exampleDraft(t,id,lang),undefined,id);
   assert.ok(draft.whatsapp.includes(lead),id);
   assert.equal(draft.whatsapp.match(/[?؟]/gu)?.length,1,id+" "+draft.whatsapp);
   assert.ok(draft.whatsapp.length<=280,id+" "+draft.whatsapp);
 }
 const sa=workLines("retail","ar","SA");
 assert.match(sa.handOver,/مقابلة مشرف فرع.*«غطّى الصندوق».*تدريب الموظف الجديد/);
});

test("a cached first message can name the role, without a second greeting or rewriting someone's quote",()=>{
 const pack={subject:"ملاحظة مقابلة مستشار خدمة السيارات",call:"في مقابلة مستشار خدمة، متى تسألون عن رجعة العميل؟",
    email:"في مقابلة مستشار خدمة، ناقشنا مشوار الرجعة للتلميع.",linkedin:"لو عرض المرشح استلام السيارة الساعة خمس، وش يضيف لملاحظة المقابلة؟",
    whatsapp:"المرشح عرض استلام السيارة الساعة خمس، وسأل إذا رجعتها بكرة للتلميع الاختياري تناسب العميل."};
 const t={owner:"marita",firstName:"Saud",country:"QA",caseId:"service"};
 const raw=structuredClone(pack);
 const draft=applyCopy(t,"ar",pack,null);
 assert.deepEqual(pack,raw);
 assert.match(draft.whatsapp,/مقابلة مستشار خدمة سيارات.*عرض استلام السيارة الساعة خمس/);
 assert.doesNotMatch(draft.whatsapp,/في مقابلة.*في مقابلة|إمتى|ماريتا.*ماريتا/u);
 const ready="في مقابلة مستشار خدمة سيارات، سأل المرشح عن مشوار التلميع.";
 assert.ok(applyCopy(t,"ar",{...pack,whatsapp:ready},null).whatsapp.includes(ready));
 const eg={owner:"marita",country:"EG",caseId:"refund",firstName:"Saud"};
 const en={subject:"An interview note on refunds",call:"In a refund interview, do you check both languages?",
   email:"The applicant can explain a refund timeline in two languages.",linkedin:"The applicant offers an update today in Arabic, but waits for the bank in English.",
   whatsapp:"The applicant offers an update today in Arabic, but waits for bank confirmation before offering an English call."};
 assert.match(applyCopy(eg,"en",en,null).whatsapp,/bilingual support (?:exercise|interview), (?:one|an) applicant offers an update today/);
 assert.match(applyCopy(eg,"en",en,null).linkedin,/bilingual support (?:exercise|interview)/);
 const quote="“The applicant offers a refund update today in Arabic.”";
 assert.ok(applyCopy(eg,"en",{...en,email:quote},null).email.includes(quote));
});

test("a vague open contact is not an interview action and a real next step survives",()=>{
 for(const k of ["email","linkedin","whatsapp"]){
  assert.equal(firstTouchIssue(k,"One recruiter sends the invitation. The other team’s contact remains open.","graduates"),"context");
  assert.equal(firstTouchIssue(k,"The other team's call reminder remains open until the recruiter confirms the invitation.","graduates"),undefined);
  assert.equal(firstTouchIssue(k,"The application remains open while the two teams compare notes.","graduates"),undefined);
 }
 assert.equal(firstTouchIssue("subject","Single interview invitation owner","graduates"),"context");
 assert.equal(firstTouchIssue("subject","Who invites a graduate on two interview lists","graduates"),undefined);
 assert.equal(firstTouchIssue("email","Their contact remains open.","procurement"),undefined);
});

test("one optional worked example follows a stated need only and fits the product, case and language",()=>{
 for(const owner of ["daniel","marita"]){
  for(const signal of [undefined,"process","meeting","price","declined","example","unknown"]){
   assert.ok(!choices(owner,signal).some(x=>x.id==="worked"));
   assert.equal(proposeLine(owner,signal,"worked","ar","SA","refund"),null);
  }
  assert.match(choices(owner,"need").find(x=>x.id==="worked")?.label??"",owner==="daniel"?/scores/i:/repeat/i);
  for(const [country,lang] of [["SA","ar"],["EG","ar"],["QA","ar"],["AE","en"],["Jordan","ar"]]){
    const seen=new Set();
    for(const id of caseIds){
      const say=proposeLine(owner,"need","worked",lang,country,id);
      assert.ok(say&&say.length<=270,id+" "+say);
      assert.match(say,lang==="ar"?/«[^»]+»/:/“[^”]+”/);
      assert.equal(say.match(/[?؟]/gu)?.length,1);
      assert.match(say,/ten minutes|عشر دقايق|عشر دقائق/);
      assert.match(say,owner==="daniel"?/reviewers|مقيّ?م|تقييم/i:/interview|المقابلة|المقابل/i);
      assert.doesNotMatch(say,lang==="ar"?/[a-z]/i:/[\u0600-\u06FF]/);
      assert.doesNotMatch(say,/\d|https?:|@|PRIVATE|CRM|your applicant|guarantee|عندكم مشكلة|مرشحكم/i);
      assert.ok(!seen.has(say));seen.add(say);
    }
  }
 }
 assert.match(proposeLine("daniel","need","worked","ar","SA","refund"),/أربع.*البنك|البنك.*أربع/);
 const check=proposeLine("daniel","need","worked","en","AE","refund");
 assert.doesNotMatch(check,/next shift|could keep|would happen|did (?:call|update)|if the bank/i);
 assert.match(check,/same (?:update time|deadline|time)/i);
 const handoff=(id,lang,country)=>proposeLine("marita","need","worked",lang,country,id);
 const analytics=handoff("analytics","en","AE");
 assert.match(analytics,/duplicate|twice/);
 assert.doesNotMatch(analytics,/order|file/i);
 assert.match(handoff("catalogue","en","AE"),/once (?:both|the two|those two) (?:missing )?sizes are confirmed/);
 assert.match(proposeLine("daniel","need","worked","en","AE","banking"),/day or (?:clock )?time for the next update/);
 for(const market of ["EG","QA","SA"]){
   assert.doesNotMatch(handoff("analytics","ar",market),/طلب|ملف/u);
   assert.doesNotMatch(handoff("catalogue","ar",market),/منتجين|يرجّع/u);
   assert.match(proposeLine("daniel","need","worked","ar",market,"banking"),/يوم أو ساعة/);
 }
 assert.notEqual(proposeLine("marita","need","worked","ar","SA","retail"),proposeLine("marita","need","worked","ar","Egypt","retail"));
});
