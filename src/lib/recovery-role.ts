import type { SdrKey } from "./sdr-owners.ts";

// Only rank people who passed the existing company and contact checks.
// A job title suggests a question to ask, never authority to buy.
export function recoveryRole(title:string, owner:SdrKey) {
  const hiring=/\b(?:talent acquisition|recruit(?:ment|er|ing)|staffing|ta)\b|توظيف|استقطاب/i.test(title);
  const lead=/\b(?:head|director|chief|chro|manager|lead|vp|svp|vice president)\b|مدير|رئيس|قائد/i.test(title);
  const assessment=owner==="daniel";
  if(hiring&&lead)return {rank:0,role:"Recruiting lead",
    why:assessment?"Ask who sets the screening criteria.":"Ask who owns the handoff from shortlist to interview."};
  if(assessment&&/assessment|selection|تقييم|اختيار/i.test(title))
    return {rank:1,role:"Assessment",why:"Ask how the team compares applicants before interviews."};
  if(!assessment&&/\b(?:hr systems?|hr technology|hr tech|recruit(?:ing|ment) operations|ats)\b|أنظمة الموارد|نظم الموارد/i.test(title))
    return {rank:1,role:"Hiring systems",why:"Ask which system tracks candidates across hiring teams."};
  if(hiring)return {rank:2,role:"Recruiting",
    why:assessment?"Ask how recruiters choose who gets an interview.":"Ask where interview feedback gets delayed."};
  if(lead)return {rank:3,role:"HR leadership",
    why:assessment?"Ask who reviews candidate assessment tools.":"Ask who reviews recruitment software."};
  return {rank:4,role:"HR contact",why:"Ask for a referral to the person leading recruitment."};
}

// The existing response carries "title · E.164" only on eligible call options.
// Do not recommend people on same-contact verification or research-only tasks.
export function recoverySuggestion(detail:string,owner:SdrKey) {
  const title=/^(.{1,90}) · \+[1-9]\d{7,14}$/.exec(detail)?.[1];
  return title?recoveryRole(title,owner):null;
}
