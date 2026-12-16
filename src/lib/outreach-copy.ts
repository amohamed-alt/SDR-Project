import {privateBriefText} from "./private-brief.ts";
import {safeLinkedInProfileUrl} from "./linkedin-profile.ts";
import { contactName } from "./outreach-names.ts";
export { contactName } from "./outreach-names.ts";
import { industryExample } from "./outreach-stories.ts";
import { normalizeCountry } from "./country-normalization.ts";
import { outreachExample, employerDisplay, type OutreachRecipient } from "./outreach-personal.ts";
export { recipientLabel, personalAngle } from "./outreach-personal.ts";

export type OutreachLanguage = "ar" | "en";
export type Channel = "call" | "email" | "whatsapp" | "linkedin";
export type DraftSet = Record<Channel | "subject",string>;
export const CALL_TARGET = 75;
export const WORK_DAYS = 22;
export const MONTH_TARGET = CALL_TARGET*WORK_DAYS;
const title=(s:string)=>s.slice(0,1).toUpperCase()+s.slice(1);
export function repLabel(owner:string,lang:OutreachLanguage) {
  const key=owner.toLowerCase();
  return lang==="ar"?contactName(key==="manager"?"abdullah":key,"ar")||"عبدالله":["manager","abdallah"].includes(key)?"Abdullah":title(key);
}
export function repBrand(owner:string,lang:OutreachLanguage) {
  return owner.toLowerCase()==="daniel"?(lang==="ar"?"إيفاليوفاي":"Evalufy"):(lang==="ar"?"تالنتيرا":"Talentera");
}

// Switch only an app-written introduction or the exact trailing signature.
// The owner still determines the product. A prospect may share the sender's
// first name, and an edited message must not get a new footer by surprise.
export function withSender(draft:DraftSet,owner:string,lang:OutreachLanguage,sender:"abdullah"|"rep"):DraftSet {
  const rep=repLabel(owner,lang),manager=repLabel("manager",lang),brand=repBrand(owner,lang);
  const [from,to]=sender==="abdullah"?[rep,manager]:[manager,rep];
  const intro=(text:string)=>{
    const prefixes=lang==="ar"?["، معك ","، أنا "]:[", it’s ",", "];
    const suffixes=lang==="ar"?[" من "+brand+". "]:[" from "+brand+" here. "," here from "+brand+". "," from "+brand+". "];
    for(const prefix of prefixes)for(const suffix of suffixes){
      const marker=prefix+from+suffix;
      const at=text.indexOf(marker);
      if(at>0&&at<80&&!text.slice(0,at).includes("\n"))return text.replace(marker,prefix+to+suffix);
    }
    return text;
  };
  let email=draft.email;
  for(const nl of ["\n","\r\n"]){
    const end=nl+from+nl+brand;
    if(email.endsWith(end))email=email.slice(0,-end.length)+nl+to+nl+brand;
  }
  return {...draft,email,call:intro(draft.call),whatsapp:intro(draft.whatsapp),linkedin:intro(draft.linkedin)};
}
export function marketCode(country="") {
  const c=normalizeCountry(country).toLowerCase();
  return (Object.entries({SA:["sa","ksa","saudi arabia","السعودية","المملكة العربية السعودية"],EG:["eg","egypt","مصر"],AE:["ae","uae","united arab emirates","الإمارات"],KW:["kw","kuwait","الكويت"],QA:["qa","qatar","قطر"],BH:["bh","bahrain","البحرين"],OM:["om","oman","عمان"],LB:["lb","lebanon","لبنان"],JO:["jo","jordan","الأردن"]}).find(([,vals])=>vals.includes(c))?.[0])||"OTHER";
}
export function greeting(task:OutreachRecipient,lang:OutreachLanguage,channel:Channel){
  const raw=task.firstName||"", name=contactName(raw,lang);
  const n=name?" "+name:"",market=marketCode(task.country);
  if(lang==="en")return "Hi"+n+",";
  if(channel==="whatsapp"&&market==="SA"){
    const honorific=/^(?:Dr\.?|د\.?|الدكتور|الدكتورة)\s/i.test(raw)?"د. ":
      /^(?:Ms\.?|Mrs\.?|الأستاذة|أستاذة)\s/i.test(raw)||/^(?:سارة|سلمى|نورة|هند|ريم|مريم|مها|دينا|ليلى|فاطمة|نوف|هبة|ندى|أسماء|منال|هلا|عبير|شهد|حصة|نهلة|رنا|منى|هدى|لينا|رشا)$/.test(name)?"أستاذة ":
      /^(?:Mr\.?|الأستاذ|أستاذ)\s/i.test(raw)||/^(?:سعود|محمد|أحمد|عبدالله|عبدالعزيز|عبدالرحمن|خالد|فهد|فيصل|عمر|تركي|سلطان|سلمان|نايف|خليل|ماجد|سعيد|نواف|وليد|حمد|علي|يوسف|بدر|سعد|حسين|طارق|صالح|إبراهيم|ناصر)$/.test(name)?"أستاذ ":"";
    return "السلام عليكم"+(name?" "+honorific+name:"")+"،";
  }
  return (["SA","AE","KW","QA","BH","OM"].includes(market)?"هلا":market==="EG"?"أهلاً":"مرحباً")+n+"،";
}

