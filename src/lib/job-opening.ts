import type {WorkspaceTask} from "./workspace-task-types.ts";
import type {OutreachLanguage} from "./outreach-copy.ts";
import {publicAtsLink} from "./workspace-ats-fields.ts";

// Present existing links for a human check. No fetch, scraping or AI call.
// In particular, a shared ATS domain is not evidence about the employer.
export function jobSources(task:Pick<WorkspaceTask,"companyId"|"company"|"domain"|"ats">){
 if(!task.companyId||!task.company)return [];
 const host=(task.domain||"").trim().toLowerCase().replace(/^www\./,"");
 const company=/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)
   ?publicAtsLink("https://"+host):"";
 const board=task.ats?.linked?publicAtsLink(task.ats.careerUrl):"";
 return [...new Set([company,board].filter(Boolean))];
}

export function jobOpening(raw:string,lang:OutreachLanguage){
 const quote=raw.trim(),words=quote.split(/ +/);
 const ar=lang==="ar";
 const allowed=ar?/^[\u0621-\u065F\u0660-\u0669،0-9 ()-]+$/u:/^[\p{Script=Latin}\p{M}0-9 ()’,&'-]+$/u;
 if(quote.length>100||words.length<2||words.length>20||!allowed.test(quote)||
    (quote.match(/\p{N}/gu)?.length||0)>4||(quote.match(/\p{L}/gu)?.length||0)<4)return "";
 return ar?"لفتتني عبارة «"+quote+"» في وصف الوظيفة المنشور.":"Your job description mentioned “"+quote+"”.";
}
