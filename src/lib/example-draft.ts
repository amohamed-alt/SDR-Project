import {workLines} from "./conversation-lines.ts";
import { caseFor, type ExampleId } from "./conversation-examples.ts";
import type { OutreachRecipient } from "./outreach-personal.ts";
import { greeting, invitation, marketCode, repBrand, repLabel, type DraftSet, type OutreachLanguage } from "./outreach-copy.ts";

type Hook=[subject:string,situation:string,observation:string];
const hooks:Record<ExampleId,Record<OutreachLanguage,Hook>>={
 retail:{
   en:["Opening a store short-staffed","a cashier calling in sick before opening","Running a closing shift doesn’t show who you’d put on the till at opening."],
   ar:["فتح الفرع لو غاب الكاشير","غياب الكاشير قبل الافتتاح","الخبرة في إغلاق الفرع ما توضح كيف يفتحه المشرف لو غاب الكاشير."]},
 refund:{
   en:["Two replies to a late refund","a late refund with no confirmed date","Two polite refund replies. Only one promises a date the bank hasn’t confirmed."],
   ar:["ردّان على استرداد متأخر","تأخّر استرداد المبلغ من غير موعد مؤكد","ردّين عن استرداد المبلغ بنفس اللباقة، بس واحد يوعد بموعد تحويل غير مؤكد."]},
 healthcare:{
   en:["A new appointment but no ride","a changed appointment and a pre-booked ride","An earlier slot is little help if the patient’s ride is booked for later."],
   ar:["موعد بديل ومواصلات محجوزة","تغيير موعد مراجع رتّب مواصلاته","أول موعد متاح ما يفيد المراجع إذا ما فيه مواصلات توصله."]},
 site:{
   en:["The crew is here. Supplies aren’t.","a crew waiting for a late delivery","Moving the crew only helps if the other job can start without the same delivery."],
   ar:["الفريق وصل قبل التوريد","تأخّر التوريد بوجود فريق التركيب","نقل الفريق لموقع ثاني ما يفيد إذا العمل هناك ينتظر نفس الشحنة."]},
 airline:{
   en:["A missed connection and one seat","a missed connection with no confirmed seat","There’s a difference between finding the next flight and confirming a seat on it."],
   ar:["رحلة بديلة أم مقعد مؤكد","رحلة ربط فاتت المسافر","معرفة موعد الرحلة البديلة شيء وتأكيد مقعد عليها شيء ثاني."]},
 graduates:{
   en:["One graduate, two panels","two panels inviting one graduate","Two teams can both say yes and still send a graduate conflicting invitations."],
   ar:["خريج واحد ودعوتان","اختيار فريقين للخريج نفسه","لو فريقين اختاروا نفس الخريج، ممكن توصله دعوتين في نفس الوقت."]},
 hospitality:{
   en:["The booking that isn’t there","a guest whose booking is missing","Making a new reservation might mean charging a guest twice."],
   ar:["حجز واحد وخصمان","حجز غير ظاهر وقت وصول النزيل","حجز غرفة من جديد ممكن يخلّي النزيل يدفع مرتين."]},
 sports:{
   en:["A valid ticket that won’t scan","a ticket failing just before kick-off","A valid ticket can still stop a whole queue just before kick-off."],
   ar:["التذكرة صالحة والبوابة ترفضها","تعطّل تذكرة قبل المباراة","تذكرة صالحة ما تفتح البوابة ممكن توقّف طابور كامل قبل المباراة."]},
 logistics:{
   en:["Booking a crew before delivery","a delivery with no new arrival time","A late shipment can leave the customer paying an unloading crew to wait."],
   ar:["حجز فريق التفريغ قبل وصول الشحنة","شحنة متأخرة وفريق ينتظرها","خبر تأخّر الشحنة ما يكفي العميل عشان يقرر متى يحجز فريق التفريغ."]},
 education:{
   en:["One document before the deadline","a missing transcript near the deadline","“Incomplete file” leaves the applicant guessing what to upload before the deadline."],
   ar:["المستند الناقص قبل إغلاق التقديم","كشف درجات ناقص قبل انتهاء التقديم","عبارة «الملف ناقص» ما تقول للمتقدّم أي مستند يرفعه قبل إغلاق التقديم."]},
 banking:{
   en:["A charge the customer can’t place","an unfamiliar charge on a statement","A reassuring answer can still promise a reversal before anyone checks the charge."],
   ar:["رسم غير واضح في كشف الحساب","رسم لا يعرف العميل سببه","رد مطمئن ممكن يوعد بإرجاع المبلغ قبل ما أحد يراجع العملية."]},
 technology:{
   en:["The second password reset","a failed password reset","Another reset repeats the first step. The error message could change the next one."],
   ar:["بعد تغيير كلمة المرور","استمرار مشكلة الدخول بعد تغيير كلمة المرور","رسالة الخطأ ممكن تغيّر الحل قبل ما نطلب من المستخدم يكرر نفس الخطوة."]},
 property:{
   en:["When the viewing falls through","a viewing for an already reserved home","A nearby property won’t help if it was the layout that mattered."],
   ar:["بديل لوحدة محجوزة","طلب معاينة وحدة انحجزت","الوحدة القريبة ما تكون بديل مناسب لو اللي يهم العميل هو التقسيم."]},
 production:{
   en:["A rush order before dispatch","a rush order before a fixed dispatch","A rush order can displace the only shipment with a fixed departure."],
   ar:["طلب عاجل قبل الشحن","تقديم طلب عاجل في جدول الإنتاج","تقديم طلبية عاجلة ممكن يأخّر الطلب الوحيد اللي له موعد شحن ثابت."]},
 teaching:{
   en:["Who moves the counters","a child learning halves","A teacher can explain halves perfectly and still not know if the child understood."],
   ar:["مين يقسم القطع","شرح النصف لطالب","المعلم ممكن يشرح النصف بوضوح ويظل فهم الطالب غير واضح."]},
 transfer:{
   en:["A third transfer","a caller explaining a problem twice","Two agents apologise. One asks the caller to tell the entire story again."],
   ar:["بعد التحويل الثالث","عميل شرح الشكوى مرتين","الاثنين اعتذروا عن التحويل. واحد منهم طلب من العميل يعيد الحكاية كلها."]},
 nursing:{
   en:["One nursing interview, two sites","a nurse shortlisted for another site","A strong nursing interview can leave just one question for a second site."],
   ar:["مقابلة تمريض وفرع ثانٍ","مرشحة تمريض لفرع آخر","أحيانًا يكفي سؤال واحد للفرع الثاني بعد مقابلة التمريض الأولى."]},
 procurement:{
   en:["The line missing from the quote","a quote without delivery costs","Two equal quotes can hide one missing delivery charge."],
   ar:["تكلفة ناقصة في عرض المورد","عرض مورد بدون تكلفة التوصيل","ممكن عرضين يتساوون في السعر وواحد منهم ما يشمل التوصيل."]},
 sales:{
   en:["Before revising the proposal","a buyer asking for another proposal","A buyer can request a second proposal without saying which decision it will help."],
   ar:["قبل تعديل عرض السعر","طلب عميل تعديل العرض","ممكن العميل يطلب تعديل العرض من غير ما يوضح القرار اللي يحتاجه."]},
 coaching:{
   en:["The second morning of training","a new colleague opening a store","Opening a store alone takes a different skill from teaching someone else to do it."],
   ar:["ثاني يوم في تدريب الفرع","موظف يفتح الفرع لأول مرة","المشرف يعرف يفتح الفرع. باقي نعرف كيف يدرّب غيره يفتحه."]},
 billing:{
   en:["Why the bill went up","a higher bill with no obvious cause","A fluent reply can still guess why a bill changed."],
   ar:["سبب الزيادة في الفاتورة","زيادة فاتورة من غير سبب واضح","ممكن الشرح يكون ممتاز والسبب اللي قاله المرشح مجرد تخمين."]},
 analytics:{
   en:["Zero, or no figure yet?","a blank in Friday’s report","A blank in Friday’s report can change what a graduate should say about the week."],
   ar:["خانة فاضية أو صفر","خانة فاضية في التقرير","لو خانة الجمعة فاضية، كتابة صفر مكانها ممكن تغيّر معنى تقرير الأسبوع."]},
 handover:{
   en:["Who went back to the passenger?","a colleague waiting for an update","A teammate can get the answer right while the passenger is still waiting."],
   ar:["مين رجع للمسافر","مسافر ينتظر رد زميلك","ممكن الجواب يوصل للزميل ويظل المسافر ينتظر."]},
 unknown:{
   en:["One update, two waiting teams","two teams waiting for the same update","The team that asked first may be able to keep working. The other one can’t."],
   ar:["فريقان ينتظران نفس التحديث","انتظار فريقين لنفس التحديث","أول فريق طلب التحديث ممكن يقدر يكمل شغله، والثاني متوقف عليه."]},
};

