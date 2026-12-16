import type {ExampleId} from "./conversation-examples.ts";
import {exampleWording} from "./example-wording.ts";
import {marketCode,type OutreachLanguage} from "./outreach-copy.ts";

// The claim is fictional. Make one point checkable in the speaker's words.
// The second interviewer explores a different question, never a conclusion
// about a real person's character, score or suitability.
type Exercise=[line:string,observable:string,nextInterview:string];
type Version=Record<"en"|"ar"|"eg",Exercise>;
const examples:Record<ExampleId,Version>={
 retail:{
   en:["I moved my trained colleague to the till","the answer names who kept coaching the new starter","how they checked the new starter could finish the task"],
   ar:["نقلت زميلي المدرّب للصندوق","المرشح حدّد مين كمّل تدريب الموظف الجديد","كيف تأكّد إن الموظف الجديد قدر يكمّل المهمة بنفسه"],
   eg:["خلّيت زميلي المدرّب يمسك الكاشير","المرشح قال مين كمّل تدريب الموظف الجديد","إزاي اتأكد إن الموظف الجديد عرف يكمّل لوحده"],
 },
 refund:{
   en:["I promised an update at four. My handover said to wait for the bank before any update","both lines give the same deadline","what the customer would hear at four if the bank stayed silent"],
   ar:["وعدت العميل بتحديث الساعة أربع وكتبت لزميلي لا تحدّثه لين يردّ البنك","الموعد نفسه مذكور في الوعد وملاحظة التسليم","وش بيقول للعميل الساعة أربع لو البنك ما ردّ"],
   eg:["وعدت العميل أرد الساعة أربعة وكتبت لزميلي ما يردّش قبل ما البنك يرد","نفس الميعاد موجود في الوعد وملاحظة التسليم","هيقول إيه للعميل الساعة أربعة لو البنك ما ردّش"],
 },
 healthcare:{
   en:["I offered another appointment today so the patient could keep their ride","the applicant checked the patient’s preference before booking","how they would handle a request to keep the original clinician"],
   ar:["عرضت موعد اليوم مع طبيب ثاني عشان المواصلات","المتقدّم سأل عن رغبة المراجع قبل تأكيد الموعد","كيف يتصرف لو المراجع يفضّل طبيبه المعتاد"],
   eg:["عرضت ميعاد النهارده مع دكتور تاني عشان المواصلات","المتقدم سأل المريض يفضّل إيه قبل تأكيد المعاد","هيعمل إيه لو المريض عايز نفس الدكتور"],
 },
 site:{
   en:["I kept the crew on site until the supplier called","the supervisor set a cutoff for switching jobs","which approved task they could start if the supplier called late"],
   ar:["خلّيت الفريق ينتظر اتصال المورّد في الموقع","المشرف حدّد متى ينقل الفريق لمهمة ثانية","أي مهمة معتمدة يقدر يبدأ فيها لو تأخّر الاتصال"],
   eg:["استنيت مع الفريق في الموقع لحد ما المورّد كلّمنا","المشرف حدّد لحد إمتى هيستنى","أنهي شغلانة موافق عليها يقدر يبدأها لو الاتصال اتأخر"],
 },
 airline:{
   en:["I offered the next flight while seats were still pending","the passenger was told the seat was unconfirmed","which option they could offer if no seat became available"],
   ar:["عرضت الرحلة التالية قبل تأكيد المقعد","الموظف وضّح للمسافر إن المقعد غير مؤكد","وش البديل اللي يعرضه لو ما توفّر مقعد"],
   eg:["عرضت الرحلة اللي بعدها والحجز لسه مش مؤكد","الموظف وضّح للمسافر إن الكرسي مش مؤكد","هيعرض إيه لو مفيش كراسي متاحة"],
 },
 graduates:{
   en:["I put the same graduate on both teams’ interview lists","the coordinator named who sends the invitation","how the second panel will know an invitation has already gone out"],
   ar:["أضفت نفس الخريج لقائمة المقابلات عند الفريقين","المنسّق حدّد مين يرسل الدعوة","كيف يعرف الفريق الثاني إن الدعوة انرسلت"],
   eg:["ضفت نفس الخريج لقائمة المقابلات عند الفريقين","المنسّق حدّد مين هيبعت الدعوة","الفريق التاني هيعرف إزاي إن الدعوة اتبعتت"],
 },
 hospitality:{
   en:["The guest had a confirmation, so I created a new booking","the clerk checked the original payment before charging again","how they would trace the missing booking without delaying check-in"],
   ar:["الضيف معه تأكيد وما ظهر الحجز ففتحت حجز جديد","موظف الاستقبال راجع الدفعة الأولى قبل أي خصم ثاني","كيف يتتبّع الحجز الأول من غير ما يعطّل دخول الضيف"],
   eg:["الضيف معاه تأكيد والحجز مش ظاهر فعملت حجز جديد","موظف الاستقبال راجع الدفعة الأولى قبل ما يخصم تاني","هيدوّر على الحجز الأول إزاي من غير ما يعطّل الضيف"],
 },
 sports:{
   en:["I sent the fan to the ticket desk when the ticket wouldn’t scan","the gate attendant explained where the fan could rejoin","how they kept the queue moving while the ticket was checked"],
   ar:["وجّهت المشجّع لمكتب التذاكر لما ما انقرأت تذكرته","موظف البوابة حدّد للمشجّع وين يرجع بعد الفحص","كيف خلّى الصف يتحرك وقت مراجعة التذكرة"],
   eg:["وجّهت المشجّع للشباك لما التذكرة ما اتقرتش","موظف البوابة قال للمشجع يرجع منين بعد المراجعة","إزاي خلّى الطابور يتحرك وقت فحص التذكرة"],
 },
 logistics:{
   en:["I asked the driver to call when they got close","the answer gives the buyer an update time","what the buyer could still decide if the driver called late"],
   ar:["طلبت من السائق يتصل إذا قرب من الموقع","الإجابة تحدّد للمشتري موعد التحديث","وش يقدر المشتري يقرر لو اتصل السائق متأخر"],
   eg:["قلت للسواق يكلّمهم لما يقرّب من الموقع","السواق حدّد للمشتري هيتصل به الساعة كام","المشتري هيلحق يقرر إيه لو السواق اتأخر في الاتصال"],
 },
 education:{
   en:["I reminded the applicant of the closing date","the message identified the missing document","how to help the applicant upload the missing document without another call"],
   ar:["ذكّرت المتقدّم بآخر يوم للتقديم","الرسالة سمّت المستند الناقص","وش يحتاج المتقدّم عشان يرفع المستند بدون اتصال ثاني"],
   eg:["فكّرت المتقدّم بآخر يوم للتقديم","الرسالة حدّدت الورقة الناقصة","المتقدم محتاج يعرف إيه عشان يرفع الورقة من غير مكالمة تانية"],
 },
 banking:{
   en:["I told the customer I’d look into the unfamiliar charge","the reply gives a day or time for the next update","how they would explain the next update before the charge was verified"],
   ar:["قلت للعميل براجع العملية اللي ما عرفها","الرد حدّد يوم أو ساعة للتحديث الجاي","كيف يوضّح الخطوة التالية قبل ما يتأكّد من العملية"],
   eg:["قلت للعميل هراجع العملية اللي مش فاكرها","الموظف حدّد يوم أو ساعة هيرد فيها على العميل","إزاي هيشرح الخطوة الجاية قبل ما يتأكد من العملية"],
 },
 technology:{
   en:["I suggested another password reset","the agent checked what happened on the first try","how they would narrow down the problem if the first reset worked"],
   ar:["اقترحت إعادة تعيين كلمة المرور مرة ثانية","موظف الدعم راجع نتيجة المحاولة الأولى","كيف يحدّد سبب المشكلة لو تغيير كلمة المرور نجح"],
   eg:["اقترحت يغيّر كلمة السر مرة كمان","موظف الدعم راجع نتيجة أول محاولة","هيحدد سبب المشكلة إزاي لو تغيير كلمة السر نجح"],
 },
 property:{
   en:["I offered another viewing because the first unit was reserved","the agent asked which feature the buyer wanted to keep","how they would compare two alternatives against that preference"],
   ar:["عرضت معاينة ثانية لأن الوحدة الأولى انحجزت","الموظف سأل المشتري عن الميزة اللي تهمّه","كيف يقارن بين بديلين على أساس هالميزة"],
   eg:["عرضت معاينة تانية عشان الوحدة الأولى اتحجزت","الموظف سأل المشتري عن أهم ميزة بالنسبة له","هيقارن بين البديلين إزاي على أساس الميزة دي"],
 },
 production:{
   en:["I moved the rush order to the front of the queue","the planner checked the fixed dispatch time first","what they would change if the urgent order threatened that dispatch"],
   ar:["قدّمت الطلب المستعجل على باقي الطلبات","المخطط راجع موعد الشحن الثابت قبل التغيير","وش يغيّر لو الطلب المستعجل بيأخر الشحنة"],
   eg:["قدّمت الطلب المستعجل على باقي الطلبات","المخطط راجع معاد الشحن الثابت قبل التغيير","هيغيّر إيه لو الطلب المستعجل هيأخّر الشحنة"],
 },
 teaching:{
   en:["I explained halves again and the pupil repeated the definition","the pupil showed how to split eight objects equally","how they would check understanding using a different number of objects"],
   ar:["شرحت النصف مرة ثانية والطالب كرّر التعريف","الطالب قسّم ثماني قطع بالتساوي بنفسه","كيف يختبر الفهم بعدد مختلف من القطع"],
   eg:["شرحت النصف تاني والطالب كرّر التعريف","الطالب قسّم تمان قطع بالتساوي بنفسه","إزاي هيختبر الفهم بعدد مختلف من القطع"],
 },
 transfer:{
   en:["I asked the caller to explain the problem a third time","the agent used the earlier notes before asking again","what they’d do if the notes were missing one detail"],
   ar:["طلبت من العميل يشرح المشكلة للمرة الثالثة","الموظف استخدم الملاحظات قبل ما يطلب إعادة الشرح","وش بيسوي لو كانت الملاحظات ناقصة معلومة وحدة"],
   eg:["طلبت من العميل يشرح المشكلة للمرة التالتة","الموظف استخدم الملاحظات قبل ما يطلب الشرح تاني","هيعمل إيه لو الملاحظات ناقصها تفصيلة واحدة"],
 },
 nursing:{
   en:["I passed the nurse’s first interview notes to the second site","the recruiter identified what the first interview covered","how they would decide which site-specific question to add"],
   ar:["أرسلت للموقع الثاني ملاحظات مقابلة التمريض الأولى","مسؤول التوظيف حدّد النقاط اللي غطّتها المقابلة الأولى","كيف يختار سؤال يخص الموقع الثاني"],
   eg:["بعت للمكان التاني ملاحظات أول مقابلة للتمريض","مسؤول التوظيف حدّد إيه اللي اتغطى في أول مقابلة","هيختار إزاي سؤال يخص المكان التاني"],
 },
 procurement:{
   en:["I compared the two suppliers at the same unit price","delivery was included in both totals","how they would handle a supplier who cannot confirm freight today"],
   ar:["قارنت بين المورّدين على نفس سعر الوحدة","تكلفة التوصيل داخلة في العرضين","كيف يتصرف لو المورّد ما يقدر يؤكّد تكلفة الشحن اليوم"],
   eg:["قارنت بين المورّدين على نفس سعر الوحدة","التوصيل داخل في العرضين","هيعمل إيه لو المورّد مش هيقدر يأكّد الشحن النهارده"],
 },
 sales:{
   en:["I included estimates for both new sites in today’s proposal","the proposal separated estimates from confirmed prices","what the buyer can approve before Wednesday’s figures arrive"],
   ar:["أضفت تقدير لتكلفة الموقعين الجدد في عرض اليوم","العرض فرّق بين التقدير والسعر المؤكد","وش يقدر المشتري يعتمد قبل وصول أرقام الأربعاء"],
   eg:["ضفت تكلفة تقديرية للمكانين الجداد في عرض النهارده","العرض فرّق بين التقدير والسعر المؤكد","المشتري يقدر يوافق على إيه قبل أرقام الأربعاء"],
 },
 coaching:{
   en:["I showed my colleague how to open the store","the colleague practised an opening task independently","how they will know when to step back tomorrow"],
   ar:["ورّيت زميلي كيف يفتح الفرع","الزميل جرّب خطوة من الافتتاح بنفسه","كيف يقرر متى يترك زميله يكمّل بكرة"],
   eg:["ورّيت زميلي إزاي يفتح الفرع","زميله جرّب خطوة من الفتح بنفسه","إمتى هيسيب زميله يكمّل بكرة من غير مساعدة"],
 },
 billing:{
   en:["I told the caller their plan must have changed","the agent checked the two bills before naming a cause","what they would say if the plan was the same on both bills"],
   ar:["قلت للعميل أكيد الباقة تغيّرت","الموظف راجع الفاتورتين قبل ما يذكر السبب","وش بيقول للعميل لو الباقة نفسها في الفاتورتين"],
   eg:["قلت للعميل أكيد الباقة اتغيّرت","الموظف راجع الفاتورتين قبل ما يقول السبب","هيقول إيه للعميل لو الباقة واحدة في الفاتورتين"],
 },
 analytics:{
   en:["I shared the subtotal through Thursday and marked Friday as pending","the graduate named the missing day","how they’d check for duplicates when Friday’s data arrives"],
   ar:["أرسلت المجموع لحد الخميس ووضّحت إن رقم الجمعة ما وصل","الخريج حدّد اليوم الناقص","كيف يكتشف التكرار لما توصل بيانات الجمعة"],
   eg:["بعت المجموع لحد الخميس ووضّحت إن رقم الجمعة لسه ما وصلش","الخريج حدّد اليوم الناقص","هيتأكد إزاي إن مفيش حاجة اتحسبت مرتين لما توصله بيانات الجمعة"],
 },
 handover:{
   en:["I gave my colleague the update for the passenger","someone confirmed the passenger heard the update","what they would do if the colleague’s shift ended before the passenger returned"],
   ar:["وصلت لزميلي المعلومة اللي طلبها المسافر","أحد تأكّد إن المسافر استلم التحديث","وش يسوي لو انتهت وردية زميله قبل رجوع المسافر"],
   eg:["وصّلت لزميلي المعلومة اللي المسافر طلبها","حد اتأكد إن المسافر عرف الجديد","هيعمل إيه لو شيفت زميله خلص قبل رجوع المسافر"],
 },
 service:{
   en:["I offered pickup at five and a return trip for the polish","the adviser checked whether the extra trip suited the customer","how they would explain the one-trip option if the customer needed the car today"],
   ar:["عرضت استلام السيارة الساعة خمس والرجوع بكرة للتلميع","مستشار الخدمة سأل العميل إذا يناسبه المشوار الثاني","كيف يعرض خيار المشوار الواحد لو العميل يحتاج السيارة اليوم"],
   eg:["عرضت استلام العربية الساعة خمسة والرجوع بكرة للتلميع","مستشار الخدمة سأل العميل لو المشوار التاني يناسبه","هيعرض إزاي حل المشوار الواحد لو العميل محتاج العربية النهارده"],
 },
 merchandising:{
   en:["I kept both store visits and agreed to add the new display","the rep confirmed who could set up the extra display","what they would tell the store if nobody else was free"],
   ar:["ثبّت الزيارتين ووافقت على تجهيز عرض إضافي","المندوب حدّد مين يجهّز العرض الإضافي","وش يقول للمتجر لو ما توفّر أحد يساعده"],
   eg:["ثبّت الزيارتين ووافقت أجهّز عرض زيادة","المندوب حدّد مين هيجهز العرض الزيادة","هيقول إيه للمحل لو مفيش حد فاضي يساعده"],
 },
 tender:{
   en:["I left the draft launch date off the client slide","the team named who confirms the date","what the presenter should say if the client asks before the teams agree"],
   ar:["شلت تاريخ الإطلاق المبدئي من عرض العميل","الفريق حدّد مين يؤكّد الموعد","وش يقول مقدّم العرض لو العميل سأل قبل اتفاق الفريقين"],
   eg:["شلت تاريخ الإطلاق المبدئي من عرض العميل","الفريق حدّد مين هيأكد المعاد","مقدّم العرض هيقول إيه لو العميل سأل قبل ما الفريقين يتفقوا"],
 },
 catalogue:{
   en:["I published the confirmed sizes and left two out","the applicant set a time to check the missing sizes","what they’d do once the two missing sizes are confirmed"],
   ar:["نشرت المقاسات المؤكدة وخليت مقاسين بانتظار التأكيد","المتقدّم حدّد وقت لمراجعة المقاسين","وش بيسوي بعد ما يتأكّد من المقاسين"],
   eg:["نشرت المقاسات المؤكدة وسِبت مقاسين لحد ما يتأكدوا","المرشّح حدّد وقت لمراجعة المقاسين","هيعمل إيه أول ما المقاسين يتأكدوا"],
 },
 unknown:{
   en:["I answered the team that asked first","the applicant checked which team was blocked","what the other team heard about the wait"],
   ar:["ردّيت على الفريق اللي طلب أول","المرشّح تأكّد أي فريق متوقف شغله على الرد","وش قال للفريق الثاني عن وقت الانتظار"],
   eg:["ردّيت على أول فريق بعتلي","المرشّح اتأكد أنهي فريق شغله واقف على الرد","قال إيه للفريق التاني عن وقت الانتظار"],
 },
};

