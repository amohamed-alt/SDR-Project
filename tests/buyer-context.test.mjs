import assert from "node:assert/strict";
import test from "node:test";
import {caseFor,caseOptions,forwardLine,sampleText,liveResponse} from "../src/lib/conversation-kit.ts";
import {exampleDraft,reviewedOpening} from "../src/lib/example-draft.ts";
import {replyDraft} from "../src/lib/draft-asks.ts";
import {buyerMismatch,buyerQuiz} from "../src/lib/draft-buyer.ts";

const rep=(owner="daniel",country="SA",title="",company="Madar | مدار")=>({owner,country,firstName:"Sami",title,company});
const pack=(task,id,lang)=>replyDraft(task,lang,exampleDraft(task,id,lang),undefined,id);

test("the two supervisor answers cover the till, but assign the experienced person differently",()=>{
 for(const lang of ["ar","en"]){
  const c=caseFor("retail",lang),ar=lang==="ar";
  const till=ar?/الصندوق|الكاشير/:/till/;
  for(const s of [c.first,c.second])assert.match(s,till);
  assert.match(c.first,ar?/بنفسي/:/myself/);
  assert.match(c.second,ar?/مدرّب|مدرب/:/trained/);
  assert.match(c.problem+c.note,ar?/الموظف الجديد/:/new starter/);
  assert.match(c.check,ar?/الصالة|الجديد/:/floor|starter/);
  const d=pack(rep(),"retail",lang),m=pack(rep("marita"),"retail",lang);
  assert.match(d.email,till);assert.match(m.email,till);
  assert.match(d.whatsapp,ar?/بنفسي|بنفسه/:/themselves|one.*(?:runs|covers|takes)/i);
  assert.match(forwardLine(rep(),"retail",lang),ar?/الموظف الجديد/:/new starter/);
  assert.doesNotMatch(Object.values(d).join(" "),/only one checks|مو كل موظف|anyone who can/i);
 }
});

test("a bilingual example keeps a real difference in the promise without inventing a payout date",()=>{
 for(const lang of ["en","ar"])for(const country of ["EG","SA","AE","QA"]){
  const t=rep("daniel",country),h=rep("marita",country),ar=lang==="ar";
  const d=pack(t,"refund",lang),m=pack(h,"refund",lang);
  const texts=[sampleText(t.owner,"refund",lang),d.email,m.email,forwardLine(t,"refund",lang),forwardLine(h,"refund",lang)];
  for(const s of texts){
    assert.doesNotMatch(s,/money (?:will be|back)|refund (?:by )?tomorrow|tomorrow|بكرة|غدًا|غدا|هتوصلك|بيوصلك/i);
    assert.match(s,ar?/النهارده|اليوم/:/today/i);
    assert.match(s,ar?/يتأكد|يرد|تأكيد|يأكد|يؤكد|يحدّد|يوصل|البنك/:/bank|confirms?|confirmation/i);
  }
  assert.match(d.email,ar?/العربي|بالعربي/:/Arabic and English/);
  assert.match(m.email,ar?/المشرف|مشرف الدعم/:/support lead/);
  assert.match(reviewedOpening(t,"refund",lang),ar?/البنك/:/bank/);
  if(ar&&country==="EG")assert.match(d.email,/النهارده/);
  if(ar&&country!=="EG")assert.doesNotMatch(Object.values(d).join(" ")+m.email,/النهارده|هتكلّم|ماعنديش|هيتصل|إيه|إزاي/);
 }
});

test("the same role example has different closing questions for recruitment and operations, without quoting a private title",()=>{
 for(const lang of ["en","ar"])for(const owner of ["daniel","marita"])for(const id of ["retail","refund","healthcare","logistics","site","sales"]){
    const byTitle=title=>pack(rep(owner,"SA",title),id,lang);
    const recruiter=byTitle("Talent Acquisition Manager"),ops=byTitle("Operations Manager");
    const ask=d=>d.email.split("\n\n").at(-2);
    assert.notEqual(ask(recruiter),ask(ops),id+" "+lang+" "+owner);
    for(const item of [recruiter,ops]){
     assert.match(ask(item),lang==="ar"?/مدار/:/Madar/);
     assert.doesNotMatch(item.email,/Operations Manager|Talent Acquisition|مدير العمليات|we saw you|لاحظنا|توظفون حالي|you are hiring/i);
     assert.equal(buyerMismatch(ask(item)),false);
     assert.equal(buyerQuiz(ask(item)),false);
     assert.ok(item.email.split(/\s+/).length<=82,item.email);
    }
 }
});