// Vary the invitation locally without changing a shared, privacy-safe prompt
// for two people with the same role at the same employer.
export function invitation(task:OutreachRecipient,lang:OutreachLanguage,channel:"email"|"whatsapp"|"linkedin"){
  const ar=lang==="ar",market=marketCode(task.country),eg=market==="EG",gulf=["SA","AE","KW","QA","BH","OM"].includes(market);
  const assessment=task.owner==="daniel";
  const {role}=outreachExample(task,lang);
  const alternate=Array.from([task.firstName,task.company,channel,task.kind].join("|")).reduce((sum,c)=>sum+c.charCodeAt(0),0)%2===0;
  if(!ar){
    if(channel==="linkedin")return assessment?"Open to comparing two sample answers in 10 minutes?":"Could I show you a sample shortlist in 10 minutes?";
    if(channel==="whatsapp")return alternate?"Worth trying that together for 10 minutes this week?":"Could we walk through one example in 10 minutes?";
    return assessment?"Could we spend 10 minutes comparing two sample answers before deciding whom to interview?":
      role==="hr"?"Could I take 10 minutes to show you where decisions stall on a sample shortlist?":
      "Could I walk you through a sample shortlist in 10 minutes this week?";
  }
  if(channel==="linkedin")return assessment?(eg?"ينفع نقارن إجابتين سوا في عشر دقايق؟":"يناسبك نقارن إجابتين في عشر دقايق؟"):
    (eg?"ينفع أوريك شكل القائمة في عشر دقايق؟":"يناسبك أعرض لك القائمة في عشر دقايق؟");
  if(channel==="whatsapp"){
    if(eg)return alternate?"ينفع نجرّبها سوا في عشر دقايق الأسبوع ده؟":"إيه رأيك نشوف مثال سوا في عشر دقايق؟";
    if(market==="QA")return assessment?"يناسبك ناخذ عشر دقايق هالأسبوع ونشوف شنو يفرّق بين ردّين؟":"عندك عشر دقايق هالأسبوع نشوف منو يتابع مع المرشّح؟";
    if(market==="AE")return assessment?"شو رايك نقارن ردّين في عشر دقايق هالأسبوع؟":"شو رايك نشوف مثال على القائمة في عشر دقايق؟";
    if(market==="SA")return assessment?"ودّك نقارن ردّين سوا في عشر دقايق هالأسبوع؟":"ودّك نشوف شكل القائمة في عشر دقايق هالأسبوع؟";
    if(gulf)return alternate?"يناسبك نجرّبها سوا في عشر دقايق هالأسبوع؟":"عندك عشر دقايق هالأسبوع نشوف مثال سوا؟";
    return "ممكن نراجع مثال مع بعض في عشر دقايق هالأسبوع؟";
  }
  const demo=assessment?(role==="hr"?"نقارن إجابتين بنفس معيار التقييم":"نقارن إجابتين ونختار مين يستاهل مقابلة"):
    role==="manager"?"نجرّب إرسال قرار المقابلة لفريق التوظيف":
    eg?"نشوف شكل القرار ده جنب اسم المرشح":"نشوف كيف يظهر القرار بجانب اسم المرشح";
  return (eg?"ينفع ناخد عشر دقايق الأسبوع ده ":gulf?"يناسبك ناخذ عشر دقايق هالأسبوع ":"ممكن نخصّص عشر دقائق هذا الأسبوع ")+demo+"؟";
}

