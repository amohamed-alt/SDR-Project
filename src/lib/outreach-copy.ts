export type OutreachLanguage = "ar" | "en";
export type Channel = "call" | "email" | "whatsapp" | "linkedin";
export type DraftSet = Record<Channel | "subject",string>;
type Rep = {owner:string;country?:string;firstName?:string;company?:string};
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
  if(lang==="ar")return /^[\u0621-\u064A]+$/.test(word)?word:names[word.toLowerCase()]||"";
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
  const c=country.trim().toLowerCase();
  return (Object.entries({SA:["sa","ksa","saudi arabia","السعودية","المملكة العربية السعودية"],EG:["eg","egypt","مصر"],AE:["ae","uae","united arab emirates","الإمارات"],KW:["kw","kuwait","الكويت"],QA:["qa","qatar","قطر"],BH:["bh","bahrain","البحرين"],OM:["om","oman","عمان"],LB:["lb","lebanon","لبنان"],JO:["jo","jordan","الأردن"]}).find(([,vals])=>vals.includes(c))?.[0])||"OTHER";
}
export function templates(x:Rep,lang:OutreachLanguage,sample=false):DraftSet {
  const name=contactName(x.firstName||"",lang), n=name?" "+name:"", sender=repLabel(x.owner,lang), brand=repBrand(x.owner,lang);
  const product=x.owner.toLowerCase()==="daniel",ar=lang==="ar", code=marketCode(x.country);
  const raw=(x.company||"").trim().slice(0,80);
  const company=raw&&(ar?!/[A-Za-z]/.test(raw):!/[\u0600-\u06FF]/.test(raw))?raw:"";
  if(!ar) {
    const topic=product?"assessing candidates before interviews":"shortlisting candidates with hiring managers";
    const at=company?" at "+company:" on your team";
    const hi="Hi"+n;
    const intro=sample?"I saw the new branch announcement. ":"";
    return {call:`${hi}, it’s ${sender} from ${brand}. ${intro}Is now a good time for a quick question about ${topic}${at}?`,
      subject:(sample?"The new branch · ":"")+(product?"Candidate assessments":"Shortlisting")+at,
      email:`${hi},\n\n${intro}How do you handle ${topic}${at}${sample?" when opening a new location":""}?\n\nI can share ${product?"a short example of a role-specific skills assessment":"an example of a shared shortlist for recruiters and hiring managers"}. Would that be helpful?\n\n${sender}\n${brand}`,
      whatsapp:`${hi}, ${sender} here from ${brand}. ${intro}Is ${topic} something you handle${at}?`,
      linkedin:`${hi}, ${intro}I work on ${topic} at ${brand}. I’d love to hear how it works${at}. Can we connect?\n${sender}`};
  }
  const eg=code==="EG",sa=code==="SA",levant=code==="JO"||code==="LB",gulf=["KW","QA","AE","OM","BH"].includes(code);
  const hi=(sa||gulf?"هلا":eg?"أهلاً":"مرحباً")+n;
  const who=(eg?"أنا ":"معك ")+sender+" من "+brand;
  const topic=product?"تقييم مهارات المرشحين قبل المقابلة":"اختيار المرشحين للمقابلة";
  const at=company?" في "+company:" عندكم";
  const news=sample?(eg?"شوفت إعلان الفرع الجديد. ":"شفت إعلان الفرع الجديد. "):"";
  const ask=eg?"ينفع أبعتلك مثال صغير؟":sa?"يناسبك أرسل لك مثال سريع؟":levant?"بناسبك ابعتلك مثال؟":code==="KW"?"ودّك أرسل لك مثال؟":"ممكن أرسل لك مثال بسيط؟";
  const how=sa?"وش طريقتكم في":eg?"بتعملوا إيه بخصوص":levant?"كيف بتتعاملوا مع":code==="KW"||code==="QA"?"شلون ترتّبون":"كيف تديرون";
  const detail=product?"نموذج تقييم قصير حسب مهارات الوظيفة":"مثال لقائمة واحدة يراجعها مسؤول التوظيف ومدير القسم مع بعض";
  return {call:`${hi}، ${who}. ${news}${eg?"الوقت مناسب لسؤال سريع":sa?"يناسبك أسألك سؤال سريع":"ممكن أسألك سؤال سريع"} عن ${topic}${at}؟`,
    subject:(sample?"الفرع الجديد و":"")+topic+at,
    email:`${hi}،\n\n${news}${how} ${topic}${at}؟\n\n${eg?"معايا":"عندي"} ${detail}. ${ask}\n\n${sender}\n${brand}`,
    whatsapp:`${hi}، ${who}. ${news}${eg?"معايا":"عندي"} ${detail}. ${ask}`,
    linkedin:`${hi}، ${who}. ${news}${eg?"ممكن نتواصل":"يسعدني نتواصل"} بخصوص ${topic}${at}.`};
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