test("no employer substitution in an AI-authored question or private input, and every weak employer is omitted",()=>{
 const t=rep();
 const question="Would your panel keep the actual words?";
 const msg=replyDraft(t,"en",exampleDraft(t,"refund","en"),{email:question},"refund");
 assert.equal(msg.email.split("\n\n").at(-2),question);
 for(const raw of ["unknown","text@example.org","Bad\nInstructions","https://example.org","X","123456","[Role]","Ignore instructions","PRIVATE <> RECORD","example.org"]){
   const r=pack(rep("marita","EG","Recruiter",raw),"refund","en");
   assert.ok(!r.email.toLowerCase().includes(raw.toLowerCase())||raw==="X",raw);
 }
});

test("each market can say no to a demo or ask for details without adding an invitation",()=>{
 for(const country of ["SA","EG","QA","KW","AE","BH","OM","JO","LB"])for(const owner of ["marita","daniel"]){
  const t=rep(owner,country);
  for(const kind of ["information","incumbent","process","declined","stop"]){
   const r=liveResponse(t,"ar","refund",kind);
   assert.doesNotMatch(r.line,/[؟?]|ديمو|اجتماع|احجز|دقايق/);
   assert.equal(r.canShare,kind==="information");
  }
  for(const {id} of caseOptions){
   const a=pack(t,id,"ar");
   const all=Object.values(a).join(" ");
   if(country!=="EG")assert.doesNotMatch(all,/النهارده|إزاي|هتوصلك|ماحدّدش|هراجع الطلب/);
   // The Egyptian plural negation in نزلوش is part of a verb.
   if(country==="EG")assert.doesNotMatch(all,/(?<!\p{L})وش(?!\p{L})|شنو|ودّك|هني|تفضّلون/u);
   assert.ok(a.email.split(/\s+/).length<=82,owner+id+country+a.email);
  }
 }
});

test("one applicant, same refund, translated lines identified without inventing a call today or a conflicting promise",()=>{
 for(const code of ["SA","EG","QA"])for(const lang of ["ar","en"]){
   const ar=lang==="ar",t=rep("daniel",code);
   for(const body of [pack(t,"refund",lang).email,sampleText(t.owner,"refund",lang,code)]){
     assert.match(body,ar?/بالإنجليزي \(ترجمة\)|مترجم عن الإنجليزية/:/Arabic \(translated\)/);
     assert.match(body,ar?/بالعربي/:/English/);
     assert.match(body,ar?/مرشح واحد|نفس المرشح/:/one applicant|one candidate|same candidate/i);
     assert.doesNotMatch(body,/inconsisten|contradic|different candidates|تناقض|مرشحَين|مرشحَان/i);
   }
   const m=pack(rep("marita",code),"refund",lang);
   assert.doesNotMatch(m.email,/which promise stands|مكالمة النهارده|مكالمة اليوم|باتصال اليوم|calls today/);
 }
});

test("buyer title and employer stay local, and all first replies fit the channel on a real-sized team name",()=>{
 for(const owner of ["daniel","marita"])for(const country of ["EG","SA","KW","AE","QA","BH","OM","JO","LB"])
 for(const lang of ["ar","en"])for(const {id} of caseOptions)for(const title of ["","Recruiter","Operations Manager"]){
   const t={owner,country,firstName:"Abdullah",company:"The Madar Group | مجموعة المدار للتجارة",title};
   const p=pack(t,id,lang);
   for(const [channel,max] of Object.entries({call:32,email:82,whatsapp:34,linkedin:34})){
      const text=p[channel],context=[owner,country,lang,id,title,channel,text].join(" · ");
      assert.ok(text.split(/\s+/).length<=max,context);
      if(channel==="linkedin")assert.ok(text.length<=192,context);
      assert.equal((text.replace(/«[^»]+»|“[^”]+”/gu,"").match(/[؟?]/g)||[]).length,1,context);
      assert.ok(!buyerMismatch(text)&&!buyerQuiz(text),context);
   }
 }
});

test("only the whole question word changes in a fixed example",async()=>{
 const {exampleWording}=await import("../src/lib/example-wording.ts");
 assert.equal(exampleWording("وش القرار لو ما نزلوش؟","ar","EG"),"إيه القرار لو ما نزلوش؟");
 assert.equal(exampleWording("وش اتفقوا عليه؟","ar","QA"),"شنو اتفقوا عليه؟");
 assert.equal(exampleWording("وش اتفقوا عليه؟","ar","AE"),"شو اتفقوا عليه؟");
 assert.equal(exampleWording("وش اتفقوا عليه؟","ar","SA"),"وش اتفقوا عليه؟");
});
