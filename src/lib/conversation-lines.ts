import {exampleWording} from "./example-wording.ts";
import type {ExampleId} from "./conversation-examples.ts";
import type {OutreachLanguage} from "./outreach-copy.ts";

// Each question is answerable without a meeting. The observation in a
// handover concerns what the next interviewer will see, not a skills test.
type Lines=[subject:string,handOver:string,interview:string,assessment:string];
const lines:Record<ExampleId,Record<OutreachLanguage,Lines>>={
 retail:{
  en:["What the branch interview note missed","A branch interview note that says “Covered the till” leaves out who coached the new starter.","Would the branch manager see that detail before the interview?","Would you ask who coached the new starter in the first interview?"],
  ar:["ملاحظة مقابلة عن تدريب الموظف الجديد","لو ملاحظة مقابلة مشرف فرع وقفت عند «غطّى الصندوق»، ما نعرف مين كمّل تدريب الموظف الجديد.","يفيد مدير الفرع يشوف هالتفصيلة قبل المقابلة؟","تسألون عن تدريب الموظف الجديد من أول مقابلة؟"]},
 refund:{
  en:["The refund promise in the interview note","“Fluent in both” leaves the next interviewer guessing what the customer heard about the refund.","Would the support lead see both replies before the next interview?","Is the timing part of your language assessment?"],
  ar:["ملاحظة المقابلة عن وعد الاسترداد","«ممتاز باللغتين» ما توضّح لمشرف الدعم وش فهم العميل عن استرداد المبلغ.","يفيد مشرف الدعم يشوف نص الردّين قبل المقابلة؟","تراجعون وقت الرد ضمن اختبار اللغة؟"]},
 healthcare:{
  en:["The patient’s preference in an interview note","“Found another slot” leaves the next interviewer guessing whether the patient agreed to switch clinicians.","Would you leave the patient’s preference as the next interview question?","Do you listen for how the applicant checks which matters more?"],
  ar:["اختيار المراجع في ملاحظة المقابلة","«رتّب موعد بديل» ما توضّح إذا المراجع وافق يغيّر طبيبه عشان المواصلات.","تخلّون موافقة المراجع سؤال للمقابلة التالية؟","تسألون كيف يعرف المرشح وش الأهم للمراجع؟"]},
 site:{
  en:["The supplier delay in an interview note","“Handled a late delivery” skips the moment the candidate chose to keep a crew waiting.","Would you flag that hour for the project lead to ask about?","Would you test when a candidate would switch jobs?"],
  ar:["ملاحظة المقابلة عن ساعة انتظار المورّد","«تصرّف في تأخّر التوريد» ما تبيّن لمدير المشروع ليه اختار المرشح ينتظر ساعة.","تفيد مدير المشروع ملاحظة عن وقت الانتظار؟","يهمّكم متى يغيّر المرشح قراره وينقل الفريق؟"]},
 airline:{
  en:["The rebooking detail for the next interviewer","A handover saying “found a flight” leaves seat confirmation open.","Would you keep the passenger’s options or the exact offer?","Is that distinction worth testing in a passenger role play?"],
  ar:["ملاحظة مقابلة عن المقعد البديل","«لقى رحلة بديلة» تترك للمقابلة التالية نقطة تأكيد المقعد.","تسجّلون البدائل أو نص العرض اللي سمعه المسافر؟","هل تفضّلون رصد وعد المقعد في محاكاة مع مسافر؟"]},
 graduates:{
  en:["One graduate on two interview shortlists","Imagine two teams ready to invite the same graduate. One name in the interview note can prevent two calls.","Would the second team see when the invitation went out?","Would a sample invitation tell you enough about the coordinator?"],
  ar:["خريج واحد في قائمتي ترشيح","لو فريقين اختاروا نفس الخريج، اسم المسؤول عن دعوة المقابلة يوضّح مين يتواصل معه.","يفيد الفريق الثاني يشوف أسئلة الفريق الأول عشان ما تتكرر؟","يهمّكم نص الدعوة، أو كيف نسّقها مع الفريقين؟"]},
 hospitality:{
  en:["A front desk interview note about rebooking","“Found a room” omits the one thing reception should check about the first booking.","Would you keep the original booking check on this note?","Would you check the booking steps alongside the greeting?"],
  ar:["ملاحظة مقابلة عن حجز الفندق","«وفّر غرفة» تترك للمشرف نقطة مهمة عن الحجز الأول.","تضيفون مراجعة الحجز الأول لنفس الملاحظة؟","تراجعون خطوات البحث عن الحجز مع أسلوب الترحيب؟"]},
 sports:{
  en:["A stadium gate interview question","“Resolved the ticket” leaves the gate supervisor a question about the rest of the queue.","Would the queue or the fan come first in the note?","Would you want to hear what the steward tells the waiting fan?"],
  ar:["ملاحظة مقابلة عن تذكرة بوابة الملعب","«حل مشكلة التذكرة» ما توضّح للمشرف كيف تحرك باقي الطابور.","تبدأ الملاحظة بالطابور أو بالمشجع اللي تعطلت تذكرته؟","يفيدكم تسمعون كلام المشرف للمشجع نفسه؟"]},
 logistics:{
  en:["The unloading deadline in an interview note","“Kept the buyer updated” skips whether the call came before the unloading crew had to leave.","Would you flag the crew deadline for the dispatch lead?","Would you test for that deadline in the first screen?"],
  ar:["ملاحظة مقابلة عن اتصال السائق","«حدّث العميل» ما توضّح إذا اتصل قبل ما يمشي فريق التفريغ.","تنفع ملاحظة عن وقت خروج الفريق لمسؤول الشحن؟","يهمّكم المرشح يسأل عن وقت خروج الفريق من البداية؟"]},
 education:{
  en:["The next interview question for admissions","“Explained the deadline” leaves the admissions lead one check about the missing document.","Would you include the reminder itself for review?","Is that level of detail useful in an admissions screen?"],
  ar:["ملاحظة مقابلة عن مستند التقديم","«شرح الموعد» ما توضّح لمسؤول القبول إذا المتقدم عرف أي مستند يرفع.","تضيفون نص التذكير نفسه للمراجعة؟","تبغون تشوفون صياغة التنبيه قبل مقابلة موظف القبول؟"]},
 banking:{
  en:["The fee explanation in a branch interview","“Reassured the customer” leaves out whether a refund was promised.","Would the exact promise help at the next interview?","Would you review that promise separately from customer service tone?"],
  ar:["سؤال المقابلة عن شرح الرسوم","«طمّن العميل» تترك للمدير سؤال عن الوعد بإرجاع الرسم.","هل يفيدكم تسجيل نص الوعد بمراجعة الخصم؟","تراجعون وعد إلغاء الرسوم بشكل منفصل عن أسلوب الخدمة؟"]},
 technology:{
  en:["An interview note on a repeat reset","“Suggested a reset” leaves the next interviewer wondering what the user already tried.","Would you include the failed step or the next one?","Would you keep the first troubleshooting question in the screen?"],
  ar:["ملاحظة مقابلة عن محاولة الدخول الثانية","«اقترح تغيير كلمة المرور» ما توضّح للمقابل إذا المستخدم جرّبها قبل.","تفضّلون ذكر الخطوة اللي فشلت أو الحل المقترح؟","يفيدكم سؤال التشخيص الأول في الفرز التقني؟"]},
 property:{
  en:["The second viewing in an interview note","“Offered another viewing” skips the buyer’s reason for choosing the first unit.","Would you include the buyer’s priority or the alternative offered?","Is the adviser’s first question worth testing before a viewing exercise?"],
  ar:["ملاحظة مقابلة عن المعاينة البديلة","«عرض معاينة ثانية» ما توضح سبب اختيار العميل للوحدة الأولى.","تسجّلون أولوية المشتري أو البديل المقترح؟","تفضّلون تقييم سؤال المستشار الأول قبل محاكاة المعاينة؟"]},
 production:{
  en:["A dispatch decision for the next interviewer","“Met the rush order” means more if the next interviewer knows which shipment moved.","Would you include the original dispatch time?","Would a revised dispatch list help you compare planners?"],
  ar:["ملاحظة المقابلة عن موعد الشحن","«لبّى الطلب العاجل» تهم المقابل أكثر لو عرف تأثير الطلب على باقي الشحنات.","هل تحتاجون موعد الشحن الأصلي في الملاحظة؟","تشوفون جدول الشحن المعدّل مفيد لمقارنة المرشحين؟"]},
 teaching:{
  en:["The pupil’s next step in an interview","“Explained halves well” records the teacher’s action. The next interviewer needs the pupil’s.","Would a sample of the pupil’s work help the next interviewer?","Would you want to see the pupil’s attempt in a sample lesson?"],
  ar:["ملاحظة مقابلة عن دور الطالب","«شرح النصف بوضوح» تصف المعلّم. اللي يقابله بعدها يحتاج يعرف دور الطالب.","تضيفون مثال من إجابة الطالب مع الملاحظة؟","تفضّلون تشوفون محاولة الطالب ضمن الدرس التجريبي؟"]},
 transfer:{
  en:["An interview note on the third transfer","“Polite on the phone” can hide a third request to repeat the complaint.","Would you include the agent’s opening words?","Would that first sentence be worth hearing in a call exercise?"],
  ar:["ملاحظة مقابلة عن التحويل الثالث","«أسلوبه لطيف» ممكن تخبّي إنه طلب من العميل يعيد الشكوى للمرة الثالثة.","تضيفون نص أول جملة بعد التحويل؟","هل الجملة الأولى تفرق في تقييم محاكاة المكالمة؟"]},
 nursing:{
  en:["Sharing a nursing interview across two sites","A short note can tell the second site which interview question has already been covered.","Would you carry the full note or just the remaining question?","Would you check the wording used with the nurse?"],
  ar:["ملاحظة مقابلة تمريض بين فرعين","ملاحظة قصيرة تبيّن للفرع الثاني أي سؤال اتغطى في مقابلة التمريض الأولى.","تشاركون الملاحظة كاملة أو السؤال اللي باقي بس؟","تفضّلون تشوفون صيغة التواصل مع الممرّض في التقييم؟"]},
 procurement:{
  en:["The delivery charge in an interview note","“Compared both suppliers” misses the key detail if only one quote includes delivery.","Would you name the missing cost or leave the comparison open?","Would you ask for the calculation or the supplier email?"],
  ar:["سعر التوصيل في ملاحظة المقابلة","«قارن الموردين» ما توضّح إذا حَسَب تكلفة التوصيل في العرضين.","تذكرون تكلفة التوصيل أو تتركون المقارنة للمقابلة؟","تفضّلون تشوفون الحسبة أو رسالة المرشح للمورّد؟"]},
 sales:{
  en:["The revised quote in a sales interview","“Sent the quote on time” leaves out which prices the buyer can approve today.","Would the sales lead ask about those estimates in the next interview?","Do you test how the applicant separates estimates from firm prices?"],
  ar:["ملاحظة مقابلة عن عرض السعر المعدّل","«أرسل العرض في وقته» ما توضّح أي أسعار يقدر العميل يعتمدها اليوم.","يفيد مدير المبيعات يعرف أي الأسعار تقديرية قبل المقابلة؟","تختبرون كيف يفرّق المرشح بين السعر التقديري والنهائي؟"]},
 coaching:{
  en:["The trainee’s second shift in an interview","“Opened the store” leaves out how a supervisor teaches someone else to do it.","Would you record who opened on the second morning?","Is the second day worth including in a coaching exercise?"],
  ar:["ملاحظة مقابلة عن أول وردية للمتدرب","«فتح الفرع» تبيّن خبرة المشرف وتترك للمدير سؤال عن تدريب زميل جديد.","تضيفون مين فتح الفرع في ثاني يوم؟","يفيدكم تضيفون اليوم الثاني لتمرين التدريب؟"]},
 billing:{
  en:["The bill explanation in an interview note","“Clear English” gives the support lead no clue how the applicant checked the bill.","Would you record the actual items they compared?","Would you score the explanation separately from the bill check?"],
  ar:["شرح الفاتورة في ملاحظة المقابلة","«الإنجليزي ممتاز» ما توضّح للمشرف كيف تأكد المرشح من سبب الزيادة.","تضيفون البنود اللي قارنها المرشح؟","تقيّمون شرح الفاتورة بشكل منفصل عن التحقق من السبب؟"]},
 analytics:{
  en:["The missing figure in a graduate interview","“Good with data” says little about how a graduate handled Friday’s missing figure.","Would you keep the graduate’s explanation alongside the missing figure?","Would you ask for their reasoning in the exercise or save it for the interview?"],
  ar:["الرقم الناقص في ملاحظة مقابلة الخريج","«ممتاز في التحليل» ما توضّح كيف الخريج تعامل مع خانة الجمعة الفاضية.","تسجّلون شرح الخريج جنب الرقم الناقص؟","تطلبون من الخريج سبب قراره في التمرين أو تخلّونه للمقابلة؟"]},
 handover:{
  en:["The passenger update in an interview note","“Team player” leaves out who made sure the passenger got an answer.","Would you name who went back to the passenger?","Would you include that handover in a crew exercise?"],
  ar:["المتابعة مع المسافر في ملاحظة المقابلة","«متعاون» ما توضّح للمقابل كيف المرشح تأكد إن الرد وصل للمسافر.","تضيفون مين رجع للمسافر في الملاحظة؟","هل تسليم الرد للزميل يستحق تمرين لطاقم الضيافة؟"]},
 service:{
  en:["An interview note on pickup at five","An interview note says ‘offered pickup at five’ but leaves out the customer's second trip.","Would you keep the customer’s answer in the interview note?","Do you listen for the first question an adviser asks before agreeing a time?"],
  ar:["المشوار الثاني في ملاحظة المقابلة","ملاحظة المقابلة «عرض التسليم الساعة خمس» ما توضّح إذا مستشار الخدمة سأل عن المشوار الثاني.","تسجّلون رد العميل عن المشوار في ملاحظة المقابلة؟","يهمكم وش يسأل مستشار الخدمة قبل ما يقترح الموعد؟"]},
 merchandising:{
  en:["The extra display in a store interview","“Finished both visits” leaves the next interviewer guessing what the merchandiser promised the shop.","Would the next interviewer see what the shop was promised?","Would you check when the applicant asks for cover?"],
  ar:["ملاحظة مقابلة عن ركن العرض الإضافي","ملاحظة «كمّل الزيارتين» ما توضّح للي بيقابل المرشح وش وعد المحل بخصوص الركن الثاني.","تسجّلون اتفاق المرشح مع المحل في ملاحظة المقابلة؟","يهمّكم بأي لحظة طلب المرشح تغطية زيارة؟"]},
 tender:{
  en:["The launch date in an interview note","Two launch dates, a week apart. The interview note just says ‘checked the proposal’.","Would you keep the reason for leaving the date out alongside that note?","Would you compare how applicants explain the risk to reviewers?"],
  ar:["تاريخ الإطلاق في ملاحظة المقابلة","تاريخين للإطلاق بينهم أسبوع. ملاحظة المقابلة تقول «راجع العرض» بس.","تضيفون سبب حذف التاريخ لملاحظة المقابلة؟","تقارنون كيف شرح كل مرشح مخاطر اعتماد التاريخ؟"]},
 catalogue:{
  en:["A catalogue interview note about missing sizes","“Published on time” misses how the catalogue applicant tracked two items left out.","Would the next interviewer see which sizes still need checking?","Do you ask what would change the decision after an hour?"],
  ar:["ملاحظة مقابلة عن نشر مقاسات المنتجات","ملاحظة «نشر بوقته» ما تبيّن كيف تابع المرشح قطعتين تنتظر تأكيد المقاس.","يحتاج اللي بيقابله بعدها يعرف أي مقاسات باقي يراجعها؟","تسألون المرشح وش يغيّر قراره لو مرّت الساعة؟"]},
 unknown:{
  en:["A priorities question for the next interviewer","“Prioritises well” says little about which team was actually waiting.","Would you record the reasoning or the order alone?","Would the reasoning add anything to the order they chose?"],
  ar:["ملاحظة المقابلة عن ترتيب الأولويات","«يعرف يرتب الأولويات» ما توضّح مين كان شغله متوقف على الرد.","تسجّلون سبب الأولوية أو يكفي ترتيب الفريقين؟","وقت الفرز، يهمّكم السبب أو ترتيب الأولوية يكفي؟"]},
};

