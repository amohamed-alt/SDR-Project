import { normalizeCountry } from "./country-normalization.ts";
import { outreachExample, recipientLabel, type OutreachRecipient } from "./outreach-personal.ts";
export { recipientLabel, personalAngle } from "./outreach-personal.ts";

export type OutreachLanguage = "ar" | "en";
export type Channel = "call" | "email" | "whatsapp" | "linkedin";
export type DraftSet = Record<Channel | "subject",string>;
export const CALL_TARGET = 75;
export const WORK_DAYS = 22;
export const MONTH_TARGET = CALL_TARGET*WORK_DAYS;
const names: Record<string,string>={
  daniel:"دانيال",marita:"ماريتا",ursula:"أورسولا",zein:"زين",abdullah:"عبدالله",abdallah:"عبدالله",saud:"سعود",saoud:"سعود",soud:"سعود",
  nora:"نورة",noura:"نورة",salma:"سلمى",omar:"عمر",ahmed:"أحمد",mohamed:"محمد",mohammad:"محمد",sara:"سارة",sarah:"سارة",
  ali:"علي",reem:"ريم",rana:"رنا",reemah:"ريمة",noor:"نور",hamad:"حمد",fahad:"فهد",khalid:"خالد",manar:"منار",
  maryam:"مريم",maha:"مها",huda:"هدى",faisal:"فيصل",abdulaziz:"عبدالعزيز",fatima:"فاطمة",dana:"دانا",hind:"هند",hani:"هاني",layla:"ليلى"
};
const latin:Record<string,string>={"ا":"a","أ":"a","آ":"a","إ":"i","ب":"b","ت":"t","ث":"th","ج":"j","ح":"h","خ":"kh","د":"d","ذ":"dh","ر":"r","ز":"z","س":"s","ش":"sh","ص":"s","ض":"d","ط":"t","ظ":"z","ع":"a","غ":"gh","ف":"f","ق":"q","ك":"k","ل":"l","م":"m","ن":"n","ه":"h","ة":"a","و":"o","ي":"i","ى":"a","ئ":"i","ؤ":"o"};
const title=(s:string)=>s.slice(0,1).toUpperCase()+s.slice(1);
export function contactName(raw:string,lang:OutreachLanguage) {
  const word=raw.trim().split(/\s+/)[0].normalize("NFC").replace(/[\u064B-\u065F\u0640]/g,"").slice(0,40);
  if (!word) return "";
  if(lang==="ar")return /^[\u0621-\u064A]+$/.test(word)?word:Object.hasOwn(names,word.toLowerCase())?names[word.toLowerCase()]:"";
  if(/^[a-zA-ZÀ-ž'-]+$/.test(word))return title(word);
  if(!/^[\u0621-\u064A]+$/.test(word))return "";
  return title(Object.keys(names).find(k=>names[k]===word) || [...word].map(x=>latin[x]||"").join(""));
}
export function repLabel(owner:string,lang:OutreachLanguage) {
  const key=owner.toLowerCase();
  return lang==="ar"?names[key]||"عبدالله":["manager","abdallah"].includes(key)?"Abdullah":title(key);
}
export function repBrand(owner:string,lang:OutreachLanguage) {
  return owner.toLowerCase()==="daniel"?(lang==="ar"?"إيفاليوفاي":"Evalufy"):(lang==="ar"?"تالنتيرا":"Talentera");
}
export function marketCode(country="") {
  const c=normalizeCountry(country).toLowerCase();
  return (Object.entries({SA:["sa","ksa","saudi arabia","السعودية","المملكة العربية السعودية"],EG:["eg","egypt","مصر"],AE:["ae","uae","united arab emirates","الإمارات"],KW:["kw","kuwait","الكويت"],QA:["qa","qatar","قطر"],BH:["bh","bahrain","البحرين"],OM:["om","oman","عمان"],LB:["lb","lebanon","لبنان"],JO:["jo","jordan","الأردن"]}).find(([,vals])=>vals.includes(c))?.[0])||"OTHER";
}
export function templates(x:OutreachRecipient,lang:OutreachLanguage):DraftSet {
  const name=contactName(x.firstName||"",lang), sender=repLabel(x.owner,lang), brand=repBrand(x.owner,lang);
  const company=recipientLabel(x,lang);
  const {job,prompt,criterion,role}=outreachExample(x,lang);
  const assessment=x.owner.toLowerCase()==="daniel";
  const n=name?" "+name:"",signature="\n\n"+sender+"\n"+brand;
  if(lang==="en") {
    const hi="Hi"+n+",", who=hi+" "+sender+" here from "+brand+". ";
    const intro=hi+" it’s "+sender+" from "+brand+". ";
    const at=company?" at "+company:"";
    const position=job?job+" ":"";
    const shortlist="the "+position+"shortlist"+at;
    const person=(/^[aeiou]/.test(position)?"an ":"a ")+position+"candidate"+at;
    if(assessment) {
      const check=role==="manager"?"what would you ask the recruiter to check":role==="recruiter"?"what would you check before shortlisting":
        role==="hr"?"what would you ask every interviewer to check":"what would you look for in a work sample";
      const compare="two "+position+"candidates"+at;
      return {
        call:intro+"Would you test whether "+person+" can "+criterion+" before the interview or during it?",
        subject:"A short "+position+"exercise"+at,
        email:hi+"\n\nHere’s a short exercise you could give "+compare+" before interviewing them.\n\n“"+prompt+"”\n\nWhat would earn a candidate an interview based on that answer?"+signature,
        whatsapp:who+"If you needed "+person+" who could "+criterion+", "+check+"?",
        linkedin:who+"What would you want to learn about "+person+" from a short work sample?",
      };
    }
    const question=role==="recruiter"?"where do hiring managers leave a decision on each name":
      role==="manager"?"how do you let the recruiter know who to invite":
      role==="hr"?"how do you spot candidates still waiting for a manager’s review":
      "where do you compare notes before deciding who to interview";
    return {
      call:intro+"Who checks that everyone on "+shortlist+" has a next step?",
      subject:"Interview notes"+at,
      email:hi+"\n\nSuppose two people interview "+person+". One is confident the candidate can "+criterion+". The other wants another example.\n\nI’d keep both comments beside the candidate’s name and tag the person who decides what happens next. Who would that be on your team?"+signature,
      whatsapp:who+"When reviewing "+shortlist+", "+question+"?",
      linkedin:who+"Where does your team keep interview notes for "+person+" so the next interviewer can use them?",
    };
  }

  const code=marketCode(x.country);
  const eg=code==="EG",sa=code==="SA",ae=code==="AE",gulf=sa||ae||["KW","QA","OM","BH"].includes(code);
  const hi=(gulf?"هلا":eg?"أهلاً":"مرحباً")+n+"،";
  const who=hi+(eg?" أنا ":" معك ")+sender+" من "+brand+". ";
  const at=company?" في "+company:"";
  const forRole=job?" ل"+job.replace(/^ال/,"ل"):"";
  const person="مرشح"+forRole+at;
  const pair="مرشحين"+forRole+at;
  const what=sa?"وش":ae?"شو":eg?"إيه":"ما";
  if(assessment) {
    const intro=eg?"لو بتقارنوا بين "+pair:ae?"يوم تقارنون بين "+pair:"لو تقارنون بين "+pair;
    const stage=role==="recruiter"?"وقت الفرز":role==="manager"?(eg?"قبل ما تختاروا مين تقابلوا":"قبل ما تختارون مين تقابلون"):
      role==="hr"?"بنفس المعيار لكل المرشحين":"قبل المقابلة";
    const question=eg?"إيه أول حاجة تبصّوا عليها في الإجابة عشان تختاروا مين يكمل للمقابلة؟":
      what+" أول نقطة في الإجابة ترجّح عندكم مرشح على الثاني؟";
    const screening=eg?"إزاي بتختبروا قدرة المرشح على ":"كيف تختبرون قدرة المرشح على ";
    const concrete=eg?"إيه الأهم عندكم في تمرين ترتيب الأولويات، المهمة اللي اختاروها ولا سبب اختيارهم؟":
      what+" الأهم عندكم في تمرين ترتيب الأولويات، المهمة اللي اختاروها أو سبب اختيارهم؟";
    return {
      call:who+(eg?"لو قدامكم ":"لو عندكم ")+person+(eg?"، بتقيّموا إزاي قدرته على ":"، كيف تقيّمون قدرته على ")+criterion+"؟",
      subject:"تمرين قصير"+(job?forRole:" قبل المقابلة")+at,
      email:hi+"\n\n"+intro+(eg?"، ممكن تجرّبوا معاهم نفس التمرين قبل المقابلة.": "، ممكن تعطونهم نفس التمرين قبل المقابلة.")+
        "\n\n«"+prompt+"»\n\n"+question+signature,
      whatsapp:who+intro+"، "+(job||role!=="general"?screening+criterion+" "+stage+"؟":concrete),
      linkedin:who+(eg?"لو بتختاروا ":"لو بتختارون ")+person+"، "+what+" أول مهارة "+(eg?"تحبوا تشوفوها":"ودّكم تشوفونها")+" في تمرين قصير؟",
    };
  }
  const list="قائمة مرشحين"+forRole+at;
  const review=eg?"وإنتوا بتراجعوا ":ae?"يوم تراجعون ":sa?"إذا راجعتوا ":"لما تراجعون ";
  const question=role==="recruiter"?(eg?"رد مدير القسم بيوصلك على كل اسم في نفس القائمة ولا بتجمعه من الرسايل":"رد مدير القسم يوصلك على كل اسم في نفس القائمة ولا تحتاج ترجع للرسائل"):
    role==="manager"?(eg?"بتبلّغوا فريق التوظيف إزاي بمين هيكمل للمقابلة":"كيف تبلّغون فريق التوظيف بمين اخترتوا للمقابلة"):
    role==="hr"?(eg?"بتعرفوا إزاي مين لسه مستني رد مدير القسم":"كيف تعرفون مين باقي ينتظر رد مدير القسم"):
    eg?"بتجمعوا ملاحظات الفريق فين قبل ما تختاروا مين تقابلوا":"وين تجمعون ملاحظات الفريق قبل ما تختارون مين تقابلون";
  const feedback=eg?"لو مدير القسم قال لك «خلّينا نشوف حد تاني» بعد مقابلة "+person+"، بتعرف منين إيه اللي كان ناقصه؟":
    "لو قال لك مدير القسم «خلّنا نشوف غيره» بعد مقابلة "+person+"، هل يوصلك سبب القرار مع الرد؟";
  const example=eg?"ممكن يكتب ملاحظة واحدة جنب اسم المرشح عن "+criterion+". كده اللي بيرشّح الاسم الجاي هيعرف يركّز على إيه.":
    "مثلاً، يكتب المدير ملاحظة جنب اسم المرشح عن "+criterion+". كذا تكون النقطة اللي تحتاج تركز عليها في الترشيح الجاي واضحة من نفس القائمة.";
  return {
    call:who+review+list+(eg?"، مين بيتابع الأسماء اللي لسه ما اتاخدش فيها قرار؟":"، مين يتابع الأسماء اللي ما صدر فيها قرار؟"),
    subject:"ملاحظات المقابلة"+forRole+at,
    email:hi+"\n\n"+feedback+"\n\n"+example+signature,
    whatsapp:who+review+list+"، "+question+"؟",
    linkedin:who+"لو قابلتوا "+person+(eg?"، إيه من ملاحظاتكم بيوصل للي هيقابله بعدكم؟":"، "+what+" أهم ملاحظة توصل للي بيقابله بعدكم؟"),
  };
}
export function channelUrl(channel:Channel,x:{phone:string;email:string;linkedin:string;emailOptOut:boolean;whatsappOptIn:boolean;doNotContact:boolean},draft:DraftSet){
  if(x.doNotContact||!draft[channel].trim()||channel==="call")return "";
  if(channel==="email"){
    if(x.emailOptOut||!draft.subject.trim()||!/^[a-z0-9._+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(x.email))return "";
    return "mailto:"+x.email+"?subject="+encodeURIComponent(draft.subject.replace(/[\r\n]/g," "))+"&body="+encodeURIComponent(draft.email);
  }
  if(channel==="whatsapp"){
    const phone=x.phone.replace(/[\s().-]/g,"").replace(/^00/,"+");
    return x.whatsappOptIn&&/^\+[1-9]\d{7,14}$/.test(phone)?"https://wa.me/"+phone.slice(1)+"?text="+encodeURIComponent(draft.whatsapp):"";
  }
  const match=x.linkedin.trim().match(/^(?:https?:\/\/)?(?:(?:www|[a-z]{2})\.)?linkedin\.com\/in\/([\p{L}\p{N}_-]+)\/?(?:[?#].*)?$/iu);
  return match?"https://www.linkedin.com/in/"+encodeURIComponent(match[1])+"/":"";
}
