import { invitation, marketCode, repBrand, repLabel, type DraftSet, type OutreachLanguage } from "./outreach-copy.ts";
import { employerDisplay, type OutreachRecipient } from "./outreach-personal.ts";

type Written="email"|"whatsapp"|"linkedin";

export function standaloneQuestion(text:string,task:OutreachRecipient,lang:OutreachLanguage){
  // Preserve the hook. Add an offer, not a second question. Never repeat a
  // meeting invitation or offer the model already included.
  if(!/[؟?]$/u.test(text)||/(?:عشر\s*(?:دقايق|دقائق)|يناسبك|ممكن أشارك|ينفع أ|أرسل لك|\b(?:10|ten)[ -]minutes?\b|\b(?:could|can|may|shall) (?:I|we)\b)/iu.test(text))return "";
  const assessment=task.owner==="daniel";
  if(lang==="en")return assessment?"I can show you two answers and how to score them in 10 minutes.":"I can walk you through the decision on a sample shortlist in 10 minutes.";
  const eg=marketCode(task.country)==="EG";
  return assessment?(eg?"ممكن نقارن إجابتين على نفس الموقف سوا في عشر دقايق.":"نقدر نقارن ردّين على نفس الموقف في عشر دقايق."):
    (eg?"أقدر أوريك القرار جنب اسم المرشّح في عشر دقايق.":"أقدر أعرض لك مثال على القرار بجانب اسم المرشّح في عشر دقايق.");
}

export function companyInvitation(task:OutreachRecipient,lang:OutreachLanguage){
 const company=employerDisplay(task,lang), ar=lang==="ar";
    const eg=marketCode(task.country)==="EG";
    const example=task.owner==="daniel"?"نقارن ردّين على موقف من شغل فريق ":
      (eg?"أوريك مثال لفريق ":"أعرض لك مثال لفريق ");
    return ar?(eg?"ينفع ":"يناسبك ")+example+company+" في عشر دقايق؟":
      "Could we spend 10 minutes on "+(task.owner==="daniel"?"two sample replies":"a sample shortlist")+" for the team at "+company+"?";
}

function replyAsk(task:OutreachRecipient,lang:OutreachLanguage,channel:Written,includeEmployer:boolean){
 const evaluation=task.owner==="daniel",market=marketCode(task.country);
 const company=includeEmployer?employerDisplay(task,lang):"";
 if(lang==="en"){
   const location=company?" at "+company:"";
   if(channel==="linkedin")return evaluation?"Does screening sit with you"+location+"?":"Do you handle manager feedback"+location+"?";
   if(channel==="whatsapp")return evaluation?"Can I share the two replies here?":"Can I share a sample interview note here?";
   return evaluation?"Would you test this before the interview"+location+" or during it?":
     "Would a note like this be useful"+location+" at the next interview?";
 }
 const eg=market==="EG",at=company?" في "+company:"";
 if(channel==="linkedin")return evaluation?
    (eg?"الفرز المبدئي من شغلكم":"الفرز الأولي من اختصاصكم")+at+"؟":
    (eg?"متابعة رأي المدير من شغلكم":"متابعة رأي المدير من اختصاصكم")+at+"؟";
 if(channel==="whatsapp"){
   const asset=evaluation?(eg?"الردّين":"مثال الردّين"):"مثال للملاحظة";
   if(eg)return "أبعتلك "+asset+" هنا؟";
   if(market==="SA")return "ودّك أرسل لك "+asset+" هنا؟";
   if(market==="AE")return "شو رايك أرسل لك "+asset+" هني؟";
   if(market==="QA"||market==="KW")return "يناسبك أرسل لك "+asset+" هني؟";
   return "أرسل لك "+asset+" هنا؟";
 }
 if(evaluation)return (eg?"بتفضّلوا تشوفوا رد المرشح":"تفضّلون تشوفون ردّ المرشح")+at+(eg?" قبل المقابلة ولا فيها؟":" قبل المقابلة أو خلالها؟");
 return eg?"الملاحظة دي تفيدكم"+at+" في المقابلة اللي بعدها؟":"هل تفيدكم ملاحظة مثل هذي"+at+" في المقابلة التالية؟";
}

// Called only with the pristine generated pack. Never find-and-replace arbitrary
// digits, questions, quoted examples, or a rep's edits. Preserve sender footers.
export function replyDraft(task:OutreachRecipient,lang:OutreachLanguage,meeting:DraftSet):DraftSet{
 const result={...meeting};
 for(const k of ["email","whatsapp","linkedin"] as const){
  const sep=k==="email"?"\n\n":" ";
  const end=k==="email"?sep+repLabel(task.owner,lang)+"\n"+repBrand(task.owner,lang):"";
  const body=meeting[k];
  if(!body.endsWith(end))continue;
  const message=body.slice(0,body.length-end.length);
  const own=invitation(task,lang,k),company=companyInvitation(task,lang);
  const offer=standaloneQuestion(lang==="ar"?"؟":"?",task,lang);
  const suffix=[own,company,offer].find(v=>v&&message.endsWith(sep+v));
  if(!suffix)continue;
  const lead=message.slice(0,-(sep.length+suffix.length));
  result[k]=lead+(suffix===offer?"":sep+replyAsk(task,lang,k,suffix===company))+end;
 }
 return result;
}
