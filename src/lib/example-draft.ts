import {exampleBridge} from "./example-bridge.ts";
import {exampleWording} from "./example-wording.ts";
import {channelOpening} from "./conversation-openings.ts";
import {workLines} from "./conversation-lines.ts";
import { answerPair, caseFor, type ExampleId } from "./conversation-examples.ts";
import type { OutreachRecipient } from "./outreach-personal.ts";
import { greeting, invitation, marketCode, repBrand, repLabel, type DraftSet, type OutreachLanguage } from "./outreach-copy.ts";

type Hook=[subject:string,observation:string];
const hooks:Record<ExampleId,Record<OutreachLanguage,Hook>>={
 retail:{
  en:["Two supervisor candidates at opening time","Two supervisor applicants cover the till. One runs it themselves. The other keeps coaching a trainee."],
  ar:["إجابتان في مقابلة مشرف فرع","اعتذر الكاشير. مشرف غطّى الصندوق بنفسه، والثاني اختار زميل مدرّب عشان يكمّل تدريب الموظف الجديد."]},
 refund:{
  en:["One applicant, two refund promises","One applicant promises a refund update “today” in Arabic and “once the bank confirms” in English."],
  ar:["وعد المرشح في تمرين الاسترداد","بخصوص استرداد المبلغ، نفس المرشح وعد بتحديث اليوم بالعربي وباتصال بعد تأكيد البنك بالإنجليزي."]},
 healthcare:{
  en:["Two applicants handle a clinic booking","One scheduler saves the patient’s ride. The other keeps their usual clinician. Both found an appointment."],
  ar:["تقييم مرشح لتنسيق مواعيد العيادة","موعد اليوم يحفظ للمراجع مشواره، وموعد بكرة مع طبيبه المعتاد. الاثنين لقوا له موعد."]},
 site:{
  en:["Screening site coordinators during a supplier delay","The supplier calls back in an hour. One candidate waits with the crew. Another starts the next approved job."],
  ar:["تقييم منسق موقع قبل رد المورّد","المورّد بيرد بعد ساعة. مرشح ينتظر مع الفريق، والثاني يبدأ مهمة معتمدة ثانية."]},
 airline:{
  en:["One seat and two applicant responses","There’s a difference between finding the next flight and confirming a seat on it."],
  ar:["مرشحان لخدمة المسافرين ومقعد واحد","معرفة موعد الرحلة البديلة شيء وتأكيد مقعد عليها شيء ثاني."]},
 graduates:{
  en:["Screening coordinators with one graduate invitation","Two teams can both say yes and still send a graduate conflicting invitations."],
  ar:["تقييم منسّق التوظيف بدعوة خريج","لو فريقين اختاروا نفس الخريج، ممكن توصله دعوتين في نفس الوقت."]},
 hospitality:{
  en:["Same missing booking, two applicants","Making a new reservation might mean charging a guest twice."],
  ar:["تقييم مرشح استقبال الفندق بحجز مفقود","حجز غرفة من جديد ممكن يخلّي النزيل يدفع مرتين."]},
 sports:{
  en:["Screening gate staff with a valid ticket","A valid ticket can still stop a whole queue just before kick-off."],
  ar:["تقييم مرشح للبوابة بتذكرة صالحة","تذكرة صالحة ما تفتح البوابة ممكن توقّف طابور كامل قبل المباراة."]},
 logistics:{
  en:["Two dispatch applicants and a late truck","A truck is late. One applicant brings the driver’s call forward. The other keeps a smaller crew on standby."],
  ar:["تقييم مرشحي النقل قبل مغادرة فريق التفريغ","الشاحنة تأخّرت. مرشح يقدّم اتصال السائق، والثاني يخلي جزء من فريق التفريغ ينتظر."]},
 education:{
  en:["An admissions candidate and one missing document","“Incomplete file” leaves the applicant guessing what to upload before the deadline."],
  ar:["تقييم مرشح للقبول بمستند ناقص","عبارة «الملف ناقص» ما تقول للمتقدّم أي مستند يرفعه قبل إغلاق التقديم."]},
 banking:{
  en:["Two applicants explain an unfamiliar charge","A reassuring answer can still promise a reversal before anyone checks the charge."],
  ar:["تقييم مرشح الفرع برسوم غير واضحة","رد مطمئن ممكن يوعد بإرجاع المبلغ قبل ما أحد يراجع العملية."]},
 technology:{
  en:["Screening support candidates after a password reset","Another reset repeats the first step. The error message could change the next one."],
  ar:["تقييم مرشح الدعم بعد تغيير كلمة المرور","رسالة الخطأ ممكن تغيّر الحل قبل ما نطلب من المستخدم يكرر نفس الخطوة."]},
 property:{
  en:["Two property applicants and one reserved unit","A nearby property won’t help if it was the layout that mattered."],
  ar:["تقييم مرشح عقاري بعد تعذّر المعاينة","الوحدة القريبة ما تكون بديل مناسب لو اللي يهم العميل هو التقسيم."]},
 production:{
  en:["Screening production planners with a rush order","A rush order can displace the only shipment with a fixed departure."],
  ar:["تقييم مرشح التخطيط بطلب عاجل","تقديم طلبية عاجلة ممكن يأخّر الطلب الوحيد اللي له موعد شحن ثابت."]},
 teaching:{
  en:["A teaching candidate explains one half","A teacher can explain halves perfectly and still not know if the child understood."],
  ar:["تقييم مرشح تدريس بشرح النصف","المعلم ممكن يشرح النصف بوضوح ويظل فهم الطالب غير واضح."]},
 transfer:{
  en:["A support candidate’s first words after transfer","Two agents apologise. One asks the caller to tell the entire story again."],
  ar:["أول جملة للمرشح بعد تحويل المكالمة","الاثنين اعتذروا عن التحويل. واحد منهم طلب من العميل يعيد الحكاية كلها."]},
 nursing:{
  en:["One nursing interview, two sites","A strong nursing interview can leave just one question for a second site."],
  ar:["تقييم منسق التوظيف بمقابلة تمريض واحدة","أحيانًا يكفي سؤال واحد للفرع الثاني بعد مقابلة التمريض الأولى."]},
 procurement:{
  en:["Two purchasing candidates compare delivery costs","Two equal quotes can hide one missing delivery charge."],
  ar:["تقييم مرشح المشتريات بتكلفة توصيل ناقصة","ممكن عرضين يتساوون في السعر وواحد منهم ما يشمل التوصيل."]},
 sales:{
  en:["Screening sales candidates with two extra sites","One applicant quotes estimates for two new sites today. The other holds those prices until Wednesday."],
  ar:["تقييم مرشح المبيعات بعد إضافة موقعين","مرشح حط للموقعين سعر تقديري بعرض اليوم، والثاني ينتظر السعر النهائي الأربعاء."]},
 coaching:{
  en:["How two supervisor candidates coach new starters","Opening a store alone takes a different skill from teaching someone else to do it."],
  ar:["تقييم مرشح الإشراف بثاني يوم تدريب","المشرف يعرف يفتح الفرع. باقي نعرف كيف يدرّب غيره يفتحه."]},
 billing:{
  en:["How a support candidate explains a bill","A fluent reply can still guess why a bill changed."],
  ar:["تقييم مرشح الدعم بفاتورة زادت","ممكن الشرح يكون ممتاز والسبب اللي قاله المرشح مجرد تخمين."]},
 analytics:{
  en:["Screening graduate analysts with a missing figure","Friday’s count is missing. One graduate sends a subtotal. Another waits to confirm the full week."],
  ar:["تقييم خريج التحليل بتقرير ناقص","رقم الجمعة ناقص. خريج أرسل مجموع لحد الخميس والثاني انتظر تأكيد الرقم."]},
 handover:{
  en:["Screening cabin crew on passenger updates","A teammate can get the answer right while the passenger is still waiting."],
  ar:["تقييم مرشح الضيافة بموقف بين زميلين","ممكن الجواب يوصل للزميل ويظل المسافر ينتظر."]},
 service:{
  en:["The second trip in an adviser interview","In a service interview, one adviser keeps pickup at five. Another asks about one trip tomorrow."],
  ar:["موعد الخامسة في مقابلة مستشار خدمة","بمقابلة مستشار خدمة، واحد اقترح التسليم الساعة خمس والثاني سأل عن مشوار واحد بكرة."]},
 merchandising:{
  en:["Screening merchandisers with two scheduled visits","In a store exercise, one applicant keeps both visits. Another asks for cover to add a display."],
  ar:["تقييم مرشح لعرض المنتجات بزيارتين","بتمرين عرض المنتجات، مرشح كمّل الزيارتين والثاني طلب تغطية زيارة عشان يرتّب ركن إضافي."]},
 tender:{
  en:["Two dates in a bid interview","Two launch dates, neither confirmed. One applicant flags both for internal review. Another leaves the date blank."],
  ar:["تقييم مرشح العطاءات بتاريخين للإطلاق","تاريخين للإطلاق ولا واحد مؤكّد. مرشح عرض الاثنين للمراجعة الداخلية والثاني ترك التاريخ مفتوح."]},
 catalogue:{
  en:["Two missing sizes in a hiring exercise","In a catalogue exercise, one applicant posts verified pieces. Another waits an hour for two sizes."],
  ar:["تقييم مرشح المتجر بمقاسين ناقصين","في تمرين كتالوج، مرشح ينشر المؤكد والثاني ينتظر ساعة عشان تنزل المقاسات كاملة."]},
 unknown:{
  en:["One candidate, two teams waiting","The team that asked first may be able to keep working. The other one can’t."],
  ar:["تقييم مرشح بين أولويتين","أول فريق طلب التحديث ممكن يقدر يكمل شغله، والثاني متوقف عليه."]},
};
const egypt:Record<ExampleId,Hook>={
 retail:["إجابتين في مقابلة مشرف فرع","اتنين غطّوا الكاشير. واحد وقف بنفسه والتاني كمّل تدريب الموظف الجديد."],
 refund:["مرشح واحد ووعدين في طلب استرداد","في طلب استرداد، نفس المرشح وعد بتحديث النهارده بالعربي وبمكالمة لما البنك يأكد بالإنجليزي."],
 healthcare:["مرشحين وميعاد واحد في العيادة","الاتنين لقوا ميعاد. واحد حافظ على مشوار النهارده، والتاني على ميعاد مع نفس الدكتور."],
 site:["تقييم منسق موقع مستني رد المورد","المورّد هيرد كمان ساعة. مرشح يستنى مع الفريق، والتاني يبدأ شغل تاني متوافق عليه."],
 logistics:["تقييم مرشح نقل قبل ما فريق التفريغ يمشي","العربية اتأخرت. مرشح يخلّي السواق يتصل بدري، والتاني يشوف مين من الفريق يقدر يستنى."],
 sales:["تقييم مرشح مبيعات بعد إضافة موقعين","مرشح حط سعر مبدئي للموقعين النهارده، والتاني استنى السعر النهائي يوم الأربعاء."],
 teaching:["تقييم مرشح للتدريس بشرح النصف","مدرّس قسّم تمن قطع بالنص، والتاني خلّى التلميذ يقسّمهم ويورّيه كل نص."],
 transfer:["أول جملة للمرشح بعد تحويل المكالمة","العميل حكى المشكلة مرتين. واحد طلب يسمعها، والتاني لخص اللي فهمه وسأله لو فيه حاجة ناقصة."],
 billing:["تقييم مرشح الدعم بفاتورة زادت","العميل ما غيّرش الباقة. واحد شرح السعر الجديد والتاني قارن الفاتورتين قبل ما يقول سبب الزيادة."],
 analytics:["تقييم خريج التحليل بتقرير ناقص يوم","رقم الجمعة لسه ما وصلش. خريج بعت مجموع لحد الخميس والتاني استنى تأكيد الرقم."],
 service:["معاد خمسة في مقابلة مستشار خدمة","في مقابلة مستشار خدمة، واحد عرض التسليم خمسة والتاني سأل لو مشوار واحد بكرة يناسب العميل."],
 merchandising:["تقييم مرشح لعرض المنتجات بزيارتين","في تمرين عرض المنتجات، مرشح كمّل الزيارتين والتاني طلب حد يغطّي زيارة عشان يرتّب ركن زيادة."],
 tender:["تقييم مرشح العطاءات بمعادين للإطلاق","معادين للإطلاق لسه ما اتأكّدوش. مرشح عرض الاتنين للمراجعة الداخلية والتاني ساب التاريخ فاضي."],
 catalogue:["تقييم مرشح المتجر بمقاسين ناقصين","في تمرين كتالوج، مرشح نزّل المؤكد والتاني استنى ساعة عشان المقاسات تكمل."],
 unknown:["تقييم مرشح بين أولويتين","فريقين مستنيين تحديث. واحد رد على اللي طلب الأول، والتاني بدأ بالفريق اللي شغله واقف."],
 airline:["تقييم مرشحين لخدمة المسافرين ومقعد واحد","المسافر فاتته رحلة الربط. فيه فرق بين «هدوّر لك على كرسي» و«هتسافر على الرحلة الجاية»."],
 graduates:["تمرين لمرشح التوظيف عن دعوة خريج","فريقين اختاروا نفس الخريج. منسّق حجز لكل واحد ميعاد، والتاني جمعهم في دعوة واحدة."],
 hospitality:["تقييم مرشح استقبال الفندق بحجز مش ظاهر","نزيل معاه تأكيد واسمه مش ظاهر. مرشح يعرض حجز جديد والتاني يبدأ برقم التأكيد."],
 sports:["تقييم مرشح لبوابة الاستاد بتذكرة سليمة","تذكرة سليمة مش بتتقري. مرشح يجرّب على نفس الجهاز والتاني يروح مع المشجّع لشباك التذاكر."],
 education:["تمرين لمرشح القبول بورقة ناقصة","اتنين فكّروا الطالب قبل ما التقديم يقفل. واحد قال «كمّل ملفك» والتاني حدّد بيان الدرجات."],
 banking:["مرشحين للفرع وخصم مش واضح","العميل مش عارف سبب الخصم. ردّ يوعده برجوع المبلغ وردّ يبدأ بمراجعة العملية."],
 technology:["مرشح الدعم بعد تغيير كلمة السر","المستخدم لسه مش عارف يدخل. مرشح يقترح يغيّر كلمة السر تاني والتاني يسأل عن رسالة الخطأ."],
 property:["تمرين لمرشح عقارات عن شقة محجوزة","مرشح عرض وحدة قريبة. التاني سأل المشتري إيه اللي عجبه في الوحدة اللي اتحجزت."],
 production:["تقييم مرشح تخطيط بطلب مستعجل","طلب مستعجل وصل قبل الشحن. مرشح يقدّمه، والتاني يراجع أنهي طلب ممكن يتأخر."],
 nursing:["تمرين لمرشح التوظيف عن مقابلة تمريض","بعد مقابلة التمريض العدد اكتمل. منسّق يقترح مقابلة جديدة والتاني يسأل الأول المرشحة يناسبها أنهي فرع."],
 procurement:["تقييم مرشح مشتريات بتكلفة توصيل ناقصة","عرضين بنفس السعر. مرشح يسأل عن ميعاد التسليم والتاني يراجع تكلفة التوصيل اللي مش مكتوبة."],
 coaching:["تقييم مرشح إشراف في تاني يوم تدريب","موظف شاف الفرع بيتفتح. مشرف هيشرح له تاني، والتاني هيخلّيه يجرّب وهو معاه."],
 handover:["تقييم مرشح الضيافة بموقف بين زميلين","مرشح قال الإجابة لزميله، والتاني اتفق معاه مين هيرجع للمسافر عشان ما يفضلش مستني."],
};

