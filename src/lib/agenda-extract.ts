import { corporateDomain } from './insight-opportunities.ts'

type Obj = Record<string,unknown>
const record = (input:unknown):input is Obj => !!input && typeof input==='object' && !Array.isArray(input)
const many = (v:unknown):unknown[] => v==null ? [] : Array.isArray(v) ? v : [v]
const typed = (row:Obj,type:RegExp) => many(row['@type']).some(k=>
  typeof k==='string' && type.test(k.replace(/^https?:\/\/schema\.org\//i,'')))
const eventType=/^(?:Event|BusinessEvent|EducationEvent|ConferenceEvent|EventSeries|SocialEvent)$/i
const entities:Record<string,string> = {amp:'&',nbsp:' ',quot:'"',apos:"'",lt:'<',gt:'>',ndash:'–',mdash:'—'}
function clean(raw:unknown) {
  if(typeof raw!=='string'||raw.length>1200)return ''
  const text=raw.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi,(_,entity:string)=>{
    const k=entity.toLowerCase()
    if(!k.startsWith('#'))return Object.hasOwn(entities,k)?entities[k]:' '
    const code=k.startsWith('#x')?parseInt(k.slice(2),16):Number(k.slice(1))
    return code>0&&code<=0x10ffff?String.fromCodePoint(code):' '
  }).replace(/\s+/g,' ').trim()
  return text.length<=180 && /\p{L}/u.test(text) &&
    !/^[=+\-@]|[<>@|\u0000-\u001f\u202a-\u202e\u2066-\u2069]|(?:https?:|www\.|javascript:|data:)|\d(?:[ .()-]*\d){7}|^(?:tbd|tba|n\/a|to be announced|unknown|غير محدد)$/i.test(text)?text:''
}
function domain(v:unknown){
  if(typeof v!=='string'||v.length>500)return ''
  try {
    const u=new URL(/^https?:\/\//i.test(v)?v:'https://'+v)
    if(u.username||u.password||u.port||/\.(?:localhost|local|invalid|internal|onion)$/i.test(u.hostname))return ''
    return corporateDomain(u.hostname)
  }catch{return ''}
}
type Add = (name:unknown,role:unknown,company:unknown,title:unknown,site:unknown)=>void
function structured(data:unknown,add:Add) {
  const items:Obj[]=[]
  const visit=(node:unknown,depth:number)=>{
    if(depth>7||items.length>=1500)return
    for(const item of many(node)){
      if(items.length>=1500)break
      if(!record(item))continue
      items.push(item)
      visit(item['@graph'],depth+1)
      visit(item.subEvent??item.subEvents,depth+1)
    }
  }
  visit(data,0)
  const ids=new Map<string,Obj|null>()
  for(const obj of items){
    const id=obj['@id']
    if(typeof id==='string')ids.set(id,ids.has(id)?null:obj)
  }
  function ref(v:unknown){
    if(!record(v))return null
    const id=v['@id']
    if(typeof id==='string'&&Object.keys(v).length===1)return ids.get(id)??null
    return v
  }
  for(const obj of items) {
    if(!typed(obj,eventType)||!clean(obj.name))continue
    for(const value of [obj.performer,obj.speaker]){
      for(const raw of many(value).slice(0,100)){
        const person=ref(raw)
        if(!person||!typed(person,/^Person$/i))continue
        const affiliations=many(person.worksFor??person.affiliation)
        if(affiliations.length!==1)continue
        const org=ref(affiliations[0])
        if(org?.['@type']&&!typed(org,/^(?:Organization|Corporation|LocalBusiness|EducationalOrganization|GovernmentOrganization|CollegeOrUniversity)$/i))continue
        add(person.name,person.jobTitle??person.roleName,org?.name??affiliations[0],obj.name,org?.url)
      }
    }
  }
}
const aliases=[
  /^(?:speaker(?: name)?|presenter(?: name)?|panelist|name|اسم المتحدث|المتحدث(?:ة)?|الاسم|المحاضر)$/,
  /^(?:job title|role|position|speaker (?:role|title)|designation|title|المسمى الوظيفي|المنصب|المسمى|الوظيفة)$/,
  /^(?:company(?: name)?|employer|organisation|organization|affiliation|الشركة|جهة العمل|المؤسسة|اسم الشركة)$/,
  /^(?:(?:session|talk|presentation|panel)(?: title| name| topic)?|topic|عنوان الجلسة|الجلسة|موضوع الجلسة|الموضوع|عنوان المحاضرة)$/,
  /^(?:company (?:domain|website|url)|domain|website|الموقع الإلكتروني|موقع الشركة|نطاق الشركة)$/,
]
function table(html:string,add:Add) {
  let cols:number[]|undefined,count=0
  for(const row of html.matchAll(/<tr\b([^>]{0,500})>([\s\S]{0,15000}?)<\/tr\s*>/gi)){
    if(++count>1500)break
    if(/\b(?:hidden|rowspan|colspan)\b|display\s*:\s*none/i.test(row[0]))continue
    const cells=[...row[2].matchAll(/<t[dh]\b[^>]{0,500}>([\s\S]{0,1500}?)<\/t[dh]\s*>/gi)]
      .map(m=>m[1].replace(/<[^>]{1,500}>/g,' ').replace(/\s+/g,' ').trim())
    if(cells.length<4||cells.length>25)continue
    if(!cols||/<th\b/i.test(row[2])){
      const headers=cells.map(c=>clean(c).toLowerCase().replace(/[_-]/g,' '))
      const indices=aliases.map(pattern=>{
        const found=headers.map((h,i)=>pattern.test(h)?i:-1).filter(i=>i>=0)
        return found.length===1?found[0]:-1
      })
      if(indices.slice(0,4).every(i=>i>=0)){cols=indices;continue}
      if(!cols||/<th\b/i.test(row[2]))continue
    }
    const [name,role,company,title,site]=cols.map(i=>cells[i])
    add(name,role,company,title,site)
  }
}

// Public speaker lists only. Parse plain strings without DOM, remote contexts,
// script execution, linked downloads or positional guesses for missing columns.
export function extractAgenda(markup:string):string {
  if(!markup || markup.length>1_048_576)return ''
  const rows:string[]=[],seen=new Set<string>()
  let length=0
  const add:Add=(a,b,c,d,e)=>{
    if(rows.length>=100)return
    const fields=[a,b,c,d].map(clean)
    if(fields.some(x=>!x))return
    const key=[fields[0],fields[2],fields[3]].join('\t').toLowerCase()
    if(seen.has(key))return
    const host=domain(e)
    if(host)fields.push(host)
    const line=fields.join('\t')
    if(length+line.length+1>50000)return
    seen.add(key)
    length+=line.length+1
    rows.push(line)
  }
  const body=markup.replace(/<!--[\s\S]*?-->|<(style|template|noscript|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
  const text=body.replace(/<script\b([^>]{0,1500})>([\s\S]*?)<\/script\s*>/gi,(_,attrs:string,raw:string)=>{
    if(rows.length<100&&/\stype\s*=\s*["']application\/ld\+json["']/i.test(attrs)){
      try{structured(JSON.parse(raw),add)}catch{ /* Continue with the next independent block. */ }
    }
    return ' '
  })
  for(const item of text.matchAll(/<table\b([^>]{0,1000})>([\s\S]*?)<\/table\s*>/gi)){
    if(rows.length===100)break
    if(!/\bhidden\b|display\s*:\s*none/i.test(item[1]))table(item[2],add)
  }
  return rows.join('\n')
}
