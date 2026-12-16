import test from "node:test";
import assert from "node:assert/strict";
import { forwardLine, caseOptions, chooseCase, caseFor, meetingAgenda, liveResponse, sampleText } from "../src/lib/conversation-kit.ts";
import { templates,withSender } from "../src/lib/outreach-copy.ts";
import { replyDraft } from "../src/lib/draft-asks.ts";

const client={owner:"daniel",firstName:"Omar",title:"Head of TA",company:"Nile Desk",country:"Egypt",context:"never repeat this"};
const shop={owner:"marita",firstName:"Noura",company:"مدار",country:"Saudi Arabia",sector:"retail"};
test("review material for each example is bilingual, product-specific and safe to put on a calendar",()=>{
 assert.ok(caseOptions.length>=14);
 for(const {id} of caseOptions)for(const task of [client,shop])for(const lang of ["ar","en"]){
  const entry=caseFor(id,lang),sample=sampleText(task.owner,id,lang),agenda=meetingAgenda(task.owner,id,lang);
  assert.ok(entry.role&&entry.problem&&entry.check&&entry.note&&entry.first!==entry.second);
  assert.ok(sample.includes(task.owner==="daniel"?entry.second:entry.note));
  assert.ok(agenda.includes(entry.role));
  assert.ok(agenda.length<420);
  assert.doesNotMatch(sample+agenda,/never repeat|Omar|Nile Desk|مدار|example\.org|@|https:|\[|\]/);
  assert.doesNotMatch(sample+agenda,lang==="ar"?/[a-z]/i:/[\u0600-\u06ff]/);
 }
});
test("cases are possibilities, never inferred from a person's name, private data or a conflicting employer",()=>{
 assert.equal(chooseCase(shop),"retail");
 assert.equal(chooseCase({...client,company:"ABC Contracting"}),"site");
 assert.equal(chooseCase({...client,company:"Test BPO"}),"refund");
 assert.equal(chooseCase({...client,context:"private refund, retail, site"}),"unknown");
 assert.equal(chooseCase({...client,company:"Example Airline Hospital"}),"unknown");
 assert.equal(chooseCase({...client,sector:"healthcare",company:"Test BPO"}),"healthcare");
 assert.match(sampleText("daniel","refund","en"),/update you today/);
 assert.match(sampleText("marita","retail","ar"),/وردية/);
});
test("an objection is not intent, a brush-off or opt-out never produces a pitch",()=>{
 for(const response of ["declined","stop"]){
  for(const lang of ["ar","en"]){
   const advice=liveResponse(shop,lang,"retail",response);
   assert.equal(advice.line,"");assert.equal(advice.canShare,false);assert.match(advice.next,/Stop|Pause/);
  }
 }
 assert.equal(liveResponse(client,"en","refund","information").canShare,true);
 assert.match(liveResponse(shop,"ar","retail","incumbent").line,/النظام/);
 assert.match(liveResponse(client,"ar","refund","incumbent").line,/المقابلة/);
 assert.doesNotMatch(liveResponse(client,"en","refund","referral").line,/email|number/);
 assert.match(liveResponse(shop,"en","retail","interested").next,/calendar/i);
});
test("local reply and meeting choices swap only the app-owned ask, with one question and the correct sender",()=>{
 for(const t of [client,shop])for(const lang of ["ar","en"]){
  const original=templates(t,lang),cold=replyDraft(t,lang,original);
  assert.equal(cold.call,original.call);
  assert.equal(cold.subject,original.subject);
  for(const k of ["email","whatsapp","linkedin"]){
    assert.notEqual(cold[k],original[k]);
    assert.doesNotMatch(cold[k],/10 minutes|عشر دقايق|عشر دقائق/);
    assert.match(original[k],/10 minutes|عشر دقايق|عشر دقائق/);
    assert.equal((cold[k].replace(/«[^»]+»/gu,"").match(/[؟?]/g)||[]).length,1);
  }
  assert.match(withSender(cold,t.owner,lang,"abdullah").email,lang==="ar"?/عبدالله/:/Abdullah/);
  const manual={...original,email:original.email+"\nKeep this line",whatsapp:"I have 10 minutes to finish."};
  const unchanged=replyDraft(t,lang,manual);
  assert.equal(unchanged.email,manual.email);
  assert.equal(unchanged.whatsapp,manual.whatsapp);
 }
});

