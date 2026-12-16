import type { DiscoveredJob } from "./hiring-signals-core.ts"

export const ownHost = (host:string,domain:string) =>
  host===domain || host.replace(/^(?:www|careers?|jobs|recruitment|talent|apply)\./,"")===domain

// Decode once and reject encoded separators, private endpoints, actions and
// nested escapes. Only URLs on the known employer's own host family qualify.
function employerPath(url:URL,domain:string) {
  if(!ownHost(url.hostname,domain)||/%(?:25|2[ef]|5c|3[fb]|23)|\\|;/i.test(url.pathname))return ""
  try {
    const path=decodeURIComponent(url.pathname).toLowerCase()
    if(!/^\/[\p{L}\p{M}\p{N}/_.~-]*$/u.test(path)||path.includes("//")||
      /(?:^|[/_.-])(?:admin|login|sign-?in|api|privacy|blog|news|unsubscribe|delete|remove|cancel|logout|sign-?out|withdraw|edit|submit|reset|confirm|register|password|token|profile|account|auth|activate|redirect|tracking|download|share|archive)(?:[./_-]|$)/i.test(path))return ""
    return path
  }catch{return ""}
}
export function employerPage(link:string,domain:string) {
  const url=new URL(link),path=employerPath(url,domain)
  return !!path&&(/^(?:careers?|jobs|recruitment|talent|apply)\./.test(url.hostname)||
    /(?:^|[./_-])(?:careers?|jobs?|recruitment|vacancies|vacancy|join-?us|join-our-team|work-with-us|apply|openings|positions|talent|توظيف|وظائف|التوظيف|الوظائف|فرص-العمل|الوظائف-الشاغرة|انضم-إلينا|الشواغر)(?:[./_-]|$)/iu.test(path))
}

const detailPath=/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:(?:careers?|recruitment|الوظائف|التوظيف)\/)?(?:jobs?|careers?|job-?details?|vacanc(?:ies|y)|positions?|openings?|وظائف|الوظائف|وظيفة|الشواغر)\/([\p{L}\p{M}\p{N}_.~-]{2,160})(?:\/([\p{L}\p{M}\p{N}_-]{1,160}))?\/?$/iu
export function jobDetail(link:string,domain:string) {
  const path=employerPath(new URL(link),domain)
  if(!path||/edit|cancel|unsubscribe|remove|delete|logout|withdraw|sign[-_]?out|apply|submit|\.pdf|\.exe|\.zip|\.doc/i.test(path))return false
  const match=detailPath.exec(path)
  if(!match)return false
  const slug=match[2]||match[1]
  return !/^(?:[a-z]{2}(?:-[a-z]{2})?|index|home|search|all|results|list|listings|latest|vacancies|openings|jobs?|careers?|(?:job|open|current)-(?:listings|vacancies|openings|positions|opportunities|search)|opportunities|apply|الوظائف|الشواغر)(?:\.\w{2,5})?$/i.test(slug)
}

function normalized(text:string) {
  return text.normalize("NFKC").replace(/[\u200e\u200f\u064b-\u065f\u0640]/g,"").replace(/&(?:nbsp|raquo|rarr|larr);|[›»«←→➜↗]/gi," ")
    .replace(/\s+/g," ").replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu,"").trim()
}
const enNav=/^(?:(?:view|browse|explore|see|find|check|search(?: for)?|discover|visit) )?(?:(?:our|all|latest|available|current|open|new) ){0,3}(?:careers?|jobs?|vacancies|positions|job (?:openings|opportunities|vacancies|search|listings|portal)|career (?:opportunities|portal|openings)|opportunities|openings|join us|join our team|work (?:with|for) us)(?: now)?$/i
const arNav=/^(?:(?:عرض|اعرض|استعرض|تصفح|اكتشف|شاهد|ابحث عن|استكشف) )?(?:(?:كل|جميع|أحدث|احدث|كافة) )?(?:(?:ال)?وظائف|(?:ال)?شواغر|(?:ال)?توظيف|بوابة التوظيف|فرص (?:العمل|التوظيف|وظيفية)|الفرص الوظيفية|العمل معنا|انضم (?:إلينا|الينا|لفريقنا|إلى فريقنا|الى فريقنا)|البحث عن وظائف)(?: (?:الشاغرة|المتاحة|الحالية|لدينا|الآن|الان)){0,2}$/u
export function careerLabel(text:string) {
  const label=normalized(text)
  return enNav.test(label)||arNav.test(label)
}
export function applyLabel(text:string){
  return /^(?:apply(?: now| here| for (?:this |the )?(?:job|role|position)| online)?|start application|submit application|(?:قدم|تقدم|التقديم|تقديم|قدم طلبك)(?: الآن| الان| للوظيفة| على الوظيفة| هنا| لهذه الوظيفة)?)$/iu.test(normalized(text))
}

