import type {SdrKey} from "./sdr-owners.ts";

export type FormEvidence={
  kind:"demo"|"contact"|"content"|"meeting"|"event"|"freemium"|"permission"|"other";
  product?:"Talentera"|"Evalufy"|"Sanad";
  at:string;
};
export const attentionLabels={
  "other-owner":"Another owner has open work",
  "open-deal":"Check the sales opportunity",
  "other-task":"More than one open task",
  "followup":"Existing follow-up",
  "bad-timing":"Bad timing in HubSpot",
  "sequence":"Active sequence",
  "rm":"Sales follow-up",
  "incoming":"Inbound email on record",
  "email":"Email on record",
  "message":"Message on record",
  "meeting":"Meeting on record",
  "unverified":"Check activity history",
  "wrong":"Check number",
} as const;
export type Attention=keyof typeof attentionLabels;

const labels:Record<FormEvidence["kind"],string>={
  demo:"Demo form",contact:"Contact form",content:"Content",meeting:"Meeting link",event:"Event",
  freemium:"Free account",permission:"Consent form",other:"Other form",
};

// Form names often start with the referring page. Use an allowlisted final
// form name. Never emit the page name, form identifier or submitted text.
export function formEvidence(name:string,date:string,now=Date.now()):FormEvidence|undefined{
  if(!name?.trim()||!date)return;
  const ms=/^\d{13}$/.test(date)?Number(date):/^\d{4}-\d{2}-\d{2}T\d\d:\d\d/.test(date)?Date.parse(date):NaN;
  if(!Number.isFinite(ms)||ms<=0||ms>now)return;
  const at=new Date(ms).toISOString();
  const evidence=(kind:FormEvidence["kind"],product?:FormEvidence["product"]):FormEvidence=>
    product?{kind,product,at}:{kind,at};
  if(name.length>500||/[\p{Cc}\p{Cf}<>@]|https?:|www\./iu.test(name))return evidence("other");
  const normalized=name.normalize("NFKC").toLowerCase().replace(/\s+/g," ").trim();
  if(/^meetings? link\b/.test(normalized))return evidence("meeting");
  const form=normalized.split(":").at(-1)?.trim()||"";
  if(/\b(?:consent|permission|privacy)\b/.test(form))return evidence("permission");
  if(/\b(?:attendance|webinar|workshop|event registration)\b/.test(form))return evidence("event");
  if(/\b(?:download|whitepaper|ebook|newsletter|guide)\b/.test(form))return evidence("content");
  if(/\bfreemium\b/.test(form))return evidence("freemium");
  if(/^#?contact[- ](?:us|form)\b/.test(form))return evidence("contact");
  if((normalized.match(/\bdemo request\b/g)||[]).length===1&&
    !/\b(?:test|jobs|job application|do not contact|internal|cancelled|unsubscribe|cv upload)\b/.test(normalized)){
    const match=/^(talentera|evalufy|sanad) (?:final )?demo request(?: arabic| english)?$/.exec(form);
    if(match){
      const text=match[1];
      if(text!=="sanad"&&normalized.includes(text==="talentera"?"evalufy":"talentera"))return evidence("other");
      return evidence("demo",text==="evalufy"?"Evalufy":text==="talentera"?"Talentera":"Sanad");
    }
    if(/^hire without limits demo request$/.test(form)&&/\btalentera\b/.test(normalized)&&!/\bevalufy\b/.test(normalized))
      return evidence("demo","Talentera");
  }
  return evidence("other");
}
export function formSummary(form:FormEvidence){
  return [form.product,labels[form.kind]].filter(Boolean).join(" · ");
}
export function productReview(form:FormEvidence|undefined,owner:SdrKey){
  if(!form?.product)return false;
  return form.product!==(owner==="daniel"?"Evalufy":owner==="marita"?"Talentera":"");
}

type Enquiry={contactId:string;companyId:string;firstName:string;lastName:string;form?:FormEvidence;attention?:Attention[]};
function identity(t:Enquiry){
  if(t.form?.kind!=="demo"||!t.contactId||!t.companyId)return;
  const parts=[t.firstName,t.lastName].map(x=>(x||"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g," "));
  if(parts.some(n=>n.length<2||n.length>70||!/^\p{L}[\p{L}\p{M}'’ -]*$/u.test(n)||
     /^(?:none|null|test|unknown|not available|غير معروف)$/iu.test(n)))return;
  return JSON.stringify([t.companyId,...parts]);
}
// This hints at a possible duplicate. No merging, identity inference, channel
// substitution, cross-owner lookup, or write. Only compare the loaded rows.
function groups(rows:readonly Enquiry[]){
  const byName=new Map<string,Map<string,number>>();
  for(const t of rows){
    const key=identity(t);if(!key||!t.form)continue;
    const byPerson=byName.get(key)??new Map<string,number>();
    byPerson.set(t.contactId,Date.parse(t.form.at));byName.set(key,byPerson);
  }
  const result=new Map<string,string>();
  for(const entries of byName.values()){
    const sorted=Array.from(entries).sort((a,b)=>a[1]-b[1]);
    let first=0;
    for(let i=1;i<sorted.length;i++){
      if(sorted[i][1]-sorted[i-1][1]<=15*60_000){
        result.set(sorted[i-1][0],sorted[first][0]);result.set(sorted[i][0],sorted[first][0]);
      }else first=i;
    }
  }
  return result;
}
export function possibleRepeats(rows:readonly Enquiry[]){
  return new Set(groups(rows).keys());
}
export function formRank(t:Enquiry,owner:SdrKey){
  if(t.attention?.length)return 3;
  if(t.form?.kind!=="demo")return 4;
  return productReview(t.form,owner)?1:0;
}
export function sortEnquiries<T extends Enquiry>(rows:readonly T[],owner:SdrKey){
  const repeats=groups(rows),bins=new Map<string,T[]>();
  for(const r of rows){
    const key=repeats.get(r.contactId)??r.contactId;
    const bin=bins.get(key)??[];
    bin.push(r);bins.set(key,bin);
  }
  const rank=(group:T[])=>group.length>1?2:formRank(group[0],owner);
  const time=(r:T)=>r.form?Date.parse(r.form.at):0;
  return Array.from(bins.values(),group=>group.sort((a,b)=>time(b)-time(a)))
    .sort((a,b)=>rank(a)-rank(b)||time(b[0])-time(a[0])).flat();
}
