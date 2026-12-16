import type {ExampleId} from "./conversation-examples.ts";
import type {OutreachLanguage} from "./outreach-copy.ts";

// Each question is answerable without a meeting. The observation in a
// handover concerns what the next interviewer will see, not a skills test.
type Lines=[subject:string,handOver:string,interview:string,assessment:string];
const lines:Record<ExampleId,Record<OutreachLanguage,Lines>>={
 retail:{
  en:["The opening shift interview note","“Ran a shift” leaves the next interviewer guessing who could open the till.","Would you leave floor coverage in the note or flag it for interview?","Is checking who’s trained something you’d listen for in the first interview?"],
  ar:["سؤال مدير الفرع بعد المقابلة","«أدار الوردية» ما توضح لمدير الفرع مين بيغطي الصندوق لو غاب الكاشير.","تفضّلون تكتبون عن تغطية الصالة أو تخلّونها سؤال للمقابلة؟","يهمّكم يذكر المشرف تدريب البديل من أول مقابلة؟"]},
 refund:{
  en:["What the support lead still needs","“Fluent in both languages” leaves out what the candidate promised about the refund.","Would you keep the exact promise or a summary?","Where do you check for that promise, in the language test or separately?"],
  ar:["آخر سطر في ملاحظة المشرف","«اللغة ممتازة» ما توضّح للمشرف إذا المرشح وعد بموعد استرداد مؤكد.","تفضّلون نص الوعد نفسه أو ملخّصه؟","تراجعون وعد الاسترداد مع اللغة أو في تمرين مستقل؟"]},
 healthcare:{
  en:["The detail missing from a booking note","“Found a new slot” leaves the next interviewer a question about transport.","Would you flag transport before the next interview?","Is the transport question worth including in a first screen?"],
  ar:["النقطة اللي تنقص ملاحظة الموعد","«حصل موعد بديل» تترك للمقابلة التالية نقطة مهمة عن مواصلات المراجع.","تفضّلون تظهر نقطة المواصلات قبل المقابلة التالية؟","يهمّكم سؤال المواصلات من أول فرز؟"]},
 site:{
  en:["A question for the site manager","“Moved the crew” leaves the site manager one check about the missing delivery.","Would you add the revised job or just the delivery delay?","Would you want a revised crew plan or a short explanation?"],
  ar:["سؤال لمقابلة مدير الموقع","«نقل الفريق» تترك لمدير الموقع سؤال عن المواد اللازمة للمهمة الثانية.","تكتبون المهمة البديلة أو يكفي ذكر تأخّر التوريد؟","تفضّلون تشوفون خطة الفريق مكتوبة أو تسمعون شرح المشرف؟"]},
 airline:{
  en:["One detail for the next interviewer","A handover saying “found a flight” leaves seat confirmation open.","Would you keep the passenger’s options or the exact offer?","Is that distinction worth testing in a passenger role play?"],
  ar:["ملاحظة مقابلة عن المقعد البديل","«لقى رحلة بديلة» تترك للمقابلة التالية نقطة تأكيد المقعد.","تسجّلون البدائل أو نص العرض اللي سمعه المسافر؟","هل تفضّلون رصد وعد المقعد في محاكاة مع مسافر؟"]},
 graduates:{
  en:["Who sends the graduate invitation?","One line naming the invitation owner helps two interviewers coordinate.","Would you record both teams’ decisions in one note?","Would a sample invitation tell you enough about the coordinator?"],
  ar:["اسم واحد جنب دعوة الخريج","سطر باسم مسؤول الدعوة يوضح للفريقين مين يتواصل مع الخريج.","تفضّلون قرار كل فريق في نفس الملاحظة؟","يهمّكم نص الدعوة، أو كيف نسّقها مع الفريقين؟"]},
 hospitality:{
  en:["A question for the reception lead","“Found a room” omits the one thing reception should check about the first booking.","Would you keep the original booking check on this note?","Would you check the booking steps alongside the greeting?"],
  ar:["سؤال مشرف الاستقبال عن الحجز","«وفّر غرفة» تترك للمشرف نقطة مهمة عن الحجز الأول.","تضيفون مراجعة الحجز الأول لنفس الملاحظة؟","تراجعون خطوات البحث عن الحجز مع أسلوب الترحيب؟"]},
 sports:{
  en:["What the gate supervisor should ask","“Resolved the ticket” leaves the gate supervisor a question about the rest of the queue.","Would the queue or the fan come first in the note?","Would you want to hear what the steward tells the waiting fan?"],
  ar:["سؤال مشرف البوابة","«حل مشكلة التذكرة» ما توضّح للمشرف كيف تحرك باقي الطابور.","تبدأ الملاحظة بالطابور أو بالمشجع اللي تعطلت تذكرته؟","يفيدكم تسمعون كلام المشرف للمشجع نفسه؟"]},
 logistics:{
  en:["The dispatch lead’s next question","“Called the buyer” leaves out what the buyer was told about unloading.","Would you add the proposed callback time?","Would a written delay update help you screen dispatchers?"],
  ar:["بعد ما عرف العميل بالتأخير","«بلّغ العميل» تترك سؤال عن موعد فريق التفريغ.","تضيفون موعد التحديث المقترح للعميل؟","تطلبون من المرشح تحديث مكتوب عن تأخير الشحنة؟"]},
 education:{
  en:["An admissions note with a next step","“Explained the deadline” leaves the admissions lead one check about the missing document.","Would you include the reminder itself for review?","Is that level of detail useful in an admissions screen?"],
  ar:["ملاحظة مسؤول القبول","«شرح الموعد» ما توضّح لمسؤول القبول إذا المتقدم عرف أي مستند يرفع.","تضيفون نص التذكير نفسه للمراجعة؟","تبغون تشوفون صياغة التنبيه قبل مقابلة موظف القبول؟"]},
 banking:{
  en:["What the branch manager should check","“Reassured the customer” leaves out whether a refund was promised.","Would the exact promise help at the next interview?","Would you review that promise separately from customer service tone?"],
  ar:["سؤال مدير الفرع عن الرسم","«طمّن العميل» تترك للمدير سؤال عن الوعد بإرجاع الرسم.","هل يفيدكم تسجيل نص الوعد بمراجعة الخصم؟","تراجعون وعد إلغاء الرسوم بشكل منفصل عن أسلوب الخدمة؟"]},
 technology:{
  en:["The detail missing from a support note","“Suggested a reset” leaves the next interviewer wondering what the user already tried.","Would you include the failed step or the next one?","Would you keep the first troubleshooting question in the screen?"],
  ar:["ملاحظة المقابلة بعد محاولة الدخول","«اقترح تغيير كلمة المرور» ما توضّح للمقابل إذا المستخدم جرّبها قبل.","تفضّلون ذكر الخطوة اللي فشلت أو الحل المقترح؟","يفيدكم سؤال التشخيص الأول في الفرز التقني؟"]},
 property:{
  en:["A note on the second viewing","“Offered another viewing” skips the buyer’s reason for choosing the first unit.","Would you include the buyer’s priority or the alternative offered?","Is the adviser’s first question worth testing before a viewing exercise?"],
  ar:["قبل معاينة الوحدة الثانية","«عرض معاينة ثانية» ما توضح سبب اختيار العميل للوحدة الأولى.","تسجّلون أولوية المشتري أو البديل المقترح؟","تفضّلون تقييم سؤال المستشار الأول قبل محاكاة المعاينة؟"]},
 production:{
  en:["A handover before dispatch","“Met the rush order” means more if the next interviewer knows which shipment moved.","Would you include the original dispatch time?","Would a revised dispatch list help you compare planners?"],
  ar:["ملاحظة عن موعد الشحن","«لبّى الطلب العاجل» تهم المقابل أكثر لو عرف تأثير الطلب على باقي الشحنات.","هل تحتاجون موعد الشحن الأصلي في الملاحظة؟","تشوفون جدول الشحن المعدّل مفيد لمقارنة المرشحين؟"]},
 teaching:{
  en:["What the pupil did next","“Explained halves well” records the teacher’s action. The next interviewer needs the pupil’s.","Would a sample of the pupil’s work help the next interviewer?","Would you want to see the pupil’s attempt in a sample lesson?"],
  ar:["دور الطالب بعد الشرح","«شرح النصف بوضوح» تصف المعلّم. اللي يقابله بعدها يحتاج يعرف دور الطالب.","تضيفون مثال من إجابة الطالب مع الملاحظة؟","تفضّلون تشوفون محاولة الطالب ضمن الدرس التجريبي؟"]},
 transfer:{
  en:["A note for the escalation team","“Polite on the phone” can hide a third request to repeat the complaint.","Would you include the agent’s opening words?","Would that first sentence be worth hearing in a call exercise?"],
  ar:["أول جملة بعد تحويل المكالمة","«أسلوبه لطيف» ممكن تخبّي إنه طلب من العميل يعيد الشكوى للمرة الثالثة.","تضيفون نص أول جملة بعد التحويل؟","هل الجملة الأولى تفرق في تقييم محاكاة المكالمة؟"]},
 nursing:{
  en:["The second site’s one question","A short note can tell the second site which interview question has already been covered.","Would you carry the full note or just the remaining question?","Would you check the wording used with the nurse?"],
  ar:["سؤال واحد للفرع الثاني","ملاحظة قصيرة تبيّن للفرع الثاني أي سؤال اتغطى في مقابلة التمريض الأولى.","تشاركون الملاحظة كاملة أو السؤال اللي باقي بس؟","تفضّلون تشوفون صيغة التواصل مع الممرّض في التقييم؟"]},
 procurement:{
  en:["One check for the purchasing lead","“Compared both suppliers” misses the key detail if only one quote includes delivery.","Would you name the missing cost or leave the comparison open?","Would you ask for the calculation or the supplier email?"],
  ar:["سعر التوصيل في ملاحظة المقابلة","«قارن الموردين» ما توضّح إذا حَسَب تكلفة التوصيل في العرضين.","تذكرون تكلفة التوصيل أو تتركون المقارنة للمقابلة؟","تفضّلون تشوفون الحسبة أو رسالة المرشح للمورّد؟"]},
 sales:{
  en:["Before the manager reviews the proposal","“Sent a revised proposal” skips the buyer’s reason for asking for it.","Would you include the buyer’s request in their own words?","Does that gap come up in sales role plays?"],
  ar:["قرار العميل بعد تعديل العرض","«عدّل العرض» ما تشرح للمدير القرار اللي ينتظره العميل.","هل تضيفون طلب التعديل بكلام العميل نفسه؟","هل موقف تعديل العرض يتكرر في تمارين المبيعات عندكم؟"]},
 coaching:{
  en:["What the area manager can check","“Opened the store” leaves out how a supervisor teaches someone else to do it.","Would you record who opened on the second morning?","Is the second day worth including in a coaching exercise?"],
  ar:["أول افتتاح للموظف الجديد","«فتح الفرع» تبيّن خبرة المشرف وتترك للمدير سؤال عن تدريب زميل جديد.","تضيفون مين فتح الفرع في ثاني يوم؟","يفيدكم تضيفون اليوم الثاني لتمرين التدريب؟"]},
 billing:{
  en:["A question after the language check","“Clear English” gives the support lead no clue how the applicant checked the bill.","Would you record the actual items they compared?","Would you score the explanation separately from the bill check?"],
  ar:["سؤال عن الفاتورة بعد اختبار اللغة","«الإنجليزي ممتاز» ما توضّح للمشرف كيف تأكد المرشح من سبب الزيادة.","تضيفون البنود اللي قارنها المرشح؟","تقيّمون شرح الفاتورة بشكل منفصل عن التحقق من السبب؟"]},
 analytics:{
  en:["The missing figure in a graduate interview","“Good with data” says little about how a graduate handled Friday’s missing figure.","Would you keep the graduate’s explanation alongside the missing figure?","Would that distinction matter at the graduate shortlisting stage?"],
  ar:["النقطة اللي لاحظها الخريج","«ممتاز في التحليل» ما توضّح كيف الخريج تعامل مع خانة الجمعة الفاضية.","تسجّلون شرح الخريج جنب الرقم الناقص؟","يهمّكم الفرق بين الناقص والصفر وقت فرز الخريجين؟"]},
 handover:{
  en:["What the next interviewer can ask","“Team player” leaves out who made sure the passenger got an answer.","Would you name who went back to the passenger?","Would you include that handover in a crew exercise?"],
  ar:["الدليل على تعاون المرشح","«متعاون» ما توضّح للمقابل كيف المرشح تأكد إن الرد وصل للمسافر.","تضيفون مين رجع للمسافر في الملاحظة؟","هل تسليم الرد للزميل يستحق تمرين لطاقم الضيافة؟"]},
 unknown:{
  en:["One follow-up about priorities","“Prioritises well” says little about which team was actually waiting.","Would you record the reasoning or the order alone?","Would the reasoning add anything to the order they chose?"],
  ar:["سؤال واحد عن ترتيب الأولويات","«يعرف يرتب الأولويات» ما توضّح مين كان شغله متوقف على الرد.","تسجّلون سبب الأولوية أو يكفي ترتيب الفريقين؟","وقت الفرز، يهمّكم السبب أو ترتيب الأولوية يكفي؟"]},
};