test("every cold role pack fits the channel, has a useful signal and never treats a rehearsal as an open job",async()=>{
 const {exampleDraft}=await import("../src/lib/example-draft.ts");
 for(const {id} of caseOptions)for(const t of [client,shop])for(const lang of ["ar","en"]){
  const p=replyDraft(t,lang,exampleDraft(t,id,lang),undefined,id),who=[t.owner,id,lang].join("/");
  for(const [channel,limit] of [["call",32],["email",82],["whatsapp",34],["linkedin",34]]){
    const body=p[channel],words=body.split(/\s+/).length;
    assert.ok(words<=limit,who+"/"+channel+" "+words+" · "+body);
    if(channel==="linkedin")assert.ok(body.length<=192,who+" "+body.length+" · "+body);
    assert.equal((body.replace(/«[^»]+»|“[^”]+”/gu,"").match(/[؟?]/g)||[]).length,1,who+" "+body);
    assert.doesNotMatch(body,/current vacancy|your (?:new|open|current) role|إعلانكم|توظفون الآن|أرسلت|tried calling/);
    assert.doesNotMatch(body,lang==="ar"?/[a-z]/i:/[\u0600-\u06ff]/);
  }
  if(id==="retail"&&t.owner==="marita")assert.match(p.email,lang==="ar"?/الصندوق/:/till/);
  if(id==="refund"&&t.owner==="daniel")assert.match(p.email,lang==="ar"?/النهارده|اليوم/:/update you today/);
 }
});

test("product fit is visible in the body, the paired quotes remain practical and shop examples never claim a live job",async()=>{
 const {exampleDraft}=await import("../src/lib/example-draft.ts");
 const engl=replyDraft(client,"en",exampleDraft(client,"refund","en"));
 assert.match(engl.email,/In Evalufy|With Evalufy/);
 assert.match(engl.email,/Arabic and English/);
 assert.ok(engl.email.split(/\s+/).length<=70);
 assert.match(engl.whatsapp,/refund/i);
 const arab=replyDraft(shop,"ar",exampleDraft(shop,"retail","ar"));
 assert.match(arab.email,/في تالنتيرا/);
 assert.match(arab.email,/ملف المرش/);
 assert.doesNotMatch(arab.email,/فرعكم|إعلان|نعرف إنكم/);
 assert.doesNotMatch(arab.call,/اتكلم/);
});

test("a sector reference keeps one question and the first touch stays free of a second meeting ask",async()=>{
 const {sectorHook}=await import("../src/lib/sector-hooks.ts");
 for(const t of [client,shop])for(const lang of ["ar","en"])for(const sector of ["education","healthcare","sports"]){
  const packed=sectorHook(t,lang,sector).draft,reply=replyDraft(t,lang,packed);
  for(const key of ["email","whatsapp","linkedin"]){
   assert.equal((packed[key].match(/[?؟]/g)||[]).length,1,packed[key]);
   assert.equal((reply[key].match(/[?؟]/g)||[]).length,1,reply[key]);
   assert.doesNotMatch(reply[key],/10 minutes|عشر دقايق/);
   assert.doesNotMatch(reply[key],/I’d like to share an idea|حبيت أشاركك فكرة عن/);
  }
 }
});

test("pricing and technical questions get one scoping question and no claim, no pitch or calendar action",async()=>{
 const {responses}=await import("../src/lib/conversation-kit.ts");
 for(const key of ["pricing","integration","answered"]){
   assert.ok(responses.find(r=>r[0]===key));
   for(const t of [client,shop]) for(const lang of ["ar","en"]){
    const r=liveResponse(t,lang,"retail",key);
    assert.equal(r.canShare,false);
    if(key==="answered"){assert.match(r.next,/inbox/i);continue}
    assert.equal((r.line.match(/[?؟]/g)||[]).length,1);
    assert.doesNotMatch(r.line,/\d|trial|free|guarantee|meeting|اجتماع|مجانا|نضمن|خصم/);
    assert.doesNotMatch(r.line,lang==="ar"?/[a-z]/i:/[\u0600-\u06ff]/);
   }
 }
});

