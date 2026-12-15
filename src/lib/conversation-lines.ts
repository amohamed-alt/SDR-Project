import type {ExampleId} from "./conversation-examples.ts";
import type {OutreachLanguage} from "./outreach-copy.ts";

// Each question is answerable without a meeting. The observation in a
// handover concerns what the next interviewer will see, not a skills test.
type Lines=[subject:string,handOver:string,interview:string,assessment:string];
const lines:Record<ExampleId,Record<OutreachLanguage,Lines>>={
 retail:{
  en:["The opening shift interview note","“Ran a shift” leaves the next interviewer guessing who could open the till.","Who should check the opening shift plan?","What would you listen for before handing over the till?"],
  ar:["سؤال مدير الفرع بعد المقابلة","«أدار الوردية» ما توضح لمدير الفرع مين بيغطي الصندوق لو غاب الكاشير.","مين يراجع خطة الافتتاح في المقابلة؟","أي خطوة تهمّكم قبل نقل موظف من الصالة؟"]},
 refund:{
  en:["What the support lead still needs","“Fluent in both languages” leaves out what the candidate promised about the refund.","Who would check that promise at interview?","Which promise would you challenge first?"],
  ar:["آخر سطر في ملاحظة المشرف","«اللغة ممتازة» ما توضّح للمشرف إذا المرشح وعد بموعد استرداد مؤكد.","مين يتأكد من الوعد في المقابلة؟","أي وعد منهم يحتاج مراجعة قبل ما نختار المرشح؟"]},
 healthcare:{
  en:["The detail missing from a booking note","“Found a new slot” leaves the next interviewer a question about transport.","Who would check the transport question?","Which reply would keep the appointment workable?"],
  ar:["النقطة اللي تنقص ملاحظة الموعد","«حصل موعد بديل» تترك للمقابلة التالية نقطة مهمة عن مواصلات المراجع.","مين يتابع نقطة المواصلات؟","متى تتوقعون من المرشح يسأل عن المواصلات؟"]},
 site:{
  en:["A question for the site manager","“Moved the crew” leaves the site manager one check about the missing delivery.","What should the next site interviewer check?","What must be true before moving the crew?"],
  ar:["سؤال لمقابلة مدير الموقع","«نقل الفريق» تترك لمدير الموقع سؤال عن المواد اللازمة للمهمة الثانية.","مين يتأكد من جاهزية الموقع الثاني؟","أي معلومة يحتاجها المشرف قبل نقل الفريق؟"]},
 airline:{
  en:["One detail for the next interviewer","A handover saying “found a flight” leaves seat confirmation open.","Who should check what the passenger heard?","Which words would turn an option into a promise?"],
  ar:["ملاحظة مقابلة عن المقعد البديل","«لقى رحلة بديلة» تترك للمقابلة التالية نقطة تأكيد المقعد.","مين يتأكد من اللي سمعه المسافر؟","أي كلمة تحوّل البديل لوعد بمقعد؟"]},
 graduates:{
  en:["Who sends the graduate invitation?","One line naming the invitation owner helps two interviewers coordinate.","Who should own the invitation?","What would show you the candidate checked with both teams?"],
  ar:["اسم واحد جنب دعوة الخريج","سطر باسم مسؤول الدعوة يوضح للفريقين مين يتواصل مع الخريج.","مين يرسل دعوة الخريج؟","كيف تعرفون إنه راجع الفريقين قبل إرسال الدعوة؟"]},
 hospitality:{
  en:["A question for the reception lead","“Found a room” omits the one thing reception should check about the first booking.","Who would follow up on the original booking?","What should a candidate check before charging again?"],
  ar:["سؤال مشرف الاستقبال عن الحجز","«وفّر غرفة» تترك للمشرف نقطة مهمة عن الحجز الأول.","مين يسأل عن الحجز الأول؟","أي حجز يراجع المرشح قبل الدفع؟"]},
 sports:{
  en:["What the gate supervisor should ask","“Resolved the ticket” leaves the gate supervisor a question about the rest of the queue.","What would the supervisor want recorded?","Which action protects the rest of the queue?"],
  ar:["سؤال مشرف البوابة","«حل مشكلة التذكرة» ما توضّح للمشرف كيف تحرك باقي الطابور.","أي تفصيلة تهم مشرف البوابة؟","كيف تميّزون اللي انتبه للطابور كامل؟"]},
 logistics:{
  en:["The dispatch lead’s next question","“Called the buyer” leaves out what the buyer was told about unloading.","Who should check what the buyer heard?","What would a useful update let the buyer decide?"],
  ar:["بعد ما عرف العميل بالتأخير","«بلّغ العميل» تترك سؤال عن موعد فريق التفريغ.","مين يتابع معلومة التفريغ في المقابلة؟","أي تفصيلة تمكّن العميل يقرر موعد التفريغ؟"]},
 education:{
  en:["An admissions note with a next step","“Explained the deadline” leaves the admissions lead one check about the missing document.","Who should check what the applicant understood?","Could the applicant act on either reply straight away?"],
  ar:["ملاحظة مسؤول القبول","«شرح الموعد» ما توضّح لمسؤول القبول إذا المتقدم عرف أي مستند يرفع.","مين يراجع وضوح المطلوب مع المرشح؟","أي رد يوضّح للمتقدم أي مستند يرفعه؟"]},
 banking:{
  en:["What the branch manager should check","“Reassured the customer” leaves out whether a refund was promised.","What should the branch manager ask next?","Which word in the reply would you probe?"],
  ar:["سؤال مدير الفرع عن الرسم","«طمّن العميل» تترك للمدير سؤال عن الوعد بإرجاع الرسم.","أي نقطة تحبون يشوفها مدير الفرع؟","أي كلمة في الرد تستاهل سؤال إضافي؟"]},
 technology:{
  en:["The detail missing from a support note","“Suggested a reset” leaves the next interviewer wondering what the user already tried.","Who should check the next troubleshooting step?","What should a candidate ask before trying again?"],
  ar:["ملاحظة المقابلة بعد محاولة الدخول","«اقترح تغيير كلمة المرور» ما توضّح للمقابل إذا المستخدم جرّبها قبل.","مين يتابع الخطوة الثانية مع المرشح؟","أي معلومة تغيّر خطوة المرشح الجاية؟"]},
 property:{
  en:["A note on the second viewing","“Offered another viewing” skips the buyer’s reason for choosing the first unit.","Who should ask about the buyer’s original choice?","What would make the new unit a good alternative?"],
  ar:["قبل معاينة الوحدة الثانية","«عرض معاينة ثانية» ما توضح سبب اختيار العميل للوحدة الأولى.","مين يسأل عن سبب اختيار الوحدة الأولى؟","أي تفصيلة تخلّي الوحدة الثانية بديل مناسب؟"]},
 production:{
  en:["A handover before dispatch","“Met the rush order” means more if the next interviewer knows which shipment moved.","Who should check the effect on dispatch?","Which deadline should the candidate verify first?"],
  ar:["ملاحظة عن موعد الشحن","«لبّى الطلب العاجل» تهم المقابل أكثر لو عرف تأثير الطلب على باقي الشحنات.","مين يتابع تأثير القرار على الشحن؟","أي موعد لازم يتأكد منه المرشح أول؟"]},
 teaching:{
  en:["What the pupil did next","“Explained halves well” records the teacher’s action. The next interviewer needs the pupil’s.","What should the next interviewer see about the pupil?","Which action shows the pupil understood half?"],
  ar:["دور الطالب بعد الشرح","«شرح النصف بوضوح» تصف المعلّم. اللي يقابله بعدها يحتاج يعرف دور الطالب.","مين يسأل عن تجربة الطالب؟","أي تصرّف من الطالب يؤكد إنه فهم النصف؟"]},
 transfer:{
  en:["A note for the escalation team","“Polite on the phone” can hide a third request to repeat the complaint.","Who would check how the call restarted?","What would you want the caller to hear first?"],
  ar:["أول جملة بعد تحويل المكالمة","«أسلوبه لطيف» ممكن تخبّي إنه طلب من العميل يعيد الشكوى للمرة الثالثة.","مين يراجع أول رد بعد التحويل؟","أي جملة تريح العميل بعد التحويل؟"]},
 nursing:{
  en:["The second site’s one question","A short note can tell the second site which interview question has already been covered.","Which question could the second site skip?","What should the candidate check before agreeing to another site?"],
  ar:["سؤال واحد للفرع الثاني","ملاحظة قصيرة تبيّن للفرع الثاني أي سؤال اتغطى في مقابلة التمريض الأولى.","أي سؤال يقدر الفرع الثاني يتجاوزه؟","أي معلومة تغيّر اختيار المرشح للفرع؟"]},
 procurement:{
  en:["One check for the purchasing lead","“Compared both suppliers” misses the key detail if only one quote includes delivery.","Who should follow up on the delivery cost?","What would you want the candidate to price first?"],
  ar:["سعر التوصيل في ملاحظة المقابلة","«قارن الموردين» ما توضّح إذا حَسَب تكلفة التوصيل في العرضين.","مين يتابع بند التوصيل؟","أي بند تتوقعون المرشح يسأل عنه أول؟"]},
 sales:{
  en:["Before the manager reviews the proposal","“Sent a revised proposal” skips the buyer’s reason for asking for it.","Who should check what decision the buyer faces?","What would you ask before rewriting the offer?"],
  ar:["قرار العميل بعد تعديل العرض","«عدّل العرض» ما تشرح للمدير القرار اللي ينتظره العميل.","مين يراجع هدف التعديل؟","أي سؤال يسبق تعديل العرض؟"]},
 coaching:{
  en:["What the area manager can check","“Opened the store” leaves out how a supervisor teaches someone else to do it.","Who should check how they coach a colleague?","What should the new colleague try first?"],
  ar:["أول افتتاح للموظف الجديد","«فتح الفرع» تبيّن خبرة المشرف وتترك للمدير سؤال عن تدريب زميل جديد.","مين يتابع طريقة تدريب الزميل؟","أي خطوة يجرّبها الموظف بنفسه أول مرة؟"]},
 billing:{
  en:["A question after the language check","“Clear English” gives the support lead no clue how the applicant checked the bill.","Who should verify how the applicant found the difference?","Which two items should they compare first?"],
  ar:["سؤال عن الفاتورة بعد اختبار اللغة","«الإنجليزي ممتاز» ما توضّح للمشرف كيف تأكد المرشح من سبب الزيادة.","مين يسأل المرشح عن سبب الزيادة؟","أي بند يحتاج المرشح يقارنه في الفاتورتين أولًا؟"]},
 analytics:{
  en:["The missing figure in a graduate interview","“Good with data” says little about how a graduate handled Friday’s missing figure.","Who should check how the graduate explained the gap?","What would you check before putting a zero there?"],
  ar:["النقطة اللي لاحظها الخريج","«ممتاز في التحليل» ما توضّح كيف الخريج تعامل مع خانة الجمعة الفاضية.","مين يسأل الخريج كيف شرح الرقم الناقص؟","أي معلومة تنقص الخريج قبل ما يكتب صفر؟"]},
 handover:{
  en:["What the next interviewer can ask","“Team player” leaves out who made sure the passenger got an answer.","What would make the teamwork note useful?","What would show you the passenger heard back?"],
  ar:["الدليل على تعاون المرشح","«متعاون» ما توضّح للمقابل كيف المرشح تأكد إن الرد وصل للمسافر.","مين يراجع وصول الرد؟","كيف تعرفون إن المسافر وصله الرد؟"]},
 unknown:{
  en:["One follow-up about priorities","“Prioritises well” says little about which team was actually waiting.","Who should ask why that team went first?","What should a candidate ask before picking a team?"],
  ar:["سؤال واحد عن ترتيب الأولويات","«يعرف يرتب الأولويات» ما توضّح مين كان شغله متوقف على الرد.","مين يسأل عن سبب ترتيب الفريقين؟","كيف تعرفون مين كان شغله متوقف على التحديث؟"]},
};