const egypt:Partial<Record<ExampleId,Lines>>={
 retail:["ملاحظة لمدير الفرع قبل الفتح","«مسك الوردية» ما بتقولش للمدير مين هيقف على الكاشير لو حد غاب.","تكتبوا تغطية الصالة هنا ولا تسيبوها سؤال للمقابلة؟","بتسألوا عن تدريب اللي هيقف على الكاشير في أول مقابلة؟"],
 refund:["اللي ناقص بعد تقييم اللغة","«الإنجليزي ممتاز» ما بتقولش للمشرف إيه الوعد اللي اتقال للعميل عن فلوسه.","تسجّلوا كلامه للعميل بالحرف ولا ملخّصه؟","وعد زي ده بيتراجع مع اللغة ولا في تمرين خدمة عملاء؟"],
 billing:["الإنجليزي اتقيّم، والفاتورة؟","«الإنجليزي ممتاز» ما بتقولش للمشرف إزاي المرشح عرف سبب زيادة الفاتورة.","تضيفوا البندين اللي قارنهم المرشح؟","بتفصلوا بين إنه راجع الفاتورة وإنه شرحها كويس؟"],
 transfer:["بعد ما المكالمة اتحوّلت","«أسلوبه لطيف» ممكن تخبّي إنه خلّى العميل يحكي المشكلة للمرة التالتة.","تكتبوا أول جملة بالحرف ولا تكتفوا بملخص؟","بتسمعوا أول جملة بعد التحويل في تمرين المكالمة؟"],
 sales:["العميل عايز يغيّر العرض ليه؟","«بعت عرض جديد» ما بتوضحش القرار اللي العميل محتاج ياخده.","تكتبوا طلب التعديل بكلام العميل نفسه؟","بتجرّبوا موقف تعديل العرض ده في مقابلة المبيعات؟"],
 teaching:["الطالب عمل إيه بعد الشرح؟","«شرح النصف بوضوح» تصف المدرّس. اللي هيقابله بعدها محتاج يعرف الطالب عمل إيه.","إجابة التلميذ تتحط مع الملاحظة ولا الشرح كفاية؟","بتشوفوا محاولة التلميذ مع شرح المدرّس؟"],
 site:["سؤال مدير المشروع","«نقل الفريق» ما بتقولش لو المهمة التانية مستنية نفس الشحنة.","تكتبوا الشغل البديل في ملاحظة المقابلة؟","تحبوا تشوفوا جدول بديل ولا تسمعوا شرح المشرف؟"],
 analytics:["معنى الخانة الفاضية","«راجع الأرقام» ما بتقولش إذا الخريج حسب الخانة الفاضية بصفر.","تسجّلوا إزاي الخريج اتعامل مع الرقم الناقص؟","في فرز الخريجين بيفرق معاكم التمييز بين الصفر والرقم الناقص؟"],
 unknown:["مين مستني التحديث؟","«رتب الأولويات» ما بتقولش أنهي فريق شغله واقف.","يهمكم تكتبوا سبب اختيار الفريق الأول؟","بيهمكم تسمعوا سبب اختياره ولا ترتيب الفريقين كفاية؟"],
};
export function workLines(id:ExampleId,lang:OutreachLanguage,market=""){
 const [subject,handOver,interview,assessment]=lang==="ar"&&market==="EG"?egypt[id]??lines[id].ar:lines[id][lang];
 return {subject,handOver,interview,assessment};
}
