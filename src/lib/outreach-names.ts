import type {OutreachLanguage} from "./outreach-copy.ts";

const names: Record<string,string>={
  sophie:"صوفي",daniel:"دانيال",marita:"ماريتا",ursula:"أورسولا",zein:"زين",abdullah:"عبدالله",abdallah:"عبدالله",saud:"سعود",saoud:"سعود",soud:"سعود",
  nora:"نورة",noura:"نورة",salma:"سلمى",omar:"عمر",ahmed:"أحمد",mohamed:"محمد",mohammad:"محمد",sara:"سارة",sarah:"سارة",
  ali:"علي",reem:"ريم",rana:"رنا",reemah:"ريمة",noor:"نور",hamad:"حمد",fahad:"فهد",khalid:"خالد",manar:"منار",
  maryam:"مريم",maha:"مها",huda:"هدى",faisal:"فيصل",abdulaziz:"عبدالعزيز",fatima:"فاطمة",dana:"دانا",hind:"هند",hani:"هاني",layla:"ليلى",
  ahmad:"أحمد",muhammad:"محمد",mohammed:"محمد",mohamad:"محمد",muhammed:"محمد",mohd:"محمد",
  hamza:"حمزة",hamzah:"حمزة",hassan:"حسن",hasan:"حسن",hussein:"حسين",hussain:"حسين",husain:"حسين",
  abdelrahman:"عبدالرحمن",abdulrahman:"عبدالرحمن",abdurrahman:"عبدالرحمن",abdulrahim:"عبدالرحيم",abdulmajeed:"عبدالمجيد",
  abdulazeez:"عبدالعزيز",abdelaziz:"عبدالعزيز",abdulla:"عبدالله",fahd:"فهد",salman:"سلمان",saif:"سيف",saeed:"سعيد",
  turki:"تركي",sultan:"سلطان",majed:"ماجد",majid:"ماجد",khaled:"خالد",khalil:"خليل",waled:"وليد",waleed:"وليد",walid:"وليد",
  naif:"نايف",nayef:"نايف",mohannad:"مهند",abdulmalik:"عبدالملك",saleh:"صالح",osama:"أسامة",tariq:"طارق",tarek:"طارق",
  ibrahim:"إبراهيم",ibraheem:"إبراهيم",yousef:"يوسف",youssef:"يوسف",yusuf:"يوسف",faisel:"فيصل",nawaf:"نواف",anas:"أنس",
  amr:"عمرو",amro:"عمرو",adel:"عادل",mahmoud:"محمود",mahmood:"محمود",mostafa:"مصطفى",mustafa:"مصطفى",
  hany:"هاني",yasser:"ياسر",islam:"إسلام",hossam:"حسام",hussam:"حسام",karim:"كريم",kareem:"كريم",sherif:"شريف",
  amir:"أمير",ameer:"أمير",samer:"سامر",sami:"سامي",bassem:"باسم",bassam:"بسام",anwar:"أنور",
  mona:"منى",muna:"منى",amina:"أمينة",amani:"أماني",shahad:"شهد",shahd:"شهد",mai:"مي",may:"مي",nadia:"نادية",
  zainab:"زينب",zeinab:"زينب",heba:"هبة",hiba:"هبة",dina:"دينا",dalia:"داليا",menna:"منة",mariam:"مريم",nada:"ندى",
  yagmur:"ياغمور",joud:"جود",hala:"هلا",rania:"رانيا",laila:"ليلى",leila:"ليلى",nouf:"نوف",
  rasha:"رشا",manal:"منال",nour:"نور",amal:"أمل",nawal:"نوال",shatha:"شذى",lama:"لمى",asma:"أسماء",
  asmaa:"أسماء",alia:"عليا",farah:"فرح",fatma:"فاطمة",eman:"إيمان",iman:"إيمان",hajar:"هاجر",
  hanan:"حنان",yara:"يارا",jenny:"جيني",john:"جون",george:"جورج",james:"جيمس",susan:"سوزان",sandra:"ساندرا",joseph:"جوزيف",
  maria:"ماريا",jennifer:"جينيفر",michael:"مايكل",david:"ديفيد",ravi:"رافي",ashif:"آشف",divya:"ديفيا",nahla:"نهلة",
  fadi:"فادي",faizan:"فيضان",feryal:"فريال",mohsin:"محسن",kholoud:"خلود",khulood:"خلود",
  rashid:"راشد",rashed:"راشد",bandar:"بندر",hessa:"حصة",lina:"لينا",leen:"لين",abeer:"عبير",yasmin:"ياسمين",
  yasmine:"ياسمين",dima:"ديما",fawaz:"فواز",sahar:"سحر",malak:"ملك",badr:"بدر",nasser:"ناصر",nasir:"ناصر",
  saad:"سعد",abdulsalam:"عبدالسلام",abdulwahab:"عبدالوهاب",abdelazeez:"عبدالعزيز",rami:"رامي",ramy:"رامي",
  othman:"عثمان",osman:"عثمان",mansour:"منصور",ziyad:"زياد",ziad:"زياد",gamal:"جمال",jamal:"جمال",
  syed:"سيد",sayed:"سيد",taha:"طه",yahia:"يحيى",yahya:"يحيى",sameh:"سامح",
  aisha:"عائشة",ayesha:"عائشة",aysha:"عائشة",sabah:"صباح",shaimaa:"شيماء",shaima:"شيماء",marwa:"مروة",
  salem:"سالم",salim:"سليم",faris:"فارس",fares:"فارس",salah:"صلاح",mazen:"مازن",raed:"رائد",
  fawzi:"فوزي",hazem:"حازم",hazim:"حازم",maged:"ماجد",hisham:"هشام",esraa:"إسراء",esra:"إسراء",
  sakina:"سكينة",wafa:"وفاء",wafaa:"وفاء",shereen:"شيرين",alaa:"علاء",aida:"عايدة",abir:"عبير",amany:"أماني"
};
const latin:Record<string,string>={"ا":"a","أ":"a","آ":"a","إ":"i","ب":"b","ت":"t","ث":"th","ج":"j","ح":"h","خ":"kh","د":"d","ذ":"dh","ر":"r","ز":"z","س":"s","ش":"sh","ص":"s","ض":"d","ط":"t","ظ":"z","ع":"a","غ":"gh","ف":"f","ق":"q","ك":"k","ل":"l","م":"m","ن":"n","ه":"h","ة":"a","و":"o","ي":"i","ى":"a","ئ":"i","ؤ":"o"};
const title=(s:string)=>s.slice(0,1).toUpperCase()+s.slice(1);
// Keep personal identifiers off the provider. Handle compounds and spelling
// variants locally, with the editable first-name field as the final override.
const titlePrefix=/^(?:mr|ms|mrs|miss|dr|prof|eng|الأستاذة?|استاذة?|أستاذة?|الدكتور|الدكتورة|د|م)\.?\s+/i;
function safeName(raw:string) {
  const value=raw.normalize("NFKC").trim().replace(/[\u064B-\u065F\u0640]/g,"").replace(titlePrefix,"");
  if(/[<>{}\[\]@\d\r\n\p{Cf}]|\b(?:vacant|unavailable|unknown|undefined|company|none|null|test|admin|info|hr|recruitment|ignore|instructions|contact|team|hiring|firstname|sales)\b|^غير معروف|^لا يوجد/iu.test(value))return "";
  const [first="",second="",third=""]=value.split(/\s+/);
  if(first==="عبد"&&/^[\u0621-\u064A]{2,16}$/.test(second))return first+second;
  if(/^abd$/i.test(first)&&/^(?:el|al)$/i.test(second)&&Object.hasOwn(names,"abdul"+third.toLowerCase()))return "abdul"+third.toLowerCase();
  const pair=(first+second).toLowerCase();
  if(/^abd(?:ul|el)?$/i.test(first)&&Object.hasOwn(names,pair))return pair;
  if(/^abd(?:ul|el)$/i.test(first)&&/^(?:aziz|rahman|majeed|malik)$/i.test(second))return "abdul"+second.toLowerCase();
  if(first.length>35||first.length<2||/^(?:abd|abdul|abdel|عبد)$/i.test(first))return "";
  return first;
}
export function contactName(raw:string,lang:OutreachLanguage) {
  const word=safeName(raw||"");
  if (!word) return "";
  const arabic=/^[\u0621-\u064A]+$/.test(word);
  if(lang==="ar"){
    if(arabic)return word;
    const key=word.toLowerCase().replace(/['’-]/g,"");
    if(Object.hasOwn(names,key))return names[key];
    // A cautious phonetic rendering for other first names, never CRM URLs,
    // initials or account labels. Keep names with no useful reading blank.
    if(!/^[a-z]{3,17}$/.test(key)||!/[aeiouy]/.test(key)||/(.)\1\1/.test(key))return "";
    const sounds:Record<string,string>={sh:"ش",ch:"تش",kh:"خ",gh:"غ",th:"ث",ph:"ف",oo:"و",ee:"ي",ou:"و",ai:"اي",ay:"اي",aa:"ا",
      a:"ا",b:"ب",c:"ك",d:"د",e:"ي",f:"ف",g:"ج",h:"ه",i:"ي",j:"ج",k:"ك",l:"ل",m:"م",n:"ن",o:"و",
      p:"ب",q:"ق",r:"ر",s:"س",t:"ت",u:"و",v:"ف",w:"و",x:"كس",y:"ي",z:"ز"};
    return key.replace(/^a/,"أ").replace(/^[ie]/,"إ").replace(/^[ou]/,"أو").replace(/([bcdfghjklmnpqrstvwxyz])\1/g,"$1")
      .replace(/([bcdfghjklmnpqrstvwxyz])e$/,"$1").replace(/sh|ch|kh|gh|th|ph|oo|ee|ou|ai|ay|aa|[a-z]/g,x=>sounds[x]);
  }
  if(/^[\p{Script=Latin}]+(?:['’-]\p{Script=Latin}+)*$/u.test(word))return title(word===word.toUpperCase()?word.toLowerCase():word);
  if(!arabic)return "";
  return title(Object.keys(names).find(k=>names[k]===word) || [...word].map(x=>latin[x]||"").join(""));
}