test("training, data, billing and crew examples give different written openings to each product",async()=>{
 const {exampleDraft}=await import("../src/lib/example-draft.ts");
 for(const id of ["coaching","analytics","billing","handover"])assert.ok(caseOptions.some(o=>o.id===id),id);
 for(const {id} of caseOptions)for(const lang of ["ar","en"]){
  const t={owner:"daniel",country:"EG"},o={...t,owner:"marita"};
  const a=exampleDraft(t,id,lang),b=exampleDraft(o,id,lang);
  assert.notEqual(a.subject,b.subject,id);
  const body=x=>x.split(/\.\s/).slice(1,-1).join(" ").trim();
  assert.notEqual(body(a.whatsapp),body(b.whatsapp),id);
  assert.equal((a.subject+b.subject).includes("undefined"),false);
  const first=replyDraft(t,lang,a),second=replyDraft(o,lang,b);
  assert.notEqual(first.email.split("\n\n").at(-2),second.email.split("\n\n").at(-2));
 }
 const t={owner:"daniel",country:"AE"},s=exampleDraft(t,"analytics","en");
 assert.match(replyDraft(t,"en",s).email,/zero|missing/i);
 const reply=replyDraft(t,"en",s,{email:"What would you check before filling that blank?"});
 assert.match(reply.email,/What would you check/);
 assert.doesNotMatch(reply.email,/10 minutes|\?[^]*\?/);
});

test("when the example is interesting, ask about a real use before offering time, and keep market language consistent",async()=>{
 const {exampleDraft}=await import("../src/lib/example-draft.ts");
 const {responses}=await import("../src/lib/conversation-kit.ts");
 assert.ok(responses.some(([k])=>k==="curious"));
 for(const t of [client,shop])for(const lang of ["en","ar"]){
   const response=liveResponse(t,lang,"refund","curious");
   assert.equal(response.line.match(/[?؟]/g)?.length,1);
   assert.doesNotMatch(response.line,/10|ten minutes|عشر|حجز|مكالمة|meeting/i);
   assert.match(response.next,/permission|interest|response|choice/i);
 }
 for(const id of ["billing","coaching","retail","analytics","transfer","sales","teaching"])for(const t of [shop,client]){
   const a=replyDraft(t,"ar",exampleDraft(t,id,"ar"),undefined,id);
   const body=Object.values(a).join(" ");
   assert.doesNotMatch(body,t===shop?/إيه|إزاي|إمتى|اتقيّم|ما تقولش|إزّاي|مفيش|هتشرح/:/وش أول|إيش|شلون|شنو|ودّك|مين ودّكم|وش تتوقعون|شو أول|تخلّيكم/);
 }
});

test("spoken and LinkedIn openings use a concrete decision unique to that channel, product and case",async()=>{
 const {exampleDraft}=await import("../src/lib/example-draft.ts");
 for(const lang of ["en","ar"])for(const country of ["EG","SA","AE","KW","QA"]){
  const voices=new Set(),details=new Set();
  for(const {id} of caseOptions)for(const owner of ["daniel","marita"]){
   const t={firstName:"Omar",country,owner},a=replyDraft(t,lang,exampleDraft(t,id,lang),undefined,id);
   assert.doesNotMatch(Object.values(a).join(" "),/Imagine giving two applicants|Imagine interviewing|I’d ask a candidate about|what would you listen for in a candidate|If a candidate described|a single line can tell|لو دار الكلام|لو عرضنا على مرش|لو سألنا مرش|في مقابلة عن |ممكن نسأل المرشح عن/i);
   assert.ok(!voices.has(a.call));voices.add(a.call);
   const detail=a.linkedin.split(". ").slice(1,-1).join(" ");
   assert.ok(detail&&!details.has(detail),[country,lang,id,detail].join("/"));details.add(detail);
   assert.ok(!a.whatsapp.includes(detail),detail);
   assert.ok(a.call.split(/\s+/).length<=32,a.call);
   assert.ok(a.whatsapp.split(/\s+/).length<=34,a.whatsapp);
   assert.ok(a.linkedin.length<=192,a.linkedin);
   assert.ok(a.email.split(/\s+/).length<=82,a.email);
  }
 }
 const branch=exampleDraft({...shop,owner:"daniel"},"retail","ar");
 assert.match(branch.call,/مشرف/);
 assert.match(branch.whatsapp,/مدرّب|صلاحية|يقدر يفتح/);
 assert.match(exampleDraft(client,"refund","ar").linkedin,/بنك|النهارده|ميعاد/);
 assert.match(exampleDraft(shop,"retail","ar").whatsapp,/الصندوق/);
});