// An explicit rehearsal is not an assertion about this company. Do not blend
// in a different industry's customer, a cached press item or a private note.
export function reviewedOpening(task:OutreachRecipient,id:ExampleId,lang:OutreachLanguage){
 const market=marketCode(task.country),eg=market==="EG";
 if(task.owner!=="daniel")return workLines(id,lang,market).handOver;
 if(id==="billing"&&lang==="ar"&&eg)return "عميل بيسأل عن زيادة في الفاتورة مع إنه ما غيّرش الباقة.";
 return caseFor(id,lang,market).problem;
}
export function exampleDraft(task:OutreachRecipient,id:ExampleId,lang:OutreachLanguage):DraftSet{
 const c=caseFor(id,lang,marketCode(task.country)),ar=lang==="ar",eg=marketCode(task.country)==="EG";
 const assessment=task.owner==="daniel",sender=repLabel(task.owner,lang),brand=repBrand(task.owner,lang);
 const salutation=(k:"call"|"email"|"linkedin"|"whatsapp")=>greeting(task,lang,ar&&marketCode(task.country)==="SA"&&k!=="linkedin"?"whatsapp":k);
 const intro=(k:"call"|"linkedin"|"whatsapp")=>salutation(k)+" "+
   (ar?(eg?"أنا ":"معك ")+sender+" من "+brand:sender+" from "+brand+" here")+". ";
 const email=(content:string)=>[salutation("email"),content,invitation(task,lang,"email"),sender+"\n"+brand].join("\n\n");
 const message=(k:"whatsapp"|"linkedin",line:string)=>intro(k)+line+" "+invitation(task,lang,k);
 const [subject,contrast]=(ar&&eg?egypt[id]:hooks[id][lang]).map(line=>exampleWording(line,lang,marketCode(task.country)));
 const hiring=workLines(id,lang,marketCode(task.country));
 const managerNote=hiring.handOver;
 const {note}=c;
 const sameCase=reviewedOpening(task,id,lang);
 const comparison=ar?(eg?"في إيفاليوفاي تقدروا تقارنوا الردود":"في إيفاليوفاي تقدرون تقارنون الردود")+
   (id==="refund"?" بالعربي والإنجليزي.":" على نفس الموقف."):
   "In Evalufy you can compare "+(id==="refund"?"Arabic and English replies.":"answers to the same scenario.");
 const bridge=exampleBridge(id,lang,marketCode(task.country),assessment);
 const voice=channelOpening(id,lang,marketCode(task.country),assessment);
 const call=intro("call")+voice.call;
 const linkedin=message("linkedin",voice.linkedin);
 if(assessment)return {
  subject,call,linkedin,
  email:email(sameCase+"\n\n"+answerPair(id,lang,c)+"\n\n"+(bridge??comparison)),
  whatsapp:message("whatsapp",contrast),
 };
 return {
  subject:hiring.subject,call,linkedin,
  email:email(bridge?managerNote+"\n\n"+bridge+"\n"+(ar?"«"+note+"»":"“"+note+"”"):ar?managerNote+"\n\n"+"في تالنتيرا، فريق التوظيف"+
    (eg?" يقدر يشوف ملاحظة على ملف المرشح زي دي.":" يقدر يشوف ملاحظة مثل هذي على ملف المرشح.")+"\n«"+note+"»":
    managerNote+"\n\nIn Talentera you can share a note on the candidate’s profile.\n\n“"+note+"”"),
  whatsapp:message("whatsapp",managerNote),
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
 service:/advis[eo]r|\bcollection time\b|\bpickup\b|\bcar\b|service desk|showroom|polish|second trip|service interview|تلميع|السيارة|تسليم العربية|استلام العربية|استلام السيارة|ميعاد العربية|معاد العربية|مشوار|مستشار (?:ال)?خدمة|الوكالة/iu,
 merchandising:/merchandis|display|visit|stores?|shops?|route|واجهة|ركن|زيارت|زيارة|محل|عرض المنتجات|المسار|المشرف|الرف/iu,
 tender:/launch|date|proposal|coordinator|bid |weeks?|slide|تاريخ|موعد|الإطلاق|النسختين|العرض|العروض|أسبوع|الموعدين|المعاد|معادين|نسختين/iu,
 catalogue:/catalog(?:ue)?|sizes?|collection|comparison|items?|publish|pieces|أصناف|المجموعة|مقاس|مقارن|صفحة|النشر|قطع|كتالوج|نشر|تشكيلة|المتجر/iu,
 unknown:/team|priorit|handover|waiting|update|فريق|فرق|تحديث|أولو|اولوي|التسليم|ينتظر/i,
};
export const fitsCase=(id:ExampleId,text:string)=>terms[id].test(text);
