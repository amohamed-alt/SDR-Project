# دليل SDR Command Center

هذا الملف يشرح بالتفصيل ما تعرضه لوحة **Talentera SDR Command Center**، وكيف تُحسب الأرقام، وما هي حقول HubSpot المستخدمة، وكيف يعمل الانتقال من اللوحة إلى السجلات الأصلية في HubSpot.

رابط اللوحة الحية:

- <https://sdr.dashboardtalentera.tech>

## 1. الهدف من اللوحة

### Intelligence Studio — أكتوبر 2026

يوجد مدخل **Intelligence Studio** في Team Workspaces. يحتفظ بالتاريخ وفلاتر مجموعة الـContacts، مع اختيار مستقل لمحفظة Marita / Talentera أو Daniel / Evalufy.

- **Executive review:** ملخص للإدارة، اتجاه المكالمات والاجتماعات، توزيع النتائج، مراحل الصفقات، وأولويات المتابعة مع فتح سجلات الدليل.
- **ICP & markets:** خريطة حجم السوق مقابل نسبة Contacts المرتبطين باجتماع في الفترة، وترتيب الأسواق والـPersona والـICP المركب. الحساب على الـsnapshot الكامل، وليس عينة السجلات المعروضة.
- ترتيب القطاعات يستخدم الحد الأدنى لفاصل Wilson بنسبة 95% لتقليل أفضلية العينات الصغيرة. `Established sample` يتطلب 30 Contact و5 مرتبطين باجتماع، و`Early signal` يتطلب 10 و2. هذه تسميات لحجم الدليل المشاهد، وليست ضمانًا لنجاح السوق. Unknown لا يُرشح كأفضل قطاع. الحقول الناقصة ظاهرة في Profile coverage.
- نسبة meeting reach هي Contacts لديهم اجتماع ÷ كل Contacts في مجموعة القطاع الحالية. ليست نسبة إغلاق صفقات، وليست إثباتًا أن نشاط الـSDR سبب النتيجة. الاجتماعات تتبع تعريف الحجز في الـdashboard، بينما Sales Handoff يستخدم تاريخ انعقاد الاجتماع.
- **Call audience intelligence:** تحليل المكالمات الفعلية حسب المسمى الوظيفي والشركة والشخص والسوق والساعة بتوقيت Asia/Riyadh. كل مجموعة تفتح نفس سجلات المكالمات المحسوبة؛ البيانات الناقصة تظل Unknown. تتوفر Today وLast 7 days مع تنبيه للفترات التاريخية.
- تم إخفاء واجهة الشات مؤقتًا لحين توفر نموذج AI فعلي.
- **Market news watch:** مصادر عامة عبر تكامل Tavily الحالي. كاش 6 ساعات، تحديث أثناء فتح التاب، وحد مشترك 8 عمليات بحث يوميًا محفوظ عبر إعادة تشغيل التطبيق. ليس مراقبة تعمل في الخلفية 24/7. نافذة الأخبار الحالية مستقلة عن فلتر تواريخ CRM. غياب التكامل أو المصدر أو نفاد الميزانية يظهر صراحة؛ لا يتم توليد أخبار بديلة. أخبار التوظيف والـTalent والموارد البشرية في MENA والسعودية والإمارات ومصر تحتاج التحقق وليست buying intent مثبتًا.
- **Tool studio:** الأدوات حسب النتيجة المطلوبة، مع أرقام اعتماد من خدمة الاستخدام الحالية. الاستخدام لا يساوي ROI. أدوات الإدارة والكتابة تحت نفس الحماية السابقة.

**Ursula وZein:** أصبح لكل منهما Performance & trends برسوم زمنية ونتائج ومراحل Deals ومخاطر متابعة. قسم **SDR meeting handoff** يعرض اجتماعات حجزها Marita أو Daniel للـRM المحدد، مع الاحتفاظ بتاريخ الرابط. الاعتماد على booking marker أو creator user ID؛ لا تُنسب اجتماعات الـRM الذاتية إلى SDR بسبب اسم الـowner. Follow-up هو نشاط مسجل بعد نهاية الاجتماع وقد يكون محاولة اتصال غير ناجحة. فلاتر مجموعة Contacts لا تُطبق على Sales Handoff، وهذا موضح داخل القسم.

الأقسام الجديدة تُحمّل عند فتحها، وملخصاتها لا تنقل قوائم Contacts أو Activities الكاملة إلى المتصفح. تشغيل AI أو البحث الإخباري لا يحجب تحميل الرسوم الأساسية. لوجو Evalufy يستخدم نسخة PNG شفافة بعلامة ملونة وكتابة بيضاء ملائمة للسايدبار الداكن، دون الخلفية البيضاء.

اللوحة تجمع في مكان واحد أداء الـSDR والـContacts والشركات والأنشطة المرتبطة بهم، وتشمل:

