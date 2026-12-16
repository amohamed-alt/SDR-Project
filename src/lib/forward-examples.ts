import type {ExampleId} from "./conversation-examples.ts";

type ExampleLine=Record<"en"|"eg"|"ar",string>;

// Illustrations the buyer can pass on as written, without exposing a contact,
// claiming a referral or introducing a new invitation.
export const forwardExamples={
  retail:{
    assessment:{
      en:"The cashier cancels. One supervisor runs the till. The other lets a trained colleague run it and takes over coaching a new starter.",
      eg:"الكاشير اعتذر. مشرف وقف بنفسه على الكاشير، والتاني خلّى زميل متدرّب يقف مكانه وكمّل هو تدريب الموظف الجديد.",
      ar:"اعتذر الكاشير. مشرف مسك الصندوق بنفسه، والثاني خلّاه لزميل مدرّب وتولّى هو تدريب الموظف الجديد.",
    },
    hiring:{
      en:"The applicant moved a trained colleague from coaching a new starter to the till. The next interview can cover who took over the training.",
      eg:"المرشح نقل زميل متدرّب للكاشير. في المقابلة الجاية مدير الفرع يسأله مين كمّل تدريب الموظف الجديد.",
      ar:"نقل المرشح زميلًا مدربًا إلى الصندوق. يسأله مدير الفرع في المقابلة التالية عمّن أكمل تدريب الموظف الجديد.",
    },
  },
  refund:{
    assessment:{
      en:"Same refund request. In Arabic the applicant promises an update today. In English they’ll call when the bank confirms. Compare what happens if it doesn’t.",
      eg:"نفس طلب الاسترداد. بالعربي «هرجع لك النهارده»، وفي الإنجليزي أول ما البنك يأكد. نقارن العميل مستني إيه لو البنك ما ردّش.",
      ar:"لنفس طلب الاسترداد، بالعربي «أرجع لك اليوم»، وبالإنجليزي عند تأكيد البنك. نقارن توقّع العميل لو ما رد البنك.",
    },
    hiring:{
      en:"Arabic reply to the refund request offers an update today. English offers a call on bank confirmation. The support lead can ask what happens if there is no news.",
      eg:"في ردّ الاسترداد بالعربي قال «هرجع لك النهارده». في الإنجليزي هيتصل أول ما البنك يأكد. مشرف الدعم يسأله هيعمل إيه لو البنك ما ردّش.",
      ar:"وعد في الرد العربي بتحديث اليوم، وفي الإنجليزي باتصال عند تأكيد البنك. يسأله مشرف الدعم عما يحدث إن لم يصل تأكيد.",
    },
  },
  healthcare:{
    assessment:{
      en:"The patient has a ride today. One applicant offers another clinician today. One holds tomorrow with their usual clinician while they check transport.",
      eg:"المريض مرتّب مشواره النهارده. مرشح اقترح دكتور تاني النهارده، والتاني حجز له مؤقتًا مع دكتوره بكرة لحد ما يشوف المواصلات.",
      ar:"المراجع رتّب مواصلاته اليوم. مرشح اقترح طبيب ثاني اليوم، والثاني حجز له مبدئيًا مع طبيبه بكرة لين يرتّب المواصلات.",
    },
    hiring:{
      en:"Offered another clinician today to keep the patient’s ride. At the next interview, ask how the applicant checked whether the patient wanted to switch.",
      eg:"عرض دكتور تاني النهارده عشان المواصلات. في المقابلة الجاية نسأله إزاي اتأكد إن المريض موافق يغيّر الدكتور.",
      ar:"عرض طبيبًا آخر اليوم مراعاةً لمواصلات المراجع. في المقابلة التالية نسأله كيف تأكد من موافقته على تغيير الطبيب.",
    },
  },
  site:{
    assessment:{
      en:"The supplier calls back in an hour. One site supervisor keeps the crew there. The other starts the next approved job with the same crew.",
      eg:"المورّد هيرد بعد ساعة. مشرف خلّى الفريق في الموقع، والتاني بدأ شغل تاني متوافق عليه بنفس الفريق.",
      ar:"المورّد بيرد بعد ساعة. مشرف خلّى الفريق في الموقع، والثاني بدأ مهمة معتمدة ثانية بنفس الفريق.",
    },
    hiring:{
      en:"Waited an hour for a supplier’s call. The project lead can ask how long the other approved job could still be started that day.",
      eg:"استنى ردّ المورّد ساعة. مدير المشروع يسأله إمتى كانت آخر فرصة يبدأ الشغل التاني في نفس اليوم.",
      ar:"انتظر اتصال المورّد ساعة. يسأله مدير المشروع عن آخر فرصة كانت متاحة لبدء المهمة الثانية في اليوم نفسه.",
    },
  },
  airline:{
    assessment:{
      en:"After a missed connection, “You’re on the next flight” and “I’ll check the next flight” sound close. Only one promises a seat.",
      eg:"مسافر فاتته رحلة الربط. «حضرتك على الرحلة الجاية» و«هشوف لحضرتك الرحلة الجاية» فرق بسيط في الكلام، وواحدة فيهم وعد بمقعد.",
      ar:"فاتت المسافر رحلة الربط. «مقعدك على الرحلة المقبلة» و«سأراجع توفر المقاعد على الرحلة المقبلة» عبارتان متقاربتان. الأولى تتضمن وعدًا بمقعد.",
    },
    hiring:{
      en:"The applicant explained the next flight options. At the next interview, check exactly when they would confirm a seat.",
      eg:"المرشح وضّح بدائل الرحلة. سؤال المقابلة الجاية عن اللحظة اللي يقدر فيها يأكد للمسافر إن له مقعد.",
      ar:"شرح المرشّح خيارات السفر البديلة. بقي أن يوضح في المقابلة التالية متى يمكنه تأكيد المقعد للمسافر.",
    },
  },
  graduates:{
    assessment:{
      en:"Two teams shortlist the same graduate. One coordinator sets two short interviews with different questions. Another tries to find one time both teams can join.",
      eg:"فريقين اختاروا نفس الخريج. منسّق رتّب مقابلتين قصيرتين بأسئلة مختلفة والتاني دوّر على معاد واحد يناسب الفريقين.",
      ar:"اختار فريقان الخريج نفسه. رتّب منسق مقابلتين قصيرتين بأسئلة مختلفة، وبحث الآخر عن موعد واحد يناسب الفريقين.",
    },
    hiring:{
      en:"Two teams shortlisted the same graduate. One note names the coordinator who’ll check if both can join one interview and send the invite.",
      eg:"فريقين اختاروا نفس الخريج. كتبنا مين هيتأكد إذا كان الفريقين يقدروا يحضروا مقابلة واحدة ومين هيبعت الدعوة.",
      ar:"اختار فريقان الخريج نفسه. تحدد الملاحظة من سينسق المقابلة المشتركة ومن سيرسل الدعوة للخريج.",
    },
  },
  hospitality:{
    assessment:{
      en:"A guest has a confirmation the desk can’t find. One applicant offers another room immediately. The other checks the original reference before risking a second charge.",
      eg:"النزيل معاه تأكيد والحجز مش ظاهر. مرشح عرض غرفة فورًا والتاني راجع رقم التأكيد الأول عشان المبلغ مايتخصمش مرتين.",
      ar:"مع الضيف تأكيد حجز لا يظهر في النظام. عرض مرشح غرفة أخرى وراجع الثاني رقم التأكيد تفاديًا لخصم المبلغ مرتين.",
    },
    hiring:{
      en:"The applicant offered to start a new reservation. The front desk lead can ask how the guest would avoid paying twice.",
      eg:"مثال من مقابلة استقبال. المرشح عرض يعمل حجز جديد. مسؤول الاستقبال يسأله إزاي يتأكد إن النزيل مش هيدفع مرتين.",
      ar:"اقترح المرشح حجزًا جديدًا. يمكن لمسؤول الاستقبال أن يسأله كيف يتأكد أن الضيف لن يدفع مرتين.",
    },
  },
  sports:{
    assessment:{
      en:"A valid ticket won’t scan before kick-off. One applicant keeps trying at the gate. The other walks the fan to the ticket desk so the queue can move.",
      eg:"التذكرة سليمة والجهاز مش بيقراها قبل الماتش. مرشح كرّر المحاولة على البوابة والتاني وصل المشجّع لمكتب التذاكر عشان الطابور يتحرك.",
      ar:"تعذّرت قراءة تذكرة سليمة قبل المباراة. كرر مرشح المحاولة على البوابة ورافق الآخر المشجع إلى مكتب التذاكر حتى يتحرك الطابور.",
    },
    hiring:{
      en:"The applicant directed the fan to the ticket desk. The gate lead can now ask what happened to the queue in the meantime.",
      eg:"المرشح وجّه المشجّع لمكتب التذاكر. مسؤول البوابة يقدر يبني على الرد ويسأله الطابور اتحرك إزاي في الوقت ده.",
      ar:"وجّه المرشح المشجّع إلى مكتب التذاكر. يمكن لمشرف البوابة سؤاله كيف تعامل مع بقية المنتظرين في هذه الأثناء.",
    },
  },
  logistics:{
    assessment:{
      en:"The unload crew may leave before the driver calls. One applicant asks the driver to call sooner. One checks if part of the crew can stay.",
      eg:"فريق التفريغ ممكن يمشي قبل اتصال السواق. مرشح طلب منه يتصل بدري، والتاني شاف مين من الفريق يقدر يستنى.",
      ar:"ممكن يمشي فريق التفريغ قبل اتصال السائق. مرشح طلب منه يتصل بدري، والثاني شاف إذا جزء من الفريق يقدر ينتظر.",
    },
    hiring:{
      en:"Asked the driver to call before the unloading crew leaves. The dispatch lead can ask what the buyer can still decide if the call comes late.",
      eg:"طلب من السواق يتصل قبل ما فريق التفريغ يمشي. مسؤول الشحن يسأله العميل يقدر يعمل إيه لو الاتصال اتأخر.",
      ar:"طلب من السائق الاتصال قبل مغادرة فريق التفريغ. يسأله مسؤول الشحن عن خيارات العميل إن تأخر الاتصال.",
    },
  },
  education:{
    assessment:{
      en:"“Complete your file today” and “Upload your transcript today” set the same deadline. Only one tells the applicant what’s missing.",
      eg:"«كمّل ملفك النهارده» و«ارفع كشف الدرجات النهارده» نفس آخر موعد. رسالة واحدة فيهم وضّحت للمتقدّم إيه اللي ناقص.",
      ar:"«أكمل ملفك اليوم» و«ارفع كشف الدرجات اليوم» لهما الموعد نفسه. واحدة من الرسالتين توضح للمتقدّم المستند الناقص.",
    },
    hiring:{
      en:"The applicant explained the deadline. The admissions lead can ask for the exact sentence that tells the student what to upload.",
      eg:"المرشح وضّح آخر موعد. مسؤول القبول يسأله هيكتب إيه بالنص عشان الطالب يعرف أنهي ورقة يرفعها.",
      ar:"أوضح المرشح آخر موعد للتقديم. يمكن لمسؤول القبول سؤاله عن العبارة التي سيكتبها ليعرف الطالب أي مستند يرفعه.",
    },
  },
  banking:{
    assessment:{
      en:"A caller doesn’t recognise a charge. One applicant offers a reversal. The other checks the transaction before describing the next step.",
      eg:"عميل مش عارف سبب خصم. مرشح وعده برجوع المبلغ والتاني راجع العملية قبل ما يشرح الخطوة الجاية.",
      ar:"استفسر عميل عن خصم لا يعرف سببه. وعده مرشح بإرجاع المبلغ وراجع الآخر العملية أولًا قبل شرح الخطوة التالية.",
    },
    hiring:{
      en:"The applicant explained the fees clearly. The branch lead can follow up with a charge the customer doesn’t recognise.",
      eg:"المرشح شرح الرسوم بوضوح. مدير الفرع يكمّل بموقف عميل مش عارف سبب الخصم ويشوف هيتصرف إزاي.",
      ar:"شرح المرشح الرسوم بوضوح. يمكن لمدير الفرع أن يطلب منه ردًا على عميل لا يعرف سبب الخصم.",
    },
  },
  technology:{
    assessment:{
      en:"The customer already reset their password. One applicant asks them to repeat it. The other asks what appeared on screen after the first try.",
      eg:"العميل غيّر كلمة المرور ولسه مش عارف يدخل. مرشح طلب منه يعيد الخطوة، والتاني سأله إيه ظهر على الشاشة بعد أول محاولة.",
      ar:"غيّر المستخدم كلمة المرور ولا يزال يتعذّر عليه الدخول. اقترح مرشح تكرار الخطوة، وسأل الآخر عمّا ظهر على الشاشة بعد المحاولة الأولى.",
    },
    hiring:{
      en:"The applicant gave clear instructions. The support lead can check how their answer changes when the user has already tried that fix.",
      eg:"المرشح شرح الخطوات بوضوح. فريق الدعم يقدر يسأله هيغيّر الرد إزاي لو العميل جرّب الحل ده بالفعل.",
      ar:"شرح المرشح الخطوات بوضوح. يمكن لمسؤول الدعم سؤاله كيف سيتغيّر ردّه إذا كان المستخدم قد جرّب الحل نفسه.",
    },
  },
  property:{
    assessment:{
      en:"The apartment a buyer wanted is reserved. One applicant offers another nearby. The other asks what made the buyer choose that particular one.",
      eg:"الشقة اللي عجبت العميل اتحجزت. مرشح عرض واحدة قريبة والتاني سأل الأول إيه اللي خلّاه يختار الشقة دي بالذات.",
      ar:"حُجزت الشقة التي اختارها العميل. اقترح مرشح شقة قريبة وسأل الآخر أولًا عمّا جذب العميل إلى الشقة الأولى.",
    },
    hiring:{
      en:"The applicant knew the property well. The next interviewer can ask how they’d pick a replacement if it were taken.",
      eg:"المرشح عارف تفاصيل الوحدة. اللي هيكمّل المقابلة يسأله هيختار البديل على أي أساس لو الوحدة اتحجزت.",
      ar:"يعرف المرشح تفاصيل الوحدة. يمكن لمن يكمل المقابلة أن يسأله على أي أساس سيختار البديل لو حُجزت.",
    },
  },
  production:{
    assessment:{
      en:"A rush order lands just before dispatch. One planner puts it first. The other checks which promised shipment would slip if the order moved.",
      eg:"طلب مستعجل وصل قبل خروج الشحنة. مرشح حطّه الأول والتاني راجع أنهي شحنة موعدها هيتأثر لو غيّر الترتيب.",
      ar:"وصل طلب عاجل قبل خروج الشحنة. أعطاه مرشح الأولوية، وراجع الآخر موعد التسليم الذي سيتأثر إذا تغيّر الترتيب.",
    },
    hiring:{
      en:"The applicant read the production schedule correctly. The shift lead can add a rush order and ask which commitment stays fixed.",
      eg:"المرشح قرأ جدول الإنتاج صح. مسؤول الوردية يضيف طلب مستعجل ويسأله أنهي موعد تسليم لازم يفضل ثابت.",
      ar:"قرأ المرشح جدول الإنتاج بدقة. يضيف مسؤول الوردية طلبًا عاجلًا ويسأله أي المواعيد يجب أن يبقى ثابتًا.",
    },
  },
  teaching:{
    assessment:{
      en:"Two applicants explain half of eight using counters. One splits the counters into equal groups. The other asks the pupil to do it and explain why.",
      eg:"اتنين شرحوا نصّ التمانية. واحد قسم القطع قدام الطالب والتاني طلب من الطالب يقسمها بنفسه ويقول عرف إزاي إن المجموعتين قد بعض.",
      ar:"شرح معلّمان نصف الثمانية. قسّم أحدهما القطع أمام الطالب وترك الآخر للطالب أن يقسّمها بنفسه ويشرح كيف عرف أن المجموعتين متساويتان.",
    },
    hiring:{
      en:"The applicant explained halves clearly. The next interviewer can ask how a pupil would show half of eight without copying the teacher.",
      eg:"المرشح شرح النصف بوضوح. اللي هيكمّل يسأله إزاي الطالب يورّي له نصّ التمانية من غير ما يقلّده.",
      ar:"شرح المرشح النصف بوضوح. بقي أن يوضح كيف سيُظهر الطالب نصف الثمانية بنفسه.",
    },
  },
  transfer:{
    assessment:{
      en:"After two transfers, one applicant asks the caller to start again. The other reads the notes back and asks the caller to correct any gaps.",
      eg:"العميل شرح المشكلة مرتين. مرشح طلب منه يبدأ من الأول والتاني قرأ له الملخص وطلب منه يصحّح بس اللي ناقص.",
      ar:"شرح العميل مشكلته مرتين. طلب منه مرشح أن يبدأ مجددًا، وقرأ الآخر الملخّص وطلب من العميل تصحيح ما فاته.",
    },
    hiring:{
      en:"The applicant greeted the caller warmly. The supervisor can check how they use the previous agent’s notes before asking for details.",
      eg:"المرشح رحّب بالعميل كويس. المشرف يكمّل من هنا ويسأله هيستخدم ملاحظات زميله إزاي قبل ما يطلب التفاصيل تاني.",
      ar:"رحّب المرشح بالعميل بلطف. بإمكان المشرف سؤاله كيف سيستفيد من ملاحظات زميله قبل طلب التفاصيل مجددًا.",
    },
  },
  nursing:{
    assessment:{
      en:"The first site filled its last opening after a nurse’s interview. One coordinator starts again. The other checks which questions the second site still needs answered.",
      eg:"آخر مكان في الفرع الأول اتقفل بعد مقابلة التمريض. منسّق بدأ من جديد والتاني راجع إيه اللي الفرع التاني لسه محتاج يسأل عنه.",
      ar:"شُغل آخر شاغر بعد مقابلة التمريض. رتّب منسق مقابلة جديدة، وراجع الآخر أولًا ما بقي للفرع الثاني أن يسأل عنه.",
    },
    hiring:{
      en:"The first site interviewed a nurse before filling its last vacancy. The next site can see what was covered and choose what to ask next.",
      eg:"آخر مكان في الفرع الأول اتقفل بعد مقابلة التمريض. الفرع التاني يقدر يشوف إيه اللي اتراجع ويحدد الأسئلة اللي لسه محتاجها.",
      ar:"شُغل آخر شاغر في الفرع الأول بعد مقابلة التمريض. أمام الفريق الثاني ما تمّت مراجعته ليختار ما بقي من أسئلة.",
    },
  },
  procurement:{
    assessment:{
      en:"Two quotes show the same price. One applicant compares delivery dates. The other spots that only one quote includes delivery.",
      eg:"عرضين بنفس السعر. مرشح بدأ يقارن المواعيد والتاني لاحظ إن عرض واحد بس شامل التوصيل.",
      ar:"عرضان بالسعر نفسه. قارن مرشح مواعيد التسليم، ولاحظ الآخر أن عرضًا واحدًا فقط يشمل التوصيل.",
    },
    hiring:{
      en:"The applicant compared delivery dates. The purchasing lead can ask which quote still needs a delivery charge added.",
      eg:"المرشح قارن مواعيد التوصيل. مسؤول المشتريات يكمّل بسؤال عن أنهي عرض لسه محتاج نضيف عليه تكلفة الشحن.",
      ar:"قارن المرشح مواعيد التسليم. يمكن لمسؤول المشتريات سؤاله أي العرضين تنقصه تكلفة الشحن.",
    },
  },
  sales:{
    assessment:{
      en:"Two new sites on today’s proposal have no firm price until Wednesday. One applicant adds estimates. The other sends just the confirmed prices.",
      eg:"الموقعين اللي اتضافوا لعرض النهارده سعرهم هيتأكد الأربعاء. مرشح حط تقديرات، والتاني بعت الأسعار المؤكدة بس.",
      ar:"الموقعين اللي انضافوا لعرض اليوم سعرهم يتأكد الأربعاء. مرشح أضاف تقديرات والثاني أرسل الأسعار المؤكدة فقط.",
    },
    hiring:{
      en:"Sent estimates for the two new sites in today’s quote. The sales lead can ask which part of the proposal the buyer can already approve.",
      eg:"بعت سعر مبدئي للموقعين في عرض النهارده. مدير المبيعات يسأله أنهي جزء من العرض ممكن العميل يعتمده دلوقتي.",
      ar:"أرسل سعرين تقديريين للموقعين الجديدين. يسأله مدير المبيعات عن الجزء الذي يمكن للعميل اعتماده اليوم.",
    },
  },
  coaching:{
    assessment:{
      en:"A new colleague watched the store open yesterday. One supervisor demonstrates again. The other lets them take the lead and asks when to step in.",
      eg:"موظف جديد شاف الفرع بيتفتح امبارح. مشرف شرح له تاني والتاني خلّاه يبدأ بنفسه ويقول له إمتى يحتاج مساعدة.",
      ar:"شاهد موظف جديد خطوات فتح الفرع بالأمس. كرّر مشرف الشرح وترك الآخر للموظف أن يفتح بنفسه ويحدد متى يحتاج إلى مساعدة.",
    },
    hiring:{
      en:"The supervisor showed a new colleague how to open the store. The next interviewer can ask who did the opening the following day.",
      eg:"المشرف ورّى موظف جديد إزاي يفتح الفرع. اللي هيكمّل المقابلة يسأله مين اللي فتح الفرع تاني يوم.",
      ar:"شرح المشرف لموظف جديد كيف يفتح الفرع. سؤال المقابلة التالية يدور حول من تولّى فتحه في اليوم التالي.",
    },
  },
  billing:{
    assessment:{
      en:"The customer’s bill went up. One applicant starts explaining a new rate. The other checks the two bills side by side before giving a reason.",
      eg:"فاتورة العميل زادت. مرشح بدأ يشرح له سعر جديد والتاني حط الفاتورتين جنب بعض قبل ما يقول سبب الزيادة.",
      ar:"ارتفعت فاتورة العميل. بدأ مرشح بشرح تعرفة جديدة، وقارن الآخر الفاتورتين قبل تحديد سبب الزيادة.",
    },
    hiring:{
      en:"The applicant explained the bill well. The support lead can now ask which line changed between this month and last.",
      eg:"المرشح شرح الفاتورة بوضوح. مسؤول الدعم يقدر يسأله أنهي بند اتغيّر عن الشهر اللي فات.",
      ar:"شرح المرشح الفاتورة بوضوح. يمكن لمسؤول الدعم أن يسأله عن البند الذي تغيّر مقارنة بالشهر الماضي.",
    },
  },
  analytics:{
    assessment:{
      en:"Friday’s count is missing. One graduate sends a subtotal through Thursday. Another waits for Friday to send the full report.",
      eg:"رقم الجمعة لسه ما وصلش. خريج بعت مجموع مبدئي لحد الخميس والتاني استنى عشان يبعت التقرير كامل.",
      ar:"رقم الجمعة ناقص. خريج أرسل مجموعًا مبدئيًا حتى الخميس والثاني انتظر تأكيد الرقم عشان يرسل التقرير كامل.",
    },
    hiring:{
      en:"The graduate spotted a blank Friday entry. The next interviewer can ask how they would label the subtotal until the figure arrives.",
      eg:"الخريج لاحظ إن خانة الجمعة فاضية. اللي هيكمّل المقابلة يسأله هيوضّح إزاي إن مجموع الأسبوع لسه مبدئي.",
      ar:"انتبه الخريج إلى خانة الجمعة الفارغة. بقي أن يوضّح كيف يعرف الفريق إن مجموع الأسبوع لسه مبدئي.",
    },
  },
  handover:{
    assessment:{
      en:"A colleague asked for an update on a passenger’s behalf. One applicant passes the answer back. The other also checks who will tell the passenger.",
      eg:"زميل سأل بالنيابة عن مسافر. مرشح رجع لزميله بالرد والتاني اتأكد كمان مين هيوصّل الرد للمسافر.",
      ar:"سأل زميل نيابة عن مسافر. أعطاه مرشح الإجابة وتحقّق الآخر أيضًا ممّن سيوصلها إلى المسافر.",
    },
    hiring:{
      en:"The applicant helped a colleague find an answer. One point for the next interviewer is how they knew the passenger heard back.",
      eg:"المرشح ساعد زميله يلاقي الرد. في المقابلة الجاية نسأله إزاي اتأكد إن الرد وصل للمسافر.",
      ar:"ساعد المرشح زميله في الوصول للإجابة. يمكن لمن يكمل المقابلة سؤاله كيف تأكد من وصول الرد إلى المسافر.",
    },
  },
  service:{
    assessment:{
      en:"A service adviser has a five o’clock pickup and an optional polish that must wait. The customer might prefer a second trip or one visit tomorrow.",
      ar:"استلام السيارة الساعة خمس والتلميع الاختياري بكرة. مستشار يعرض التسليم في موعده والثاني يسأل إذا الأنسب للعميل يجي مرة وحدة بكرة.",
      eg:"استلام العربية الساعة خمسة والتلميع الاختياري لبكرة. واحد يعرض التسليم في المعاد والتاني يسأل لو العميل يفضّل ييجي بكرة مرة واحدة.",
    },
    hiring:{
      en:"An adviser offered pickup at five. The next interviewer can check how the adviser found out if the customer could make a second trip.",
      ar:"اقترح المرشح تسليم السيارة الساعة خمس. مسؤول الخدمة يقدر يسأله كيف عرف إذا يناسب العميل يرجع للتلميع.",
      eg:"المرشح اقترح تسليم العربية الساعة خمسة. مسؤول الخدمة يسأله عرف إزاي إن العميل يقدر يرجع للتلميع.",
    },
  },
  merchandising:{
    assessment:{
      en:"Two store visits fill the time left. One applicant defers the extra display. The other checks for cover before taking it.",
      ar:"باقي زيارتين وطلب ركن عرض إضافي. مرشح يطلب تأجيل الركن والثاني يتأكد من إمكانية تغطية زيارة قبل ما يوافق.",
      eg:"فاضل زيارتين والمحل طلب ركن عرض زيادة. واحد هيأجّل الركن والتاني هيتأكد إن فيه حد يغطّي زيارة قبل ما يوافق.",
    },
    hiring:{
      en:"A merchandiser kept both store visits. The next interviewer can check what the applicant agreed with the shop about the extra display.",
      ar:"المرشح اختار إكمال الزيارتين. المشرف يقدر يسأله عن اتفاقه مع المحل بخصوص ركن العرض الإضافي.",
      eg:"المرشح اختار يكمّل الزيارتين. المشرف ممكن يسأله اتفق على إيه مع المحل بخصوص ركن العرض الزيادة.",
    },
  },
  tender:{
    assessment:{
      en:"A bid has two draft launch dates, a week apart. One applicant flags both for internal review. Another leaves the date open until the teams agree.",
      ar:"موعدين للإطلاق وبينهم أسبوع. مرشح يطرح الاثنين للمراجعة الداخلية والثاني يترك التاريخ مفتوح لين يتفق الفريقين.",
      eg:"معادين للإطلاق بينهم أسبوع. واحد هيعرض المعادين للمراجعة الداخلية والتاني هيسيب التاريخ فاضي لحد ما الفريقين يتفقوا.",
    },
    hiring:{
      en:"The applicant left the launch date off the slide. The bid lead can ask what happens if the teams still disagree by tomorrow’s presentation.",
      ar:"المرشح ترك تاريخ الإطلاق مفتوح. مسؤول العروض يقدر يسأله وش يعرض للعميل بكرة لو ما اتفق الفريقين.",
      eg:"المرشح ساب تاريخ الإطلاق فاضي. مسؤول العروض يسأله هيعرض إيه على العميل بكرة لو الفريقين لسه مختلفين.",
    },
  },
  catalogue:{
    assessment:{
      en:"Two sizes matter for a product comparison. One applicant posts verified items now. Another waits an hour for the complete set.",
      ar:"ناقص مقاسين للمقارنة بين قطع المجموعة. مرشح ينشر المؤكد في وقته ومرشح ينتظر ساعة عشان تنزل المجموعة كاملة.",
      eg:"ناقص مقاس قطعتين أساسيين للمقارنة. واحد هينزّل المؤكد في معاده والتاني هيستنى ساعة عشان المجموعة تنزل كاملة.",
    },
    hiring:{
      en:"The applicant published the verified items. The next interviewer can ask how two products awaiting a size check make it back onto the page.",
      ar:"المرشح نشر القطع المؤكدة. اللي بيقابله بعدها يسأله كيف بيتابع إضافة قطعتين تنتظر تأكيد المقاس.",
      eg:"المرشح نزّل القطع المؤكدة. اللي هيكمّل المقابلة يسأله هيتابع إزاي إضافة القطعتين اللي مستنيين المقاس.",
    },
  },
  unknown:{
    assessment:{
      en:"Two teams are waiting. One applicant replies in order. The other checks which team is blocked and gives the second team a time to expect an update.",
      eg:"فريقين مستنيين رد. مرشح ردّ بالترتيب والتاني شاف مين شغله واقف وادّى الفريق التاني ميعاد يرجع له فيه.",
      ar:"فريقان ينتظران ردًا. أجاب مرشح حسب ترتيب الطلبات وراجع الآخر أي الفريقين يتعطّل عمله وأعطى الثاني موعدًا للتحديث.",
    },
    hiring:{
      en:"The applicant picked which team to answer first. The next interviewer can ask what the team still waiting was told.",
      eg:"المرشح اختار هيرد على أنهي فريق الأول. اللي هيكمّل المقابلة يسأله قال إيه للفريق اللي لسه مستني.",
      ar:"اختار المرشح الفريق الذي سيرد عليه أولًا. بقي أن يوضح في المقابلة التالية ماذا قال للفريق المنتظر.",
    },
  },
} satisfies Record<ExampleId,Record<"assessment"|"hiring",ExampleLine>>;
