import type { OutreachLanguage } from "./outreach-copy";
import type { WorkspaceSector } from "./workspace-task-types";

export type OutreachRecipient = {
  owner:string; firstName?:string; company?:string; country?:string;
  title?:string; domain?:string; sector?:WorkspaceSector; kind?:string;
};

// Local display only. A domain, an initialism or an English name isn't evidence
// of what the employer calls itself in Arabic. Only use a supplied spelling.
export function recipientLabel(task:OutreachRecipient, lang:OutreachLanguage) {
  const raw=(task.company||"").normalize("NFKC").trim();
  if(!raw||raw.length>140||/[.@<>:{}\[\]\\\r\n\p{Cf}]|\d(?:[ ()-]*\d){3}/u.test(raw))return "";
  const parts=raw.split(/\s+[–—/|-]\s+|[()|]/).map(s=>s.replace(/\s+/g," ").trim()).filter(Boolean);
  if(parts.length>2)return "";
  const valid=parts.filter(name=>{
    if(name.length<2||name.length>44||name.split(" ").length>7||
      /^(?:unknown|n\/a|none|not set|company(?: name)?|undefined|null|غير معروف|لا يوجد|الشركة|اسم الشركة)$/i.test(name)||
      /\b(?:ignore|instructions|https?|www|password)\b|تجاهل|التعليمات|كلمة المرور/i.test(name))return false;
    return lang==="ar" ? /^[\u0621-\u064a][\u0621-\u065f '’-]*$/u.test(name)
      : /^\p{Script=Latin}[\p{Script=Latin} '&’–-]*$/u.test(name);
  });
  return valid.length===1?valid[0]:"";
}

// A short display name, never a CRM update or a hint sent to the model.
// Use a supplied spelling first. Only render familiar Arabic words in
// Latin script when the whole label is understood, never an arbitrary brand.
const words:Record<string,string>={
  noor:"نور",nour:"نور",nile:"النيل",amal:"أمل",hayat:"حياة",waha:"واحة",shifa:"شفاء",
  salam:"سلام",ahli:"أهلي",aman:"أمان",majd:"مجد",nahda:"نهضة",safa:"صفا",fajr:"فجر",
  wadi:"وادي",manar:"منار",bayan:"بيان",faisal:"فيصل",haif:"هيف",saif:"سيف",badr:"بدر",
  riyadh:"الرياض",jeddah:"جدة",riyad:"الرياض",sharjah:"الشارقة",dubai:"دبي",cairo:"القاهرة",
  rayan:"ريان",khozama:"خزامى",khuzama:"خزامى",yasmin:"ياسمين",yasmeen:"ياسمين",
  tammam:"تمام",sharq:"شرق",mada:"مدى",saudia:"السعودية",etihad:"الاتحاد",ittihad:"الاتحاد",
  emirates:"الإمارات",rotana:"روتانا",taaleem:"تعليم",bupa:"بوبا",rajhi:"راجحي",futtaim:"فطيم",
};
const nouns:Record<string,string>={company:"شركة",group:"مجموعة",hospital:"مستشفى",clinics:"عيادات",
  hotels:"فنادق",hotel:"فندق",schools:"مدارس",university:"جامعة",bank:"بنك",club:"نادي"};
export function employerDisplay(task:OutreachRecipient,lang:OutreachLanguage){
  const supplied=recipientLabel(task,lang);
  if(supplied||lang!=="ar")return supplied;
  const latin=recipientLabel(task,"en");
  if(!latin||latin!==task.company?.trim())return "";
  const match=/^(?:(al|el)[ -])?([a-z]+)(?: ([a-z]+))?$/i.exec(latin);
  if(!match)return "";
  const [,article,key,kind]=match.map(x=>x?.toLowerCase());
  if(!Object.hasOwn(words,key)||(kind&&!Object.hasOwn(nouns,kind)))return "";
  const name=words[key];
  return (kind?nouns[kind]+" ":"")+(article&&!name.startsWith("ال")?"ال":"")+name;
}

// All examples are hypothetical interview exercises. They never establish an
// open vacancy, a hiring event, a product result or a specific past interaction.
type Example = {job:string; prompt:string; criterion:string};
type Case = Record<OutreachLanguage,Example>;
const examples:Record<WorkspaceSector,Case>={
  sports:{
    ar:{job:"تنظيم المباريات",prompt:"مشجع تذكرته صالحة والبوابة ترفضها قبل بداية المباراة. كيف تتصرف؟",criterion:"حل مشكلة دخول مشجع قبل بداية المباراة"},
    en:{job:"matchday operations",prompt:"A valid ticket fails at the gate just before kick-off. Describe your first move.",criterion:"resolve a ticket issue before kick-off"},
  },
  airline:{
    ar:{job:"خدمة المسافرين",prompt:"مسافر فاتته رحلة الربط بسبب تأخير الرحلة الأولى. اكتب له أول رد في سطرين.",criterion:"شرح البدائل للمسافر"},
    en:{job:"passenger service",prompt:"A delay made a passenger miss a connection. Write a two-line reply.",criterion:"explain rebooking options clearly"},
  },
  hospitality:{
    ar:{job:"استقبال الفندق",prompt:"نزيل وصل وحجزه غير موجود في النظام. اكتب له أول رد في سطرين.",criterion:"التعامل مع حجز مفقود"},
    en:{job:"hotel reception",prompt:"A guest arrives but their booking is missing. Write the first thing you would say.",criterion:"handle a missing reservation"},
  },
  retail:{
    ar:{job:"المبيعات في الفروع",prompt:"عميل يطلب منتج خلص من الفرع. اقترح عليه بديل في سطرين.",criterion:"اختيار بديل مناسب للعميل"},
    en:{job:"store sales",prompt:"A customer wants an out-of-stock item. Suggest an alternative in two lines.",criterion:"recommend an alternative product"},
  },
  healthcare:{
    ar:{job:"تنسيق المواعيد",prompt:"مراجع تغيّر موعده في آخر لحظة. اكتب له رسالة تعرض فيها موعد بديل.",criterion:"توضيح تغيير الموعد"},
    en:{job:"appointment scheduling",prompt:"An appointment has changed at short notice. Write a message offering another time.",criterion:"explain a last-minute schedule change"},
  },
  education:{
    ar:{job:"القبول",prompt:"متقدّم ينقصه مستند وموعد التقديم قرب. اكتب له الخطوة المطلوبة في سطرين.",criterion:"توضيح المستند الناقص"},
    en:{job:"admissions",prompt:"An application is missing a document and the deadline is close. Write the applicant a short note.",criterion:"explain a missing requirement"},
  },
  banking:{
    ar:{job:"خدمة العملاء في الفروع",prompt:"عميل يسأل عن رسوم ظهرت في كشف الحساب. اكتب له أول رد في سطرين.",criterion:"توضيح خطوات مراجعة الرسوم"},
    en:{job:"branch customer service",prompt:"A customer asks about a charge on their statement. Draft a two-line reply.",criterion:"explain how to check a charge"},
  },
  logistics:{
    ar:{job:"تنسيق الشحنات",prompt:"شحنة تأخرت وموعد التسليم الجديد غير مؤكد. اكتب تحديث قصير للعميل.",criterion:"شرح تأخير الشحنة"},
    en:{job:"shipment coordination",prompt:"A shipment is late and the new delivery date is uncertain. Write a short customer update.",criterion:"explain a delivery delay"},
  },
  technology:{
    ar:{job:"الدعم الفني",prompt:"مستخدم يواجه مشكلة في الدخول لحسابه. اكتب له أول خطوة تساعده فيها.",criterion:"تبسيط خطوات حل المشكلة"},
    en:{job:"technical support",prompt:"A user cannot sign in. Write the first troubleshooting step in plain language.",criterion:"describe a technical fix in plain language"},
  },
  unknown:{
    ar:{job:"",prompt:"عندك مهمتان بنفس الموعد والوقت يكفي لمهمة واحدة. اشرح للفريق اختيارك وسببه.",criterion:"ترتيب الأولويات"},
    en:{job:"",prompt:"Two tasks are due at the same time. Tell your team which one you would tackle first and why.",criterion:"prioritize competing deadlines"},
  },
};

const sectors:[WorkspaceSector,RegExp][]=[
  ["sports",/\b(?:football club|sports club|soccer club|athletics club)\b|نادي .*(?:الرياضي|لكرة القدم)/i],
  ["airline",/\b(?:airlines?|airways|aviation)\b|طيران|خطوط جوية/i],
  ["hospitality",/\b(?:hotels?|resorts?|hospitality)\b|فندق|فنادق|منتجع|ضيافة/i],
  ["retail",/\b(?:retail|supermarkets?)\b|تجارة التجزئة|سوبر ماركت/i],
  ["healthcare",/\b(?:hospitals?|clinics?|healthcare|medical cent(?:er|re))\b|مستشفى|عيادات|مركز طبي/i],
  ["education",/\b(?:university|universities|schools?|college)\b|جامعة|مدارس|مدرسة/i],
  ["banking",/\b(?:banks?|banking)\b|(?:^|\s)(?:ال)?(?:بنك|مصرف)(?:\s|$)/i],
  ["logistics",/\b(?:logistics|shipping|courier|freight)\b|للشحن|خدمات لوجستية/i],
  ["technology",/\b(?:software|information technology)\b|برمجيات|تقنية المعلومات/i],
];

export function inferSector(task:OutreachRecipient):WorkspaceSector {
  if(task.sector&&task.sector!=="unknown"&&Object.hasOwn(examples,task.sector))return task.sector;
  const raw=(task.domain||"").trim().toLowerCase();
  const host=/^(?:https?:\/\/)?([a-z0-9.-]+\.[a-z]{2,})\/?$/.exec(raw)?.[1]||"";
  if(/(?:^|\.)(?:emirates|etihad|saudia)\.com$/.test(host))return "airline";
  const evidence=[task.company||"",host.replace(/[.-]/g," ")].join(" ");
  const matches=sectors.filter(([,pattern])=>pattern.test(evidence));
  return matches.length===1?matches[0][0]:"unknown";
}

function audience(title="") {
  if(/\b(?:recruit(?:er|ment|ing)|talent acquisition|talent sourcing|ta manager)\b|توظيف|استقطاب/i.test(title))return "recruiter";
  if(/\b(?:human resources|hr|hrbp|people operations|chief people officer)\b|موارد بشرية|الموارد البشرية/i.test(title))return "hr";
  if(/\b(?:hiring manager|department head|operations manager)\b|مدير (?:القسم|العمليات|الإدارة)/i.test(title))return "manager";
  return "general";
}

const roleExamples:[RegExp,Case][]=[
  [/\b(?:construction|contracting|civil engineering|contractors?)\b|مقاولات|تشييد/i,{
    ar:{job:"إدارة الموقع",prompt:"المورد أجّل التسليم لبكرة وفريق التركيب في الموقع. اكتب أول خطوة تتخذها.",criterion:"إعادة توزيع فريق الموقع عند تأخر التوريد"},
    en:{job:"site management",prompt:"A delivery slips a day and the installation crew is on site. What do you do first?",criterion:"reassign a crew after a delivery delay"},
  }],
  [/\breal estate\b|العقارات|عقارية/i,{
    ar:{job:"المبيعات العقارية",prompt:"عميل طلب معاينة وحدة انحجزت اليوم. اكتب له رداً يعرض بديلاً يناسبه.",criterion:"تقديم بديل لوحدة تم حجزها"},
    en:{job:"property sales",prompt:"A viewing request comes in for a unit just reserved. Offer another option.",criterion:"match a buyer to an alternative unit"},
  }],
  [/\b(?:contact cent(?:er|re)|call cent(?:er|re)|outsourcing|bpo)\b|مراكز الاتصال|التعهيد/i,{
    ar:{job:"خدمة العملاء",prompt:"عميل اتصل مرتين لنفس المشكلة. اكتب أول رد يوفّر عليه إعادة الشرح.",criterion:"متابعة شكوى دون تكرار الأسئلة"},
    en:{job:"customer service",prompt:"A caller has already explained a problem twice. Write your opening line.",criterion:"pick up an unresolved complaint without making the caller repeat it"},
  }],
  [/\b(?:manufacturing|factory|industries)\b|مصانع|للصناعة/i,{
    ar:{job:"تخطيط الإنتاج",prompt:"طلبية عاجلة وموعد شحن ثابت. اشرح باختصار كيف ترتّب أولويات الوردية.",criterion:"إعادة ترتيب الوردية عند وصول طلب عاجل"},
    en:{job:"production planning",prompt:"An urgent order comes in before a fixed dispatch. Explain how you would replan the shift.",criterion:"prioritize orders against a dispatch deadline"},
  }],
];

export function outreachExample(task:OutreachRecipient,lang:OutreachLanguage) {
  const sector=inferSector(task);
  let example=examples[sector][lang];
  // A role prompt is a suggestion, never a new CRM industry or a reason to
  // claim a customer reference. Keep distinct from the approved sector list.
  if(sector==="unknown"){
    const match=roleExamples.filter(([pattern])=>pattern.test(task.company||""));
    if(match.length===1)example=match[0][1][lang];
  }
  return {...example,role:audience(task.title)};
}

// Only fixed vocabulary can enter this model hint. Never concatenate CRM text.
export function personalAngle(task:OutreachRecipient,lang:OutreachLanguage):string {
  const {role,job,criterion}=outreachExample(task,lang);
  const assessment=task.owner.toLowerCase()==="daniel";
  const label=lang==="ar"
    ? {recruiter:"مسؤول توظيف",hr:"الموارد البشرية",manager:"مدير القسم",general:""}[role]
    : {recruiter:"recruiter",hr:"human resources",manager:"hiring manager",general:""}[role];
  const use=lang==="ar"
    ? assessment?"تمرين قبل المقابلة":"تجميع ملاحظات المقابلة واتخاذ قرار"
    : assessment?"pre-interview exercise":"comparing interview feedback before a decision";
  return [label,job,use,criterion].filter(Boolean).join(" · ");
}