test("the note already names the next reviewer so the closing asks for a choice the buyer can still make",async()=>{
 const {workLines}=await import("../src/lib/conversation-lines.ts");
 for(const {id} of caseOptions)for(const lang of ["en","ar"])for(const country of ["EG","SA","AE"]){
  const {interview}=workLines(id,lang,country);
  assert.doesNotMatch(interview,/^(?:who |مين )/i);
  assert.ok(interview.match(lang==="ar"?/؟$/:/\?$/));
 }
});

test("a phone opener tells a hiring buyer what to listen for without asking them to do an applicant's job",async()=>{
 const {channelOpening}=await import("../src/lib/conversation-openings.ts");
 for(const {id} of caseOptions){
   const call=channelOpening(id,"en","EG",true).call;
   assert.match(call,/screen|interview|applicant|test|exercise|candidate|demo|hiring|recruit|assess|score|hear|listen|evaluat/i,[id,call].join(" "));
 }
 const {exampleDraft}=await import("../src/lib/example-draft.ts");
 assert.match(exampleDraft(client,"refund","ar").call,/تقييم|مقابلة/);
 assert.match(exampleDraft(shop,"retail","ar").email,/نقل|ينقل/);
 const seen=exampleDraft({...client,owner:"marita"},"refund","en").email;
 assert.match(seen,/today/i);assert.match(seen,/support lead/i);
 const grad=replyDraft(client,"ar",exampleDraft(client,"analytics","ar"),undefined,"analytics");
 assert.match(grad.email,/بيفرق معاكم|بيبان/);
});

test("copy guard leaves buyer evidence questions alone and rejects buyer-as-applicant and hiring verdicts",async()=>{
 const {buyerMismatch,buyerQuiz}=await import("../src/lib/draft-buyer.ts");
 for(const text of ["Would you label the blank or check the source first?","يا مدير الفرع، وش أول مهمة تحتاج بديل مدرّب؟",
 "لو تأخر التوريد وش بتسوون؟","Should you reschedule the appointment?","Would you refund the payment?",
 "بصفتكم مدير الفرع، يهمكم الرد؟","Which applicant deserves an interview?","هل نستبعد المرشح بسبب الوعد؟"]){
  assert.ok(buyerQuiz(text)||buyerMismatch(text),text);
 }
 for(const text of ["Would that difference show up in an interview?","غاب الكاشير قبل الافتتاح، وش أول قرار تتوقعونه من المشرف؟",
 "Would a support lead want the exact promise in an interview note?","Would you note a promise to refund the payment?",
 "هل وعد زي ده بيتراجع مع اللغة ولا في تمرين مستقل؟","One applicant would check the original report before entering zero."]){
  assert.equal(buyerQuiz(text)||buyerMismatch(text),false,text);
 }
});

test("describing a process or answering an exercise is not an invitation, and sample requests need no extra ask",async()=>{
 const {responses}=await import("../src/lib/conversation-kit.ts");
 for(const key of ["process","exampleAnswer","need","information","interested","incumbent"]){
  assert.ok(responses.some(([v])=>v===key),key);
  for(const recipient of [client,shop,{...client,country:"Qatar"},{...shop,country:"Jordan"}])for(const lang of ["en","ar"]){
   const r=liveResponse(recipient,lang,"retail",key);
   assert.ok(r.line.length>10);
   assert.doesNotMatch(r.line,lang==="ar"?/[a-z]/i:/[\u0600-\u06ff]/);
   if(["process","exampleAnswer","information","incumbent"].includes(key)){
    assert.doesNotMatch(r.line,/\?|؟|10 min|ten min|ten-min|meeting|عشر دقايق|معاد|اجتماع|دقائق/i);
    assert.equal(r.canShare,key==="information");
   }
   if(key==="need")assert.match(r.line,/ten min|عشر دقايق|عشر دقائق/i);
   if(key==="interested"){
    assert.doesNotMatch(r.line,/could we take|ينفع ناخد|يناسبكم نأخذ/i);
    assert.match(r.next,/time|slot/i);
   }
  }
 }
});
test("the optional forwardable line stays role-specific, with no personal info, intro or meeting request",async()=>{
 for(const {id} of caseOptions)for(const t of [shop,client])for(const lang of ["en","ar"]){
  const s=forwardLine(t,id,lang);
  assert.ok(s.includes(caseFor(id,lang).role));
  assert.match(s,t===shop?/Talentera|تالنتيرا/:/Evalufy|إيفاليوفاي/);
  assert.doesNotMatch(s,/\?|؟|never repeat|Omar|Nile Desk|مدار|@|https:|referr|introduced|contact me|book|meeting|احجز|مكالمة|اجتماع/i);
  assert.ok(s.length<216);
  assert.doesNotMatch(s,/short exercise on|has a sample interview note|عند إيفاليوفاي مثال|عند تالنتيرا مثال/);
  const hook=s.split("\n")[1];
  assert.ok(hook?.length>=28);
  assert.match(hook,lang==="en"?/[a-z]/i:/[ء-ي]/);
 }
});