- حجم الـSDR portfolio والـContacts الجدد.
- المكالمات ونسبة الاتصال ونتائج المكالمات.
- الاجتماعات التي تم إنشاؤها، حالتها، مصدرها، ومن تم إسنادها إليه.
- الـTasks المفتوحة والمكتملة والمتأخرة والمستحقة غدًا.
- رسائل المبيعات والـopens والـclicks والـreplies.
- Original Traffic Source وLatest Traffic Source وRecord Source.
- الـContacts التي دخلت من Integration وخصوصًا `Extensive-Lighter`.
- جودة بيانات البريد والهاتف وLinkedIn والشركة والدولة والـICP.
- الشركات والدول والصناعات والـATS المكتشف.
- الـDeals والـpipeline المرتبطة بالـContacts المملوكة للـSDR.
- روابط مباشرة إلى سجلات HubSpot. الـContacts والـCompanies والـDeals تفتح سجلها، بينما الـCalls والـMeetings والـTasks والـEmails تفتح Timeline الـContact المرتبط لأن HubSpot لا يوفر لها Record page مستقلة موثوقة بنفس شكل الـCRM records.

## 2. نطاق البيانات الافتراضي

| الإعداد | القيمة الافتراضية |
|---|---|
| SDR Owner | Marita Chedid |
| SDR Owner ID | `31644369` |
| بداية التقرير | 1 يوليو 2026 |
| المنطقة الزمنية | Asia/Riyadh — UTC+3 |
| مصدر البيانات | HubSpot Live API |
| مدة الكاش | 15 دقيقة |

> **مهم:** رقم SDR Portfolio يمثل الحالة الحالية للـContacts التي قيمة `sdr_owner` عندها هي Marita. لا يمثل عدد الـContacts الذين تم إسنادهم إليها تاريخيًا خلال الفترة.

## 3. الفلاتر

يمكن فتح الفلاتر من زر الفلتر أعلى اللوحة.

### فلاتر التاريخ

- **From:** بداية الفترة.
- **To:** نهاية الفترة.
- **Today:** اليوم الحالي.
- **This week:** بداية أسبوع العمل الحالي حتى اليوم.
- **This month:** بداية الشهر الحالي حتى اليوم.
- **Since 1 July:** من 1 يوليو 2026 حتى اليوم.

### فلاتر الـContact cohort

- Country.
- Original Traffic Source.
- Latest Traffic Source.
- ICP Tier.
- Persona.

عند تطبيق هذه الفلاتر، يتم أولًا تحديد مجموعة الـContacts المطابقة، ثم تُفلتر المكالمات والاجتماعات والـTasks والـEmails والـDeals عن طريق HubSpot associations حيثما تكون متاحة.

القيمة التي تظهر للمستخدم هي **HubSpot display label** وليست الـinternal value. تستخدم الـinternal values في الخلفية فقط لتنفيذ الفلتر.

## Marita Workspace — Top Tab

يوجد أعلى محتوى اللوحة Tab منفصل باسم **Marita Workspace** بجانب **Analytics Dashboard**. هذا الـTab لا يغيّر الـSidebar أو صفحات التقارير الحالية.

يعرض الـWorkspace:

- Tasks المستحقة اليوم والـHigh-priority Tasks.
- Contacts التي لم يتم تسجيل تواصل معها.
- Meetings المجدولة اليوم والاجتماعات القادمة.
- My Day Queue يمكن التبديل فيها بين Tasks وLeads وMeetings.
- أرقام الـWorkspace الأساسية تُحسب من الـsnapshot الكامل. قائمة التنفيذ تعرض preview خفيفة، وView full list يفتح بحثًا وترقيم صفحات من كل السجلات المطابقة. فلتر دولة الـTasks يخص الـpreview المحمّلة فقط ويُظهر عددها من إجمالي الـTasks؛ زر Open all tasks يفتح القائمة الكاملة دون فلتر دولة الـpreview. أسماء مثل KSA وksa تُدمج تحت Saudi Arabia.
- اختصارات Call وEmail وفتح السجل في HubSpot.
- زر LinkedIn بجانب WhatsApp في الـTasks، ومتاح أيضًا في قائمة الـLeads. يفتح رابط الشخص المحفوظ في HubSpot في تبويب جديد، ومنه تختار Message أو Connect حسب المتاح لحسابك. لا يرسل رسالة أو طلب اتصال تلقائيًا. الرابط الناقص أو غير الصالح يظهر كغير متاح؛ لا يتم تخمين رابط الشخص. تُقرأ حقول LinkedIn المتاحة فعليًا في الـportal، وتشمل `gtm_linkedin_url` والحقول القديمة `linkedin_profile_link` و`hs_linkedin_url` و`linkedin_url`.
- Priority Leads مرتبة حسب الـpriority score.
- Meeting Composer لاختيار الـSales Rep صاحب الاجتماع، والـContact، والموعد، والمدة، والمكان، والـagenda.

زر **Preview Invitation** يعرض معاينة الدعوة فقط. بعد ربط ماريتا Calendar يظهر زر **Confirm & send invitations**، ولا يتم أي إنشاء أو إرسال إلا بعد الضغط عليه ثم تأكيد الرسالة النهائية.

تدفق الحجز الفعلي هو:

