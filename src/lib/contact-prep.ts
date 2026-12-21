import type {WorkspaceTask} from "./workspace-task-types.ts";
import type {News,NewsResult} from "./workspace-news.ts";
import {newsDomain} from "./workspace-news.ts";
import {publicAtsLink} from "./workspace-ats-fields.ts";
import type {DraftSet,OutreachLanguage} from "./outreach-copy.ts";
import {isContactResearch} from "./prep-eligibility.ts";

type Contact = Pick<WorkspaceTask,"owner"|"company"|"title"|"country"> &
  Partial<Pick<WorkspaceTask,"context"|"ats"|"hiring"|"domain"|"trials"|"kind"|"sector"|"recentInbound"|
    "contactOnly"|"contactId"|"companyId"|"insights"|"ownershipConflict"|"ownershipReason">>;

// Turn free-form CRM text into bounded business cues. Never pass a raw task
// body, phone, personal address, instructions or links to a search or model.
const cues=[
  [/call (?:me )?(?:back|after|next)|after (?:a |the )?meeting|كلمني بعد|بعد الاجتماع|طلب معاودة|اتصل بعد/i,"Check the promised callback time before reaching out"],
  [/sent (?:a |the )?(?:proposal|brochure|deck)|send (?:an? |me )?(?:email|proposal|details)|ابعت(?:لي)? (?:ميل|إيميل|التفاصيل)|ارسل التفاصيل/i,"Check whether requested information was already sent"],
  [/no budget|cost|price|pricing|ميزانية|السعر|التكلفة/i,"Explore the cost of manual screening before suggesting a change"],
  [/renewal|contract ends?|renewing|تجديد|انتهاء العقد/i,"Ask how the next vendor review is planned"],
  [/already (?:use|using|have)|existing (?:system|ats)|successfactors|workday|oracle recruiting|عندهم سيستم|نظام حالي/i,"Ask what still needs a manual handoff after an application arrives"],
  [/multi.?site|branches|several (?:locations|projects)|فروع|عدة مشاريع|أكثر من موقع/i,"Compare shortlists across locations without contacting the same applicant twice"],
  [/bulk|high[- ]volume|mass hiring|توظيف جماعي|أعداد كبيرة/i,"Find one screening decision that repeats across a large intake"],
  [/bilingual|لغة|لغتين/i,"Compare how one candidate handles the same customer request in two languages"],
  [/graduate|tamheer|campus|خريج|تمهير/i,"Ask how to shortlist graduates without relying only on grades"],
  [/shift|rota\b|مناوبات|ورديات/i,"Check how the team handles a last-minute shift change"],
  [/feedback|scorecard|تقييم المقابلة|ملاحظات المدير/i,"Compare two interviewers’ reasons for the same hiring decision"],
  [/no[- ]show|missed (?:demo|meeting)|لم يحضر|محضرش/i,"Offer a shorter way to review one example and let the contact choose a time"],
  [/screening|shortlist|فرز|تصفية/i,"Ask what would move one borderline applicant onto the shortlist"],
  [/referral|referred|decision maker|الشخص المسؤول|صاحب القرار/i,"Check who owns the decision before asking for a meeting"],
] as const;
export function taskCues(task:Contact){
  const note=task.context?.slice(0,800)||"";
  return cues.filter(([re])=>re.test(note)).slice(0,3).map(([,cue])=>cue);
}
export { canPrepare } from "./prep-eligibility.ts";

// Only trusted server-side employer scans may supply a job. Public career
// boards are frequently hosted on a vendor domain and already tenant-checked.
export function hiringEvent(task:Contact,now=Date.now()): NewsResult|undefined {
  const h=task.hiring;
  if(!h||(!task.ats?.linked&&!isContactResearch(task))||!newsDomain(task.domain||"")||h.status!=="verified"||h.activeJobs<1)return;
  const age=now-Date.parse(h.checkedAt);
  if(!(age>=0&&age<86400000))return;
  const jobs=h.jobs.filter(job=>{
    const age=now-Date.parse(job.postedAt);
    return age>=0&&age<90*86400000&&!!publicAtsLink(job.url)&&
      /^[\p{L}\p{N}][\p{L}\p{N} ,.&()+/'–-]{2,79}$/u.test(job.title)&&
      !/instruction|prompt|ignore|system message|previous|reply with|output|https?|www\.|\d{5}|تجاهل|التعليمات|اكتب|كلمة المرور/i.test(job.title);
  }).sort((a,b)=>Date.parse(b.postedAt)-Date.parse(a.postedAt));
  const job=jobs[0];
  if(!job)return;
  return {source:{kind:"hiring",publisher:"company",title:job.title,date:new Date(job.postedAt).toISOString().slice(0,10),
    url:publicAtsLink(job.url),posting:true},newsStatus:"found",newsReason:"Dated vacancy verified on the employer’s careers site. Recheck the listing before sending."};
}

export function contactBrief(task:Contact,source:News|null,draft:DraftSet,lang:OutreachLanguage,discovery?:string) {
  const hints=taskCues(task);
  const role=/talent|recruit|استقطاب|توظيف/i.test(task.title)?"Recruiting":/\bhr\b|human resources|موارد بشرية/i.test(task.title)?"HR":"Hiring";
  const basis=[
    source?(source.posting?"Careers listing":source.publisher==="linkedin"?"Public LinkedIn post":source.publisher==="press"?"Press coverage":"Employer announcement"):"Working hypothesis",
    hints.length?"Task notes":task.kind==="followup"?"Follow-up":role+" perspective",
  ].join(" · ");
  const hook=discovery||hints[0]||(task.owner==="daniel"
    ?"Compare two similar candidates on one decision the job requires."
    :"Find the handoff where a shortlisted applicant could be left waiting.");
  const question=(draft.call.match(/[^.؟?!\n]{8,190}[?؟]/gu)?.at(-1)||"").trim()||
    (task.owner==="daniel"?(lang==="ar"?"إيه اللي يفرق بين مرشحين خبرتهم متقاربة؟":"What would separate two equally qualified applicants?")
      :(lang==="ar"?"مين بيتابع مع المرشح بعد المقابلة؟":"Who follows up with the candidate after the interview?"));
  return {basis,hook,question};
}
