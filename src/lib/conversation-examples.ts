import type { OutreachLanguage } from "./outreach-copy.ts";
import { inferSector, outreachExample, type OutreachRecipient } from "./outreach-personal.ts";

// Invented work examples, not product capabilities, job postings or customer results.
// Only this vocabulary may be used to override a scenario in a model request.
const example=(role:string,problem:string,first:string,second:string,check:string,note:string)=>
 ({role,problem,first,second,check,note});
const library={
 retail:{label:"Store supervisor",
  en:example("store supervision","The cashier calls in sick ten minutes before opening.","I’ll move someone from the floor to the till.","I’ll check who can open the till before moving anyone.","which duty needs a trained replacement first","Moved a trained colleague to the till before opening. The branch manager can ask who covered the floor."),
  ar:example("الإشراف على الفرع","قبل الافتتاح بدقايق، الكاشير اعتذر عن الوردية.","أنقل شخص من الصالة للصندوق.","أتأكد مين يقدر يفتح الصندوق قبل نقل أي موظف.","أول مهمة تحتاج إلى بديل مدرّب","اقترح ينقل موظف مدرّب من الصالة للصندوق في أول الوردية. مدير الفرع يسأله مين بيغطي الصالة.")},
 refund:{label:"Bilingual support · delayed refund",
  en:example("bilingual customer support","A customer is chasing a late refund. The bank has not confirmed a date. Reply once in Arabic and once in English.","I’m sorry you’ve waited. Your money will be back tomorrow.","I’m sorry you’ve waited. I’ll check the status and update you today.","whether either language version promises a date the bank has not confirmed","The applicant said tomorrow. The support lead can ask which word promises a refund and which promises an update."),
  ar:example("الدعم بالعربية والإنجليزية","عميل غاضب يسأل عن تأخّر استرداد المبلغ. البنك ما أكد موعدًا. اكتب ردًا بكل لغة.","آسف على التأخير. المبلغ بيوصلك بكرة.","آسف على التأخير. أراجع حالة الاسترداد وأرجع لك بتحديث اليوم.","هل وعد العميل بموعد التحويل من غير تأكيد في أي من الردّين","قال للعميل بكرة. مشرف الدعم يسأله كيف يوضح للعميل إن الموعد للتحديث أو لوصول المبلغ.")},
 healthcare:{label:"Hospital appointments",
  en:example("appointment scheduling","A clinic moves an appointment and the patient has already arranged transport.","I’ll put you in the next available slot.","Before I move the appointment, what time could your driver bring you?","whether the person checks the transport constraint before moving a booking","Offered an earlier appointment. The scheduling lead can ask whether the patient's driver could make that time."),
  ar:example("تنسيق مواعيد العيادة","تغيّر موعد العيادة والمراجع مرتّب مواصلاته من قبل.","أحجز لك أول موعد متاح.","قبل ما أغيّر الموعد، متى تقدر توصلك السيارة؟","هل تأكد من المواصلات قبل تثبيت الموعد الجديد","عرض موعدًا أبكر. مسؤول المواعيد يسأله إذا كانت مواصلات المراجع تناسب الوقت الجديد.")},
 site:{label:"Construction · delayed delivery",
  en:example("site coordination","A supplier delays a delivery by a day. The installation crew is already on site.","I’ll move the crew to the other floor.","I’ll ask the site lead which approved jobs can start without that delivery.","which dependency the candidate checks before redirecting the crew","Moved the crew upstairs. The project lead can ask which tasks could start without the delivery."),
  ar:example("تنسيق أعمال الموقع","المورّد أجّل التسليم ليوم وفريق التركيب وصل الموقع.","أنقل الفريق للدور الثاني.","أتأكد من مسؤول الموقع أي أعمال معتمدة نقدر نبدأها من دون الشحنة.","هل راجع متطلبات العمل قبل نقل الفريق","نقل فريق التركيب للدور الثاني. مدير المشروع يتأكد أي عمل يقدرون يبدونه من دون الشحنة.")},
 airline:{label:"Airline · missed connection",
  en:example("passenger service","A delay costs a passenger their connection. Seats on the next flight are unconfirmed.","I’m sorry for the delay. You’ll be on the next flight.","I’m sorry for the delay. I’ll check seat availability before we change your booking.","where an option turns into an unconfirmed seat promise","Explained the alternatives. The station lead will ask what can be confirmed before offering the next flight."),
  ar:example("خدمة المسافرين","تأخرت الرحلة الأولى وفاتت المسافر رحلة الربط. توفر المقاعد غير مؤكد.","أعتذر على التأخير. سأحجز لك على الرحلة الجاية.","أعتذر على التأخير. سأتأكد من توفر مقعد قبل ما أغيّر حجزك.","هل عرض خيارًا أم وعد بمقعد لم يتأكد منه","شرح البدائل بوضوح. مسؤول المحطة يراجع معه متى يمكن تأكيد الرحلة البديلة.")},
 graduates:{label:"Graduate intake",
  en:example("a graduate programme","Two teams want the same graduate to interview. Neither has sent a time yet.","I’ll send both invitations so we keep the slots.","I’ll check whether the teams can share one interview before writing to the graduate.","who coordinates the invitation and what still needs confirming","Both teams want to meet. The programme coordinator will confirm one panel and send a single invitation."),
  ar:example("برنامج الخريجين","فريقان اختارا نفس الخريج للمقابلة ولم يرسلا له موعدًا بعد.","أرسل له الدعوتين حتى نحفظ المواعيد.","أتأكد أولًا من إمكانية جمع الفريقين في مقابلة واحدة قبل ما أتواصل معه.","من ينسّق الدعوة وما الذي يحتاج إلى تأكيد","الفريقان مهتمان. منسق البرنامج يتأكد من موعد مشترك ويرسل دعوة واحدة للخريج.")},
 hospitality:{label:"Hotel reception",
  en:example("hotel reception","A guest has a confirmation but the front desk cannot find the booking.","I can make a new booking for you now.","Let me check the original reference before we risk a second charge.","what the applicant checks before creating a second booking","Offered a new reservation. The front desk lead can ask how to avoid charging the guest twice."),
  ar:example("استقبال الفندق","نزيل معه تأكيد حجز واسمه غير ظاهر في النظام.","أقدر أسوي لك حجز جديد الآن.","خليني أراجع رقم الحجز الأول حتى ما ينخصم منك المبلغ مرتين.","ما الذي راجعه قبل إنشاء حجز آخر","عرض حجزًا جديدًا. مسؤول الاستقبال يسأله كيف يتأكد إن النزيل ما يدفع مرتين.")},
 sports:{label:"Matchday operations",
  en:example("matchday operations","A valid ticket will not scan and the queue is growing before kick-off.","Let’s try scanning it again here.","I’ll take you to the ticket desk for a check so the queue can move.","how the person helps the fan while keeping the queue moving","Sent the fan to the ticket desk. The gate supervisor can ask how they kept the queue moving."),
  ar:example("تنظيم دخول المشجعين","تذكرة صالحة لا تُقرأ والطابور يزيد قبل المباراة.","نجرب نقرأ التذكرة مرة ثانية هنا.","أوصلك لمكتب التذاكر نتأكد منها ونخلي الطابور يتحرك.","كيف ساعد المشجع وحافظ على حركة الطابور","وجّه المشجع لمكتب التذاكر. مشرف البوابة يسأله كيف خلّى الطابور يتحرك.")},
 logistics:{label:"Logistics · delayed shipment",
  en:example("shipment coordination","A late shipment has no new arrival time. The buyer needs to plan unloading.","I’ll let you know when it arrives.","I’ll check the last scan and call back before you book an unloading crew.","whether the update helps the buyer make the next decision","Located the last scan. The dispatch lead can ask what the buyer heard before booking an unloading crew."),
  ar:example("تنسيق الشحنات","الشحنة متأخرة والعميل يحتاج يرتّب فريق التفريغ قبل ما يعرف موعد الوصول.","سأتواصل معك لما توصل.","سأراجع آخر تحديث وأرجع لك قبل ما تحجز فريق التفريغ.","هل ساعد التحديث العميل في قرار حجز الفريق","يعرف تتبع الشحنة. مشرف التوزيع يراجع معه كيف يحدّث العميل قبل حجز فريق التفريغ.")},
 education:{label:"Admissions · missing document",
  en:example("admissions","A file is missing a document and applications close soon.","Please complete your file before the deadline.","Your transcript is missing. Please upload it with your application before the deadline.","whether the applicant can act on the first message","Explained the deadline. The admissions lead will ask for a message the applicant can act on without another call."),
  ar:example("القبول","طلب ينقصه مستند والتقديم قرب يقفل.","الرجاء استكمال الملف قبل الموعد النهائي.","ينقص طلبك كشف الدرجات. ارفعه مع الطلب قبل إغلاق التقديم.","هل عرف المتقدّم بالضبط ما المطلوب من أول رسالة","شرح الموعد النهائي. مسؤول القبول يطلب منه رسالة تتيح للمتقدّم استكمال طلبه من دون اتصال آخر.")},
 banking:{label:"Branch service · unclear charge",
  en:example("branch service","A customer sees a charge they do not recognise.","I’ll have the fee reversed.","Let’s identify the charge before I tell you which review applies.","whether the person checks the charge before promising a reversal","Explains fees clearly. The branch lead will check how they respond to an unrecognised charge."),
  ar:example("خدمة عملاء الفرع","عميل يستفسر عن رسم لا يعرف سببه في كشف الحساب.","سأطلب لك استرجاع الرسوم.","نتأكد أولًا من نوع العملية عشان أوضح لك طريقة مراجعتها.","هل تحقق من العملية قبل الوعد بإرجاع المبلغ","يشرح الرسوم بوضوح. مدير الفرع يسأله كيف يتعامل مع عملية غير مألوفة للعميل.")},
 technology:{label:"Technical support · account access",
  en:example("technical support","A user still cannot sign in after resetting a password.","Let’s reset your password again.","What message appeared after the last reset? Please leave out any codes.","whether the person checks what already happened before repeating a step","Gives clear instructions. The support lead will ask how they would avoid repeating a failed step."),
  ar:example("الدعم الفني","المستخدم غيّر كلمة المرور وما قدر يدخل.","نحاول نغيّر كلمة المرور مرة ثانية.","ما الرسالة اللي ظهرت لك بعد التغيير؟ من غير أي رموز خاصة.","هل تحقق من نتيجة المحاولة السابقة قبل تكرارها","يشرح الخطوات بوضوح. مشرف الدعم يسأله كيف يتجنب إعادة خطوة لم تنجح.")},
 property:{label:"Property sales · reserved unit",
  en:example("property viewings","A buyer asks to see a unit that has just been reserved.","I can show you another one nearby.","What made you pick this one so I can suggest a close match?","whether the agent checks the buyer’s priority before offering an alternative","Understands the listing. The sales manager will ask how they would match an alternative to the buyer’s priority."),
  ar:example("المعاينات العقارية","عميل طلب معاينة وحدة انحجزت اليوم.","أقدر أوريك وحدة ثانية قريبة.","ما أكثر شيء أعجبك في الوحدة عشان أقترح عليك بديل مناسب؟","هل فهم أولوية العميل قبل اقتراح البديل","يعرف تفاصيل الوحدة. مدير المبيعات يسأله كيف يختار بديلًا يناسب أولوية العميل.")},
 production:{label:"Production planning",
  en:example("production planning","An urgent order arrives before a fixed dispatch.","I’ll move the urgent order to the front.","I’ll check which order would miss dispatch before I change the sequence.","which commitment the planner checks before changing the order","Knows the production schedule. The shift lead will ask how to fit a rush order around a fixed dispatch."),
  ar:example("تخطيط الإنتاج","طلب عاجل وصل قبل موعد شحن ثابت.","أقدّم الطلب العاجل في الجدول.","أراجع أي طلب ممكن يفوته الشحن قبل ما أغيّر الترتيب.","أي التزام راجعه قبل تغيير أولوية الطلبات","يعرف جدول الإنتاج. مسؤول الوردية يراجع معه أثر تقديم طلب عاجل على موعد الشحن.")},
 teaching:{label:"Teaching · a second explanation",
  en:example("teaching maths","A child can repeat ‘half’ but cannot find half of eight.","I’d split eight counters into two groups.","I’d let them split eight counters and explain how they know both groups are equal.","how the teacher checks the child’s understanding","Explained halves clearly. The principal will ask how the pupil would show understanding."),
  ar:example("تدريس الرياضيات","طالب يحفظ كلمة «نصف» لكنه ما عرف نصف الثمانية.","أقسم ثماني قطع إلى مجموعتين بالتساوي.","أطلب منه يقسم القطع ويشرح كيف عرف أن المجموعتين متساويتان.","كيف يتأكد المعلم أن الطالب فهم الفكرة","شرحه للنصف واضح. مدير المدرسة يسأله كيف يتأكد أن الطالب فهم.")},
 transfer:{label:"Support · a third transfer",
  en:example("customer support","A caller has explained the same problem twice.","Sorry about this. Could you tell me what happened?","Sorry about this. I’ll read back the notes and you can correct anything I missed.","who makes the effort to reconstruct the problem","Opened politely. The supervisor will check how the agent uses the notes before asking the caller to repeat anything."),
  ar:example("خدمة العملاء","عميل شرح مشكلته مرتين ووصل لموظف ثالث.","آسف على التحويل. ممكن تشرح لي المشكلة؟","آسف على التحويل. خليني ألخص اللي عندي وصحّح لي لو فاتني شيء.","من بذل المجهود لتجميع تفاصيل الشكوى","أسلوبه مهذب. المشرف يسأله كيف يستفيد من الملاحظات قبل طلب أي تفاصيل.")},
 nursing:{label:"Nursing · a second site",
  en:example("nurse recruitment","A nurse passes an interview just as the first site fills its last opening.","I’ll arrange a new interview at the second site.","I’ll check what the second site still needs to assess before inviting the nurse.","whether the second site can use the first interview","Interview complete at site one. The second site lead will confirm which questions still need an answer."),
  ar:example("توظيف التمريض","اكتمل العدد في الفرع الأول بعد مقابلة مرشحة تمريض.","أرتب لها مقابلة من جديد في الفرع الثاني.","أسأل مسؤول الفرع الثاني عن النقطة اللي يحتاج يعرفها قبل ما أدعوها.","ما الذي يقدر الفرع الثاني يستفيد منه من المقابلة الأولى","اجتازت مقابلة الفرع الأول. مسؤول التمريض في الفرع الآخر يحدد المطلوب قبل دعوتها.")},
 procurement:{label:"Procurement · two quotes",
  en:example("procurement","Two suppliers quote the same price. One omits delivery.","I’ll compare the prices and ask about lead times.","I’ll ask for delivery costs before I compare the totals.","which cost the buyer checks before deciding","Compared delivery dates. The purchasing lead will ask which charges belong in the final comparison."),
  ar:example("المشتريات","عرضان بنفس السعر لكن أحدهما ما ذكر تكلفة التوصيل.","أقارن السعر وأسأل عن مواعيد التوريد.","أسأل عن تكلفة التوصيل قبل ما أقارن الإجمالي.","أي تكلفة راجعها قبل المقارنة","قارن مواعيد التوريد. مدير المشتريات يسأله أي تكاليف لازم تدخل في المقارنة.")},
 sales:{label:"Sales · a stalled proposal",
  en:example("sales","A buyer asks for a new proposal but has no date for a decision.","I’ll revise it and check back next week.","Before I revise it, which decision would the new version help you make?","whether the seller knows why the buyer wants a revision","Explained the offer clearly. Sales lead to ask what the buyer still needs to decide."),
  ar:example("المبيعات","عميل طلب تعديل العرض من غير ما يحدد موعد القرار.","أعدّل العرض وأرجع له الأسبوع الجاي.","أي قرار راح يساعدكم العرض المعدّل تاخذونه؟","هل فهم سبب تعديل العرض","عرض الفكرة بوضوح. مدير المبيعات يسأله عن القرار اللي ينتظره العميل.")},
 coaching:{label:"Store training · first opening",
  en:example("retail coaching","A new colleague has watched you open the store. It’s their turn tomorrow.","I’ll show them how to open again.","I’ll ask them to lead and tell me when they need help.","who gets to practise the task","Can open the store. Ask the area manager to check how they let a new colleague practise."),
  ar:example("تدريب موظف فرع","موظف جديد شافك تفتح الفرع. بكرة دوره.","بشرح له فتح الفرع مرة ثانية.","بخلّيه يبدأ بنفسه ويقول لي وين يحتاج مساعدة.","مين يجرّب الخطوة بنفسه","يعرف يفتح الفرع. مدير المنطقة يسأله كيف يخلّي الموظف الجديد يجرّب بنفسه.")},
 billing:{label:"Customer support · a higher bill",
  en:example("billing support","A caller says their bill went up though they changed nothing.","I’ll explain the new rate.","I’ll compare both bills before explaining the difference.","whether the candidate checks the cause before naming it","Explained the bill clearly. Support lead to check how they verify the cause of a change."),
  ar:example("خدمة العملاء والفواتير","العميل يسأل عن زيادة في الفاتورة مع أن الباقة نفسها.","أشرح له السعر الجديد.","أقارن الفاتورتين قبل ما أقول له سبب الفرق.","التحقق من سبب الزيادة قبل شرحه","شرح الفاتورة بوضوح. المشرف يسأله كيف تأكد من سبب الفرق بين الشهرين.")},
 analytics:{label:"Graduate analytics · a missing figure",
  en:example("graduate data analysis","Friday’s cell in a weekly report is blank. Write a one-line update.","Friday’s applications fell to zero.","Friday’s count is missing. I’ll check before adding up the week.","how the graduate distinguishes a missing figure from zero","Caught a blank entry. Ask the next interviewer to check how the graduate explains the missing total."),
  ar:example("تحليل بيانات الخريجين","خانة الجمعة فاضية في جدول الأسبوع. اكتب تحديث من سطر.","عدد الطلبات يوم الجمعة نزل للصفر.","رقم الجمعة ناقص. أتأكد منه قبل ما أجمع الأسبوع.","الفرق بين المعلومة الناقصة والصفر","انتبه للخانة الفاضية. مسؤول المقابلة التالية يسأله كيف يشرح سبب تأجيل المجموع.")},
 handover:{label:"Cabin crew · helping a colleague",
  en:example("cabin crew teamwork","A passenger asked a colleague for an update. You have the answer.","I’ll tell my colleague the answer.","I’ll share the answer and check who will update the passenger.","who takes responsibility for closing the loop","Offered help. Next interviewer to ask who made sure the passenger heard back."),
  ar:example("تعاون طاقم الضيافة","مسافر ينتظر رد من زميلك. الجواب عندك.","أعطي زميلي الجواب.","أعطي زميلي الجواب ونتفق مين بيرجع للمسافر.","من يتأكد إن الرد وصل للمسافر","عرض المساعدة. مسؤول المقابلة التالية يسأله كيف تأكد إن المسافر وصله الرد.")},
 unknown:{label:"General · changing priorities",
  en:example("a handover between two teams","Two teams need an update today. Only one can move forward without it.","I’ll send the first team a reply and get to the other later.","I’ll check which team is blocked and give the other a time for the update.","whether the person checks who is waiting before setting the order","Explained the choice. The next interviewer will ask which team was blocked and what the other was told."),
  ar:example("تسليم العمل بين فريقين","فريقان ينتظران تحديثًا اليوم. فريق واحد يقدر يكمل من دونه.","أرد على الفريق الأول وبعدها أكلم الثاني.","أتأكد مين متوقف على ردي وأبلّغ الفريق الثاني بموعد التحديث.","هل تحقق من تأثير التأخير على كل فريق قبل ترتيب الأولويات","شرح اختياره. مسؤول المقابلة التالية يسأله أي فريق كان متوقفًا وماذا قال للفريق الثاني.")},
};
export type ExampleId=keyof typeof library;
export const caseIds=Object.keys(library) as [ExampleId,...ExampleId[]];
export const caseOptions=caseIds.map(id=>({id,label:library[id].label}));
export function caseFor(id:ExampleId,lang:OutreachLanguage){
 return library[id][lang];
}
export function chooseCase(task:OutreachRecipient):ExampleId {
 const sector=inferSector(task);
 if(sector==="education"&&task.owner==="daniel"&&/school|academy|مدرس|أكاديمي/i.test(task.company||""))return "teaching";
 if(sector==="healthcare"&&task.owner==="marita")return "nursing";
 if(sector!=="unknown")return sector;
 const jobs:Record<string,ExampleId>={"site management":"site","property sales":"property","customer service":"refund","production planning":"production"};
 return jobs[outreachExample(task,"en").job]??"unknown";
}

// A role suggestion is illustrative. Never turn a callback or an
// unclassified CRM row into a first approach based only on its industry.
export function firstWorkExample(task:OutreachRecipient&{
 recentInbound?:boolean;trials?:Partial<import("./trial-sequence.ts").Trials>;
}){
 const t=task.trials;
 if(task.kind!=="new"||task.recentInbound||t?.connected||t?.replied||t?.wrong||t?.attempts||
    t?.email||t?.whatsapp||t?.linkedin||t?.exhausted)return;
 const role=chooseCase(task);
 if(role!=="unknown")return role;
}