// An explicit rehearsal is not an assertion about this company. Do not blend
// in a different industry's customer, a cached press item or a private note.
export function exampleDraft(task:OutreachRecipient,id:ExampleId,lang:OutreachLanguage):DraftSet{
 const c=caseFor(id,lang),ar=lang==="ar",eg=marketCode(task.country)==="EG";
 const assessment=task.owner==="daniel",sender=repLabel(task.owner,lang),brand=repBrand(task.owner,lang);
 const salutation=(k:"call"|"email"|"linkedin"|"whatsapp")=>greeting(task,lang,ar&&marketCode(task.country)==="SA"&&k!=="linkedin"?"whatsapp":k);
 const intro=(k:"call"|"linkedin"|"whatsapp")=>salutation(k)+" "+
   (ar?(eg?"أنا ":"معك ")+sender+" من "+brand:sender+" from "+brand+" here")+". ";
 const email=(content:string)=>[salutation("email"),content,invitation(task,lang,"email"),sender+"\n"+brand].join("\n\n");
 const message=(k:"whatsapp"|"linkedin",line:string)=>intro(k)+line+" "+invitation(task,lang,k);
 const [subject,situation,observation]=hooks[id][lang];
 const egRefund=eg&&id==="refund",egBill=eg&&id==="billing",hiring=workLines(id,lang,marketCode(task.country));
 const managerNote=hiring.handOver;
 const note=ar&&egRefund?"الشرح واضح باللغتين. مشرف الدعم يتأكد إزاي المرشح هيرد لو البنك لسه ما حددش ميعاد.":ar&&egBill?"شرحه واضح بالإنجليزي. المشرف يسأله إزاي عرف سبب الزيادة من الفاتورتين.":c.note;
 const contrast=ar&&egRefund?"ردّين عن استرداد المبلغ بنفس الذوق، بس واحد وعد بميعاد البنك لسه ما أكّدوش.":observation;
 const sameCase=ar&&egBill?"عميل بيسأل عن زيادة في الفاتورة مع إنه ما غيّرش الباقة.":id==="refund"?(ar?eg?"عميل مستني فلوسه والبنك لسه ما حددش ميعاد.":"عميل ينتظر استرداد المبلغ والبنك ما أكّد موعدًا.":"A customer wants a refund date. The bank hasn’t confirmed one."):c.problem;
 const first=ar&&egRefund?"آسف على التأخير. الفلوس هتوصلك بكرة.":ar&&egBill?"هشرح له السعر الجديد.":c.first;
 const second=ar&&egRefund?"آسف على التأخير. هراجع الطلب وأرجع لك النهارده.":ar&&egBill?"هقارن الفاتورتين قبل ما أقوله سبب الفرق.":c.second;
 const comparison=ar?(eg?"في إيفاليوفاي تقدروا تقارنوا الردود":"في إيفاليوفاي تقدرون تقارنون الردود")+
   (id==="refund"?" بالعربي والإنجليزي.":" على نفس الموقف."):
   "In Evalufy you can compare "+(id==="refund"?"Arabic and English replies.":"answers to the same scenario.");
 const where=marketCode(task.country);
 const what=eg?"إيه":where==="AE"?"شو":where==="QA"||where==="KW"?"شنو":where==="SA"?"وش":"ما";
 if(assessment)return {
  subject,
  call:intro("call")+(ar?"لو سألنا مرشّح عن "+situation+"، "+what+(eg?" أول حاجة تهمكم في ردّه؟":" أهم شي في ردّه عندكم؟"):
   id==="refund"?"If a support candidate promised a refund tomorrow without a bank date, when would your team catch it?":"For "+situation+", what would you listen for in a candidate’s first reply?"),
  email:email(ar?(eg?"لو سألنا مرشح عن الموقف ده. ":"لو عرضنا على مرشح هالموقف. ")+sameCase+
    "\n\n«"+first+"»\n«"+second+"»\n\n"+comparison:
   "Imagine giving two applicants the same brief. "+sameCase+"\n\n“"+first+"”\n“"+second+"”\n\n"+comparison),
  whatsapp:message("whatsapp",contrast),
  linkedin:message("linkedin",ar?(eg?"جرّبوا تسألوا مرشح عن ":"ممكن نسأل المرشح عن ")+situation+".":"I’d ask a candidate about "+situation+"."),
 };
 return {
  subject:hiring.subject,
  call:intro("call")+(ar&&where==="SA"&&id==="retail"?"في مقابلات مشرفي الفروع، لو بقيت نقطة عن تغطية الوردية، مين يتابعها عندكم؟":ar?(eg?"لو مرشح اتكلم عن ":"لو مرشّح ذكر ")+situation+"، "+what+(eg?" اللي يستاهل يتكتب للي هيقابله بعدك؟":" أهم نقطة توصل للي بيقابله بعدكم؟"):
    "If a candidate described "+situation+", what should the next interviewer know?"),
  email:email(ar?managerNote+"\n\n"+"في تالنتيرا، فريق التوظيف"+
    (eg?" يقدر يشوف ملاحظة على ملف المرشح زي دي.":" يقدر يشوف ملاحظة مثل هذي على ملف المرشح.")+"\n«"+note+"»":
    managerNote+"\n\nIn Talentera you can share a note on the candidate’s profile. For example,\n“"+note+"”"),
  whatsapp:message("whatsapp",ar?"في مقابلة عن "+situation+(eg?"، سطر واحد ممكن يوضح مين هيتابع وإيه اللي ناقص.":"، سطر واحد يحدد مين يتابع وإيش باقي."):"For "+situation+", a single line can tell the next interviewer what’s left to check."),
  linkedin:message("linkedin",ar?"لو دار الكلام عن "+situation+".":"Imagine interviewing someone about "+situation+"."),
 };
}