export function templates(x:OutreachRecipient,lang:OutreachLanguage):DraftSet {
  const sender=repLabel(x.owner,lang),brand=repBrand(x.owner,lang);
  const company=employerDisplay(x,lang);
  const {job,prompt,criterion,role}=outreachExample(x,lang);
  const ar=lang==="ar",assessment=x.owner.toLowerCase()==="daniel",market=marketCode(x.country);
  const eg=market==="EG",ae=market==="AE",sa=market==="SA";
  const at=company?(ar?" في ":" at ")+company:"";
  const angle=industryExample(x);
  const proof=angle?.proof?.[lang];
  const scene=prompt.split(/[.؟?]/u)[0].trim();
  const intro=(channel:Channel)=>greeting(x,lang,channel)+" "+(ar?(eg?"أنا ":"معك ")+sender+" من "+brand:
    channel==="call"?"it’s "+sender+" from "+brand:sender+" here from "+brand)+". ";
  const email=(example:string)=>[greeting(x,lang,"email"),example,proof,invitation(x,lang,"email"),sender+"\n"+brand].filter(Boolean).join("\n\n");
  const message=(k:"whatsapp"|"linkedin",line:string)=>intro(k)+line+" "+invitation(x,lang,k);
  if(!ar) {
    const position=job?job+" ":"";
    const person=(/^[aeiou]/.test(position)?"an ":"a ")+position+"candidate"+at;
    const shortlist="the "+position+"shortlist"+at;
    if(assessment) {
      const point=role==="manager"?"before you choose whom to interview":role==="recruiter"?"while shortlisting":
        role==="hr"?"with one shared scoring rule":"before interviews";
      return {
        call:intro("call")+"Imagine giving two "+position+"candidates"+at+" this case. “"+scene+".” What would you want to hear in the first reply?",
        subject:job?"Two "+job+" replies, one interview":"The tie-breaker between two CVs"+at,
        email:email("If two "+position+"candidates"+at+" look equally strong on paper, I’d give both the same task.\n\n“"+prompt+"”\n\nYou could compare how they "+criterion+" "+point+"."),
        whatsapp:message("whatsapp","For "+person+", a short reply could show how they "+criterion+" "+point+"."),
        linkedin:message("linkedin","I’d like to share a way to check how "+position+"applicants"+at+" "+criterion+"."),
      };
    }
    const decision=role==="recruiter"?"which hiring managers still owe you feedback":
      role==="manager"?"which names you want the recruiter to invite":
      role==="hr"?"which decisions are holding up interviews":"who should follow up on each name";
    return {
      call:intro("call")+"If two managers disagree on "+person+", which detail would help you decide whose feedback to follow?",
      subject:job?"Two opinions on one "+job+" candidate":"One candidate, two hiring decisions"+at,
      email:email("Suppose two people interview "+person+". One is confident the candidate can "+criterion+". The other wants another example.\n\nPutting both notes next to the name on the shortlist would show "+decision+"."),
      whatsapp:message("whatsapp","One column on "+shortlist+" could show "+decision+"."),
      linkedin:message("linkedin","I’d like to share a way to keep feedback on "+position+"candidates"+at+" with the next interviewer."),
    };
  }
  const forRole=job?" ل"+job.replace(/^ال/,"ل"):"";
  const person="مرشح"+forRole+at;
  const review=eg?"وإنتوا بتراجعوا ":ae?"يوم تراجعون ":sa?"إذا راجعتوا ":"لما تراجعون ";
  const list="قائمة مرشحين"+forRole+at;
  if(assessment){
    const training=/\b(?:training|learning and development|l&d)\b|تدريب/i.test(x.title||"");
    const reception=training&&job==="استقبال الفندق";
    const compare=eg?"لو قدامك سيرتين شبه بعض":"لو عندك سيرتين متشابهتين";
    const stage=role==="recruiter"?"وقت الفرز":role==="manager"?"قبل اختيار المرشحين للمقابلة":
      role==="hr"?"بنفس المعيار لكل المرشحين":"قبل المقابلة";
    return {
      call:intro("call")+"لو عرضت على "+person+(eg?" الموقف ده":" هالموقف")+" «"+scene+"». "+
        (eg?"إيه أول حاجة في ردّه تخليك تختاره للمقابلة؟":(sa?"وش":ae?"شو":market==="QA"||market==="KW"?"شنو":"إيش")+" أول شي في ردّه يخليك تختاره للمقابلة؟"),
      subject:"أول رد من مرشح"+(job?forRole:" قبل المقابلة")+at,
      email:email(compare+forRole+at+(eg?"، جرّبوا تبعتوا للاتنين نفس الموقف.":"، ممكن تعرضون نفس الموقف على المرشحين.")+
        "\n\n«"+prompt+"»\n\n"+(eg?"كده هتشوفوا الفرق في ":ae?"من الرد يبان شو يميّز كل مرشح في ":sa?"من الرد يبان وش يميّز كل مرشح في ":"من الرد يبان الفرق في ")+criterion+" "+stage+"."),
      whatsapp:message("whatsapp",compare+forRole+at+"، "+(eg?"رد قصير على موقف من الشغل يبيّن لك الفرق في ":"رد قصير على موقف من العمل يبيّن لك الفرق في ")+criterion+" "+stage+"."),
      linkedin:message("linkedin",reception?(eg?
        "عندي تمرين لفريق التدريب"+at+". نزيل وصل وحجزه مش ظاهر، وأول جملة من كل مرشح هتبيّن مين يطمنه قبل ما يراجع الحجز.":
        "لفريق التدريب"+at+"، لو وصل نزيل وحجزه مو ظاهر، أول جملة من كل مرشح تبيّن مين يطمنه قبل ما يراجع الحجز."):
        (eg?"عندي فكرة لفريق التوظيف":"حبيت أشاركك فكرة لفريق التوظيف")+at+(eg?" تخليكم تشوفوا":" تبيّن لكم")+" مهارة المرشح في "+criterion+" قبل المقابلة."),
    };
  }
  const next=role==="recruiter"?(eg?"ممكن تعرفوا من أول نظرة مين لسه مستني رد مدير القسم":"ممكن تعرفون من أول نظرة مين باقي ينتظر رد مدير القسم"):
    role==="manager"?(eg?"ممكن فريق التوظيف يشوف اختياركم فورًا ويبعت الدعوة":"ممكن يشوف فريق التوظيف اختياركم فورًا ويرسل الدعوة"):
    role==="hr"?(eg?"ممكن تعرفوا أنهي مقابلات واقفة على قرار":"ممكن تعرفون أي مقابلات تنتظر قرار"):
    (eg?"ممكن يظهر جنب كل اسم مين عليه الخطوة الجاية":"ممكن يظهر بجانب كل اسم مين مسؤول عن الخطوة الجاية");
  const feedback=eg?"لو مدير القسم طلب حد تاني بعد مقابلة "+person+"، كلمة «مرفوض» لوحدها مش هتوضح السبب.":
    "لو طلب مدير القسم اسم ثاني بعد مقابلة "+person+"، كلمة «مرفوض» ما توضّح لك السبب.";
  const example=eg?"لو المدير كتب ملاحظة عن "+criterion+" جنب اسم المرشح، الفريق هيعرف يركّز على إيه في الترشيح الجاي.":
    "لو كتب المدير ملاحظة عن "+criterion+" بجانب اسم المرشح، الفريق بيعرف وش يركّز عليه في الترشيح الجاي.";
  return {
    call:intro("call")+review+list+(eg?"، مين بيتابع الأسماء اللي لسه ما اتاخدش فيها قرار؟":"، مين يتابع الأسماء اللي ما صدر فيها قرار؟"),
    subject:"ملاحظات المقابلة"+forRole+at,
    email:email(feedback+"\n\n"+example.replace("وش",ae?"شو":sa?"وش":"إيش")),
    whatsapp:message("whatsapp",role==="hr"&&(sa||eg)?
      (eg?"لو مدير القسم"+at+" رجّع لك قائمة مرشحين"+forRole+" بكلمة «مرفوض»، هوريك إزاي تطلب منه سبب واحد يغيّر الترشيحات الجاية.":
        "لو رجّع لك مدير القسم"+at+" قائمة الترشيحات"+forRole+" وقال «نبغى أسماء ثانية»، عندي طريقة تخلي سبب الرفض واضح قبل ما تبدأ الفرز من جديد."):
      review+list+"، "+next+"."),
    linkedin:message("linkedin",(eg?"عندي فكرة لفريق التوظيف":"حبيت أشارك فريق التوظيف")+at+(eg?" تخلي":" فكرة تخلي")+" ملاحظات مقابلات "+(job||"المرشحين")+" توصل للي بيقابل المرشح بعدكم."),
  };
}
export function channelUrl(channel:Channel,x:{phone:string;email:string;linkedin:string;emailOptOut:boolean;whatsappOptIn:boolean;doNotContact:boolean;workspaceChannels?:import("./channel-preferences").ChannelStops;whatsappDeclined?:boolean},draft:DraftSet){
  if(x.doNotContact||x.workspaceChannels?.[channel]||channel==="whatsapp"&&x.whatsappDeclined||!draft[channel].trim()||channel==="call")return "";
  if(privateBriefText(draft[channel])||channel==="email"&&privateBriefText(draft.subject))return "";
  if(channel==="email"){
    if(x.emailOptOut||!draft.subject.trim()||!/^[a-z0-9._+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(x.email))return "";
    return "mailto:"+x.email+"?subject="+encodeURIComponent(draft.subject.replace(/[\r\n]/g," "))+"&body="+encodeURIComponent(draft.email);
  }
  if(channel==="whatsapp"){
    const phone=x.phone.replace(/[\s().-]/g,"").replace(/^00/,"+");
    return x.whatsappOptIn&&/^\+[1-9]\d{7,14}$/.test(phone)?"https://wa.me/"+phone.slice(1)+"?text="+encodeURIComponent(draft.whatsapp):"";
  }
  // Use the same canonical member profile as the server-side handoff.
  const profile=safeLinkedInProfileUrl(x.linkedin);
  return profile.startsWith("https://www.linkedin.com/in/")?profile+"/":"";
}
