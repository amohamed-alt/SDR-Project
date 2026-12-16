import type {ExampleId} from "./conversation-examples.ts";
import type {DraftSet,OutreachLanguage} from "./outreach-copy.ts";

function norm(s:string){
 return s.normalize("NFKC").replace(/[\u0640\u064b-\u065f\u0670]/gu,"").replace(/[إأآ]/gu,"ا")
  .replace(/\s+/gu," ").trim().toLowerCase();
}

// Check unquoted actions specific to the role. In Arabic a first-person past
// verb can also describe a woman. Match the speaker or a bare clause and
// object, not the verb alone. A whole, unattributed quote still needs a speaker.
function supervisorVoice(s:string){
 const wrapped=/^[«“"]([^»”"]+)[»”"][.!، ]*$/u.exec(s);
 const outside=wrapped?.[1]??s.replace(/[«“"][^»”"]+[»”"]/gu,"");
 if(/(?:استلامي (?:للصندوق|الكاشير)|زميلي (?:يدرب|يكمل|يغطي|يمسك|يفتح)|(?:بمسك|همسك|امسك) (?:انا )?(?:الصندوق|الكاشير)|انا (?:انقل|ادرب|اغطي) (?:الكاشير|الموظف|الصندوق|زميلي))/u.test(outside))return true;
 if(/(?:^|[.،,!] |(?:^| )انا )(?:و|ف)?(?:نقلت|خليت|حولت|كلفت|وقفت|بنقل|هنقل|انقل) (?:زميلي|زميلتي|زميل |زميلة |المشرف )|(?:^|[.،,!] |(?:^| )انا )(?:و|ف)?(?:غطيت|مسكت|فتحت|اغطي|بغطي|هغطي|وقفت (?:على|عند)) (?:الصندوق|الكاشير)/u.test(outside))return true;
 return /\bi(?:[’'](?:ll|d)| will| would)? (?:(?:run|work|take|cover|open|took|covered|opened|ran|worked) (?:over )?(?:at )?the (?:till|checkout|register)|(?:moved?|put|assigned?|assign|sent|send) (?:my|a|the) (?:trained )?(?:colleague|teammate|co.worker|supervisor) (?:to|on|onto|over to) (?:the )?(?:till|checkout|register))\b/u.test(outside);
}

function missingComparison(s:string){
 const pointer=s.match(/(?:هالفرق|هذا الفرق|الفرق ده)(?! بين)|\b(?:that|this) (?:difference|distinction|contrast)\b/u);
 if(!pointer)return false;
 const setup=s.slice(0,pointer.index);
 if(/\b(?:for|as) a (?:graduate |junior )?[\p{L} ]+, one \w+.{0,72}\band one \w+/u.test(setup))return true;
 return !/["«“]|\b(?:one|first)\b.{0,94}\b(?:other|another|second|one)\b|\b(?:or|versus|between|instead of|while)\b|(?:الاول|مرشح|واحد|احدهم|متقدم|مشرف).{0,80}(?:الثاني|التاني|اخر)|(?:^| )(?:او|ولا|بين|بدل|بينما) /u.test(setup);
}

function genericConclusion(s:string){
 return /(?:يعطي|يوفر|يضيف|يمنح) سياقا? (?:عمليا? |مهما? |مفيدا? )?(?:للقرار|لقرار|للتقييم)|\b(?:gives?|provides?|adds?) (?:useful |valuable |practical |important )?context for (?:the |a )?(?:hiring|recruitment|screening|interview) decisions?\b/u.test(s);
}

// Judge each original fragment on its own. A cold phone call cannot point
// to an unseen example in an email. Quoted candidates may speak in the first
// person. The salesperson introducing a case is a different speaker.
// Edit only generated questions. A direct quotation is evidence and must
// retain its original dialect even in a message for a different market.
export function localQuestion(text:string,market:string){
  if(!["QA","KW","BH","AE","SA","OM"].includes(market)||!/[ء-ي]/u.test(text))return text;
  const what=market==="SA"?"وش":market==="AE"?"شو":market==="OM"?"إيش":"شنو";
  return text.split(/(«[^»]*»|“[^”]*”|"[^"]*")/gu).map((s,i)=>i%2?s:s
    .replace(/(^|[\s،.(])[إا]متى(?=\s|[،.؟]|$)/gu,"$1متى")
    .replace(/(^|[\s،.(])(?:وش|شو|شنو|إيه|ايه)(?=\s|[،.؟]|$)/gu,"$1"+what)
  ).join("");
}

// A verified announcement does not verify a company's internal process.
// Keep the source distinct and leave quotes out of rewriting.
export function practiceAfterNews(s:string,lang:"en"|"ar",market:string){
  if(!s)return s;
  const first=s.split("\n")[0];
  if(lang==="ar"){
    if(/^(?:لو |إذا |تخيّ?ل|افترض|لنفترض|مثلًا|مثال )|(?:موقف افتراضي|تمرين |مثال |سيناريو )/u.test(first))return s;
    if(/^(?:فريقين |خريج |مرشّ?ح |متقدّ?م )/u.test(first))return "تخيّل إن "+s;
    return (market==="EG"?"في مثال للمقابلة، ":"في مثال توظيف، ")+s;
  }
  if(/^(?:suppose\b|say\b|if\b|imagine\b|what if\b|consider\b)|\b(?:practice|fictional|sample|hypothetical|exercise|scenario|role.play)\b/iu.test(first))return s;
  if(/^(?:A|An|The|Two|One|Both|Three|Each) /u.test(first))return "Imagine "+s[0].toLowerCase()+s.slice(1);
  return "Here’s a hiring example. "+s;
}

// A cold message can be read before the email. Give the applicant a role
// when the generator started halfway through an exercise. Never prefix a
// greeting, a quoted answer or text edited by the rep.
export function introduceApplicant(s:string,id:ExampleId|undefined,lang:OutreachLanguage,market:string){
 if(!id||!["service","retail","refund","analytics"].includes(id))return s;
 if(lang==="en"){
  if(!/^The (?:applicant|candidate) (?:offers?|promises?|waits?|sends?|suggests?|asks?|checks?|says?|proposes?|chooses?|notes?|decides?)\b/u.test(s)
     ||/\b(?:exercise|interview|work sample|scenario)\b/iu.test(s))return s;
  const role=id==="refund"?"bilingual support":id==="service"?"service adviser":id==="retail"?"store supervisor":"graduate analyst";
  return "In a "+role+" exercise, one "+s.slice(4);
 }
 if(!/^(?:المرشّ?ح|المتقدّ?م|مرشّ?ح|متقدّ?م) (?:عرض|اقترح|فضّ?ل|قرر|قرّ?ر|قال|كتب|مستعد|وعد|سأل|طلب|اختار|تأكّ?د) /u.test(s)
    ||/مقابلة|تمرين|اختبار|لوظيفة/u.test(s))return s;
 const role=id==="refund"?"موظف دعم باللغتين":id==="service"?"مستشار خدمة سيارات":id==="retail"?"مشرف فرع":"محلل بيانات حديث التخرج";
 return "في مقابلة "+role+"، "+s.replace(/^(?:ال)?(?:مرشّ?ح|متقدّ?م) /u,market==="EG"?"واحد من المرشحين ":"مرشّح ");
}

function assumesReturn(s:string){
 const accepted=s.match(/(?:the )?customer (?:has )?(?:agreed|confirmed|accepted) (?:to |a |the )?(?:return|come back|second trip)|(?:العميل (?:وافق|اكد) (?:انه |ان |علي |على )?(?:يرجع|الرجوع|العودة|رجعته|مشوار)|تم تاكيد رجع[ةه] العميل|اتفقوا على موعد تسليم السيارة)/u);
 if(!accepted)return false;
 const lead=s.slice(0,accepted.index).split(/[.!?؟،]/u).at(-1)??"";
 return !/\b(?:if|whether|unless|until)\b|(?:^| )(?:لو|اذا|ان كان|هل|لين|حتى) /u.test(lead);
}

export function firstTouchIssue(key:keyof DraftSet,text:string,scenario?:ExampleId){
 const s=norm(text);
 if(scenario==="graduates"){
   // A contact record is not an invitation status. Preserve a concrete
   // task or call reminder and replace only an ambiguous channel.
   if(/\bcontact (?:is still|remains?|is left|stays?) open\b|(?:التواصل|الاتصال) (?:ما زال|لا يزال|يبقى|باقي) مفتوح/u.test(s))return "context" as const;
   if(key==="subject"&&/^(?:(?:single|one|shared) )?interview (?:invitation|invite) owner(?:ship)?[.!]?$/u.test(s))return "context" as const;
 }
 if(scenario==="service"&&(assumesReturn(s)||/من كيف عرف|من كيف تاكد|قبل تثبيت الترتيب/.test(s)))return "quality" as const;
 if(scenario==="service"&&/\b(?:roadworthy|safe to drive|guarantee[sd]? (?:a |the )?(?:free |same.day )?(?:pickup|polish)|(?:free|complimentary) polish)\b|تلميع مجان|صالح[ةه] للقياد|امن[ةه] للقياد/u.test(s))return "quality" as const;
 if(scenario==="catalogue"&&/\b(?:guessed|invented|estimated|made.up) sizes|مقاسات (?:تقديري|افتراضي|تخميني)/u.test(s))return "quality" as const;
 if(scenario==="merchandising"&&/\b(?:skip(?:s|ped)?|miss(?:es|ed)?) both (?:visits|stores)|الغي الزيارتين/u.test(s))return "quality" as const;
 if(scenario==="tender"&&/(?:\bconfirmed the (?:launch )?date (?:with|to) (?:our |the )?(?:customer|client)\b|\bpromised a launch date\b|اكد(?:ت|نا)? للعميل (?:تاريخ|موعد) الاطلاق)/u.test(s))return "quality" as const;
 if(key==="subject"){
   // A first contact must not masquerade as a service update or reply.
   if(/^(?:re|fw|fwd|رد|اعادة توجيه)\s*[:：]/u.test(s))return "quality" as const;
   // Operational details alone can easily be mistaken for a billing alert,
   // a support request or an internal deadline. Keep the hiring cue visible.
   if(scenario&&!/\b(?:applicants?|candidate(?:s)?|interview(?:ers?|s)?|assess(?:ment|ing)|screening|shortlists?|hiring|recruit(?:er|ers|ment)|work sample)\b|متقدم|مرشح|مقابل|توظيف|تقييم|ترشيح|فرز/u.test(s))return "quality" as const;
   return;
 }
 if(scenario==="refund"){
   if(/\bone (?:bilingual |support )?(?:candidate|applicant|agent)\b.{0,110}\b(?:the other|another) (?:bilingual |support )?(?:applicant|candidate|agent|waits?|calls?|promises?|offers?|says?|replie[ds]|responds?|writes?|gives?|makes?)\b|\btwo (?:bilingual |support )?(?:candidates?|applicants?|agents?)\b|(?:مرشح|متقدم)(?:ين|ان) |(?:مرشح|متقدم) .{0,55}(?:مرشح|متقدم) (?:اخر|ثان)/u.test(s))return "role" as const;
   if(/\b(?:you(?:’ll|'ll| will) (?:get|have|receive) (?:your|the) (?:money|refund)|i(?:’ll|'ll| will) (?:return the money|refund you|have your money back)|(?:refund|money) (?:will |would )?(?:be (?:paid|returned)|arrive|reach you)) (?:by )?(?:tomorrow|today)|(?:المبلغ|الفلوس) (?:بترجع|هيرجع|هترجع|يرجع|بيوصلك|هتوصلك) (?:بكر[اه]|اليوم|النهارده)/u.test(s))return "quality" as const;
 }
 if(scenario==="analytics"&&/\b(?:fell|dropped|down|declined) to zero\b|\b(?:friday[’']?s? (?:count|figure|total|applications?) (?:is|was|are|were)|(?:report|log|enter|record|assume) (?:a )?) ?zero\b|(?:نزلت? (?:ل|ال[ىي])|نسجلها |اكتبها |نعتبرها |حسبها |حسبتها )صفر(?:ا)?(?:[ .»]|$)/u.test(s)&&
   !/(?:\bnot (?:a )?zero|isn.t zero|\bnever (?:enter|assume)|مش صفر|مو صفر|ما (?:اعتبر|احط|اسجل))/u.test(s))return "quality" as const;
 if(key==="email")return;
 if(scenario==="refund"&&/\b(?:translated from english\b|english \(translated\))|(?:ترجم[ةه]|مترجم[ةه]?) (?:من|عن) (?:اللغة )?العربي/u.test(s))return "quality" as const;
 if(genericConclusion(s))return "quality" as const;
 // The short call may be the first thing a buyer hears. Two unidentified
 // people splitting work can sound like a real shift, not two applicants.
 if(key==="call"&&scenario==="retail"&&/(?:واحد |الاول ).{0,80}(?:الثاني |التاني )/u.test(s)&&
    !/متقدم|مرشح|اجابتين|اجابات|الردين/u.test(s))return "context" as const;
 if(key==="call"&&scenario==="retail"&&/صندوق|كاشير/u.test(s)&&/وش التفصيل|ايه التفصيل|شنو التفصيل|شو التفصيل/u.test(s)&&
    !/تدريب|المتدرب|الموظف الجديد|الافتتاح/u.test(s))return "context" as const;
 if(key==="call"&&scenario==="service"&&/(?:يختار|يقرر|يحدد).{0,60}(?:الخامس[ةه]|الساع[ةه] خمس|مشوار|استلام)/u.test(s)&&
    !/العميل|الزبون|يناسب|يسال|يتاكد|يفضل/u.test(s))return "context" as const;
 if(/^(?:for|with|about|in the case of) (?:this|that) (?:graduate|candidate|applicant)\b|^(?:بالنسبة ل|عن )(?:هذا ال|هال|هذه ال)(?:مرشح|متقدم|خريج)/u.test(s)||missingComparison(s))return "context" as const;
 if(scenario==="refund"&&/\bboth (?:refund )?promises\b|الوعدين/u.test(s)&&!/\b(?:today|arabic|english|when|until|if)\b|اليوم|النهارده|بالانجليزي|بالعربي/u.test(s))return "context" as const;
 if(/^(?:في |به)(?:هال|هذا ال|هذه ال|هذي ال|ذلك ال)(?:موقف|مثال|سيناريو|تمرين|حالة|سياق|قرار)(?: |[،.])|^(?:مثال (?:محتمل|افتراضي)|نموذج مقترح)\s*[:،]|^(?:in |given |for |with )(?:that|this) (?:situation|scenario|example|case|exercise)\b/u.test(s))return "context" as const;
 const pair=s.match(/\b(?:between|compare|comparing|of|about) (?:these|the|those) (?:two )?(?:answers|responses|replies|options)\b|(?:بين |من |في |عن )(?:هال|ال)(?:ردين|اجابتين|خيارين|جوابين)|^(?:the two (?:answers|responses|replies)|الردين |الاجابتين )/u);
 if(pair&&!/[“«"»”]|\bone (?:candidate|applicant|reply|says)\b.{1,75}\b(?:another|other)\b|(?:واحد |الاول |احدهم ).{0,60}(?:الثاني|التاني|اخر)/u.test(s.slice(0,pair.index)))return "context" as const;
 if(supervisorVoice(s))return "voice" as const;
}

// A sensible follow-up asks about one piece of evidence still missing. It
// need not repeat the nouns in the example. Avoid rejecting short questions
// that introduce a real alternative or a new detail.
export function echoesAnswer(body:string,ask:string){
 const words=(s:string)=>norm(s).match(/\p{L}+/gu)??[];
 const skip=/^(?:the|our|would|your|there|here|could|should|with|they|have|both|this|that|which|their|from|before|when|what|where|who|does|will|about|كيف|اللي|يكون|مين|اذا|تفضلون|ينفع|يفيدكم|تفضلوا|عندكم|تحتاجون)$/u;
 const keys=(s:string)=>words(s).filter(w=>w.length>=3&&!skip.test(w)).map(w=>w
   .replace(/^(?:[وفب]?ال)(?=[\u0621-\u064a]{3})/u,"").replace(/^(?:[وفب])(?=يسجل|يرسل|يحدد)/u,"")
   .replace(/^(record|own|send|log|confirm|check|name|note|team|decid|wait|count)(?:s|ed|ing|d)?$/u,"$1")
   .replace(/^(?:decisions?|decide[sd]?)$/u,"decid"));
 const a=norm(ask),b=norm(body);
 if(/\b(?:or|instead|except|unless)\b|(?:^| )(?:او|ولا|بدل|لو|الا) /u.test(a))return false;
 const seen=new Set(keys(b)),question=[...new Set(keys(a))];
 if(question.length>=4&&question.every(w=>seen.has(w)))return true;
 // A repeated phrase can still point to an unanswered person or stage.
 // Catch vague prompts to clarify the same action, not useful references.
 const shared=question.filter(word=>seen.has(word));
 const roleOrStage=/\b(?:who|whose|recruiter|reviewer|manager|interviewer|interview|screening|shortlist|panel)\b|(?:^| )(?:مين|من اللي|لمن|المدير|المشرف|المراجع|المقابلة|الفرز)(?: |[؟])/u;
 if(shared.length>=3&&!roleOrStage.test(a)&&
   /^(?:what (?:further |extra |additional )?(?:detail|information|context) (?:would|could) (?:help|explain|clarify)|when would you (?:look for|review|assess) (?:the )?(?:reasoning|thinking|reason) behind|(?:وش|شنو|شو|ايه|ايش) (?:يهمكم|اللي يهمكم|يفرق) في )/u.test(a))return true;
 const emptyAsk=a.match(/^what (?:other |extra |additional )?(?:detail|information|context) would (?:clarify|explain|confirm|make clear) (.+?)\?$/u);
 if(emptyAsk){
   const terms=keys(emptyAsk[1]);
   if(terms.length>=2&&terms.every(word=>seen.has(word)))return true;
 }
 const roles=(s:string)=>/\b(?:coordinator|team|recruiter|panel)\b|المنسق|الفريق|مسؤول/u.test(s);
 const invite=(s:string)=>/invit\w+|الدعوة/u.test(s);
 return roles(a)&&roles(b)&&invite(a)&&invite(b)&&
   /(?:\b(?:own\w*|send\w*|responsible)\b|يرسل|مسؤول|صاحب)/u.test(b)&&
   /^(?:how (?:should|does|would) (?:the |a )?(?:coordinator|team|recruiter) (?:note|log|record|document)|would (?:one|the|a) team (?:own|send)|(?:كيف|ازاي|وشلون) (?:المنسق |الفريق )?(?:يوثق|يسجل|يحدد))/u.test(a);
}

export function scenarioAdvice(scenario:ExampleId|undefined,assessment:boolean,lang:OutreachLanguage){
 const ar=lang==="ar";
 if(scenario==="service")return ar?
  "الاختيار بين الاستلام في الخامسة والرجوع للتلميع الاختياري، أو مشوار واحد في اليوم التالي بعد موافقة العميل. لا وعود أو أحكام فنية أو خدمات مجانية.":
  "Pickup at five or one trip tomorrow. The optional polish must wait. Both options need the customer’s agreement. Never guarantee service, waive charges or make technical claims.";
 if(scenario==="merchandising")return ar?
  "الوقت المتاح يكفي زيارتين فقط. طلب المحل ركنًا إضافيًا. ركّز على ما اتفقوا عليه مع المحل أو وقت طلب تغطية الزيارة، ولا تفترض موافقة المشرف.":
  "Two remaining visits fill the time available. A shop asks for another display. Compare a later display with asking the lead for cover. Assume no cover until approved.";
 if(scenario==="tender")return ar?
  "موعدان مقترحان للإطلاق بينهما أسبوع. المراجعة داخلية وعرض العميل غدًا. يمكن إظهار الموعدين للمراجعة أو ترك التاريخ مفتوحًا. لا موعد مؤكد للعميل.":
  "Tomorrow’s presentation has two provisional dates a week apart. Compare flagging both in an internal review with holding the date open. Never confirm either to the client.";
 if(scenario==="catalogue")return ar?
  "المقارنة في المتجر تحتاج مقاس قطعتين. التأكيد متوقع خلال ساعة. قارِن نشر المؤكد بانتظار المقاسات. لا تخمين أو وعد مؤكد بوقت وصولها.":
  "The missing sizes matter for comparison and may arrive in an hour. Publish verified items or wait for the set. No guessed sizes or guaranteed time.";
 if(scenario==="refund")return ar?
  "مرشح واحد يرد على طلب استرداد بالعربي وبالإنجليزي. اذكر الترجمة في الإيميل فقط، ولا تكتب اسم اللغة قبل الاقتباس. الفرق في ميعاد تحديث العميل لو البنك ما رد. لا موعد لرد الفلوس ولا مقارنة أشخاص أو مستوى لغة. ثبّت المعنى في كل قناة.":
  "One bilingual applicant, one refund request, two languages. The app labels the email. No translation labels on chat. Mention hiring in the subject. The reply in Arabic offers a same-day update. The reply in English offers a call once the bank confirms. Compare the expected follow-up, never fluency or people. No payout date in any channel.";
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