1. تربط ماريتا Google Calendar الخاص بها مرة واحدة عن طريق OAuth.
2. ماريتا تختار الـSales Rep من قائمة HubSpot Owners؛ هذا الشخص يصبح **Meeting owner** داخل HubSpot.
3. ماريتا تختار الـLead وتجهز الموعد.
4. التطبيق ينشئ الحدث على Calendar ماريتا، ويولّد Google Meet link.
5. الـSales Rep والـLead يتم إضافتهما كـattendees، وبالتالي تصل الدعوة والـMeet link لكليهما.
6. التطبيق يسجل Meeting داخل HubSpot باسم الـSales Rep ويربطها بالـContact، مع الاحتفاظ بأن ماريتا هي التي قامت بالحجز.

الاتصال يتم مرة واحدة من زر **Connect calendar**. يتم حفظ Google refresh token مشفّرًا داخل Docker volume ولا يظهر في المتصفح أو GitHub. قبل الإرسال يتحقق السيرفر من أن الـContact داخل Portfolio ماريتا، وأن Email الـContact والـSales Rep موجودان في HubSpot. إذا فشل Google أو HubSpot أثناء العملية، يحاول النظام حذف الـCalendar event وأرشفة HubSpot meeting حتى لا يترك حجزًا ناقصًا.

### دعوات الاجتماعات في Scheduler

من الداشبورد الرئيسي افتح **Scheduler → New invitation** لدعوة ضيوف بالإيميل، أو **Schedule meeting** من داخل مهمة لإضافة عميل المهمة تلقائيًا. مسار الـMeeting Composer القديم منفصل.

- اختار **Sales host**. الاجتماع بيتعمل على تقويم السيلز الأساسي، وهو كمان مالك الاجتماع في HubSpot. التقويم التاني لفحص الإتاحة فقط.
- بسام موجود تلقائيًا مرة واحدة. لو هو المضيف، مش هتوصله دعوة إضافية. اختيار **Include me as a guest** مفعّل تلقائيًا، وتقدر تلغيه لو مش هتحضر.
- اكتب عناوين الضيوف في **Guest emails** وافصل بينها بفاصلة أو سطر جديد، واضغط **Add guests**. تقدر تضيف ٢٠ عنوان، أو ١٩ مع عميل المهمة. الداشبورد بيراجع منع التواصل في HubSpot قبل الحجز.
- الحساب اللي بيحجز لازم يربط Google Calendar ويكون عنده **Make changes to events** على تقويم المضيف. مشاركة الإتاحة وحدها بتسمح بفحص المواعيد فقط.
- اختار **Check availability & preview** وراجع المضيف وقائمة المدعوين. أي تعديل بيحتاج معاينة جديدة. الإرسال بيتم بعد تأكيد **Send invitations & log in HubSpot**.

## 4. Overview

### بطاقات الـKPIs

| البطاقة | ما تعرضه | طريقة الحساب |
|---|---|---|
| SDR Portfolio | كل الـContacts المملوكة حاليًا للـSDR | `sdr_owner = selected owner` |
| Created in period | الـContacts الجديدة داخل الفترة | `createdate` بين From وTo داخل الـportfolio الحالي |
| Companies | عدد الشركات المختلفة المرتبطة بالـContacts | Unique populated `company_id` |
| Calls | المكالمات المملوكة للـSDR داخل الفترة | `hubspot_owner_id` مع `hs_timestamp` |
| Connection Rate | نسبة المكالمات المتصلة | Connected Calls ÷ All Calls |
| Meetings | الاجتماعات التي أنشأها الـSDR بعد إزالة التكرار | `hs_created_by_user_id` مع `hs_createdate` |
| Completed Meetings | الاجتماعات ذات النتيجة Completed | Meeting Outcome = Completed |
| Open Tasks | الـTasks غير المكتملة حاليًا | Not Started + In Progress + Waiting + Deferred |
| Due Tomorrow | الـTasks المفتوحة المستحقة غدًا | Task due date في اليوم التالي |
| Email Reply Rate | نسبة رسائل المبيعات التي حصلت على Reply | Emails with reply ÷ outgoing emails |
| Open Deals | الـDeals المفتوحة المرتبطة بالـContacts | Associated deals where `hs_is_closed != true` |
| Open Pipeline | قيمة الـDeals المفتوحة | مجموع `amount_in_home_currency` ثم `amount` كبديل |

الضغط على أي KPI يفتح **Drill-down drawer داخل الداشبورد** يعرض السجلات التي تكوّن الرقم. يمكن البحث داخل النتيجة وقراءة تفاصيل النشاط بدون مغادرة الداشبورد. روابط الـActivity تفتح Timeline الـContact المرتبط الذي يحتوي على النشاط، وليس رابط Activity مستقلًا قد ينتج عنه صفحة HubSpot 404. رابط **Open full object list in HubSpot** أسفل الـdrawer يفتح القائمة العامة عند الحاجة.

### Daily SDR Execution

الرسم اليومي يعرض:

- Calls.
- Connected Calls.
- Completed Tasks.
- Meetings Booked.
- Emails Sent.

كل نشاط يتم وضعه في اليوم الخاص به باستخدام منطقة HubSpot الزمنية `Asia/Riyadh`.

كل series في الرسم قابلة للضغط. مثال: الضغط على Connected في يوم محدد يعرض المكالمات المتصلة لذلك اليوم فقط، بينما الضغط على Completed Tasks يعرض الـTasks المكتملة لذلك اليوم.

### Today's Execution Focus