// Reject an unrelated fixed example per channel. A generic sentence about
// hiring is not enough when a rep deliberately chose a concrete case.
const terms:Record<ExampleId,RegExp>={
 retail:/shop|store|branch|till|shift|retail|cashier|openi|floor|الفرع|فروع|فرع|وردي|صندوق|متجر|الكاشير|فتح المحل|افتتاح|مناوب|الشفت/i,
 refund:/refund|bank|repay|money|payout|chargeback|استرد|استرجاع|يرجع|بنك|التحويل|المبلغ|فلوس|تعويض|ترجيع/i,
 healthcare:/clinic|appointment|patient|schedul|transport|driver|المريض|مراجع|موعد|مواعيد|عياد|مواصل|السيارة|السائق/i,
 site:/site|deliver|crew|project|material|installation|supplier|تركيب|شحنة|موقع|توريد|مشروع|مو[رّ]+د|مواد/i,
 airline:/passenger|seat|flight|airline|connecti|حجز|مقعد|طيران|رحل|مسافر|ربط/i,
 graduates:/graduate|panel|campus|internship|خرّ?يج|خريج|لجنة|تدريب|دفعة/i,
 hospitality:/guest|reserv|book|desk|hotel|charge|نزيل|حجز|فندق|استقبال|الضيف|خصم/i,
 sports:/ticket|gate|match|queue|kick.off|fan|stadium|مشجع|بواب|تذكر|طابور|مباراة|مدرج|ملعب/i,
 logistics:/ship|dispatch|deliver|crew|scan|unload|arrival|شحن|تسليم|تفريغ|وصول|تتبع/i,
 education:/admission|transcript|document|file|deadline|مستند|التقديم|قبول|كشف|درجات|وثيقة|ملف/i,
 banking:/bank|branch|charg|fee|statement|revers|بنك|مصرف|كشف|رسوم|رسم|العملية|مبلغ|خصم/i,
 technology:/sign.in|log.?in|reset|password|support|user|technical|مرور|تقني|الدعم|مستخدم|الدخول|تسجيل|حساب/i,
 property:/viewing|buyer|property|reserv|unit|listing|عقار|معاينة|وحدة|حجز|المشتري|العميل/i,
 production:/order|dispatch|production|priorit|shipment|طلب|شحن|الإنتاج|انتاج|الوردية/i,
 teaching:/math|teacher|pupil|child|counter|half|halves|underst|fraction|نصف|ثماني|قطعة|قطع|معلم|طالب|فهم/i,
 transfer:/support|caller|transfer|repeat|complaint|apolog|problem|تحويل|عميل|مشكلة|شكوى|مرتين|يعيد|يكرر|اعتذ/i,
 nursing:/nurs|hospital|branch|site|ward|تمريض|ممرض|فرع|مستشفى/i,
 procurement:/purchas|procure|supplier|delivery|quote|cost|price|توريد|توصيل|مورد|مشتريات|تكلف|سعر|عرض/i,
 sales:/sales|buyer|revision|revise|proposal|deal|pitch|مبيعات|عرض|تعديل|عميل|قرار/i,
 coaching:/practi[sc]|open|store|shop|coaching|colleague|supervis|branch|تدريب|افتتاح|فتح|موظف|جديد|زميل|فرع|يعلّ?م|يدرّ?ب/i,
 billing:/bill|invoice|charge|amount|higher|explain|فاتور|فواتير|خصم|المبلغ|الزيادة|الفرق|السبب/i,
 analytics:/figure|graduate|cell|zero|missing|week|report|data|table|number|gap|count|blank|رقم|أرقام|تقرير|عدد|صفر|خريج|بيانات|جدول|ناقص|فاضي|خانة|فارغ/i,
 handover:/passenger|cabin|guest|teamwork|colleague|crew|handover|مسافر|ضيف|راكب|طاقم|زميل|رفيق|فريق|تنسيق/i,
 unknown:/team|priorit|handover|waiting|update|فريق|فرق|تحديث|أولو|اولوي|التسليم|ينتظر/i,
};
export const fitsCase=(id:ExampleId,text:string)=>terms[id].test(text);
