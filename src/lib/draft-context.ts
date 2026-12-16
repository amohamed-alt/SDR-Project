import type {ExampleId} from "./conversation-examples.ts";
import type {DraftSet,OutreachLanguage} from "./outreach-copy.ts";

function norm(s:string){
 return s.normalize("NFKC").replace(/[\u0640\u064b-\u065f\u0670]/gu,"").replace(/[إأآ]/gu,"ا")
  .replace(/\s+/gu," ").trim().toLowerCase();
}

// Judge each original fragment on its own. A cold phone call cannot point
// to an unseen example in an email. Quoted candidates may speak in the first
// person. The salesperson introducing a case is a different speaker.
export function firstTouchIssue(key:keyof DraftSet,text:string,scenario?:ExampleId){
 const s=norm(text);
 if(key==="subject")return;
 if(scenario==="refund"){
   if(/\bone (?:candidate|applicant|agent)\b.{0,95}\b(?:the other|another)\b|\btwo (?:candidates?|applicants?|agents?)\b|(?:مرشح|متقدم)(?:ين|ان) |(?:مرشح|متقدم) .{0,55}(?:مرشح|متقدم) (?:اخر|ثان)/u.test(s))return "role" as const;
   if(/\b(?:you(?:’ll|'ll| will) (?:get|have|receive) (?:your|the) (?:money|refund)|i(?:’ll|'ll| will) (?:return the money|refund you|have your money back)|(?:refund|money) (?:will |would )?(?:be (?:paid|returned)|arrive|reach you)) (?:by )?(?:tomorrow|today)|(?:المبلغ|الفلوس) (?:بترجع|هيرجع|هترجع|يرجع|بيوصلك|هتوصلك) (?:بكر[اه]|اليوم|النهارده)/u.test(s))return "quality" as const;
 }
 if(scenario==="analytics"&&/\b(?:fell|dropped|down|declined) to zero\b|\b(?:friday[’']?s? (?:count|figure|total|applications?) (?:is|was|are|were)|(?:report|log|enter|record|assume) (?:a )?) ?zero\b|(?:نزلت? (?:ل|ال[ىي])|نسجلها |اكتبها |نعتبرها |حسبها |حسبتها )صفر(?:ا)?(?:[ .»]|$)/u.test(s)&&
   !/(?:\bnot (?:a )?zero|isn.t zero|\bnever (?:enter|assume)|مش صفر|مو صفر|ما (?:اعتبر|احط|اسجل))/u.test(s))return "quality" as const;
 if(key==="email")return;
 if(/^(?:في |به)(?:هال|هذا ال|هذه ال|هذي ال|ذلك ال)(?:موقف|مثال|سيناريو|تمرين|حالة|سياق|قرار)(?: |[،.])|^(?:مثال (?:محتمل|افتراضي)|نموذج مقترح)\s*[:،]|^(?:in |given |for |with )(?:that|this) (?:situation|scenario|example|case|exercise)\b/u.test(s))return "context" as const;
 const pair=s.match(/\b(?:between|compare|comparing|of|about) (?:these|the|those) (?:two )?(?:answers|responses|replies|options)\b|(?:بين |من |في |عن )(?:هال|ال)(?:ردين|اجابتين|خيارين|جوابين)|^(?:the two (?:answers|responses|replies)|الردين |الاجابتين )/u);
 if(pair&&!/[“«"»”]|\bone (?:candidate|applicant|reply|says)\b.{1,75}\b(?:another|other)\b|(?:واحد |الاول |احدهم ).{0,60}(?:الثاني|التاني|اخر)/u.test(s.slice(0,pair.index)))return "context" as const;
 const outside=s.replace(/[«“"][^»”"]+[»”"]/gu,"");
 if(/(?:استلامي (?:للصندوق|الكاشير)|زميلي (?:يدرب|يكمل|يغطي|يمسك|يفتح)|(?:بمسك|همسك|امسك) (?:انا )?(?:الصندوق|الكاشير)|انا (?:انقل|ادرب|اغطي) (?:الكاشير|الموظف|الصندوق|زميلي))|\b(?:i (?:run|work|take|cover|open)|i['’]ll (?:run|take|cover|open)) the (?:till|checkout|register)\b/iu.test(outside))return "voice" as const;
}

// A sensible follow-up asks about one piece of evidence still missing. It
// need not repeat the nouns in the example. Avoid rejecting short questions
// that introduce a real alternative or a new detail.
export function echoesAnswer(body:string,ask:string){
 const words=(s:string)=>norm(s).match(/\p{L}+/gu)??[];
 const skip=/^(?:the|our|would|your|there|here|could|should|with|they|have|both|this|that|which|their|from|before|when|what|where|who|does|will|about|كيف|اللي|يكون|مين|اذا|تفضلون|ينفع|يفيدكم|تفضلوا|عندكم|تحتاجون)$/u;
 const keys=(s:string)=>words(s).filter(w=>w.length>=3&&!skip.test(w)).map(w=>w
   .replace(/^(?:[وفب]?ال)(?=[\u0621-\u064a]{3})/u,"").replace(/^(?:[وفب])(?=يسجل|يرسل|يحدد)/u,"")
   .replace(/^(record|own|send|log|confirm|check|name|note|team|decid)(?:s|ed|ing|d)?$/u,"$1")
   .replace(/^(?:decisions?|decide[sd]?)$/u,"decid"));
 const a=norm(ask),b=norm(body);
 if(/\b(?:or|instead|except|unless)\b|(?:^| )(?:او|ولا|بدل|لو|الا) /u.test(a))return false;
 const seen=new Set(keys(b)),question=[...new Set(keys(a))];
 if(question.length>=4&&question.every(w=>seen.has(w)))return true;
 const roles=(s:string)=>/\b(?:coordinator|team|recruiter|panel)\b|المنسق|الفريق|مسؤول/u.test(s);
 const invite=(s:string)=>/invit\w+|الدعوة/u.test(s);
 return roles(a)&&roles(b)&&invite(a)&&invite(b)&&
   /(?:\b(?:own\w*|send\w*|responsible)\b|يرسل|مسؤول|صاحب)/u.test(b)&&
   /^(?:how (?:should|does|would) (?:the |a )?(?:coordinator|team|recruiter) (?:note|log|record|document)|would (?:one|the|a) team (?:own|send)|(?:كيف|ازاي|وشلون) (?:المنسق |الفريق )?(?:يوثق|يسجل|يحدد))/u.test(a);
}

export function scenarioAdvice(scenario:ExampleId|undefined,assessment:boolean,lang:OutreachLanguage){
 const ar=lang==="ar";
 if(scenario==="refund")return ar?
  "نفس المرشح يرد مرتين على طلب استرداد واحد، بالعربي وبالإنجليزي. الفرق في ميعاد تحديث العميل لو البنك ما رد. لا موعد لرد الفلوس ولا مقارنة أشخاص أو مستوى لغة. ثبّت المعنى في كل قناة.":
  "One bilingual applicant, one refund request, two languages. The reply in Arabic offers a same-day update. The reply in English offers a call once the bank confirms. Compare the expected follow-up, never fluency or people. No payout date in any channel.";
 if(scenario==="analytics"&&assessment)return ar?
  "رقم الجمعة ناقص. خريجان لاحظا المعلومة الناقصة، واحد يرسل مجموعًا مبدئيًا من دون الجمعة والآخر ينتظر التأكيد. لا تستنتج رقمًا. اسأل إن كان شرح السبب يبان بالفرز.":
  "Friday’s count is missing. Both graduates spot it. One sends a clearly labelled subtotal through Thursday. The other waits to confirm Friday before releasing a total. No invented figures. Ask when the reasoning becomes visible.";
 if(scenario==="graduates"&&!assessment)return ar?
  "بدل الحديث عن الإجراءات اكتب الملاحظة نفسها. فريقان مهتمان بخريج، الدعوة عند شخص محدد وخطوة لم تتأكد. اسأل عما يحتاج الفريق الثاني رؤيته قبل ما يتواصل.":
  "Write the note a recruiter would actually paste. Two teams want to meet one graduate. Name a single owner and what remains open. Avoid 'decides who owns'. Ask which extra detail prevents the other team from reaching out twice.";
 if(scenario==="retail")return ar?
  "كاشير اعتذر قبل الافتتاح، زميلان متدرّبان على الصندوق وموظف جديد يتعلّم. وضّح في المكالمة من يواصل تدريبه. في واتساب احك بلسان المندوب لا المشرف.":
  "A cashier cancels before opening. Both colleagues can cover the till. Who continues coaching the new starter is the detail that matters. On chat describe the choice, never speak as the supervisor.";
 return "";
}