يعرض أهم عناصر التنفيذ التي تحتاج تدخلًا مباشرًا:

| البطاقة | التعريف |
|---|---|
| Untouched over 24h | Contacts أقدم من 24 ساعة ولا يوجد لها Last Contacted |
| No next activity | Contacts لا يوجد لها Next Activity Date |
| Tasks due today | Tasks مفتوحة مستحقة اليوم حسب توقيت HubSpot |
| High-priority tasks | Tasks مفتوحة وقيمة Priority عندها High |
| Response time coverage | نسبة Contacts الفترة التي لديها Lead Response Time |
| Median response time | وسيط Lead Response Time للسجلات التي تحتوي قيمة، بالساعات |

> يتم عرض Coverage بجانب Median حتى لا يتم تقديم وقت استجابة مضلل عندما يكون الحقل ناقصًا في عدد كبير من السجلات.

### SDR Conversion Funnel

المراحل المعروضة:

1. Portfolio.
2. Contacted.
3. Connected.
4. Meeting.
5. Deal.
6. Open Deal.

المراحل التي تعتمد على نشاط تستخدم HubSpot associations للوصول إلى الـContact المرتبط بالنشاط.

### Operational Alerts

تظهر التنبيهات ذات العدد الأكبر من صفر فقط، ومنها:

- Tasks due tomorrow.
- Overdue Tasks.
- Tier A untouched.
- Wrong phone numbers.
- Missing meeting outcomes.
- Missing Original Traffic Source.

الضغط على التنبيه يفتح داخل الداشبورد قائمة الـContacts أو الـTasks أو Meetings المتأثرة بالتنبيه، مع رابط HubSpot مستقل لكل سجل.

### طريقة عمل الـDrill-down

- الـKPI يفتح السجلات التي تكوّن الرقم، وليس صفحة HubSpot عامة.
- شريحة الـDonut أو عمود الـBar يفتح السجلات الموجودة داخل الجزء المختار فقط.
- نقطة أو عمود التاريخ يفتح سجلات نوع النشاط في اليوم المختار.
- Funnel stage يفتح الـContacts أو الـDeals المكوِّنة لتلك المرحلة.
- Data Quality card يفتح السجلات الناقصة في الحقل المحدد.
- البحث داخل الـdrawer يعمل على الاسم والشركة والدولة والحالة والمصدر والمالك وباقي التفاصيل المعروضة.
- يتم تحميل أول 50 سجل في الواجهة، ويمكن عرض 50 إضافية في كل مرة بدون مغادرة الصفحة.
- الضغط على اسم سجل في الجداول الأصلية أو على زر **Open record in HubSpot** داخل الـdrawer يفتح السجل الأصلي في تبويب جديد.

### Priority Leads

يتم ترتيب الـContacts بنظام priority score يجمع بين:

- ICP Score.
- ICP Tier A أو High.
- عدم وجود Last Contacted.
- عدم وجود Next Activity Date.
- حالة البريد الإلكتروني.
- حالة رقم الهاتف.

الجدول يعرض:

- Priority Score.
- Contact Name وJob Title.
- Company.
- Country.
- ICP Tier.
- Lead Status.
- Phone Status.
- Next Activity Date.

اسم الـContact يفتح سجل الـContact، واسم الشركة يفتح سجل الـCompany في HubSpot.

## 5. Lead Sources

هذا القسم يفصل بين أنواع المصادر المختلفة حتى لا يتم خلط مصدر اكتساب الـlead بطريقة إنشاء السجل داخل HubSpot.

### الفرق بين المصادر

| ما يظهر في اللوحة | HubSpot label | Internal property | المعنى |
|---|---|---|---|
| Original Traffic Source | Original Traffic Source | `hs_analytics_source` | أول قناة معروفة اكتسبت الـContact |
| Original Source Detail | Original Traffic Source Drill-Down 1 | `hs_analytics_source_data_1` | تفاصيل الحملة أو المصدر الأول |
| Latest Traffic Source | Latest Traffic Source | `hs_latest_source` | آخر مصدر session معروف |
| Latest Source Detail | Latest Traffic Source Drill-Down 1 | `hs_latest_source_data_1` | تفاصيل آخر مصدر |
| Record Source | Record source | `hs_object_source_label` | الأداة أو الطريقة التي أنشأت السجل |
| Record Source Detail 1 | Record source detail 1 | `hs_object_source_detail_1` | اسم الـintegration أو الـform أو الـimport |
| Lead Source | Lead Source | `lead_source` | تصنيف lead source المخصص في Talentera |
| Contact Source | Contact source | `contact_source` | Inbound Marketing أو SDR Outbound أو Sales Generated |

### Extensive-Lighter API

الـContacts التي يتم إنشاؤها عن طريق Extensive-Lighter تظهر كالتالي:

| الحقل | القيمة المتوقعة |
|---|---|
| Record Source | Integration |
| Record Source Detail 1 | Extensive-Lighter |
| Original Traffic Source | قد تظهر Offline Sources حسب HubSpot attribution |
| Original Source Detail | قد تظهر Integration |

لذلك لا يجب اعتبار **Offline Sources** دليلًا على أن السجل لم يأتِ من الـAPI. المصدر الأدق لطريقة إنشاء السجل هو:

`Record Source = Integration` → `Record Source Detail 1 = Extensive-Lighter`

### Source Audit Cards

يعرض القسم:

- عدد الـContacts ذات Record Source = Integration.
- عدد الـContacts ذات Record Source Detail 1 = Extensive-Lighter.
- نسبة سجلات الـIntegration من Contacts الفترة.
- عدد السجلات التي تم إنشاؤها من Forms.

إذا وُجد Contacts تم إنشاؤها من Integration آخر، سيظهر اسم الـintegration في رسم **Integration Detail**.

### Source Drill-down Table

يعرض لكل Contact:

- Original Traffic Source.
- Original Source Detail.
- Latest Traffic Source.
- Record Source.
- Record Source Detail 1.
- Lead Source.

القيم المعروضة تستخدم HubSpot labels. الـinternal names لا تظهر في واجهة المستخدم.

## 6. Activities

### Calls

| العنصر | التعريف |
|---|---|
| Owner | `hubspot_owner_id` |
| Activity Date | `hs_timestamp` |
| Status | `hs_call_status` |
| Outcome | `hs_call_disposition` |
| Connected disposition | `f240bbac-87c9-4f6e-bf70-924b57d47db7` |

تعرض اللوحة عدد المكالمات، Connected Calls، Connection Rate، والتوزيع حسب Call Outcome مثل Connected وNo Answer وBusy وWrong Number.

### Meetings

هناك فرق بين الشخص الذي أنشأ الاجتماع والشخص الذي تم إسناد الاجتماع إليه:

| المعنى | الحقل |
|---|---|
| Created by | `hs_created_by_user_id` |
| Assigned to | `hubspot_owner_id` |
| Created date | `hs_createdate` |
| Start time | `hs_meeting_start_time` |
| Outcome | `hs_meeting_outcome` |
| Source | `hs_meeting_source` |

مصادر الحجز التي تعتبر meeting bookings تشمل:

- Bidirectional API.
- Bidirectional Sync.
- Meetings Public.
- Meetings Embed.

#### إزالة تكرار الاجتماعات

قد يحتوي HubSpot على Calendar Sync activity وسجل CRM Outcome منفصل لنفس الاجتماع. اللوحة تجمع السجلات باستخدام:

- الـContacts المرتبطة.
- التاريخ المحلي.
- ساعة الاجتماع.

ثم تختار أقوى Outcome بالترتيب التالي:

1. Completed.
2. No Show.
3. Canceled.
4. Rescheduled.
5. Scheduled.

### Tasks

| العنصر | الحقل أو الحساب |
|---|---|
| Assigned Owner | `hubspot_owner_id` |
| Due Date | `hs_timestamp` |
| Completion Date | `hs_task_completion_date` |
| Status | `hs_task_status` |
| Open Tasks | Not Started + In Progress + Waiting + Deferred |
| Overdue | Task مفتوحة وDue Date قبل الوقت الحالي |
| Due Tomorrow | Task مفتوحة وDue Date غدًا |
| Due Today | Task مفتوحة وDue Date اليوم |
| High-priority Open | Task مفتوحة وPriority = High |

تعرض اللوحة أيضًا **Open Task Workload by Due Date** مقسمًا إلى:

- Overdue before today.
- Due today.
- Due tomorrow.
- Future.
- No due date.

### Emails

| العنصر | الحقل |
|---|---|
| Direction | `hs_email_direction` |
| Status | `hs_email_status` |
| Open Count | `hs_email_open_count` |
| Click Count | `hs_email_click_count` |
| Reply Count | `hs_email_reply_count` |

### Recent Activity Records

الجدول يجمع آخر الأنشطة ويعرض:

- Activity Type: Call أو Meeting أو Task أو Email.
- Subject.
- Status أو Outcome.
- Source أو Detail.
- Assigned Owner.
- Activity Date.

الضغط على Subject أو أيقونة HubSpot يفتح سجل النشاط الأصلي مباشرة.

## 7. Data Quality

تعرض اللوحة نسبة اكتمال الحقول التالية:

| المؤشر | طريقة الاكتمال |
|---|---|
| Email Coverage | وجود Email |
| Verified Email | Email Status يحتوي Valid أو Verified أو Deliverable |
| Phone Coverage | وجود Phone أو Mobile Phone |
| Tested Phone | Phone Status يحتوي Correct أو Valid أو Verified |
| LinkedIn Coverage | وجود GTM LinkedIn URL |
| Company Association | وجود `company_id` |
| Country Coverage | وجود Country |
| Original Source Coverage | وجود Original Traffic Source |
| ICP Tier Coverage | وجود GTM ICP Tier |
| SignalHire Enrichment | وجود SignalHire Match Status |
| Lead Response Time Coverage | وجود `hs_time_to_first_engagement` في Contacts فترة التقرير |

كما يعرض توصيات تشغيلية للأتمتة، مثل:

- حماية Original Traffic Source وعدم استبداله باسم enrichment provider.
- استخدام Record Source Detail لتسجيل Extensive-Lighter.
- تشغيل SignalHire fallback عند Wrong Number.
- إزالة تكرار الاجتماعات.
- إنشاء SLA Task للـTier A غير المتواصل معه.

