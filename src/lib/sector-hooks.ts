import {templates,greeting,invitation,marketCode,recipientLabel,repBrand,repLabel,type OutreachLanguage,type DraftSet} from "./outreach-copy.ts";
import {inferSector,type OutreachRecipient} from "./outreach-personal.ts";
import {industryExample} from "./outreach-stories.ts";
import {standaloneQuestion} from "./draft-asks.ts";

// Illustrative lines stay separate from sourced customer statements. Do not
// imply that a named customer used this particular workflow or got a result.
const hiring={
 hospitality:["One good reception interview can serve a second hotel.","مقابلة استقبال موفّقة ممكن تفيد فندق ثاني."],
 education:["Two schools can shortlist one teacher. One person can own the invitation.","مدرستان ترشّحان نفس المعلم. يكفي شخص واحد يتولى الدعوة."],
 sports:["A note from last season could help a steward get a second look.","ملاحظة من الموسم الماضي ممكن ترجع اسم منظّم يستحق فرصة ثانية."],
 healthcare:["One site fills its last vacancy. A strong nursing interview can still help another site.","اكتمل العدد في فرع. مقابلة تمريض ناجحة قد تفيد فرعًا ثانيًا."],
 banking:["One note can say which branch manager will invite a shared finalist.","ملاحظة واحدة تحدد أي مدير فرع يتولى دعوة المرشّح."],
 airline:["A technician can pass the interview and still owe one document.","الفنّي اجتاز المقابلة وبقي مستند واحد. المهم مين بيتابعه."],
};
const evaluation={
 healthcare:["An appointment moves after the patient arranges transport. Try two first replies.","مراجع رتّب المواصلات وتغيّر موعده. جرّبوا تقارنون أول ردّين."],
 sports:["The ticket is valid. The gate stays shut. Compare two first responses.","التذكرة سليمة والبوابة ما فتحت. هنا يبان الفرق بين ردّين."],
 education:["A child can repeat the word ‘half’ without knowing how to split eight counters.","الطالب حفظ كلمة «نصف» ولسه ما عرف كيف يقسم ثماني قطع."],
};
export function sectorHook(task:OutreachRecipient,lang:OutreachLanguage,sector=inferSector(task)){
 if(sector==="unknown")return null;
 const angle=industryExample(task,sector);
 if(!angle)return {draft:templates({...task,sector},lang),proof:undefined,sector};
 const ar=lang==="ar",code=marketCode(task.country);
 const company=recipientLabel(task,lang);
 const at=company?(ar?" في ":" at ")+company:"";
 const sender=repLabel(task.owner,lang),brand=repBrand(task.owner,lang);
 const hi=greeting(task,lang,"email");
 const intro=hi+" "+(ar?(code==="EG"?"أنا ":"معك ")+sender+" من "+brand+". ":sender+" here from "+brand+". ");
 const [subject,question]=angle[lang];
 const proof=angle.proof;
 const prompt=ar?question.replace("إيش",code==="AE"?"شو":code==="SA"?"وش":code==="EG"?"إيه":"ما"):question;
 const line=proof?.[lang]||"";
 const examples:Partial<Record<typeof sector,string[]>>=task.owner==="daniel"?evaluation:hiring;
 const idea=examples[sector]?.[ar?1:0]||subject+".";
 const draft:DraftSet={
   subject:subject+at,
   call:intro+prompt,
   whatsapp:[intro.trim(),idea,line,invitation(task,lang,"whatsapp")].filter(Boolean).join(" "),
   linkedin:[intro.trim(),line,idea,invitation(task,lang,"linkedin")].filter(Boolean).join(" "),
   email:[hi,prompt,line,standaloneQuestion(prompt,task,lang),sender+"\n"+brand].filter(Boolean).join("\n\n"),
 };
 return {draft,proof,sector};
}
