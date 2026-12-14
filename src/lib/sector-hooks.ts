import {templates,greeting,invitation,marketCode,recipientLabel,repBrand,repLabel,type OutreachLanguage,type DraftSet} from "./outreach-copy.ts";
import {inferSector,type OutreachRecipient} from "./outreach-personal.ts";
import {industryExample} from "./outreach-stories.ts";
export function sectorHook(task:OutreachRecipient,lang:OutreachLanguage,sector=inferSector(task)){
  if(sector==="unknown")return null;
  const angle=industryExample(task,sector);
  const example=templates({...task,sector},lang);
  if(!angle)return {draft:example,proof:undefined,sector};
  const ar=lang==="ar",code=marketCode(task.country);
  const company=recipientLabel(task,lang);
  const at=company?(ar?" في ":" at ")+company:"";
  const sender=repLabel(task.owner,lang),brand=repBrand(task.owner,lang);
  const hi=greeting(task,lang,"email");
  const intro=hi+" "+(ar?(code==="EG"?"أنا ":"معك ")+sender+" من "+brand+". ":sender+" here from "+brand+". ");
  const [subject,question]=angle[lang];
  const proof=angle.proof;
  const prompt=ar?question.replace("إيش",code==="AE"?"شو":code==="SA"?"وش":"ما"):question;
  const line=proof?.[lang]||"";
  const idea=ar?(code==="EG"?"عندي فكرة بخصوص ":"حبيت أشاركك فكرة عن ")+subject+at+".":
    "I’d like to share an idea for "+subject.charAt(0).toLowerCase()+subject.slice(1)+at+".";
  const draft:DraftSet={
    subject:subject+at,
    call:intro+prompt,
    whatsapp:[intro.trim(),line,idea,invitation(task,lang,"whatsapp")].filter(Boolean).join(" "),
    linkedin:[intro.trim(),idea,line,invitation(task,lang,"linkedin")].filter(Boolean).join(" "),
    email:[hi,prompt,line,invitation(task,lang,"email"),sender+"\n"+brand].filter(Boolean).join("\n\n"),
  };
  return {draft,proof,sector};
}