## 8. Companies & ATS

### الرسوم

- Companies by Country.
- Top Industries.
- Detected ATS.

### Account Intelligence Table

يعرض لكل شركة:

- Company Name وDomain.
- Country.
- Industry.
- Employee Count.
- Company Tier.
- Detected ATS أو ATS Status.
- ATS Category.
- ATS Confidence.
- عدد الـSDR Contacts المرتبطة بالشركة.

حقول الشركة الأساسية:

| البيانات | الأولوية |
|---|---|
| Country | `gtm_country` ثم `country` |
| Industry | `gtm_industry` ثم `industry` |
| Employees | `gtm_employee_count` ثم `numberofemployees` |
| ATS | `detected_ats` ثم `ats_status` |
| ATS Details | `ats_category`, `ats_confidence`, `ats_evidence_url` |

الضغط على اسم الشركة يفتح سجلها في HubSpot.

## 9. Pipeline

الـDeals يتم الوصول إليها من خلال associations بين الـContacts المحددة والـDeals.

### المقاييس

| المؤشر | التعريف |
|---|---|
| Deals Created | Associated deals التي `createdate` لها داخل الفترة |
| Open Deals | Associated deals غير المغلقة |
| Pipeline Value | مجموع قيمة الـDeals المفتوحة |
| Meeting to Deal | Deals Created ÷ Deduplicated Meetings |

### الجداول والرسوم

- Deal Stage Volume.
- Pipeline Value by Stage.
- Attributed Deals table.

يتم تحويل Deal Stage internal ID إلى الـlabel الحقيقي من HubSpot pipelines metadata.

جدول الـDeals يعرض:

- Deal Name.
- Deal Stage.
- Owner.
- Amount.
- Close Date.

الضغط على اسم الـDeal يفتح سجلها مباشرة في HubSpot.

## 10. روابط HubSpot

اللوحة تبني روابط EU1 باستخدام Portal ID `145742477`، وتشمل:

- Contacts.
- Companies.
- Calls.
- Meetings.
- Tasks.
- Emails.
- Deals.

روابط السجلات تحتوي UTM parameters باسم `sdr_project` لتوضيح أن الزيارة جاءت من الداشبورد.

## 11. تحديث البيانات

- البيانات تأتي من HubSpot Live API من داخل السيرفر.
- يوجد server cache مدته 15 دقيقة لتقليل الضغط على HubSpot API.
- زر **Refresh Data** يطلب بناء البيانات مباشرة ويتجاوز نتيجة الكاش الحالية.
- وقت Last Sync يظهر أسفل القائمة الجانبية.
- أول تحميل أو Refresh كامل قد يستغرق عدة ثوانٍ بسبب قراءة الـContacts والأنشطة والـassociations.

## 12. الأمان

- HubSpot Private App Token موجود على السيرفر فقط داخل `.env`.
- التوكن لا يتم إرساله إلى المتصفح.
- ملف `.env` غير موجود في GitHub.
- الوصول إلى الداشبورد محمي بـHTTP Basic Authentication.
- السيرفر يعمل خلف Traefik وHTTPS.

## 13. ملاحظات وحدود مهمة

1. `createdate` هو تاريخ إنشاء الـContact وليس تاريخ إسناده إلى الـSDR.
2. لا يوجد حاليًا حقل تاريخي تلقائي باسم `sdr_owner_assigned_date`.
3. إذا تغير SDR Owner اليوم، سيتغير الـcurrent portfolio وقد تتغير تقارير الفترات السابقة.
4. للحصول على تاريخ دقيق للإسناد، يجب إنشاء `sdr_owner_assigned_date` وتحديثه عند كل تغيير للـSDR Owner، أو حفظ assignment events في قاعدة بيانات reporting.
5. الأنشطة التي لا تحتوي association مع Contact لا يمكن ضمها بشكل دقيق عند استخدام فلاتر Country أو Source أو ICP.
6. بعض خصائص HubSpot قد تكون فارغة، لذلك تعرض اللوحة Unknown أو شرطة `—` بدل قيمة غير موجودة.
7. Extensive-Lighter يجب تتبعه من Record Source وRecord Source Detail، وليس Original Traffic Source وحده.

## 14. تحديث نسخة السيرفر بعد تعديل GitHub

بعد أي تعديل يتم رفعه على GitHub، تُحدّث النسخة الحية بالأوامر التالية:

```bash
cd /root/SDR-Project
git pull
docker compose up -d --build
```

ثم يتم فتح:

<https://sdr.dashboardtalentera.tech>

ولا يجب رفع أو مشاركة ملف `.env` أو HubSpot Private App Token على GitHub.


## RM workspace: CRM review and follow-up