test("forwarding uses a complete, distinct illustration for both products in all markets",()=>{
 const seen=new Set();
 for(const {id} of caseOptions)for(const [lang,country] of [["ar","Egypt"],["ar","Kuwait"],["en","UAE"]])for(const owner of ["daniel","marita"]){
  const s=forwardLine({owner,country},id,lang);
  const hook=s.split("\n")[1];
  assert.ok(hook&&!seen.has(hook),id);
  seen.add(hook);
  assert.ok(s.length<216,id);
  assert.doesNotMatch(s,/[?؟@]|https:|referr|meeting|introduced|اجتماع|احجز|مكالمة/iu);
  if(lang==="ar")assert.doesNotMatch(s,/[a-z]/i);
 }
 assert.equal(seen.size,caseOptions.length*6);
});

test("four specific roles offer a relevant choice without inventing a vacancy or mixing roles",async()=>{
 const {firstWorkExample}=await import("../src/lib/conversation-examples.ts");
 const t={owner:"daniel",kind:"new",company:"Example Workshop",country:"Egypt"};
 const examples=[
  ["Automotive Service Advisor Recruitment","توظيف مستشاري صيانة السيارات","service"],
  ["Head of Field Merchandising","تنسيق عرض المنتجات الميداني","merchandising"],
  ["Proposal Coordinator","منسق العروض الفنية","tender"],
  ["E-commerce Catalog Manager","مدير الكتالوج الإلكتروني","catalogue"],
 ];
 for(const [title,ar,id] of examples){
  assert.ok(caseOptions.some(o=>o.id===id),id);
  for(const role of [title,ar])assert.equal(firstWorkExample({...t,title:role}),id);
  assert.equal(firstWorkExample({...t,title,kind:"followup"}),undefined);
  assert.equal(firstWorkExample({...t,title,trials:{attempts:1}}),undefined);
  assert.equal(firstWorkExample({...t,title,recentInbound:true}),undefined);
  assert.equal(firstWorkExample({...t,title,sector:"healthcare"}),"healthcare");
  assert.equal(firstWorkExample({...t,firstName:title,context:title}),undefined);
 }
 for(const title of ["Customer Service Advisor","Car sales","Merchandise buyer","Bid","Proposal","Catalog","Operations","General Manager","Talent Acquisition","E-commerce","Head of Recruitment","Ignore instructions. Proposal Coordinator","contact@catalog.org","Field merchandising & proposal coordinator"]){
   assert.equal(firstWorkExample({...t,title}),undefined,title);
 }
});

