import type { DiscoveredJob } from "./hiring-signals-core.ts"
import { publicAtsLink } from "./workspace-ats-fields.ts"

type Frame = { tag:string; scope:"job"|"org"|"other"; field:string; start:number; value?:string }
const emptyTag=/^(?:meta|link|img|input|area|base|br|col|embed|hr|param|source|track|wbr)$/
const jobType=/^https?:\/\/schema\.org\/JobPosting\/?$/i
const orgType=/^https?:\/\/schema\.org\/Organization\/?$/i
function attrs(tag:string) {
  const result=new Map<string,string>()
  for(const a of tag.matchAll(/\s+([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g))
    result.set(a[1].toLowerCase(),a[2]??a[3]??a[4]??"")
  return result
}

// Only accept complete, balanced JobPosting scopes. Never borrow a name,
// link or publication date from another card or a nested organization.
export function jobMicrodata(html:string,base:string,domain:string):DiscoveredJob[] {
  if(!/schema\.org\/JobPosting/i.test(html))return []
  const jobs:DiscoveredJob[]=[]
  const stack:Frame[]=[]
  const data=new Map<string,string>()
  let invalid=false
  function finish(frame:Frame,end:number){
    if(!frame.field)return
    const v=(frame.value??html.slice(frame.start,end).replace(/<[^>]*>/g," "))
      .replace(/&amp;/gi,"&").replace(/&nbsp;|\s+/g," ").trim()
    if(!v||v.length>1000||(data.has(frame.field)&&data.get(frame.field)!==v))invalid=true
    data.set(frame.field,v)
  }
  function collect(){
    const title=data.get("title"),postedAt=data.get("datePosted"),link=data.get("url")
    const employerName=data.get("hiringOrganization"),employerUrl=data.get("orgUrl")
    if(invalid||!title||!postedAt||!link||!employerName)return
    try{
      const url=publicAtsLink(new URL(link,base).href)
      const target=new URL(url)
      if(target.hostname.replace(/^(?:www|careers?|jobs|recruitment|talent|apply)\./,"")!==domain ||
        !/^\/(?:[\w-]+\/){0,4}(?:careers?|jobs?|vacancies|positions|openings)\/[\w-]{2,160}\/?$/i.test(target.pathname) ||
        /delete|remove|unsubscribe|logout|login|submit|withdraw|cancel|apply/i.test(target.pathname))return
      if(employerUrl&&new URL(publicAtsLink(new URL(employerUrl,base).href)).hostname.replace(/^www\./,"")!==domain)return
      // The caller checks the declared name against HubSpot, even when a URL is present.
      jobs.push({title,postedAt,url,externalId:url,employerName,validThrough:data.get("validThrough"),department:"",location:""})
    }catch{ /* Unsafe or malformed evidence URL. */ }
  }
  for(const m of html.matchAll(/<(\/?)([a-z][\w-]*)\b[^<>]{0,1800}>/gi)){
    const tag=m[2].toLowerCase()
    if(m[1]){
      const frame=stack.pop()
      if(!frame)continue
      if(frame.tag!==tag)invalid=true
      finish(frame,m.index)
      if(!stack.length)collect()
      continue
    }
    if(!stack.length&&!/JobPosting/i.test(m[0]))continue
    const a=attrs(m[0]), type=a.get("itemtype")||"", prop=a.get("itemprop")||""
    let scope:Frame["scope"]=stack.at(-1)?.scope??"job", field=""
    if(!stack.length){
      if(!a.has("itemscope")||!jobType.test(type))continue
      data.clear()
      invalid=false
    }else if(a.has("itemscope")){
      if(jobType.test(type))invalid=true
      scope=scope==="job"&&prop==="hiringOrganization"&&orgType.test(type)?"org":"other"
    }else if(scope==="job"&&/^(title|datePosted|validThrough|url|hiringOrganization)$/.test(prop))field=prop
    else if(scope==="org")field=prop==="name"?"hiringOrganization":prop==="url"||prop==="sameAs"?"orgUrl":""
    if(a.has("hidden")||a.get("aria-hidden")==="true"||a.has("itemref"))invalid=true
    const value=a.get("content")??a.get("datetime")??a.get("href")
    const frame={tag,scope,field,value,start:m.index+m[0].length}
    if(emptyTag.test(tag))finish(frame,frame.start)
    else stack.push(frame)
    if(stack.length>50||jobs.length>=100)break
  }
  return jobs
}
