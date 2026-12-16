import type {ExampleId} from "./conversation-examples.ts";
import type {DraftSet, OutreachLanguage} from "./outreach-copy.ts";

export type Perspective="assessment"|"interview"|"hiring"|"invitation";

// A note about a decision taken by a hiring team and a note about an
// applicant's work sample have different actors. Decide before prompting.
export function perspectiveFor(owner:string,example:ExampleId|undefined,interview:boolean,angle:number):Perspective{
 if(owner==="daniel")return "assessment";
 if(example==="graduates")return "invitation";
 return !interview||angle===1||angle===2||angle===4?"hiring":"interview";
}
export function coordinationBrief(mode:Perspective,lang:OutreachLanguage){
 if(mode==="assessment"||mode==="interview")return;
 const invite=mode==="invitation";
 if(lang==="ar")return {
  instruction:[
   "اكتب ملاحظة قصيرة للفريق على ملف مرشح. القرار قرار فريق التوظيف. المرشح خارج الفريق، لا يرسل الدعوة أو يوزّع الأدوار أو يسجل قراراتهم.",
   invite?"فرص الخريجين هي المعلومة المنشورة فقط إذا توفر مصدر. تخيل فريقين يرغبان في مقابلة نفس الخريج. ما الذي يحتاجه الفريق الثاني قبل أن يرسل دعوة أخرى؟":
    "اربط الموقف بدور الشخص في قرار التوظيف. بيّن كيف يستفيد الزميل التالي من الملاحظة.",
   "تخيل أثرًا واحدًا على المرشح دون الجزم أنه وقع. في المكالمة سمّ الموقف بوضوح. اسأل عن اختيار يهم القارئ، دون طلب شرح الإجراء أو حكم على شخص."
  ].join(" "),
  fields:{
   observed:"قرار واحد أخذه الفريق أو مسؤول التوظيف. اذكره بصيغة الغائب بحد أقصى عشر كلمات. المرشح لا يدير التوظيف.",
   nextCheck:"جملة توضح دور الشخص المسؤول من جهة العمل وما بقي له من خطوة، بلا أمر أو سؤال أو اقتباس.",
   call:"سؤال واحد قصير عن المعلومة التي يحتاجها الفريق في هذا الموقف تحديدًا. اذكر الموقف بصوت طبيعي.",
   emailQuestion:"سؤال مختلف عن قرار التوظيف يسهل الرد عليه، من غير تكرار الملاحظة أو طلب وصف العملية."
  }
 };
 return {
  instruction:[
   "Write one hiring team note on a candidate profile. Both actions belong to the hiring team. The applicant is not the coordinator and cannot send invitations, assign staff or log panel decisions.",
   invite?"Imagine two teams interested in meeting the same graduate. Only the programme is public. Show what one team needs to know to avoid a second invitation.":
    "Stick to the recruiting decision. Make clear what the next colleague can learn from the handover.",
   "Let the reader see the possible consequence for one person. Anchor the call to that scenario. Ask about a small hiring choice, never how to run a process or judge a person."
  ].join(" "),
  fields:{
   observed:"One decision taken by a recruiter or team, third person, at most ten words. The applicant is never the coordinator.",
   nextCheck:"One short sentence naming the team role and the open action. No instructions, quotes or question.",
   call:"One short spoken question about the detail the hiring team needs. Name the situation explicitly.",
   emailQuestion:"Ask one answerable recruiting question. Do not restate the note or ask for the entire process."
  }
 };
}

// Check generated fragments before saving. Do not alter text written by an SDR.
const normalize=(s:string)=>s.normalize("NFKC").replace(/[\u0640\u064b-\u065f\u0670]/gu,"").replace(/[إأآ]/gu,"ا")
 .replace(/\s+/gu," ").toLowerCase().trim();
