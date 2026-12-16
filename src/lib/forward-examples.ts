import type {ExampleId} from "./conversation-examples.ts";

type ExampleLine=Record<"en"|"eg"|"ar",string>;

// Illustrations the buyer can pass on as written, without exposing a contact,
// claiming a referral or introducing a new invitation.
export const forwardExamples={
  retail:{
    assessment:{
      en:"Ten minutes to opening and the cashier is ill. One applicant moves a colleague to the till. The other checks who’s trained to open it first.",
      eg:"قبل فتح الفرع بعشر دقايق، الكاشير اعتذر. مرشح نقل موظف من الصالة للصندوق. التاني سأل الأول مين متدرّب على فتحه.",
      ar:"اعتذر أمين الصندوق قبل الافتتاح بعشر دقائق. نقل مرشح زميلًا من الصالة، وتحقّق الآخر أولًا ممن تدرّب على فتح الصندوق.",
    },
    hiring:{
      en:"Ten minutes before opening, the cashier calls in sick. The applicant moves a trained colleague from the floor. Follow up on who covers the floor.",
      eg:"الكاشير اعتذر قبل الفتح بعشر دقايق، والمرشح نقل زميل متدرّب من الصالة للصندوق. نكمّل بسؤال عن مين هيغطّي مكانه في الصالة.",
      ar:"اعتذر أمين الصندوق قبل الافتتاح بعشر دقائق. نقل المرشح زميلًا مدرّبًا من الصالة إلى الصندوق. بقي أن نعرف من سيغطّي مكانه في الصالة.",
    },
  },
  refund:{
    assessment:{
      en:"The bank hasn’t set a refund date. In Arabic the applicant offers an update today. In English they say “I’ll chase it until it’s resolved.” Compare the promises.",
      eg:"البنك لسه ماحدّدش ميعاد لردّ المبلغ. المرشح قال بالعربي «هردّ عليك النهارده». وفي النسخة الإنجليزي وعد يتابع لحد ما المشكلة تتحل. كل رد فيه التزام مختلف.",
      ar:"لم يحدد البنك موعدًا لإرجاع المبلغ. وعد المرشح في الرد العربي «سأعود إليك اليوم»، وفي الإنجليزي التزم بالمتابعة حتى الحل. الفرق في الوعد نفسه.",
    },
    hiring:{
      en:"The applicant said “tomorrow” in one reply about a late refund. Compare the other language to check if the promise was an update or the money itself.",
      eg:"المرشح قال للعميل «بكرة» في رد من الاتنين. في اللغة التانية نراجع إذا كان وعده بمتابعة ولا برجوع المبلغ.",
      ar:"قال المرشح «غدًا» في أحد الردّين. في اللغة الأخرى نراجع إن كان وعد بتحديث أم بإرجاع المبلغ.",
    },
  },
  healthcare:{
    assessment:{
      en:"A clinic moves a visit. One applicant offers the first free slot. The other checks when the patient’s driver can get there before changing the time.",
      eg:"العيادة غيّرت موعد الزيارة. مرشح اقترح أول وقت فاضي، والتاني اتأكد الأول إن المريض يقدر يوصل في المعاد الجديد.",
      ar:"غيّرت العيادة موعد زيارة. عرض أحد المرشحين أقرب وقت شاغر، وتحقّق الآخر أولًا من توفّر وسيلة نقل للمريض في ذلك الوقت.",
    },
    hiring:{
      en:"The applicant found an earlier slot. One detail for the scheduling lead to check is whether the patient can still get there.",
      eg:"المرشح لقى موعد أقرب، وفاضل سؤال لمسؤول المواعيد عن إزاي اتأكد إن مواصلات المريض تسمح بالتغيير.",
      ar:"وجد المرشح موعدًا أقرب. يمكن لمسؤول المواعيد متابعة نقطة واحدة تخص قدرة المريض على الوصول في الموعد البديل.",
    },
  },
  site:{
    assessment:{
      en:"The delivery is a day late. One applicant moves the crew upstairs. The other checks which approved work can start without the missing material.",
      eg:"التوريد اتأخر يوم. مرشح نقل الفريق للدور اللي فوق، والتاني راجع الأول إيه من الشغل المعتمد ممكن يبدأ من غير التوريد.",
      ar:"تأخّر التوريد يومًا. نقل مرشح الفريق إلى الدور الأعلى، وراجع الآخر أولًا الأعمال المعتمدة التي يمكن أن تبدأ من دون المواد المتأخرة.",
    },
    hiring:{
      en:"The applicant moved the crew upstairs when a delivery slipped. The project lead can ask which job could start up there.",
      eg:"المرشح نقل الفريق للدور اللي فوق لما التوريد اتأخر. مدير المشروع يكمّل من هنا ويسأله إيه اللي كان جاهز يبدأ هناك.",
      ar:"نقل المرشح الفريق إلى الدور الأعلى بعد تأخر التوريد. يمكن لمدير المشروع سؤاله أي الأعمال كانت جاهزة للبدء هناك.",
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
      en:"When a delivery slips, one applicant offers to call on arrival. The other calls before the buyer commits to an unloading crew.",
      eg:"الشحنة اتأخرت. مرشح هيكلّم العميل لما توصل، والتاني هيرجع له قبل ما يأكد الحجز مع فريق التفريغ.",
      ar:"تأخرت الشحنة. تعهّد مرشح بالاتصال عند وصولها، وتعهّد الآخر بالعودة للعميل قبل أن يؤكد حجز فريق التفريغ.",
    },
    hiring:{
      en:"The applicant traced the last scan. The dispatch lead can ask what the buyer knew before calling in a crew.",
      eg:"المرشح راجع آخر نقطة للشحنة. مسؤول التوزيع يكمّل بسؤال عن اللي عرفه العميل قبل طلب فريق التفريغ.",
      ar:"راجع المرشح آخر نقطة للشحنة. بقي لمسؤول التوزيع أن يسأله عن التحديث الذي وصل للعميل قبل طلب فريق التفريغ.",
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
      en:"A buyer asks for a revised proposal. One applicant offers to revise it. The other checks which decision the new version needs to help the buyer make.",
      eg:"العميل طلب تعديل العرض. مرشح وافق يراجعه والتاني سأل الأول إيه القرار اللي التعديل هيساعد العميل ياخده.",
      ar:"طلب عميل تعديل العرض. وافق مرشح على مراجعته وسأل الآخر أولًا عن القرار الذي سيساعد التعديل العميل على اتخاذه.",
    },
    hiring:{
      en:"The applicant explained the proposal clearly. Next, the sales lead can play a buyer asking for a revision without saying why.",
      eg:"المرشح شرح العرض بوضوح. مدير المبيعات يكمّل بدور عميل طلب تعديل العرض من غير ما يقول السبب.",
      ar:"شرح المرشح العرض بوضوح. يمكن لمدير المبيعات مواصلة الحوار بدور عميل يطلب تعديل العرض دون توضيح السبب.",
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
      en:"Friday’s cell is blank. One graduate reports zero applications. Another flags a missing figure and checks it before adding up the week.",
      eg:"خانة الجمعة فاضية. خريج كتب إن مفيش طلبات، والتاني سجّل إن الرقم ناقص وهيراجعه قبل ما يجمع الأسبوع.",
      ar:"خانة الجمعة فارغة. سجّل خريج صفر طلبات، وأشار الآخر إلى أن الرقم ناقص ويحتاج لمراجعة قبل حساب مجموع الأسبوع.",
    },
    hiring:{
      en:"The graduate spotted a blank Friday entry. The next interviewer can ask how they would explain a four-day figure in a weekly report.",
      eg:"الخريج لاحظ إن خانة الجمعة فاضية. اللي هيكمّل المقابلة يسأله هيوضّح إزاي في التقرير الأسبوعي إن المجموع لأربع أيام بس.",
      ar:"انتبه الخريج إلى خانة الجمعة الفارغة. بقي أن يشرح كيف سيوضّح في التقرير الأسبوعي أن المجموع لأربعة أيام فقط.",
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
