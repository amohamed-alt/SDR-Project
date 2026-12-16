import type { TaskHiring } from './task-hiring-source.ts'
import { applicationName, type CareerChange } from './career-intel.ts'
import { publicAtsLink } from './workspace-ats-fields.ts'

type Snapshot = Pick<TaskHiring,'checkedAt'|'sourceUrl'|'applyVia'|'applyUrl'|'jobs'|'status'|'activeJobs'>
const MAX_AGE=60*86_400_000
const compact=(v:string)=>v.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ')
const sameRole=(a:Snapshot['jobs'][number],b:Snapshot['jobs'][number])=>
  compact(a.title)===compact(b.title)&&compact(a.location)===compact(b.location)

function snapshot(h:TaskHiring):Snapshot | null {
  if (!publicAtsLink(h.sourceUrl)||!Number.isFinite(Date.parse(h.checkedAt))||
      h.status==='pending'||h.status==='unavailable') return null
  if (h.status!=='verified' && h.status!=='empty' && !(h.applyVia&&publicAtsLink(h.applyUrl||''))) return null
  const {checkedAt,sourceUrl,status,activeJobs,applyVia,applyUrl}=h
  return {checkedAt,sourceUrl,status,activeJobs,applyVia,applyUrl,
    jobs:h.jobs.slice(0,3).map(({title,location,url,postedAt})=>({title,location,url,postedAt}))}
}

function provider(url:string){
  const host=new URL(url).hostname
  if(/^(?:job-)?boards\.greenhouse\.io$/.test(host))return 'Greenhouse'
  if(/^jobs(?:\.eu)?\.lever\.co$/.test(host))return 'Lever'
  if(/^(?:jobs|careers)\.smartrecruiters\.com$/.test(host))return 'SmartRecruiters'
  if(host==='jobs.ashbyhq.com')return 'Ashby'
  if(host.endsWith('.recruitee.com'))return 'Recruitee'
  if(host==='apply.workable.com')return 'Workable'
  return ''
}

function compare(current:Snapshot,history:Snapshot[]):CareerChange[]{
  const changes:CareerChange[]=[]
  const priorRoute=history.find(x=>x.applyVia&&publicAtsLink(x.applyUrl||''))
  // Don't compare application methods from unrelated vacancies in one account.
  if(priorRoute?.applyVia&&current.applyVia&&current.applyUrl&&current.applyUrl===priorRoute.applyUrl&&
      priorRoute.applyVia!==current.applyVia) {
    changes.push({kind:'application',previousAt:priorRoute.checkedAt,previousUrl:current.applyUrl,
      before:applicationName[priorRoute.applyVia],after:applicationName[current.applyVia],url:current.applyUrl})
  }
  if(current.status!=='verified')return changes
  const previous=history.find(x=>x.status==='verified'||x.status==='empty')
  if(!previous)return changes
  const before=provider(previous.sourceUrl),after=provider(current.sourceUrl)
  if(before&&after&&before!==after)changes.push({kind:'board',before,after,previousAt:previous.checkedAt,
    previousUrl:previous.sourceUrl,url:current.sourceUrl})
  if(previous.sourceUrl!==current.sourceUrl)return changes
  for(const job of current.jobs){
    if(!(Date.parse(job.postedAt)>Date.parse(previous.checkedAt)) || !publicAtsLink(job.url))continue
    const match=history.find(x=>x.sourceUrl===current.sourceUrl&&x.jobs.some(old=>sameRole(old,job)))
    const old=match?.jobs.find(x=>sameRole(x,job))
    if(match&&old){
      if(!old.postedAt || old.url===job.url || !job.location || old.url===current.sourceUrl ||
          job.url===current.sourceUrl || Date.parse(old.postedAt)>=Date.parse(job.postedAt))continue
      changes.push({kind:'repost',previousAt:match.checkedAt,previousUrl:old.url,
        before:old.title+' · '+old.postedAt.slice(0,10),after:job.title+' · '+job.postedAt.slice(0,10),
        url:job.url,postedAt:job.postedAt})
    }else if(!previous.jobs.some(old=>old.url===job.url)){
      changes.push({kind:'posting',previousAt:previous.checkedAt,previousUrl:previous.sourceUrl,
        before:previous.status==='empty'?'No openings observed':'Earlier check',after:job.title,
        url:job.url,postedAt:job.postedAt})
    }
  }
  return changes
}

// A rolling record of the last reliable observations per CRM identity + domain.
// Keep it separate from the request fingerprint, which changes when URLs change.
export function createCareerHistory() {
  const saved=new Map<string,Snapshot[]>()
  function add(key:string,h:TaskHiring){
    const item=snapshot(h)
    if(!item)return
    const old=saved.get(key)||[]
    saved.delete(key)
    saved.set(key,[item,...old.filter(x=>x.checkedAt!==item.checkedAt)].slice(0,4))
    if(saved.size>1200)saved.delete(saved.keys().next().value!)
  }
  function restore(values:unknown,now:number){
    if(!Array.isArray(values))return
    for(const row of values.slice(-1200)){
      if(!Array.isArray(row)||!/^[a-f0-9]{64}$/.test(row[0])||!Array.isArray(row[1]))continue
      for(const raw of row[1].slice(0,4).reverse()){
        if(!raw||!Array.isArray(raw.jobs)||!(Date.parse(raw.checkedAt)<=now&&Date.parse(raw.checkedAt)>now-MAX_AGE))continue
        add(row[0],raw)
      }
    }
  }
  function attach(key:string,h:TaskHiring) {
    const current=snapshot(h)
    if(!current)return h
    const prior=(saved.get(key)||[]).filter(x=>{
      const age=Date.parse(h.checkedAt)-Date.parse(x.checkedAt)
      return age>0&&age<MAX_AGE
    })
    return prior.length?{...h,previousAt:prior[0].checkedAt,changes:compare(current,prior)}:h
  }
  return {add,restore,attach,entries:(now:number)=>[...saved].filter(([,values])=>Date.parse(values[0].checkedAt)>now-MAX_AGE)}
}
