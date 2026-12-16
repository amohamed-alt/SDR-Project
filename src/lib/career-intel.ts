import type { TaskHiring } from './task-hiring-source.ts'
import type { WorkspaceTask } from './workspace-task-types.ts'
import { publicAtsLink } from './workspace-ats-fields.ts'

const day = 86_400_000
export type CareerChange = {
  kind:'posting'|'repost'|'application'|'board'
  before:string
  after:string
  previousAt:string
  previousUrl:string
  url:string
  postedAt?:string
}
export function graduationSignal(jobs:TaskHiring['jobs']): TaskHiring['graduate'] {
  for (const {title,url,postedAt} of jobs) {
    const text = title.normalize('NFKC').replace(/[\u064b-\u065f\u0640]/g,'')
    if (/(?:coordinator|trainer|supervisor|manager|mentor|recruiter|director|مدير|منسق|مسؤول|مشرف|مدرب|إدارة|مديرة|منسقة)|\b(?:closed|expired|cancelled|alumni|graduates? only if)\b|انتهى|مغلق|إغلاق/iu.test(text)) continue
    const tamheer = /\btamheer\b|\btamhir\b|تمهير/iu.test(text)
    const graduate = /\b(?:graduate (?:development |training |rotation |recruitment )?(?:program(?:me)?|trainee|track|scheme|intake|cohort)|(?:new|fresh|recent) grad(?:uate)?s?\b|early careers? program(?:me)?)|(?:برنامج|مسار|تدريب|تطوير|تأهيل).{0,40}خريج|حديث[وي]?[ن]?\s+التخرج/iu.test(text)
    if ((tamheer || graduate) && publicAtsLink(url)) return {kind:tamheer?'tamheer':'graduate',title,url,postedAt}
  }
}

export const applicationName = {email:'HR email',linkedin:'LinkedIn Apply',form:'CV form'}
export const stops = {
  email:'Applications by email',linkedin:'LinkedIn application link',form:'Public CV form',account:'Sign-in required',
  external:'External application link',incomplete:'Next step unverified',access:'Access restricted',javascript:'Needs JavaScript',
  unreachable:'Page unavailable',empty:'No openings on this source',
}
export function isFresh(h?:TaskHiring,now=Date.now()) {
  const age=now-Date.parse(h?.checkedAt || '')
  return age>=0 && age<day
}
export function usableCareer(t:WorkspaceTask) {
  return !!((!t.hiringReview || t.hiringReview.status==='released') &&
    t.companyId && t.contactId && t.insights && t.ats?.linked!==false && !t.doNotContact && !t.ownershipConflict &&
    t.status!=='COMPLETED' && ![t.leadStatus,t.companyLeadStatus].includes('UNQUALIFIED'))
}
export function careerChanges(t:WorkspaceTask, since?:number, now=Date.now()) {
  const h=t.hiring
  if (!usableCareer(t) || !h || !isFresh(h,now) || h.status==='unavailable' || h.status==='pending') return []
  return (h.changes||[]).filter(change=>{
    const previous=Date.parse(change.previousAt), stamp=Date.parse(h.checkedAt)
    if (!publicAtsLink(change.url) || !publicAtsLink(change.previousUrl) || !(previous<stamp)) return false
    // Only a verified publication time or two observations after the call
    // can establish that the change happened after the call.
    const proof=change.postedAt?Date.parse(change.postedAt):previous
    return since===undefined || (proof>since && proof<=stamp)
  })
}
export function afterCall(t:WorkspaceTask, at:number,now=Date.now()){
  const h=t.hiring
  if (!usableCareer(t) || !h || !isFresh(h,now) || !(at>0 && at<Date.parse(h.checkedAt))) return []
  const changes=careerChanges(t,at,now).map(x=>({kind:x.kind,text:x.after,url:x.url,at:x.postedAt || h.checkedAt}))
  if(h.status==='verified')for(const job of h.jobs){
    const stamp=Date.parse(job.postedAt)
    if(stamp>at&&stamp<=Date.parse(h.checkedAt)&&publicAtsLink(job.url)&&!changes.some(x=>x.url===job.url)){
      changes.push({kind:'posting',text:job.title,url:job.url,at:job.postedAt})
    }
  }
  return changes
}

export const coverageLabels = {
  jobs:'Verified openings',empty:'Checked empty',route:'Method only',review:'Needs review',
  pending:'Checking',missing:'No daily result',
}
export type CoverageStatus = keyof typeof coverageLabels
export function coverageStatus(t:WorkspaceTask,now=Date.now()):{status:CoverageStatus;reason:string}{
  const h=t.hiring
  if(!usableCareer(t))return {status:'missing',reason:'Check task eligibility and company link'}
  if(!t.domain)return {status:'missing',reason:'Company domain missing'}
  if(!h)return {status:'missing',reason:'No eligible daily scan recorded'}
  if(h.status==='pending')return {status:'pending',reason:'Check in progress'}
  if(h.issue==='quota')return {status:'review',reason:'Daily limit reached'}
  if(h.status==='unavailable'||!isFresh(h,now)){
    const reason=h.status==='unavailable'?h.issue==='access'?'Access restricted':h.issue==='board'?'Board unavailable':'Source unavailable':'Check expired'
    return {status:'review',reason}
  }
  if(h.status==='verified'&&h.jobs.length)return {status:'jobs',reason:h.graduate?.title||h.jobs[0].title}
  if(h.status==='empty')return {status:'empty',reason:'No open roles on checked source'}
  if(h.applyVia&&publicAtsLink(h.applyUrl||''))return {status:'route',reason:applicationName[h.applyVia]}
  const issues:Partial<Record<NonNullable<TaskHiring['issue']>,string>>={
    javascript:'Needs JavaScript',no_link:'No verified careers link',closed:'Posting closed',
    undated:'Posting date unverified',expired:'Expired or stale job',external:'External portal not verified',
    ownership:'Employer not confirmed',details:'Job detail not verified',board:'Board unavailable',
  }
  const reason=h.issue&&issues[h.issue]||'No dated opening verified'
  return {status:'review',reason}
}

// Count one company per loaded queue. Prefer the freshest useful evidence;
// a later stale, future or unlinked task must not mask a verified result.
export function careerCoverage<T extends {raw:WorkspaceTask}>(rows:readonly T[],now=Date.now()) {
  const seen=new Map<string,{task:T;status:CoverageStatus;reason:string}>()
  const rank:CoverageStatus[]=['jobs','empty','route','pending','review','missing']
  let unlinked=0
  for(const task of rows) {
    const t=task.raw
    if(!t.companyId || t.ats?.linked===false){unlinked++;continue}
    const current=coverageStatus(t,now), older=seen.get(t.companyId)
    if(!older || rank.indexOf(current.status)<rank.indexOf(older.status) ||
      (current.status===older.status && Date.parse(t.hiring?.checkedAt||'')>Date.parse(older.task.raw.hiring?.checkedAt||'')))
      seen.set(t.companyId,{task,...current})
  }
  const companies=[...seen.values()]
  return {companies,unlinked}
}