const monthNames=["january","february","march","april","may","june","july","august","september","october","november","december"]
const arMonths=["يناير","فبراير","مارس","ابريل","مايو","يونيو","يوليو","اغسطس","سبتمبر","اكتوبر","نوفمبر","ديسمبر"]
function date(raw:string) {
  const text=raw.toLowerCase().replace(/[أإ]/g,"ا").replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632))
  const iso=text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d|t\d)/)
  if(iso)return iso[1]+"-"+iso[2].padStart(2,"0")+"-"+iso[3].padStart(2,"0")
  // Only named months or unambiguous year-first dates. Numeric 03/04
  // and relative dates like "today" can't justify a recent posting claim.
  const m=text.match(/^(\d{1,2})[ -]+(\p{L}{3,12})[ ,-]+(20\d{2})(?!\d)/u)
  const us=text.match(/^(\p{L}{3,12})\s+(\d{1,2})[, ]+(20\d{2})(?!\d)/u)
  if(!m&&!us)return ""
  const name=m?m[2]:us![1]
  const ix=monthNames.findIndex((v,i)=>v===name||v.slice(0,3)===name||arMonths[i]===name)
  if(ix<0)return ""
  return (m||us)![3]+"-"+String(ix+1).padStart(2,"0")+"-"+(m?m[1]:us![2]).padStart(2,"0")
}

const posted=/(?:\b(?:date posted|posting date|posted(?: on)?|published on|publication date|posted date|job posting date)|تاريخ (?:النشر|الإعلان|الاعلان|نشر الوظيفة)|نشر في|تم النشر في)\s*[:\-–]?\s*/giu
const expiry=/(?:\b(?:closing date|expires(?: on)?|applications? (?:deadline|close[sd]?(?: on)?)|apply (?:by|before)|valid through|deadline)|آخر موعد للتقديم|تاريخ (?:الإغلاق|إغلاق التقديم|انتهاء التقديم|الانتهاء))\s*[:\-–]?\s*/giu
const text=(v:string)=>v.replace(/<[^>]{0,2000}>|&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/\s+/g," ").trim()
const ownership=/\b(?:on behalf of|for our client|our client is|recruiting for|hiring company|hiring organi[sz]ation|company name)\b|\b(?:employer|company)\s*[:\-–]|بالنيابة عن|لصالح عميل|اسم الشركة|جهة التوظيف|صاحب العمل|الشركة\s*[:\-–]/iu
const roleEvidence=/\b(?:job description|responsibilities|qualifications|job requirements|job summary|what you.ll do)\b|الوصف الوظيفي|المهام|المسؤوليات|المؤهلات|متطلبات الوظيفة/iu

// Strict fallback for a single first-party detail page. Do not infer an opening
// from a date in a footer, SEO metadata, a list of nearby roles or a generic form.
export function visibleJob(body:string,url:string,domain:string,card=false):DiscoveredJob|undefined {
  if(card?!employerPage(url,domain):!jobDetail(url,domain))return
  const scope=body.match(/<main\b[^>]*>[\s\S]*?<\/main\s*>/i)?.[0]??body
  const main=scope.replace(/<svg\b[^>]*>[\s\S]*?<\/svg\s*>/gi," ")
  if(main.length>180000||/\s(?:hidden(?:\s|=|>)|aria-hidden\s*=\s*["']?true)|display\s*:\s*none|visibility\s*:\s*hidden/i.test(main))return
  const heading=card?/<h[23]\b[^>]*>([\s\S]{1,450}?)<\/h[23]\s*>/gi:/<h1\b[^>]*>([\s\S]{1,450}?)<\/h1\s*>/gi
  const titles=[...main.matchAll(heading)]
  if(titles.length!==1)return
  const title=text(titles[0][1])
  if(title.length<3||!/\p{L}/u.test(title)||careerLabel(title)||applyLabel(title)||/^(?:job details?|job description|تفاصيل الوظيفة|الوصف الوظيفي)$/i.test(title)||/\b(?:closed|expired|filled)\b|مغلقة|منتهية/iu.test(title))return
  const content=text(main)
  if(ownership.test(content)||!roleEvidence.test(content)||/related (jobs|positions)|similar jobs|وظائف مشابهة/i.test(content))return
  const dates=[...content.matchAll(posted)], limits=[...content.matchAll(expiry)]
  if(dates.length!==1||limits.length>1)return
  const after=(match:RegExpMatchArray)=>date(content.slice(match.index!+match[0].length,match.index!+match[0].length+36))
  const postedAt=after(dates[0]),validThrough=limits.length?after(limits[0]):undefined
  if(!postedAt||validThrough==="")return
  return {externalId:url,title,url,location:"",department:"",postedAt,validThrough}
}