export function workedReply(owner:string,id:ExampleId,lang:OutreachLanguage,country:string){
 if((owner!=="daniel"&&owner!=="marita")||!Object.hasOwn(examples,id))return null;
 const market=marketCode(country),eg=market==="EG",assessment=owner==="daniel";
 const [claim,criterion,probe]=examples[id][lang==="en"?"en":eg?"eg":"ar"];
 if(lang==="en")return assessment?
  "Give both reviewers this answer. “"+claim+".” Ask each to mark whether "+criterion+". Could we test that on two sample answers in ten minutes?":
  "Try an interview note like “"+claim+"”. Next time, ask "+probe+". Could we try this on one of your questions in ten minutes?";
 if(eg)return assessment?
  "في مثال «"+claim+"»، خلّوا كل مقيّم يحدّد إذا كان "+criterion+" ولا لأ. ينفع نجرّب المعيار على ردّين في عشر دقايق؟":
  "ممكن تسيبوا ملاحظة زي «"+claim+"». في المقابلة التانية اسألوه "+probe+". ينفع ناخد عشر دقايق ونجرّب ده على سؤال من عندكم؟";
 const question=exampleWording(probe,lang,market);
 return assessment?
  "في مثال «"+claim+"»، كل مقيّم يحدّد إذا "+criterion+" أو لا. يناسبكم نجرّب المعيار على ردّين في عشر دقايق؟":
  "جرّبوا ملاحظة مثل «"+claim+"». في المقابلة الثانية اسألوه "+question+". يناسبكم نطبّقها على سؤال من عندكم في عشر دقايق؟";
}