- RM workspace includes SDR-involved meetings where the RM is an explicit participant **or** the verified contact/direct opportunity follow-up owner. Ownership-only entries say `attendance unverified`; they do not establish attendance or booking credit.
- Private tracker rows offer exact meeting links or company + same Riyadh date candidates. Multiple CRM records remain separate. Candidates do not establish tracker identity. Unmatched rows expose a protected, bounded company search (first 20 results, explicit total).
- Contact and deal validation cards show filled/missing review fields. Contact review edits are limited to the associated contact owned by the selected RM: Lead Status, Unqualified sub-reason, RM Meeting Outcome, RM Validation Reason, RM Feedback, RM Next Follow-up Date. Values use live CRM definitions; stale versions are rejected and saves are read back.
- Explicit Unqualified or No need on all associated meeting contacts removes follow-up SLA and inactivity queue inclusion. One excluded contact does not exempt other active contacts. Closed opportunities are also exempt. Validation omissions remain visible. Bad timing, an unset interest checkbox, or free-text notes do not automatically disqualify anyone. Existing tasks are not deleted/completed.
- Task creation offers no reminder, at due time, 1 hour before, or 1 day before. Reminder times must be future and no later than due. HubSpot owns delivery; the dashboard verifies the stored timestamp, not email receipt. Existing duplicate prevention and uncertain-create journal remain active.

## AI Message في التاسكات

زر **AI Message** يظهر في My Day Queue وقوائم التاسكات المرتبطة بـContact. يقرأ الاسم والشركة والمسمى و` sdr_owner ` من HubSpot، ويجهّز هوك وLinkedIn connection note ورسالة أولى بعد قبول الإضافة، بسعودي مهني. ماريتا لـTalentera ودانيال لـEvalufy؛ الـowner غير المعروف أو غياب الشركة/المسمى يظهر كتوقف واضح بدل تخمين البيانات. نطاقه prospects خارجيين؛ بريد Bayt/Talentera/Evalufy الداخلي محظور.

النص قابل للتعديل والنسخ مع عداد حروف، وطلب الاتصال محدود بـ200 حرف. زر LinkedIn الحالي يظل لفتح البروفايل؛ إرسال الطلب أو الرسالة يتم يدويًا في LinkedIn. لا ينشئ الزر تاسكات أو يسجل تواصلًا لم يحدث.

يستخدم الخادم OpenAI لصياغة الرسائل. يُحفظ المفتاح في GitHub Actions باسم OPEN_AI_API ويصل للخادم باسم OPENAI_API_KEY. النموذج الافتراضي gpt-6-luna. تُضاف الأسماء والتوقيعات محليًا في مساحة التواصل.

تُحفظ المسودات ٢٤ ساعة. الحد المشترك لمسودات التواصل وطلبات لينكدإن ١٠٠ محاولة يومية بتوقيت الرياض، بما فيها المحاولات الفاشلة. يضبط OPENAI_DAILY_LIMIT حدًا أقل. كل عملية بحث اختيارية تعتمد على مصدر من موقع الشركة، بحد ١٥ محاولة يوميًا. راجع النص والمستلم قبل الإرسال.

من «التوزيع» افتح «معاينة بدون إرسال»، واكتب نطاق الشركة فقط واختر الدولة واللغة. يعرض «بحث ومعاينة» مسودات دانيال وماريتا جنبًا إلى جنب من دون فتح سجل عميل أو تغيير أي مهمة. المعاينة تستهلك بحد أقصى عملية بحث وطلبَي صياغة عند غياب نتيجة محفوظة.

يبحث زر «بحث وصياغة» في موقع الشركة عن إعلانات آخر ٩٠ يومًا. الأولوية للتوظيف وبرامج الخريجين، ثم التغييرات القيادية والتوسّع. افتح المصدر وراجع التاريخ قبل استخدام الخبر. عند غياب خبر موثوق تظهر مسودة من دون خبر مع توضيح السبب. تُحفظ النتيجة الإيجابية حتى سبعة أيام، والبحث بلا نتائج ست ساعات.

مرجع التكامل: https://developers.openai.com/api/docs/models/gpt-6-luna

اسم السر في GitHub Actions هو OPEN_AI_API ويُنقل باسم OPENAI_API_KEY إلى الخادم فقط. يمكن تغيير النموذج عبر OPENAI_MODEL. يتحقق اختبار النشر بطلب قصير من الخادم من دون استخدام بيانات العملاء.

### التشغيل اليومي للمندوبين

