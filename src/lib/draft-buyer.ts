// Compact content checks for application-generated copy, never a filter on
// edits made by the rep. A buyer can comment on evidence from a work sample
// without being asked to do the job or decide a candidate's fate.
import type {OutreachLanguage} from "./outreach-copy.ts";
const normalize=(s:string)=>s.normalize("NFKC").replace(/[\u0640\u064b-\u065f\u0670]/gu,"")
 .replace(/[إأآ]/gu,"ا").replace(/\s+/gu," ").trim().toLowerCase();

export function buyerMismatch(text:string){
 const s=normalize(text);
 if(/(?:^|[،,.!؟? ]+)يا (?:حضرة |استاذ |استاذة )?(?:مدير|مديرة|مسؤول|مسؤولة|مشرف|مشرفة|قائد|قائدة|مسئول|مسئولة|منسق|منسقة|اخصائي|اخصائية|رئيس)|بصفتك(?:م)? (?:(?:ال)?مدير|مسؤول|مشرف)|\b(?:dear (?:recruiter|hiring|talent|hr|manager)|as (?:the|a|your) (?:hr|head of|hiring|recruitment|talent acquisition|store|branch) (?:manager|director|lead|specialist|recruiter)|in your role as)\b/u.test(s))return true;
 if(/(?:\b(?:reject|eliminate|fail|pass|accept|hire|drop|exclude|disqualify|rule out) (?:this |the |that |either |an? )?(?:candidate|applicant|graduate|person|him|her)|\brule (?:the |a |an |this |that )?(?:candidate|applicant|graduate|them|him|her) out|\b(?:should|would|can) (?:the |this |an? )?(?:candidate|applicant|graduate) (?:pass|fail|advance|be (?:rejected|hired))|\b(?:deserves?|merits?) (?:an? )?interview|(?:نرفض|نستبعد|نقبل|نوظف|تستبعد|ترفض|يستبعد)(?:وا|ون)? (?:المرشح|المتقدم|الخريج)|(?:المرشح|المتقدم) (?:يستاهل|يستحق) (?:ال)?مقابلة)/u.test(s))return true;
 if(/يستاهل الوقفة|تفصيلة فارقة|(?:يعكس|يوضح|يكشف) كيف (?:يرتب|نوازن|يراعي|يتصرف)|يخلي اختيار البديل|as a language check|is useful in recruitment decisions|\b(?:hiring|screening|recruitment) (?:lens|signals?)\b|\b(?:below|above) is (?:an?|the) (?:example|exercise)|\bhere (?:is|are) (?:a )?(?:cold|sales)\b|\b(?:local draft|ai.generated)\b/u.test(s))return true;
 return false;
}

export function buyerQuiz(text:string){
 const s=normalize(text);
 if(!/[?؟]/.test(s))return false;
 if(/\b(?:would|could|should|do) you (?:first |rather )?(?:fix|handle|process|solve|prioriti[sz]e|authori[sz]e|calculate|reschedule|rebook|reassign|refund|enter) (?:this |the |an? )?(?:customer|passenger|refund|total|payment|shift|shipment|schedule|cashier|appointment|transaction|booking|amount|item|complaint)\b|(?:وش|ايه|شنو|شو|كيف|ازاي) (?:بتسوون|تسوون|تعملوا|هتعمل|تتصرفون|بتتصرف|بتردون|بتحسبون|هتحسب|توزعون)/u.test(s))return true;
 if(/\b(?:candidate|applicant|interview\w*|screening|assess\w*|hiring|recruit\w*|shortlist\w*|exercise|feedback|note|panel|reviewer|role.?play|response|reply|answers?|graduate|promise|test)\b|مرشح|متقدم|من المشرف|من مدير|من موظف|مقابل|توظيف|فرز|تقييم|تسجيل|ملاحظة|تراجعون|المراجع|خريج|اجاب|ردين|وعد|الاختبار|تمرين/u.test(s))return false;
 return /\b(?:would|will|should|could|do) you (?:first |rather )?(?:record (?:a )?zero|enter (?:a )?zero|verify (?:the )?(?:friday|count|figure)|check (?:the )?(?:bank|source|figure|refund|cashier|till)|label (?:a |the )?blank|flag (?:a |the )?blank|change the booking|move (?:the |a )?(?:clerk|cashier|worker)|prioriti[sz]e (?:the )?(?:customer|shipment)|refund|favor checking)|(?:وش|ايه|شنو|شو|ما|اي) (?:هي |هو )?اول (?:خطوة|مهمة|حاجة|شيء|تصرف|قرار)|(?:هل )?(?:تتاكدون من جاهزية|تحطون صفر|تسجلون صفر|تكتبون صفر|تنقلون احد|تنقلون شخص|تبدون بالصندوق)|لو (?:غاب|اعتذر) (?:الموظف|الكاشير).{0,80}(?:تسوون|تعملوا|تاخذونها|ينقله|بديل مدرب)/u.test(s);
}

// These instructions are stable across examples so requests still share a
// cache. Never append raw notes, an assumed role or a customer profile.
export function buyerInstruction(assessment:boolean,lang:OutreachLanguage){
 if(lang==="ar")return [
   "الطرف الآخر يشارك في التوظيف. لا تخاطبه بمسمى أو جنس ولا تجعله يؤدي عمل المرشح.",
   assessment?
   "في المكالمة سمِّ الوظيفة وفرقًا محددًا في ردود المتقدمين، واسأل إن كان يبان وقت الفرز. اسأل في emailQuestion إمتى يهمّهم يلاحظوا الفرق. اكتب خيارين معقولين بنفس اللباقة وأثر واضح على شخص واحد.":
   "في المكالمة اذكر ملاحظة مقابلة واقعية واقترح تفصيلة قد يحتاجها المقابل التالي. في emailQuestion اسأل عن المعلومة التي تستاهل تنتقل. المطلوب من المقابل فهم رد المرشح، مش مراجعة بيانات عميل أو بنك. لا تختبر القارئ ولا تطلب منه حل الموقف.",
   "اكتب واتساب كأنك تتكلم مع شخص واحد. اذكر مثالًا محتملاً واضحًا في نفس مجال الشغل. اكتب تفصيلة مختلفة عن التوظيف في linkedin والسؤال منفصل في linkedinQuestion. احذف أي فائدة عامة تنفع لأي شركة."
 ].join(" ");
 return [
   "Write to someone involved in hiring. Never address them by an assumed title, quiz them on the job, or ask them to judge an applicant.",
   assessment?
   "For the call, name a candidate role and one concrete response difference. Ask if that difference surfaces in screening. Use emailQuestion for a low-effort choice, such as when the recruiter would look for that detail. Each reply could be defensible. Let the reader see a consequence for one person.":
   "For the call name an interview note and the specific detail a second reviewer may need. Use emailQuestion for the detail the next interviewer would want to see. Anchor observed in what an applicant actually says or does in the fictional exercise. The next reviewer checks what the candidate said, never a real bank or customer.",
   "WhatsApp is a conversational teaser for one specific example. LinkedIn adds a different hiring insight. No abstract lesson. Start each channel with the specific detail itself. No 'that distinction', 'the hypothetical' or references to unseen examples."
 ].join(" ");
}