const egypt:Record<ExampleId,Lines>={
 retail:["تدريب الموظف الجديد في ملاحظة المقابلة","لو ملاحظة مقابلة مشرف فرع بتقول بس «غطّى الكاشير»، مش هنعرف مين كمّل تدريب الموظف الجديد.","التفصيلة دي تفيد مدير الفرع قبل المقابلة؟","بتسألوا من أول مقابلة مين كمّل التدريب؟"],
 refund:["وعد المرشح في ملاحظة المقابلة","«ممتاز في اللغتين» مش بتقول لمشرف الدعم العميل فهم إيه عن استرجاع فلوسه.","نص الردّين يفيد مشرف الدعم قبل المقابلة؟","بتراجعوا ميعاد الرد ضمن اختبار اللغة؟"],
 billing:["شرح زيادة الفاتورة في ملاحظة المقابلة","«الإنجليزي ممتاز» ما بتقولش للمشرف إزاي المرشح عرف سبب زيادة الفاتورة.","تضيفوا البندين اللي قارنهم المرشح؟","بتفصلوا بين إنه راجع الفاتورة وإنه شرحها كويس؟"],
 transfer:["المكالمة المحوّلة في ملاحظة المقابلة","«أسلوبه لطيف» ممكن تخبّي إنه خلّى العميل يحكي المشكلة للمرة التالتة.","تكتبوا أول جملة بالحرف ولا تكتفوا بملخص؟","بتسمعوا أول جملة بعد التحويل في تمرين المكالمة؟"],
 sales:["تعديل السعر في مقابلة المبيعات","«بعت العرض في معاده» مش بتوضح أنهي أسعار يقدر العميل يعتمدها النهارده.","يفيد مدير المبيعات يعرف أنهي أسعار تقديرية قبل المقابلة؟","بتشوفوا إزاي المرشح بيفرّق بين السعر المبدئي والنهائي؟"],
 teaching:["دور التلميذ في ملاحظة المقابلة","«شرح النصف بوضوح» تصف المدرّس. اللي هيقابله بعدها محتاج يعرف الطالب عمل إيه.","إجابة التلميذ تتحط مع الملاحظة ولا الشرح كفاية؟","بتشوفوا محاولة التلميذ مع شرح المدرّس؟"],
 site:["ساعة انتظار المورد في ملاحظة المقابلة","«حل مشكلة التوريد» مش بتوضح لمدير المشروع ليه المرشح خلّى الفريق يستنى ساعة.","تسيبوا لمدير المشروع سؤال عن الساعة دي؟","بتسألوا المرشح إمتى يغيّر قراره وينقل الفريق؟"],
 analytics:["الرقم الناقص في مقابلة الخريج","«راجع الأرقام» ما بتقولش الخريج وضّح إزاي إن مجموع الأسبوع لسه مبدئي.","تسجّلوا إزاي الخريج اتعامل مع الرقم الناقص؟","بيفرق معاكم الخريج يشرح قراره في التمرين ولا تسيبوها للمقابلة؟"],
 service:["المشوار التاني في ملاحظة المقابلة","ملاحظة المقابلة «عرض التسليم الساعة خمسة» مش بتقول مستشار الخدمة سأل عن المشوار التاني ولا لأ.","بتسجّلوا رد العميل على المشوار التاني في ملاحظة المقابلة؟","بيفرق معاكم مستشار الخدمة سأل عن إيه قبل ما يقترح المعاد؟"],
 merchandising:["الركن الإضافي في ملاحظة المقابلة","ملاحظة «خلّص الزيارتين» مش بتقول للي هيقابل المرشح وعد صاحب المحل بإيه بخصوص الركن التاني.","بتكتبوا اتفاق المرشح مع المحل في ملاحظة المقابلة؟","بتاخدوا بالكم المرشح طلب حد يغطّي الزيارة إمتى؟"],
 tender:["ميعاد الإطلاق في ملاحظة المقابلة","تاريخين للإطلاق بينهم أسبوع. ملاحظة المقابلة بتقول «راجع العرض» وبس.","بتسجّلوا سبب حذف التاريخ مع ملاحظة المقابلة؟","بتقارنوا إزاي كل مرشح وضّح مخاطر تثبيت التاريخ؟"],
 catalogue:["ملاحظة مقابلة عن مقاسين ما نزلوش","ملاحظة «نشر في معاده» مش بتقول المرشح تابع إزاي قطعتين مستنيين تأكيد المقاس.","اللي هيقابله بعد كده محتاج يعرف أنهي مقاسات لسه مستنيينها؟","بتسألوه إيه اللي يغيّر قراره لو الساعة عدّت؟"],
 unknown:["ترتيب الأولويات في ملاحظة المقابلة","«رتب الأولويات» ما بتقولش أنهي فريق شغله واقف.","يهمكم تكتبوا سبب اختيار الفريق الأول؟","بيهمكم تسمعوا سبب اختياره ولا ترتيب الفريقين كفاية؟"],
 healthcare:["اختيار المريض في ملاحظة المقابلة","«لقاله ميعاد» مش بتقول إذا كان المريض وافق يغيّر الدكتور عشان المواصلات.","تسيبوا اختيار المريض سؤال للمقابلة اللي بعدها؟","بتسألوا المرشح إزاي هيعرف إيه الأهم للمريض؟"],
 logistics:["ملاحظة المقابلة عن مكالمة السواق","«بلّغ العميل» مش بتقول إذا كان لحق يكلّمه قبل ما فريق التفريغ يمشي.","تسيبوا سؤال عن وقت خروج الفريق لمسؤول الشحن؟","بتشوفوا المرشح سأل عن ميعاد خروج الفريق من الأول؟"],
 airline:["ملاحظة المقابلة عن المقعد البديل","«اتصرف في رحلة الربط» مش بتقول للمشرف إذا المسافر افتكر إن الكرسي اتأكد.","تكتبوا كلام المرشح عن الكرسي زي ما اتقال؟","بتراجعوا وعد الكرسي في تجربة خدمة المسافرين؟"],
 graduates:["خريج واحد في قائمتين للترشيح","«اتحددت مقابلة» مش بتوضح لمين من الفريقين دور إنه يكلّم الخريج.","مهم الفريق التاني يشوف الأسئلة اللي اتسألت في المقابلة الأولى؟","نموذج الدعوة يبيّن لكم المنسّق نسّق بين الفريقين إزاي؟"],
 hospitality:["الحجز اللي مش ظاهر في مقابلة الاستقبال","«حل مشكلة الحجز» مش بتوضح لمشرف الاستقبال المرشح راجع الحجز الأصلي إزاي.","تفيدهم خطوة مراجعة الحجز في الملاحظة؟","بتشوفوا مراجعة الحجز جنب طريقة الترحيب بالنزيل؟"],
 sports:["تذكرة مش بتتقري في مقابلة البوابة","«حل مشكلة التذكرة» مش بتوضح لمشرف البوابة مين كمّل دخول باقي المشجّعين.","تسجّلوا مين كمّل دخول الطابور في الملاحظة؟","بتسمعوا المنظّم قال إيه للمشجّع اللي تذكرته مش بتتقري؟"],
 education:["ورقة التقديم في ملاحظة المقابلة","«فكّر الطالب» مش بتقول لمسؤول القبول إذا الطالب عرف أنهي ورقة ناقصة.","تحطّوا نص التنبيه نفسه في الملاحظة؟","بتشوفوا من صياغة التنبيه إذا الطالب هيعرف يكمّل طلبه؟"],
 banking:["شرح الخصم في مقابلة موظف الفرع","«طَمّن العميل» مش بتقول لمدير الفرع المرشح وعده بإيه عن الخصم.","تسجّلوا نص الوعد في ملاحظة المقابلة؟","بتراجعوا وعد المرشح للعميل لوحده بعيد عن أسلوبه؟"],
 technology:["محاولة الدخول التانية في ملاحظة المقابلة","«حل مشكلة الدخول» مش بتقول لمشرف الدعم إيه اللي اتجرّب قبل كده.","تكتبوا الخطوة اللي ما نفعتش ولا السؤال اللي بعدها؟","بتشوفوا أول سؤال فني في مرحلة الفرز؟"],
 property:["المعاينة التانية في ملاحظة المقابلة","«عرض بديل» مش بتوضح لمدير المبيعات إيه اللي شدّ العميل للوحدة المحجوزة.","تسجّلوا سبب اختيار العميل ولا تفاصيل البديل؟","بتسمعوا أول سؤال للمستشار قبل تجربة المعاينة؟"],
 production:["ميعاد الشحن في ملاحظة المقابلة","«عدّل خطة الإنتاج» مش بتوضح إيه اللي هيحصل للطلب اللي عليه ميعاد شحن.","تحطّوا ميعاد الشحن الأصلي في الملاحظة؟","تعديل ترتيب الشحن يساعدكم تقارنوا مخططي الإنتاج؟"],
 nursing:["ملاحظة مقابلة تمريض بتوصل لفرعين","«نحوّلها لفرع تاني» مش بتقول لمسؤول التمريض إيه اللي اتراجع مع المرشحة أصلًا.","تنقلوا الملاحظة كلها ولا السؤال اللي لسه فاضل؟","بتراجعوا صيغة الكلام مع مرشحة التمريض لو العدد اكتمل؟"],
 procurement:["تكلفة التوصيل في ملاحظة المقابلة","«قارن عرضين» مش بتوضح لمدير المشتريات مين حاسب التوصيل.","تكتبوا تكلفة التوصيل الناقصة في الملاحظة؟","بتشوفوا حسبة المرشح ولا رسالته للمورّد؟"],
 coaching:["أول وردية للمتدرب في ملاحظة المقابلة","«درّب زميله» مش بتوضح لمشرف الفرع مين فتح بنفسه تاني يوم.","يهمّكم تسجّلوا مين فتح الفرع تاني يوم؟","بتدخلوا تاني يوم في تجربة تدريب الموظف؟"],
 handover:["متابعة المسافر في ملاحظة المقابلة","«ساعد زميله» مش بتقول لمسؤول الطاقم مين رجع للمسافر بالإجابة.","تسجّلوا اسم اللي رجع للمسافر في الملاحظة؟","بتشوفوا تسليم الرد بين الزمايل في تمرين الطاقم؟"],
};
export function workLines(id:ExampleId,lang:OutreachLanguage,market=""){
 const [subject,handOver,interview,assessment]=lang==="ar"&&market==="EG"?egypt[id]:lines[id][lang];
 const local=(line:string)=>exampleWording(line,lang,market);
 // Give a short quote an owner before it appears in a first message.
 // Only the curated example is framed. Contact notes are never used here.
 const label=handOver.startsWith("“")?"An interview note saying ":
   handOver.startsWith("«")?(market==="EG"?"ملاحظة مقابلة زي ":"ملاحظة مقابلة مثل "):"";
 return {subject:local(subject),handOver:label+local(handOver),interview:local(interview),assessment:local(assessment)};
}