- افتح **Ask Talentera** واختر سؤالًا أو اكتبه بالعربي أو بالإنجليزي. كل حساب له خمس محاولات يوميًا بتوقيت الرياض، بما فيها طلبات الذكاء الاصطناعي اللي لم يكتمل ردها. تغيير المندوب المعروض لا يغيّر رصيد المدير. الأسئلة الجاهزة لا تستهلك رصيدًا قبل الضغط على **Ask AI**. راجع تاريخ الأرقام الظاهر أسفل الإجابة.
- في **Worklist**، راجع تعريب الاسم ونبرة المسودة قبل الإرسال. لو مفيش شهادة مناسبة للمنتج والقطاع، استخدم المثال العملي من غير نسبته لعميل.
- بعد تسجيل المكالمة الأولى من غير رد، راجع الإيميل ثم واتساب، وبعدها المكالمة الثانية ثم لينكدإن ثم المكالمة الثالثة. كل مكالمة جديدة بتبدأ من مقسم. تأكيد فتح التطبيق لا يُسجّل إرسالًا. سجّل الرسالة بعد إرسالها فعلًا. عند وصول رد اضغط **Reply received · pause**. التوقف مرتبط بالتاسك والشخص والرقم.
- بعد ثلاث مكالمات غير ناجحة مسجّلة في المسار، افتح **Get another contact** قبل إغلاق التاسك. اختيار **Wrong number** يتحقق فورًا من البدائل الموجودة على HubSpot. لو مفيش بديل آمن، يمكن إنشاء تاسك بحث. راجع الاختيار واضغط **Confirm new HubSpot task**. تظل المهمة الأصلية مفتوحة لحين تأكيد إغلاقها.
- **Review email** يفحص عنوان المستلم باستخدام MillionVerifier. إرسال Gmail من الداشبورد يتطلب نتيجة سليمة وسارية. نتيجة التحقق محفوظة على الخادم لكل عنوان، وصلاحيتها للعناوين السليمة سبعة أيام. لا يتم إرسال إيميل بمجرد الفحص. عند فتح Gmail في نافذة مستقلة، راجع أي تغيير يدوي للمستلم قبل الإرسال.
- دانيال يختار **Continue with Bayt** أو **Continue with Talentera** حسب عنوان Google الأساسي. يظهر **Continue with Evalufy** عند تفعيل تطبيق Google مستقل للحساب المعتمد. لو الإيميل مجرد اسم مستعار، اختار الشركة اللي فيها حساب Google الأساسي.
- تسجيل الدخول يفتح نفس قائمة شغل دانيال فقط. ربط Gmail للإرسال خطوة مستقلة. تقويمات إتاحة المبيعات تفضل على Talentera وBayt. اختيار **Check availability** لا يحتاج ربط تقويم المندوب أو إيميل مدعو.
- بسام له **Performance** فقط في مساحة الفريق. عبدالله يفتح **Assign** ثم **Lead inventory** لمقارنة المخزون، ويختار **Suggest balance** ثم يراجع الشركات كاملة. الاقتراح مبدئي. فحص الشركة يراجع المكالمات والأنشطة والملكية وكل المهام المفتوحة، ويستبعد الشركة كلها عند وجود متابعة أو محاولة تواصل أو بيانات غير مؤكدة. لا يحصل نقل قبل التأكيد.

### الشغل من شاشة واحدة

- **Worklist** بيحمّل باقي الصفحات تلقائيًا. البحث والدولة ونوع التاسك بيشتغلوا على كل اللي اتحمّل في التبويب. لو ظاهر **Loading more** استنى اكتمال التحميل قبل ما تحكم إن مفيش نتائج. لو ظهر تحذير بوجود قائمة ناقصة، اضغط **Refresh**.
- **Outreach** بيعرض الجاهز لليوم، والمواعيد اللي لسه مجتش في **Scheduled**. **Next task** بيسيب التاسك مفتوحة. تقدر ترجع للي تخطيته من **Return to skipped**. المؤشر بيحسب اللي اتقفل واللي اتنقل خارج القائمة كل واحد لوحده في الجلسة الحالية.
- **Mark done in HubSpot** بيحتاج تأكيد. لو هتأجّل، اختار **Reschedule** ثم **In a week** لأسبوع من النهارده أو حدّد يوم وساعة بتوقيت الرياض. راجع الوقت قبل التأكيد. التعديل في الوضع المباشر يخص التاسك المختارة فقط. لو HubSpot ما أكّدش التغيير، راجع السجل قبل المحاولة تاني.
- **Online leads** بيعرض جهات الاتصال اللي مصدرها أونلاين والمملوكة للمندوب من غير مكالمة متصلة في سجل الشخص. بيستبعد غير المؤهلين والعملاء الحاليين والمحظورين، وبيخفي الرقم اللي اتسجّل غلط في نتيجة البحث، وبيوضّح عدد السجلات اللي تاريخها ناقص. **Open task** بيفتح المهمة المرتبطة لو موجودة. **Check more contacts** بيكمّل الفحص من آخر نقطة.
- في الوضع المباشر، فتح أول قناة مكتوبة لعميل متاح بيجهّز عنوان الإيميل ونصه وواتساب ولينكدإن في طلب واحد لكل لغة عند تفعيل AI. اختيار الدولة بيحدد اللهجة العربية تلقائيًا في الأسواق المدعومة. اختار **English** أو **Arabic** لتغيير اللغة. **New angle** بيطلب زاوية تانية، و**Find news & draft** بيبحث عن خبر. راجع المصدر قبل ما تستخدمه. **Local draft** معناها مسودة محلية محتاجة مراجعة.
- **Open WhatsApp** بيفتح الرقم مع آخر نسخة من النص بعد مراجعة بيانات الاتصال. فعّل تأكيد الموافقة فقط لو العميل وافق بالفعل. بعد الإرسال في واتساب اتأكد من النص واضغط **I sent it · Log in HubSpot**. لو ما بعتّش اختار **Not sent**.
- عبدالله يختار المندوب في **View as** ويفتح **Email** ثم **Abdullah · My Gmail** ويربط حساب الشغل من تبويب Google. يرجع لنفس التاسك ويتأكد من **From** والتوقيع والمستلم في شاشة المراجعة. ده يشتغل حتى لو المندوب ما ربطش إيميله. الإرسال بعنوان المندوب محتاج ربطه وتفويضه. فتح شاشة المراجعة ما بيبعتش الرسالة.
