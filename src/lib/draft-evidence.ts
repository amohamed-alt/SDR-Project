import type {News} from "./workspace-news.ts";
import type {DraftSet,OutreachLanguage} from "./outreach-copy.ts";
import type {OutreachRecipient} from "./outreach-personal.ts";
import {exampleDraft} from "./example-draft.ts";

// A verified subject area has precedence over the organisation's broad
// industry. Its example and answers are invented, never attributed to the team.
export function analyticsCase(owner:string,source:News|null){
 return owner==="daniel"&&source?.kind==="graduates"&&!!source.topics?.includes("analytics");
}
export function suggestedCase(owner:string,source:News|null){
 if(analyticsCase(owner,source))return "analytics" as const;
 if(owner!=="daniel"&&source?.kind==="graduates")return "graduates" as const;
}
export function storyDrift(owner:string,source:News|null,text:string){
 return analyticsCase(owner,source)&&/passenger|cabin crew|re-?book|boarding|missed connection|flight|airline service|seat on|مسافر|رحل[ةات]|مقعد|الطائرة|الركاب|المطار|حجز بديل|تغيير الحجز/iu.test(text);
}
function namedProgramme(source:News){
 return source.kind==="graduates"&&source.publisher==="company"&&/^https:\/\/(?:www\.)?etihad\.com\//i.test(source.url)&&/\bBedayati\b/i.test(source.title);
}
const events={
 graduates:["graduate opportunities","فرص الخريجين"],
 expansion:["expansion","التوسع"],
 hiring:["recruitment","التوظيف"],
 leadership:["a leadership appointment","تعيين قيادي"]
} as const;
const when=(source:News,ar:boolean)=>{
 const d=new Date(source.date);
 return Number.isFinite(d.getTime())?new Intl.DateTimeFormat(ar?"ar-EG":"en-GB",{day:"numeric",month:"long",timeZone:"UTC"}).format(d):"";
};

// This is deliberately outside the language model. We do not copy arbitrary
// headlines or snippets into outbound text, or call external reporting a post.
export function officialDetail(source:News|null,lang:OutreachLanguage,compact=false){
 if(!source||source.publisher!=="company")return "";
 const ar=lang==="ar",date=when(source,ar);
 if(namedProgramme(source)){
   if(compact)return ar?"مثال مستوحى من «بدايتي». ":"An example inspired by Bedayati. ";
   const analytics=source.topics?.includes("analytics"),hr=source.topics?.includes("HR");
   const teams=analytics&&hr?(ar?"الموارد البشرية وتحليل البيانات":"HR and data analytics"):analytics?(ar?"تحليل البيانات":"data analytics"):"";
   const intro=ar?"إعلان الاتحاد للطيران عن «بدايتي»"+(date?" يوم "+date:""):
    "Etihad’s "+(date?date+" ":"")+"Bedayati announcement";
   return (teams?intro+(ar?" ذكر ":" mentioned ")+teams:ar?"لفتني "+intro:"I read "+intro)+". ";
 }
 if(compact||!date)return "";
 const noun=events[source.kind][ar?1:0];
 return ar?"في خبركم بتاريخ "+date+" عن "+noun+"، خطر ببالي هالمثال. ":
   "Your "+date+" announcement about "+noun+" gave me an idea. ";
}

export function signalExample(task:OutreachRecipient,lang:OutreachLanguage,source:News):DraftSet{
 const draft=exampleDraft(task,suggestedCase(task.owner,source)??"graduates",lang);
 const email=officialDetail(source,lang),short=officialDetail(source,lang,true);
 if(email)draft.email=draft.email.replace("\n\n","\n\n"+email+"\n\n");
 if(short)draft.whatsapp=draft.whatsapp.replace(". ", ". "+short);
 return draft;
}
