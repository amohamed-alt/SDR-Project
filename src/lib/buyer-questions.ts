import type {ExampleId} from "./conversation-examples.ts";
import {marketCode,type OutreachLanguage} from "./outreach-copy.ts";
import {recipientLabel,type OutreachRecipient} from "./outreach-personal.ts";

type FollowThrough=[evaluation:string,note:string];
// Supervisors tend to need different evidence from recruitment teams.
// Select the question locally. No job title or private notes in copy.
const operations:Partial<Record<ExampleId,Record<"en"|"ar"|"eg",FollowThrough>>>={
 retail:{
  en:["Would the branch lead compare who took over training?","Would you keep the coaching decision with the interview note?"],
  ar:["يفرق مع مدير الفرع مين تولّى التدريب؟","تنفع ملاحظة التدريب لمدير الفرع قبل المقابلة؟"],
  eg:["بيفرق مع مدير الفرع مين كمّل التدريب؟","مدير الفرع محتاج يشوف قرار التدريب قبل المقابلة؟"],
 },
 refund:{
  en:["Does the support lead check what happens if the bank stays silent?","Would both replies help the support lead plan the next question?"],
  ar:["مشرف الدعم يراجع توقع العميل لو ما ردّ البنك؟","يفيد المشرف نصّ الردّين عشان يجهّز سؤاله؟"],
  eg:["مشرف الدعم بيراجع توقع العميل لو البنك ما ردّش؟","نص الردّين يساعد المشرف يجهّز سؤاله؟"],
 },
 healthcare:{
  en:["Does the clinic lead listen for how the patient chose?","Would the clinic lead keep the patient’s choice in the note?"],
  ar:["يفرق مع مسؤول المواعيد كيف عرف المرشح رغبة المراجع؟","مسؤول المواعيد يحتاج يشوف اختيار المراجع في الملاحظة؟"],
  eg:["بيفرق مع مسؤول المواعيد المرشح عرف رغبة المريض إزاي؟","مسؤول المواعيد محتاج يشوف اختيار المريض في الملاحظة؟"],
 },
 site:{
  en:["Would a site lead want the reason for waiting an hour?","Would the project lead ask when the crew could still switch?"],
  ar:["مدير الموقع يهمّه سبب الانتظار ساعة؟","مدير المشروع يحتاج يسأل عن آخر فرصة لنقل الفريق؟"],
  eg:["مدير الموقع يهمّه سبب الانتظار ساعة؟","مدير المشروع محتاج يسأل عن آخر فرصة لنقل الفريق؟"],
 },
 logistics:{
  en:["Would dispatch listen for how much time the buyer still has?","Would the dispatch lead want the crew’s cutoff in the note?"],
  ar:["يهم مسؤول الشحن كم بقى للعميل عشان يقرّر؟","يفيد مسؤول الشحن تسجيل آخر وقت للتفريغ؟"],
  eg:["بيفرق مع مسؤول الشحن فاضل قد إيه للعميل يقرّر؟","يفيد مسؤول الشحن إن الملاحظة فيها آخر ميعاد للتفريغ؟"],
 },
 sales:{
  en:["Does the sales lead check what the buyer can approve today?","Would the sales lead want to see both estimated prices?"],
  ar:["مدير المبيعات يراجع أي أسعار يقدر العميل يعتمدها اليوم؟","مدير المبيعات يحتاج يشوف السعرين التقديريين؟"],
  eg:["مدير المبيعات بيراجع أنهي أسعار العميل يقدر يعتمدها النهارده؟","مدير المبيعات محتاج يشوف السعرين المبدئيين؟"],
 },
};

function team(title=""){
 if(title.length>90||/[@<>\r\n]|https?:|instructions|password|تجاهل/i.test(title))return;
 if(/\b(?:talent acquisition|recruit(?:er|ing|ment)?|human resources|people operations|hrbp|hr)\b|استقطاب|توظيف|موارد بشرية|الموارد البشرية/i.test(title))return "recruiting";
 if(/\b(?:operations?|support|dispatch|branch|store|sales|site|clinic|shipping|customer service)\b|العمليات|التشغيل|خدمة العملاء|الدعم|الفرع|الشحن|المبيعات|العيادة|الموقع/i.test(title))return "operations";
}

export function buyerQuestion(task:OutreachRecipient,id:ExampleId,lang:OutreachLanguage,defaultLine:string){
 const group=team(task.title);
 if(!group)return defaultLine;
 const locale=lang==="en"?"en":marketCode(task.country)==="EG"?"eg":"ar";
 const local=group==="operations"?operations[id]?.[locale]:undefined;
 const line=local?.[task.owner==="daniel"?0:1]??defaultLine;
 const company=recipientLabel(task,lang);
 if(!company||company.length>26||company.split(" ").length>3||line.includes(company))return line;
 return lang==="en"?"At "+company+", "+line[0].toLowerCase()+line.slice(1):"في "+company+"، "+line;
}