const choosesInvitation=/\b(?:assign|allocat|coordinat|appoint|designat|select|nam|confirm|record|log|track|choos|pick|decid|schedul|send|notif|chose|manag|sent|set)\w* .{0,76}\b(?:invit\w*|panels?|interviewers?|teams?|decisions?|senders?|ownership|owners?|recruiters?)\b/u;
const hiringAction=/(?:^| )(?:[فسوب]?[يتب]?)?(?:ارسل|رسل|وزع|حدد|نسق|سجل|وثق|ختار|اختار|عين|سمي|سمى|كلف|اتفق)(?:ت)?$/u;
function applicantInCharge(s:string){
 for(const hit of s.matchAll(/\b(?:applicant|candidate|graduate|interviewee)(?:['’]s (?:interview |invitation )?(?:plan|note|record))? (?:has |had |would |will |can |must |should |also )?/gu)){
  const next=s.slice(hit.index+hit[0].length).split(/[.!?,\n]/u,1)[0];
  if(next.search(choosesInvitation)===0)return true;
 }
 for(const hit of s.matchAll(/(?:الخريج|المتقدم|المرشح)(?:ة)? /gu)){
  const next=s.slice(hit.index+hit[0].length).split(/[.!،؟\n]/u,1)[0].slice(0,90);
  if(!/(?:دعوة|دعوات|المرسل|مسؤول|الفريقين|الفريقان|اللجنة|القسمين|قرارات|قرار الفريق)/u.test(next))continue;
  const before=s.slice(Math.max(0,hit.index-18),hit.index).trimEnd();
  const after=next.replace(/^(?:هو |هي |اللي |من |راح )+/u,"").split(" ",1)[0];
  if(hiringAction.test(before)||hiringAction.test(after))return true;
 }
 return false;
}
const absentContext=(s:string)=>
 /^(?:as (?:noted|mentioned)|in (?:the |this |that )?(?:hypothetical|above|previous|earlier)|(?:that|this|the above) (?:distinction|detail|example|difference|choice|contrast|decision|comparison|exercise|note|scenario|situation|point|gap)|(?:these|those) (?:two )?(?:replies|options|examples|answers|candidates|decisions))\b/u.test(s)||
 /^[^.!?؟]{1,68}, (?:that|this) (?:distinction|example|difference|choice|contrast|comparison|exercise|decision|note|scenario|situation|point|gap)\b/u.test(s)||
 /^(?:في (?:هذا |هال|ذلك |هذي |هذه )?(?:ال)?(?:موقف|مثال|حوار|تمرين) (?:الافتراضي|السابق|المذكور)|(?:هال|هذا ال|هذه ال|هذي ال|هذي |هالـ)(?:فرق|فكرة|تفصيلة|نقطة|قرار|تمييز|ملاحظة|حالة|مثال|موقف|تجربة) |(?:الفرق|التفصيلة|الفكرة|النقطة|المثال|القرار|الموقف|التمرين) (?:ده|دي|دا) )/u.test(s);
const contextFreeCall=(s:string)=>
 /^(?:what|which) (?:one |specific )?(?:detail|part|information|point|signal)s? (?:would|should|could|will|does) (?:a |the |your )?(?:second |next )?(?:reviewer|interviewer|manager|team|recruiter|you) (?:want to |need to )?(?:check|see|read|know|want|need|verify|look for)(?: (?:in|on|from|at|about|during|before) (?:a |the |an |their )?(?:next |second )?(?:interview|interview note|candidate profile|handover|application|note|profile|file|round))?\??$/u.test(s)||
 /^(?:وش|شو|شنو|ايه|ما) (?:هي |اهم )?(?:المعلومة|معلومة|تفصيلة|التفصيلة|النقطة) (?:اللي |الي |التي )?(?:يحتاجها|يفضلها|تحتاجونها|تحتاجها) (?:المقابل|المراجع|المدير)(?: الثاني| التالي| القادم)?(?: في (?:المقابلة|الملاحظة|الملف))؟?$/u.test(s);
const speaksAboutAnswer=(s:string)=>
 /\bi(?:['’]ll| will| would|['’]d)? (?:promise (?:the |a |an |that )?(?:refund|return|money|payment|amount|date|customer)|reply in (?:arabic|english|both))\b|\b(?:reply|answer|respond|repeat|write|say|explain|send (?:it|the reply)) (?:it |this )?(?:once )?in (?:arabic and english|english and arabic|both languages)\b|(?:ارد|هرد|الرد|اجاوب|ساجيب|اكتب|ارسل الرد|اكرر) (?:عليه |عليها )?(?:باللغتين|بالعربي(?:ة)? و?الانجليزي)|(?:اوعد|اعد) (?:العميل|برد المبلغ)/u.test(s);
const verifiesBankInsteadOfInterview=(s:string)=>
 /\b(?:check|verify|confirm|ask|find out|see) (?:if|whether) (?:the )?bank (?:(?:had|has|already|actually) )*(?:confirmed|approved|given|provided|authori[sz]ed)\b|(?:يتاكد|يراجع|يتحقق|يساله|يسال|يتاكدون|يراجعون) (?:من )?(?:اذا |هل |ان |لو )?(?:كان )?البنك (?:كان )?(?:اكد|حدد|وافق)/u.test(s);

export function perspectiveIssue(mode:Perspective,key:keyof DraftSet,text:string,lang:OutreachLanguage){
 const s=normalize(text);
 if(mode!=="assessment"&&applicantInCharge(s))return "role" as const;
 if(mode==="assessment"&&key==="email"&&speaksAboutAnswer(s))return "voice" as const;
 if(mode==="interview"&&key==="email"&&verifiesBankInsteadOfInterview(s))return "role" as const;
 if((key==="call"||key==="whatsapp"||key==="linkedin")&&
    (absentContext(s)||key==="call"&&contextFreeCall(s)))return "context" as const;
 if(key!=="email"&&lang==="en"&&/\b(?:in (?:the|a) hypothetical|a hypothetical \w+ (?:exchange|scenario)|the aforementioned)\b/u.test(s))return "context" as const;
}
export function repeatsOperation(text:string,owner:string){
 const s=normalize(text);
 if(owner==="daniel")return false;
 return verifiesBankInsteadOfInterview(s)||applicantInCharge(s)||
  /^(?:how (?:will|would|does|do|can|should) (?:the |a |both )?(?:second |other |next )?(?:teams?|reviewer|interviewer|coordinator|panel) (?:receive|send|log|notify|be notified|confirm)|(?:كيف|ازاي|وشلون) (?:يعرف|بيعرف|يرسل|يستلم|يسجل|يتاكد) (?:الفريق|القسم|المراجع|المقابل))/u.test(s);
}
