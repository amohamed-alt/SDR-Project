import {exampleWording} from "./example-wording.ts";
import type { OutreachLanguage } from "./outreach-copy.ts";
import { inferSector, outreachExample, type OutreachRecipient } from "./outreach-personal.ts";

// Invented work examples, not product capabilities, job postings or customer results.
// Only this vocabulary may be used to override a scenario in a model request.
const example=(role:string,problem:string,first:string,second:string,check:string,note:string)=>
 ({role,problem,first,second,check,note});
const library={
 retail:{label:"Store supervisor",
  en:example("store supervision","The cashier cancels before opening. You and the colleague coaching a new starter are till-trained.","I’ll run the till myself. They can keep training.","My trained colleague takes the till. I’ll coach the new starter.","who coaches the new starter on the floor and why","Moved a trained colleague to the till. The branch manager can ask who coached the new starter."),
  ar:example("الإشراف على الفرع","اعتذر الكاشير قبل الافتتاح. المشرف وزميله اللي يدرّب الموظف الجديد مؤهلين لفتح الصندوق.","أمسك الصندوق بنفسي وزميلي يكمّل التدريب.","زميلي المدرّب يمسك الصندوق وأنا أدرّب الموظف الجديد.","مين يبقى في الصالة مع الموظف الجديد وسبب الاختيار","نقل زميل مدرّب للصندوق في أول الوردية. مدير الفرع يسأله مين كمّل تدريب الموظف الجديد.")},
 refund:{label:"Bilingual support · delayed refund",
  en:example("bilingual customer support","One candidate, one refund request. The bank hasn’t given a date.","I’ll update you today even if the bank hasn’t replied.","I’ll keep checking and call as soon as the bank confirms.","what the customer expects today if the bank stays silent","Arabic offers an update today. English offers a call when the bank confirms. The support lead can ask what happens if the bank stays silent."),
  ar:example("خدمة العملاء بالعربية والإنجليزية","مرشح واحد يرد على نفس طلب الاسترداد. البنك ما حدّد موعد.","أرجع لك اليوم حتى لو ما وصلني ردّ من البنك.","أتابع مع البنك وأتصل فيك أول ما يوصلني التأكيد.","اللي يتوقّعه العميل اليوم لو ما ردّ البنك","وعد بالعربي بتحديث اليوم، وبالإنجليزي باتصال بعد تأكيد البنك. مشرف الدعم يسأله عن ردّه للعميل لو ما ردّ البنك.")},
 healthcare:{label:"Hospital appointments",
  en:example("appointment scheduling","A clinic moves an appointment. The patient has a ride today. Their usual clinician returns tomorrow.","I can check for another clinician today so your ride still works.","I can hold tomorrow with your clinician while you check transport.","which preference the applicant checks before confirming a time","Offered another clinician today so the patient could keep their ride. The scheduling lead can ask how the patient felt about switching."),
  ar:example("تنسيق مواعيد العيادة","المراجع مرتّب مواصلاته اليوم، وطبيبه ما يرجع إلا بكرة.","أشوف لك موعد اليوم مع طبيب ثاني يناسب مواصلاتك.","أمسك لك موعد بكرة مع طبيبك لين تتأكد من المواصلات.","أولوية المراجع قبل تأكيد الموعد","اقترح طبيب ثاني اليوم عشان المواصلات. مسؤول المواعيد يسأله كيف تأكد إن المراجع موافق على التغيير.")},
 site:{label:"Construction · delayed delivery",
  en:example("site coordination","Today’s delivery is late. The same crew can start another approved job or wait for a delivery time in an hour.","I’ll start the other job. The crew can finish it today.","I’ll keep the crew here until the supplier’s update.","what makes an hour of waiting worth it for this crew","Kept the crew on site for the supplier’s update. The project lead can ask when switching jobs stops making sense."),
  ar:example("تنسيق أعمال الموقع","تأخّر التوريد، والمورّد بيرد بعد ساعة. الفريق يقدر يبدأ مهمة معتمدة ثانية.","أنقل الفريق للمهمة الثانية عشان نخلّصها اليوم.","أخلّي الفريق في الموقع للساعة الجاية لين يرد المورّد.","متى يستاهل الفريق ينتظر ساعة بدل بدء المهمة الثانية","انتظر رد المورّد ساعة. مدير المشروع يسأله عن آخر وقت يقدر فيه ينقل الفريق للمهمة الثانية.")},
 airline:{label:"Airline · missed connection",
  en:example("passenger service","A delay costs a passenger their connection. Seats on the next flight are unconfirmed.","I’m sorry for the delay. You’ll be on the next flight.","I’m sorry for the delay. I’ll check seat availability before we change your booking.","where an option turns into an unconfirmed seat promise","Explained the alternatives. The station lead will ask what can be confirmed before offering the next flight."),
  ar:example("خدمة المسافرين","تأخرت الرحلة الأولى وفاتت المسافر رحلة الربط. توفر المقاعد غير مؤكد.","أعتذر على التأخير. سأحجز لك على الرحلة الجاية.","أعتذر على التأخير. سأتأكد من توفر مقعد قبل ما أغيّر حجزك.","هل عرض خيارًا أم وعد بمقعد لم يتأكد منه","شرح البدائل بوضوح. مسؤول المحطة يراجع معه متى يمكن تأكيد الرحلة البديلة.")},
 graduates:{label:"Graduate intake",
  en:example("a graduate programme","Two teams want the same graduate to interview. Neither has sent a time yet.","I’ll hold both panels’ times until we agree who sends the invite.","I’ll check if the teams can share an interview before we reserve time.","who coordinates the invitation and what still needs confirming","Both teams shortlisted this graduate. The programme coordinator sends one invitation once the second panel confirms its questions."),
  ar:example("برنامج الخريجين","فريقان اختارا نفس الخريج للمقابلة ولم يرسلا له موعدًا بعد.","أحجز الموعدين داخليًا لين نتفق على من يرسل الدعوة.","أتأكد أولًا من إمكانية جمع الفريقين في مقابلة واحدة قبل ما أتواصل معه.","من ينسّق الدعوة وما الذي يحتاج إلى تأكيد","الفريقان مهتمّان بالخريج. منسّق البرنامج يرسل دعوة واحدة بعد ما الفريق الثاني يأكّد أسئلته.")},
 hospitality:{label:"Hotel reception",
  en:example("hotel reception","A guest has a confirmation but the front desk cannot find the booking.","I can make a new booking for you now.","Let me check the original reference before we risk a second charge.","what the applicant checks before creating a second booking","Offered a new reservation. The front desk lead can ask how to avoid charging the guest twice."),
  ar:example("استقبال الفندق","نزيل معه تأكيد حجز واسمه غير ظاهر في النظام.","أقدر أسوي لك حجز جديد الآن.","خليني أراجع رقم الحجز الأول حتى ما ينخصم منك المبلغ مرتين.","ما الذي راجعه قبل إنشاء حجز آخر","عرض حجزًا جديدًا. مسؤول الاستقبال يسأله كيف يتأكد إن النزيل ما يدفع مرتين.")},
 sports:{label:"Matchday operations",
  en:example("matchday operations","A valid ticket will not scan and the queue is growing before kick-off.","Let’s try scanning it again here.","I’ll take you to the ticket desk for a check so the queue can move.","how the person helps the fan while keeping the queue moving","Sent the fan to the ticket desk. The gate supervisor can ask how they kept the queue moving."),
  ar:example("تنظيم دخول المشجعين","تذكرة صالحة لا تُقرأ والطابور يزيد قبل المباراة.","نجرب نقرأ التذكرة مرة ثانية هنا.","أوصلك لمكتب التذاكر نتأكد منها ونخلي الطابور يتحرك.","كيف ساعد المشجع وحافظ على حركة الطابور","وجّه المشجع لمكتب التذاكر. مشرف البوابة يسأله كيف خلّى الطابور يتحرك.")},
 logistics:{label:"Logistics · delayed shipment",
  en:example("shipment coordination","The truck is late. The buyer must decide whether to keep the unloading crew before the driver’s next update.","I’ll ask the driver for an earlier update before your deadline.","I’ll see if a smaller crew can stay on standby.","which option gives the buyer a decision before the crew leaves","Asked the driver to call sooner. The dispatch lead can ask what the buyer can still decide if the update is late."),
  ar:example("تنسيق الشحنات","الشاحنة متأخرة، والعميل لازم يقرر إذا يخلي فريق التفريغ قبل التحديث الجاي.","أطلب من السائق تحديث قبل موعد قرار العميل.","أشوف إذا يقدر جزء من فريق التفريغ ينتظر.","هل عند العميل خيار ينفّذه قبل ما يمشي الفريق","طلب من السائق يقدّم موعد الاتصال. مسؤول الشحن يسأله كيف يساعد العميل لو تأخر التحديث.")},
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
 sales:{label:"Sales · two new sites",
  en:example("proposal review","Two sites were added to a proposal due today. Firm prices for them arrive on Wednesday.","I’ll add estimates for the new sites and label them clearly.","I’ll send confirmed prices now and the two additions on Wednesday.","which decision the buyer can make today with each version","Sent today’s proposal with two estimates. The sales lead can ask what the buyer can approve before firm prices arrive."),
  ar:example("مراجعة عرض السعر","أضاف العميل موقعين للعرض المطلوب اليوم، وسعرهم النهائي يتأكد الأربعاء.","أضمّن سعر تقديري للموقعين وأوضح إنه مبدئي.","أرسل الأسعار المؤكدة اليوم وأضيف الموقعين الأربعاء.","القرار اللي يقدر العميل ياخذه اليوم بكل نسخة","أضاف سعرين تقديريين للعرض. مدير المبيعات يسأله عن القرار اللي يقدر العميل ياخذه قبل تأكيد السعر.")},
 coaching:{label:"Store training · first opening",
  en:example("retail coaching","A new colleague has watched you open the store. It’s their turn tomorrow.","I’ll show them how to open again.","I’ll ask them to lead and tell me when they need help.","who gets to practise the task","Can open the store. Ask the area manager to check how they let a new colleague practise."),
  ar:example("تدريب موظف فرع","موظف جديد شافك تفتح الفرع. بكرة دوره.","بشرح له فتح الفرع مرة ثانية.","بخلّيه يبدأ بنفسه ويقول لي وين يحتاج مساعدة.","مين يجرّب الخطوة بنفسه","يعرف يفتح الفرع. مدير المنطقة يسأله كيف يخلّي الموظف الجديد يجرّب بنفسه.")},
 billing:{label:"Customer support · a higher bill",
  en:example("billing support","A caller says their bill went up though they changed nothing.","I’ll explain the new rate.","I’ll compare both bills before explaining the difference.","whether the candidate checks the cause before naming it","Explained the bill clearly. Support lead to check how they verify the cause of a change."),
  ar:example("خدمة العملاء والفواتير","العميل يسأل عن زيادة في الفاتورة مع أن الباقة نفسها.","أشرح له السعر الجديد.","أقارن الفاتورتين قبل ما أقول له سبب الفرق.","التحقق من سبب الزيادة قبل شرحه","شرح الفاتورة بوضوح. المشرف يسأله كيف تأكد من سبب الفرق بين الشهرين.")},
 analytics:{label:"Graduate analytics · a missing figure",
  en:example("graduate data analysis","The weekly report is due. Friday’s count is missing.","I’ll share a subtotal through Thursday and flag Friday as pending.","I’ll check Friday’s count first so the team gets one complete report.","how the graduate explains what the team can rely on today","Offered a partial total. The data lead can ask how the team would know Friday’s count is still outstanding."),
  ar:example("تحليل بيانات الخريجين","حان موعد تقرير الأسبوع وخانة الجمعة في الجدول فاضية.","أرسل مجموع لحد الخميس وأوضّح إن رقم الجمعة باقي.","أنتظر تأكيد رقم الجمعة عشان الفريق يستلم تقرير كامل مرة واحدة.","كيف يشرح الخريج للفريق الأرقام اللي يقدر يعتمد عليها اليوم","اقترح يرسل مجموع مبدئي. مسؤول التحليل يسأله كيف يوضّح للفريق إن رقم الجمعة ما وصل.")},
 handover:{label:"Cabin crew · helping a colleague",
  en:example("cabin crew teamwork","A passenger asked a colleague for an update. You have the answer.","I’ll tell my colleague the answer.","I’ll share the answer and check who will update the passenger.","who takes responsibility for closing the loop","Offered help. Next interviewer to ask who made sure the passenger heard back."),
  ar:example("تعاون طاقم الضيافة","مسافر ينتظر رد من زميلك. الجواب عندك.","أعطي زميلي الجواب.","أعطي زميلي الجواب ونتفق مين بيرجع للمسافر.","من يتأكد إن الرد وصل للمسافر","عرض المساعدة. مسؤول المقابلة التالية يسأله كيف تأكد إن المسافر وصله الرد.")},
 service:{label:"Service adviser · pickup at five",
  en:example("automotive service advising","Service adviser exercise. Pickup at five, optional polish tomorrow. The customer lives far away.","I’d offer pickup at five and arrange the polish separately.","I’d ask if one trip tomorrow suits them better.","what the adviser asks before agreeing on a pickup time","Offered pickup at five. The service lead can ask how they checked whether a second trip was possible."),
  ar:example("استقبال خدمة السيارات","تمرين مستشار خدمة سيارات. الاستلام الساعة خمس والتلميع الاختياري بكرة. العميل مشواره بعيد.","أعرض عليه يستلم الساعة خمس ونرتّب التلميع لاحقًا.","أسأله إذا يناسبه يجي بكرة ويختصر المشوار.","وش سأل مستشار الخدمة قبل ما يتفق على موعد الاستلام","عرض استلام السيارة الساعة خمس. مسؤول الخدمة يسأله كيف تأكد إن العميل يقدر يرجع مرة ثانية.")},
 merchandising:{label:"Field merchandiser · an extra display",
  en:example("field merchandising","Merchandiser exercise. Two stores need twenty minutes each. Forty minutes left. This shop wants an extra display for tomorrow.","I’d keep both visits and ask for an early display slot.","I’d ask my lead to cover one visit before taking the display.","when they check who can cover a visit","Kept both visits. The field lead can ask what the applicant agreed with the shop about the display."),
  ar:example("تنسيق عرض المنتجات","تمرين مسؤول عرض المنتجات. باقي أربعين دقيقة لمحلّين، كل زيارة عشرين دقيقة. المحل الحالي طلب ركن عرض ثاني لبكرة.","أكمل الزيارتين وأسأل عن ترتيب الركن بدري بكرة.","أسأل المشرف إذا أحد يقدر يغطّي زيارة قبل ما ألتزم بالركن.","متى تأكد من تغطية الزيارة","اختار يكمّل الزيارتين. المشرف يقدر يسأله وش اتفق عليه مع المحل بخصوص الركن الإضافي.")},
 tender:{label:"Bid coordinator · two launch dates",
  en:example("bid coordination","Bid exercise. Client presentation tomorrow. Internal review in ten minutes. Two draft launch dates, a week apart, both unconfirmed.","I’d flag both dates for discussion at the review.","I’d leave the date out and review the rest.","how each applicant keeps the draft dates from becoming a promise","Left the date off the slide. The bid lead can ask what happens if the teams still disagree tomorrow."),
  ar:example("تنسيق العروض الفنية","تمرين منسّق عروض. عرض العميل بكرة والمراجعة الداخلية بعد عشر دقايق. تاريخين للإطلاق بينهم أسبوع، ولا واحد مؤكّد.","أعرض التاريخين للنقاش في المراجعة الداخلية.","أترك التاريخ مفتوح ونراجع باقي العرض.","كيف يوضّح المرشح إن التاريخ ما صار وعد للعميل","ترك تاريخ الإطلاق مفتوح. مسؤول العروض يسأله وش يعرض بكرة لو ما اتفق الفريقين.")},
 catalogue:{label:"Online catalogue · two missing sizes",
  en:example("online catalogue coordination","Catalogue exercise. The range launches now. Two sizes needed for comparison should be confirmed in an hour.","I’d publish the verified items now and add the pair later.","I’d wait an hour so shoppers can compare the whole set.","what would change the plan if confirmation slips","Chose to publish the verified items. The catalogue lead can ask how the other two items get back on the page."),
  ar:example("تنسيق كتالوج المتجر","تمرين منسق كتالوج. حان وقت نشر المجموعة. مقاس قطعتين أساسيات للمقارنة متوقّع يتأكّد خلال ساعة.","أنشر القطع المؤكدة وأضيف القطعتين بعد التأكيد.","أنتظر ساعة عشان يقدر العميل يقارن المجموعة كاملة.","وش يغيّر قراره لو تأخّر تأكيد المقاسات","اختار نشر القطع المؤكدة. مسؤول الكتالوج يسأله كيف بيتابع إضافة القطعتين الباقية.")},
 unknown:{label:"General · changing priorities",
  en:example("a handover between two teams","Two teams need an update today. Only one can move forward without it.","I’ll send the first team a reply and get to the other later.","I’ll check which team is blocked and give the other a time for the update.","whether the person checks who is waiting before setting the order","Explained the choice. The next interviewer will ask which team was blocked and what the other was told."),
  ar:example("تسليم العمل بين فريقين","فريقان ينتظران تحديثًا اليوم. فريق واحد يقدر يكمل من دونه.","أرد على الفريق الأول وبعدها أكلم الثاني.","أتأكد مين متوقف على ردي وأبلّغ الفريق الثاني بموعد التحديث.","هل تحقق من تأثير التأخير على كل فريق قبل ترتيب الأولويات","شرح اختياره. مسؤول المقابلة التالية يسأله أي فريق كان متوقفًا وماذا قال للفريق الثاني.")},
};
export type ExampleId=keyof typeof library;
export const caseIds=Object.keys(library) as [ExampleId,...ExampleId[]];
export const caseOptions=caseIds.map(id=>({id,label:library[id].label}));
const egypt:Record<ExampleId,ReturnType<typeof example>>={
 retail:example("الإشراف على الفرع","الكاشير اعتذر قبل الفتح. المشرف وزميله اللي بيدرّب الموظف الجديد الاتنين متدرّبين على الكاشير.","أقف على الكاشير بنفسي وزميلي يكمّل التدريب.","زميلي المتدرّب يقف على الكاشير وأنا أدرّب الموظف الجديد.","مين كمّل تدريب الموظف الجديد في الصالة وليه","نقل زميل متدرّب للكاشير أول الوردية. مدير الفرع يسأله مين كمّل تدريب الموظف الجديد."),
 refund:example("خدمة العملاء بالعربية والإنجليزية","نفس المرشح بيرد على نفس طلب الاسترداد. البنك لسه ما حدّدش ميعاد.","هرجع لك النهارده حتى لو البنك لسه ما ردّش.","هتابع مع البنك وأكلّمك أول ما يأكد.","العميل مستني إيه النهارده لو البنك ما ردّش","بالعربي قال «هرجع لك النهارده»، وفي الإنجليزي هيتصل أول ما البنك يأكد. مشرف الدعم يسأله هيقول إيه لو البنك ما ردّش."),
 healthcare:example("تنسيق مواعيد العيادة","المريض مرتّب مواصلاته النهارده، والدكتور بتاعه راجع بكرة.","أشوف لك ميعاد مع دكتور تاني النهارده عشان مشوارك.","أحجز لك مبدئي بكرة مع دكتورك لحد ما ترتّب مواصلاتك.","المرشح عرف إزاي إيه الأهم للمريض قبل تأكيد الميعاد","اقترح دكتور تاني النهارده عشان المواصلات. مسؤول المواعيد يسأله إزاي اتأكد إن المريض موافق."),
 site:example("تنسيق أعمال الموقع","التوريد اتأخر والمورّد هيرد كمان ساعة. فيه شغل تاني الفريق يقدر يبدأه.","أنقل الفريق للشغل التاني عشان نخلّصه النهارده.","أخلّي الفريق في الموقع ساعة لحد ما المورّد يرد.","إمتى يكون انتظار ساعة أنسب للفريق من إنه ينقل شغله","استنى المورّد ساعة. مدير المشروع يسأله عن آخر وقت يقدر ينقل فيه الفريق للشغل التاني."),
 logistics:example("تنسيق الشحنات","العربية اتأخرت والعميل لازم يقرّر إذا كان هيخلّي فريق التفريغ يستنى قبل ما السواق يتصل.","أطلب من السواق يكلّمنا بدري قبل ما العميل يقرّر.","أشوف مين من فريق التفريغ يقدر يستنى.","العميل لسه يقدر يقرّر إيه قبل ما الفريق يمشي","طلب من السواق يتصل بدري. مسؤول الشحن يسأله هيساعد العميل إزاي لو السواق اتأخر في الرد."),
 sales:example("مراجعة عرض السعر","العميل زوّد موقعين لعرض النهارده. السعر النهائي بتاعهم هيتأكد الأربعاء.","أحط سعر تقديري للموقعين وأكتب إنه مبدئي.","أبعت الأسعار المؤكدة النهارده وأضيف الموقعين الأربعاء.","القرار اللي العميل يقدر ياخده النهارده بكل نسخة","بعت سعر مبدئي للموقعين. مدير المبيعات يسأله العميل يقدر يعتمد إيه قبل ما السعر يتأكد."),
 billing:example("خدمة العملاء والفواتير","عميل بيسأل عن زيادة في الفاتورة مع إنه ما غيّرش الباقة.","هشرح له السعر الجديد.","هقارن الفاتورتين قبل ما أقول له سبب الفرق.","إزاي المرشح اتأكد من سبب الزيادة قبل الرد","قال إن الباقة اتغيّرت. المشرف يسأله قارن أنهي بند في الفاتورتين."),
 teaching:example("تدريس الرياضيات","التلميذ حافظ كلمة «نص» بس لسه مش عارف نص التمانية.","أقسّم تمن قطع قدّامه لمجموعتين متساويتين.","أخلّيه يقسّم تمن قطع ويورّيني النص فين.","المدرّس شاف إيه من محاولة التلميذ","طلب من التلميذ يقسّم القطع بنفسه. في المقابلة الجاية نسأله هيشرح إزاي لو المجموعتين طلعوا مختلفين."),
 transfer:example("خدمة العملاء","العميل حكى المشكلة مرتين واتحوّل لموظف تالت.","آسف على اللي حصل. ممكن تحكي لي المشكلة؟","حقك عليّا. ألخّص اللي فهمته وتقول لي لو ناقص حاجة.","العميل اضطر يحكي من الأول ولا صحّح نقطة بس","بدأ بملخّص للي حصل. مشرف الدعم يسأله عمل إيه لو الملخّص كان ناقص."),
 analytics:example("تحليل بيانات الخريجين","جه ميعاد تقرير الأسبوع ورقم الجمعة لسه ما وصلش.","هبعت المجموع لحد الخميس وأوضّح إن لسه ناقص رقم الجمعة.","هستنى تأكيد رقم الجمعة عشان الفريق يستلم تقرير واحد كامل.","الخريج هيوضّح إزاي أنهي أرقام الفريق يقدر يعتمد عليها النهارده","اقترح يبعت مجموع مبدئي. مسؤول التحليل يسأله هيوضّح للفريق إزاي إن رقم الجمعة لسه ما وصلش."),
 service:example("استقبال خدمة السيارات","تمرين مستشار خدمة. استلام العربية الساعة خمسة والتلميع الاختياري لبكرة. العميل جاي من بعيد.","أعرض عليه يستلم الساعة خمسة ونحدد وقت تاني للتلميع.","أسأله لو يناسبه ييجي بكرة مرّة واحدة.","إيه اللي سأله مستشار الخدمة قبل ما يتفق على المعاد","عرض تسليم العربية الساعة خمسة. مسؤول الخدمة يسأله عرف إزاي إن العميل يقدر ييجي تاني."),
 merchandising:example("تنسيق عرض المنتجات","تمرين لمسؤول عرض المنتجات. فاضل أربعين دقيقة لمحلّين، كل زيارة عشرين دقيقة. المحل الحالي طلب ركن عرض تاني لبكرة.","أكمّل الزيارتين وأسأل لو ينفع أرتّب الركن بكرة بدري.","أسأل المشرف لو حد يغطّي زيارة قبل ما أوعد بالركن.","إمتى اتأكد إن فيه حد يغطّي الزيارة","اختار يكمّل الزيارتين. المشرف يسأله اتفق على إيه مع المحل بخصوص الركن التاني."),
 tender:example("تنسيق العروض الفنية","تمرين منسّق عروض. عرض العميل بكرة والمراجعة الداخلية كمان عشر دقايق. تاريخين للإطلاق بينهم أسبوع ولسه ما اتأكّدوش.","هحط التاريخين للنقاش في المراجعة الداخلية.","هسيب التاريخ فاضي ونراجع باقي العرض.","إزاي المرشح وضّح إن المعاد لسه مش وعد للعميل","ساب تاريخ الإطلاق فاضي. مسؤول العروض يسأله هيعرض إيه بكرة لو الفريقين لسه مختلفين."),
 catalogue:example("تنسيق كتالوج المتجر","تمرين منسق كتالوج. جه معاد نزول المجموعة. مقاس قطعتين أساسيين للمقارنة متوقّع يتأكد خلال ساعة.","أنزّل القطع المؤكدة دلوقتي وأضيف القطعتين لما المقاس يتأكد.","أستنى ساعة عشان العميل يقارن المجموعة كلها.","إيه اللي هيغيّر قراره لو المقاسات اتأخرت","اختار ينزّل القطع المؤكدة. مسؤول الكتالوج يسأله هيتابع إزاي إضافة القطعتين الباقيين."),
 unknown:example("تسليم العمل بين فريقين","فريقين مستنيين تحديث النهارده. واحد بس يقدر يكمّل من غيره.","أرد على أول فريق طلب التحديث وبعدين أبعت للتاني.","أبدأ بالفريق اللي شغله واقف وأبلّغ التاني هرد عليه إمتى.","المرشح اختار مين يبدأ بيه وليه","بدأ بالفريق اللي شغله واقف. في المقابلة الجاية نسأله قال إيه للفريق اللي لسه مستني."),
 airline:example("خدمة المسافرين","المسافر فاتته رحلة الربط، والكراسي على الرحلة الجاية لسه ما اتأكدتش.","آسف على التأخير. هتسافر على الرحلة الجاية.","هراجع الكراسي المتاحة وأرجع لك قبل ما تسيب المكتب.","المسافر فهم إن الكرسي اتأكد ولا لسه بيتراجع","عرض يراجع الكراسي المتاحة. مشرف الخدمة يسأله قال للمسافر يرجع له إمتى."),
 graduates:example("برنامج الخريجين","فريقين عايزين يقابلوا نفس الخريج ولسه محدّش بعت له ميعاد.","أحجز الميعادين عندنا لحد ما نتفق مين هيبعت الدعوة.","أتفق مع الفريقين على وقت واحد وأبعت دعوة مشتركة.","إزاي المنسّق ضمن إن الخريج يعرف مين هيقابله وإمتى","الفريقين عايزين يقابلوا الخريج. منسّق البرنامج هيبعت دعوة واحدة أول ما الفريق التاني يأكّد أسئلته."),
 hospitality:example("استقبال الفندق","نزيل معاه تأكيد حجز بس اسمه مش ظاهر عند الاستقبال.","ممكن أحجز لحضرتك أوضة دلوقتي.","نراجع رقم التأكيد الأول عشان ما نكرّرش الحجز.","المرشح راجع إيه قبل ما يعمل حجز تاني","طلب رقم التأكيد. مشرف الاستقبال يسأله هيطمن النزيل إزاي لحد ما الحجز يبان."),
 sports:example("تنظيم دخول المشجعين","تذكرة مشجّع سليمة بس الجهاز مش قاريها والطابور بيطوّل قبل الماتش.","نجرّب نعدّي التذكرة على الجهاز تاني هنا.","تعالى معايا لشباك التذاكر وزميلي يكمّل دخول الناس.","إزاي المشجّع هياخد مساعدة من غير ما الطابور يقف","عرض يروح مع المشجّع للشباك. مشرف البوابة يسأله مين كان هيكمّل دخول الناس."),
 education:example("القبول","ناقص مستند في ملف طالب والتقديم قرب يقفل.","من فضلك كمّل الملف قبل آخر ميعاد.","ناقص بيان الدرجات. ارفعه مع باقي مستندات الطلب قبل آخر ميعاد.","إيه اللي الطالب هيعرف يعمله بعد ما يقرا الرسالة","حدّد بيان الدرجات في التنبيه. مسؤول القبول يسأله هيشرح للطالب إزاي يرفعه."),
 banking:example("خدمة عملاء الفرع","عميل شايف خصم في كشف الحساب ومش عارف سببه.","هرجّع لحضرتك المبلغ.","خلّينا نحدّد العملية عشان أقول لحضرتك نراجعها إزاي.","المرشح وعد بإيه قبل ما يراجع الخصم","طلب يراجع العملية الأول. مدير الفرع يسأله العميل مستني منه إيه بعدها."),
 technology:example("الدعم الفني","المستخدم غيّر كلمة السر ولسه مش عارف يدخل.","نجرّب نغيّر كلمة السر تاني.","إيه رسالة الخطأ اللي ظهرت بعد آخر تغيير؟ من غير أي بيانات خاصة.","المرشح استفاد إزاي من الخطوة اللي المستخدم جرّبها","سأل عن رسالة الخطأ بعد آخر محاولة. مشرف الدعم يسأله إزاي هيحدّد الخطوة الجاية."),
 property:example("المعاينات العقارية","عميل عايز يعاين وحدة لسه محجوزة.","ممكن نعاين وحدة قريبة منها.","إيه اللي عجبك في الوحدة دي عشان نشوف بديل يناسبك؟","المستشار عرف إيه عن اختيار العميل قبل عرض البديل","سأل المشتري عن سبب اختياره. المدير يسأله إزاي هيستخدم الإجابة عشان يختار البديل."),
 production:example("تخطيط الإنتاج","طلب مستعجل وصل قبل ميعاد شحن ثابت.","أقدّم الطلب المستعجل على باقي الطلبات.","أراجع أنهي طلب ممكن ما يلحقش الشحن لو غيّرنا الترتيب.","أثر تغيير الترتيب على ميعاد الشحن المتفق عليه","راجع الطلب اللي ممكن ما يلحقش الشحن. مدير الإنتاج يسأله عن ترتيب بديل يحافظ على الميعاد."),
 nursing:example("توظيف التمريض","بعد مقابلة مرشحة تمريض، العدد اكتمل في الفرع الأول.","أرتّب لها مقابلة جديدة في الفرع التاني.","أسألها الأول لو الفرع التاني يناسبها وأراجع إيه اللي اتغطّى في المقابلة.","إزاي أخد موافقة المرشحة قبل ما يرتّب خطوة جديدة","راجع اللي اتغطّى في أول مقابلة. مسؤول التمريض يسأله إيه اللي فاضل للفرع التاني."),
 procurement:example("المشتريات","المورّدين كتبوا نفس السعر بس واحد ما كتبش تكلفة التوصيل.","أقارن السعرين وأسأل عن مواعيد التسليم.","أطلب تكلفة التوصيل قبل ما أقارن الإجمالي.","المرشح عرف إزاي العرضين بيغطّوا نفس البنود","طلب تكلفة التوصيل من المورّد. مدير المشتريات يسأله هيقارن إزاي لو الرد اتأخر."),
 coaching:example("تدريب موظف فرع","الموظف الجديد شافك بتفتح الفرع. بكرة دوره يفتح.","أوريه خطوات فتح الفرع مرة كمان.","أخلّيه يبدأ هو ويشرح لي كل خطوة وأنا معاه.","إمتى المشرف عرف إن الموظف يقدر يفتح الفرع بنفسه","خلّى الموظف الجديد يفتح تحت إشرافه. المدير يسأله إمتى اتدخل وساعده."),
 handover:example("تعاون طاقم الضيافة","المسافر مستني رد من زميلك والإجابة عندك.","أقول لزميلي الإجابة.","أقول لزميلي الإجابة وأتفق معاه مين هيرجع للمسافر.","إزاي اتأكد إن المسافر وصله الرد","اتفق مع زميله مين هيرجع للمسافر. مسؤول الطاقم يسأله إزاي اتأكد إن الرد وصل."),
};
export function caseFor(id:ExampleId,lang:OutreachLanguage,market=""){
 const item=lang==="ar"&&market==="EG"?egypt[id]:library[id][lang];
 if(lang!=="ar"||!market||market==="EG"||market==="SA")return item;
 const local=(line:string)=>exampleWording(line,lang,market);
 return example(local(item.role),local(item.problem),local(item.first),local(item.second),local(item.check),local(item.note));
}
// Label the translation explicitly so each email stays readable in one
// script. Only the synthetic, paired support exercise is bilingual.
export function answerPair(id:ExampleId,lang:OutreachLanguage,entry:Pick<ReturnType<typeof example>,"first"|"second">){
 const {first,second}=entry;
 if(id==="refund")return lang==="ar"?
   "بالعربي «"+first+"»\nبالإنجليزي (ترجمة) «"+second+"»":
   "Arabic (translated) “"+first+"”\nEnglish “"+second+"”";
 return lang==="ar"?"«"+first+"»\n«"+second+"»":"“"+first+"”\n“"+second+"”";
}
// A title can suggest one fixed exercise. Treat it as an illustration,
// never as a vacancy, a reference or content to send to the provider.
function specificRole(title=""):ExampleId|undefined {
 if(!title||title.length>104||/[@<>:{}[\]\r\n]|\p{Cf}|https?:|ignore|instructions|password|تجاهل|تعليمات/iu.test(title))return;
 const fixed=title.normalize("NFKC").replace(/[\u064b-\u065f\u0640]/g,"").replace(/\s+/g," ");
 const jobs:[ExampleId,RegExp][]=[
  ["service",/\b(?:automotive|car|dealership|vehicle) service advis(?:er|or)s?\b|مستشار(?:ي|ين)? (?:خدمة|صيانة) السيارات/i],
  ["merchandising",/\bfield merchandis(?:ing|ers?)\b|تنسيق عرض المنتجات الميداني|منسق عرض المنتجات الميداني/i],
  ["tender",/\b(?:proposal|bid|tender)s? coordinators?\b|منسق(?:ي|ين)? (?:العروض الفنية|المناقصات)/i],
  ["catalogue",/\b(?:online|e-?commerce|web) catalog(?:ue)? (?:manager|lead|specialist|coordinator)s?\b|(?:مدير|منسق|مسؤول) (?:الكتالوج الإلكتروني|كتالوج المتجر)/i],
 ];
 const matches=jobs.filter(([,pattern])=>pattern.test(fixed));
 if(matches.length===1)return matches[0][0];
}
export function chooseCase(task:OutreachRecipient):ExampleId {
 const sector=inferSector(task);
 const role=specificRole(task.title);
 if(role&&(sector==="unknown"||sector==="retail"&&(role==="catalogue"||role==="merchandising")))return role;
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