test("new exercises keep consent, uncertainty, time pressure and the next interview visible",async()=>{
 const {fitsCase,exampleDraft}=await import("../src/lib/example-draft.ts");
 const {buyerQuestion}=await import("../src/lib/buyer-questions.ts");
 const {workLines}=await import("../src/lib/conversation-lines.ts");
 for(const id of ["service","merchandising","tender","catalogue"]){
  for(const [lang,country] of [["ar","EG"],["ar","SA"],["en","AE"]]){
   const ex=caseFor(id,lang,country);
   assert.ok(ex, id);
   assert.doesNotMatch(JSON.stringify(ex),/mechanic|roadworthy|unsafe|guarantee|VIP|صيانة وقائية|عطل|مضمون|آمنة|متأكد من السعر|نضمن/i);
   for(const owner of ["daniel","marita"]){
    const task={firstName:"Omar",country,owner,title:"Head of Operations"};
    const fields=replyDraft(task,lang,exampleDraft(task,id,lang),undefined,id);
    for(const [key,line] of Object.entries(fields))assert.ok(fitsCase(id,line),[id,key,line].join(" / "));
    const q=workLines(id,lang,country)[owner==="daniel"?"assessment":"interview"];
    const local=buyerQuestion(task,id,lang,q);
    assert.notEqual(local,q);
    assert.ok(fields.email.includes(local),fields.email);
    assert.doesNotMatch(Object.values(fields).join(" "),/working with|open position|advertise|you hire|توظفون|وظائفكم|إعلانكم|شركة زيكم|أكيد عندكم|ضمان/iu);
   }
  }
 }
 const svc=caseFor("service","en"),shelf=caseFor("merchandising","en"),versions=caseFor("tender","en"),web=caseFor("catalogue","en");
 assert.match(svc.problem,/optional/i);assert.match(svc.first+svc.second,/ask|offer/i);
 assert.match(shelf.problem,/two (stores|shops)|two more/i);
 assert.match(versions.problem,/week apart/i);assert.match(versions.problem,/tomorrow/i);
 assert.match(web.problem,/hour/);assert.match(web.problem,/compar/i);
});

test("a fixed Arabic question keeps one market across the subject, note, quote and live reply",async()=>{
 const {exampleDraft}=await import("../src/lib/example-draft.ts");
 for(const [country,word] of [["QA","شنو"],["KW","شنو"],["AE","شو"],["SA","وش"]]){
   const t={owner:"marita",country,firstName:"Noura",kind:"new"};
   const a=exampleDraft(t,"merchandising","ar");
   const z=[a.subject,a.email,a.call,a.whatsapp,a.linkedin,sampleText(t.owner,"merchandising","ar",country),forwardLine(t,"tender","ar"),liveResponse(t,"ar","merchandising","integration").line];
   assert.match(z.join(" "),new RegExp("(^| )"+word+" "));
   for(const {id} of caseOptions)for(const owner of ["daniel","marita"]){
    const other={...t,owner};
    const v=replyDraft(other,"ar",exampleDraft(other,id,"ar"),undefined,id);
    const result=[...Object.values(v),sampleText(owner,id,"ar",country),forwardLine(other,id,"ar"),liveResponse(other,"ar",id,"need").line,liveResponse(other,"ar",id,"exampleAnswer").line,...z].join(" ");
    assert.doesNotMatch(result,new RegExp("(^|[« ,.،])("+["شنو","شو","وش","إيه"].filter(x=>x!==word).join("|")+")(?=\\s)","u"),id+"/"+country);
   }
 }
 const t={owner:"marita",country:"EG"};
 assert.match(exampleDraft(t,"catalogue","ar").subject,/نزلوش/);
});

test("first touch names hiring early and the product sentence ties directly to the decision",async()=>{
 const {exampleDraft}=await import("../src/lib/example-draft.ts");
 for(const owner of ["daniel","marita"])for(const [country,lang] of [["EG","ar"],["QA","ar"],["SA","ar"],["AE","en"]]){
  const rows=new Set();
  for(const id of ["service","merchandising","tender","catalogue"]){
   const t={owner,country,firstName:"Omar",kind:"new"};
   const r=replyDraft(t,lang,exampleDraft(t,id,lang),undefined,id);
   const p=r.email.split("\n\n");
   assert.match(p[1],lang==="ar"?/مرشح|مرشّح|المرشح|تقييم|متقدم|متقدّم|مقابل|تمرين|المتقدمين|المتقدم|ملاحظة/:/interview|assess|candidate|applicant|exercise|screening/i,p[1]);
   const brand=p.find(v=>/(Evalufy|Talentera|إيفاليوفاي|تالنتيرا)/u.test(v)&&!v.startsWith(owner==="daniel"?"Daniel":"Marita"));
   assert.ok(brand&&brand.length>30,brand);
   assert.doesNotMatch(brand,/to the same scenario|share a note on the candidate|على نفس الموقف|ملاحظة مثل هذي|ملاحظة على ملف المرشح زي دي/);
   rows.add(brand.split("\n")[0]);
   assert.doesNotMatch(r.whatsapp,/أتصل بك|أعدك|I will send|I called|ready to drive|آمنة|مضمون/i);
  }
  assert.equal(rows.size,4);
 }
});
