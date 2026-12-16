import {greeting,marketCode,repBrand,repLabel,type OutreachLanguage} from "./outreach-copy.ts";
import {productReview} from "./inbound-evidence.ts";
import {channelBlocked} from "./channel-preferences.ts";
import type {SdrKey} from "./sdr-owners.ts";
import type {WorkspaceOnlineLead,WorkspaceTask} from "./workspace-task-types.ts";

type Path="email"|"whatsapp";
type Scan={complete:boolean;repeat:boolean;checkedAt:number};
const day=86400000;
function open(lead:WorkspaceOnlineLead|WorkspaceTask,channel:Path){
 return !channelBlocked(lead,channel)&&(channel==="email"?!!lead.email?.trim():!!lead.phone?.trim()&&lead.whatsappOptIn===true);
}

// A short-lived, in-memory handoff. No message, address, permission grant or
// booking is saved. Both the online page and the refreshed task must agree.
export function demoReview(lead:WorkspaceOnlineLead,owner:SdrKey,scan:Scan){
 const f=lead.form;
 if(!scan.complete||scan.repeat||!Number.isFinite(scan.checkedAt)||!lead.companyId||!lead.contactId||!lead.taskId||
    !["daniel","marita"].includes(owner)||!f?.product||f.kind!=="demo"||productReview(f,owner)||
    lead.doNotContact||lead.attention?.length||lead.priorAttempts)return;
 return {owner,product:f.product,at:f.at,checkedAt:scan.checkedAt,id:lead.taskId,contactId:lead.contactId,
   companyId:lead.companyId,email:open(lead,"email"),whatsapp:open(lead,"whatsapp")};
}
export type DemoReview=ReturnType<typeof demoReview>;
export type OpenOnlineTask=(id:string,review?:DemoReview)=>boolean;

function arabicCopy(daniel:boolean,market:string,late:boolean){
 const subject=daniel?"عرض إيفاليوفاي · تقييمان لإجابة واحدة":"عرض تالنتيرا · سؤال المقابلة الثانية";
 const eg=market==="EG",sa=market==="SA",qa=market==="QA",ae=market==="AE";
 const thanks=eg?"شكرًا على طلب العرض.":"شكرًا لطلبكم العرض.";
 const preview=daniel?
   eg?"ممكن ناخد رد مرشّح على عميل مستني فلوسه ترجع، ونشوف اتنين من الفريق قيّموا نفس الرد إزاي.":
   sa||qa||ae?"نقدر نراجع رد مرشّح على عميل تأخّر استرجاع مبلغه، ونقارن بين تقييمين لنفس الرد.":
   "يمكننا مقارنة تقييم شخصين لرد مرشّح على عميل تأخّر استرداد مبلغه.":
   eg?"ممكن نفتح ملف مرشّح تجريبي ونشوف إزاي ملاحظة من أول مقابلة بتحدد السؤال اللي هنبدأ بيه التانية.":
   sa||qa||ae?"نقدر نفتح ملف مرشّح تجريبي ونشوف كيف ملاحظة من المقابلة الأولى تحدد أول سؤال في الثانية.":
   "يمكننا عرض ملف مرشّح تجريبي وكيف تُحدّد ملاحظة من المقابلة الأولى سؤالًا للمقابلة الثانية.";
 const ask=late?(eg?"لسه يناسبكم نشوف المثال في عشر دقايق؟":sa||qa||ae?"هل ما زال يناسبكم نراجع المثال في عشر دقايق؟":"هل ما زال عرض المثال في عشر دقائق مناسبًا لكم؟"):
   eg?"يناسبكم إمتى ناخد عشر دقايق؟":sa?"وش الوقت اللي يناسبكم لعشر دقايق؟":qa?"متى يناسبكم نخصص له عشر دقايق؟":ae?"أي وقت يناسبكم لعشر دقايق؟":"متى تناسبكم عشر دقائق للعرض؟";
 return {subject,thanks,preview,ask};
}

// Draft only after review. Fresh requests can move directly to a time
// question, older ones first check relevance. Do not invent availability.
export function demoReply(task:WorkspaceTask,review:DemoReview,now:number,language:OutreachLanguage,channel:Path){
 const f=task.form,trials=task.trials;
 if(!review||!f||f.kind!=="demo"||!f.product||review.at!==f.at||review.product!==f.product||
    review.id!==task.id||review.companyId!==task.companyId||review.contactId!==task.contactId||review.owner!==task.owner||
    !review[channel]||!open(task,channel)||task.workspaceStop||task.manualDue||task.repScheduled||task.kind==="followup"||
    trials?.connected||trials?.attempts||trials?.wrong||trials?.replied||trials?.email||trials?.whatsapp||trials?.linkedin||
    trials?.exhausted||!Number.isFinite(now)||now<review.checkedAt||now-review.checkedAt>15*60_000)return;
 const age=now-Date.parse(f.at);
 if(!Number.isFinite(age)||age<0||age>7*day)return;
 const daniel=task.owner==="daniel",ar=language==="ar",late=age>=2*day,market=marketCode(task.country);
 const brand=repBrand(task.owner,language),name=repLabel(task.owner,language);
 const {subject,thanks,preview,ask}=ar?arabicCopy(daniel,market,late):{
    subject:daniel?"Your Evalufy demo · Two scores for one answer":"Your Talentera demo · The next interview question",
    thanks:"Thanks for requesting a demo.",
    preview:daniel?"We can look at one candidate’s reply to a customer waiting for a refund and compare how two reviewers scored the same answer.":
     "We can open a sample candidate profile and see how one note from the first interview shapes the opening question in the second.",
    ask:late?"Would a ten-minute walkthrough still be useful?":"When would you have ten minutes to look at it together?",
 };
 const intro=ar?(market==="EG"?" أنا ":" معك ")+name+" من "+brand+". ":" "+name+" from "+brand+" here. ";
 const email=[greeting(task,language,"email"),thanks+" "+preview,ask,name+"\n"+brand].join("\n\n");
 const whatsapp=greeting(task,language,"whatsapp")+intro+[thanks,preview,ask].join(" ");
 return channel==="email"?{email,subject,whatsapp:""}:{email:"",subject:"",whatsapp};
}