const egypt:Partial<Record<ExampleId,Lines>>={
 retail:["ملاحظة لمدير الفرع قبل الفتح","«مسك الوردية» ما بتقولش للمدير مين هيقف على الكاشير لو حد غاب.","مين يسأل عن خطة فتح الفرع؟","قبل ما ننقل حد من الصالة، إيه اللي لازم نتأكد منه؟"],
 refund:["اللي ناقص بعد تقييم اللغة","«الإنجليزي ممتاز» ما بتقولش للمشرف إيه الوعد اللي اتقال للعميل عن فلوسه.","مين يراجع الوعد ده في المقابلة؟","أنهي رد محتاج تأكيد من البنك؟"],
 billing:["الإنجليزي اتقيّم، والفاتورة؟","«الإنجليزي ممتاز» ما بتقولش للمشرف إزاي المرشح عرف سبب زيادة الفاتورة.","مين يسأله إزاي اتأكد من سبب الزيادة؟","إيه أول بند المفروض يقارنه في الفاتورتين؟"],
 transfer:["بعد ما المكالمة اتحوّلت","«أسلوبه لطيف» ممكن تخبّي إنه خلّى العميل يحكي المشكلة للمرة التالتة.","مين يراجع أول جملة بعد التحويل؟","إيه أول جملة المفروض العميل يسمعها؟"],
 sales:["العميل عايز يغيّر العرض ليه؟","«بعت عرض جديد» ما بتوضحش القرار اللي العميل محتاج ياخده.","مين يسأل عن سبب التعديل؟","إيه أول سؤال قبل ما المرشح يغيّر العرض؟"],
 teaching:["الطالب عمل إيه بعد الشرح؟","«شرح النصف بوضوح» تصف المدرّس. اللي هيقابله بعدها محتاج يعرف الطالب عمل إيه.","مين يسأل عن دور الطالب؟","إزاي نعرف إن الطالب فهم النصف؟"],
};
export function workLines(id:ExampleId,lang:OutreachLanguage,market=""){
 const [subject,handOver,interview,assessment]=lang==="ar"&&market==="EG"?egypt[id]??lines[id].ar:lines[id][lang];
 return {subject,handOver,interview,assessment};
}
