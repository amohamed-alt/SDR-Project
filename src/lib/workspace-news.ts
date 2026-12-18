import { outreachMemo, readNewsMemo } from "./commandcode-outreach.ts";
import { isThirdPartyCompanyDomain } from "./company-domain-safety.ts";

export type News = {
  url: string; title: string; date: string;
  kind: "graduates" | "hiring" | "leadership" | "expansion";
  publisher: "company" | "linkedin" | "press";
  topics?:string[];
  /** A verified dated vacancy, never inferred from a news snippet. */
  posting?:boolean;
};
export type NewsResult = {
  source: News | null;
  newsStatus: "found" | "empty" | "missing_domain" | "unavailable" | "limit" | "disabled";
  newsReason?: string;
};
const day = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

// Only domains reach the external search service. Never fetch a user-supplied URL.
export function newsDomain(raw: string): string {
  const host = raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  if (host.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) return "";
  if (/\.(?:invalid|test|example|internal|local|localhost|arpa|onion)$/.test(host) ||
      /^(?:com|gov|org|co|edu|net|ac)\.[a-z]{2}$/.test(host) ||
      /^(?:gmail\.com|yahoo\.com|icloud\.com|hotmail\.com|outlook\.com)$/.test(host) ||
      isThirdPartyCompanyDomain(host)) return "";
  return host;
}

function trigger(title: string): News["kind"] | null {
  if (/freeze|layoffs?|job cuts?|hiring scams?|suspends|fake job|fraud|student recruitment|graduates? from|graduation ceremony|not hiring|no vacancies|jobs? (?:board|search)|applications? closed|cancelled|rumou?rs?|تجميد|احتيال|تسريح|حفل تخرج|إيقاف التوظيف|إلغاء|توقف التوظيف|[?؟]/i.test(title)) return null;
  if (/\b(?:graduates?|internships?|apprenticeships?|trainees?|early careers?)\b|خريج|تدريب تعاوني|متدربين|تدريب منتهي بالتوظيف/i.test(title)) return "graduates";
  if (/\b(?:appoints?|names|welcomes)\b|تعيين|تعيّن|تعين/i.test(title) && /chief|director|head of|CEO|CHRO|مدير|رئيس/i.test(title)) return "leadership";
  if (/\b(?:hiring|hires|recruits?|recruitment|recruiting|jobs|vacancies|career opportunities|career fair|job fair|talent acquisition|open positions|walk.in interviews?|talent programme)\b|توظيف|وظائف|استقطاب المواهب|شواغر|فرص عمل|ملتقى المهنة/i.test(title)) return "hiring";
  if (/expands?|expansion|open(?:s|ing|ed)?|launches|inaugurates?|افتتاح|توسع|توسّع|تفتتح|يفتتح|تدشين/i.test(title)
      && /branch|plant|offices?|hub|facilit|distribution cent|factory|store|operations|campus|warehouse|hotel|hospital|\b(?:ports?|terminals?|rail|freight|routes?|logistics cent(?:er|re)s?)\b|ميناء|محطة|مقر|مكتب|فرع|فروع|مصنع|مركز|فندق|مستشفى/i.test(title)) return "expansion";
  return null;
}

// General search can omit published_date. Accept a press dateline at the start
// of the extract, never an arbitrary number, image filename or application deadline.
const arabicMonths = "يناير فبراير مارس أبريل مايو يونيو يوليو أغسطس سبتمبر أكتوبر نوفمبر ديسمبر".split(" ");
function dateline(content: unknown) {
  if (typeof content !== "string") return NaN;
  const lead = content.slice(0, 650).replace(/\s+/g, " ").replace(/[٠-٩]/g, s=>String("٠١٢٣٤٥٦٧٨٩".indexOf(s)));
  const match = lead.match(/(?:^|[،,|–—]\s*|(?:published(?: on)?|تاريخ النشر)\s*[:：]?\s*)(\d{1,2}) ([a-z]{3,9}|[ء-ي]+) (20\d\d)(?=\s*[:：|–—-]|\s*$)/i);
  if (!match) {
    const us=lead.match(/(?:^|[،,|–—]\s*|published(?: on)?\s*[:：]?\s*)([a-z]{3,9}) (\d{1,2}), (20\d\d)(?=\s*[:：|–—-]|\s*$)/i);
    const stamp=us?Date.parse(us[2]+" "+us[1]+" "+us[3]+" GMT"):NaN;
    return us&&new Date(stamp).getUTCDate()===+us[2]?stamp:NaN;
  }
  const m = arabicMonths.indexOf(match[2]);
  const ms = m >= 0 ? Date.UTC(+match[3],m,+match[1]) : Date.parse(match[1]+" "+match[2]+" "+match[3]+" GMT");
  return new Date(ms).getUTCDate() === +match[1] ? ms : NaN;
}

function publicationDate(stamp:unknown,datelineMs:number){
  if(stamp==null||stamp==="")return datelineMs;
  if(typeof stamp!=="string"||stamp.length>100)return NaN;
  const calendar=stamp.match(/^(20\d\d-\d\d-\d\d)(?=T|\s|$)/)?.[1];
  if(calendar){
    const midnight=Date.parse(calendar);
    if(!Number.isFinite(midnight)||iso(midnight)!==calendar)return NaN;
  }else if(!/\b(?:\d{1,2} [a-z]{3,9} 20\d\d|[a-z]{3,9} \d{1,2},? 20\d\d)\b/i.test(stamp))return NaN;
  return Date.parse(stamp);
}

// A search extract can reveal a far better work example than the employer’s
// general industry. Store only controlled topic labels, never the extract.
const areas:[string,RegExp][]=[
  ["analytics",/\bdata (?:analysis|analytics|science)\b|تحليل البيانات/i],
  ["engineering",/\bengineering\b|الهندسة/i],
  ["HR",/\bhuman resources\b|الموارد البشرية/i],
  ["service",/\bcustomer (?:care|service|support)\b|خدمة العملاء/i],
  ["operations",/\boperations\b|العمليات/i],
  ["finance",/\bfinance\b|الشؤون المالية/i],
];
function newsTopics(title:string,content:unknown){
  const snippet=typeof content==="string"?content.slice(0,2200):"";
  const safe=/ignore .*instructions|system prompt|تجاهل التعليمات|[\u202a-\u202e]/i.test(snippet)?"":snippet;
  return areas.filter(([,label])=>label.test(title+" "+safe)).map(([category])=>category).slice(0,3);
}
// Search public indexes only. A LinkedIn person, job listing or repost is
// never a company source. A press item must name the employer as its subject.
const publications:Record<string,[string,string]>={
  "reuters.com":["Reuters","رويترز"],"zawya.com":["Zawya","زاوية"],"arabnews.com":["Arab News","عرب نيوز"],
  "wam.ae":["WAM","وكالة أنباء الإمارات"],"spa.gov.sa":["SPA","وكالة الأنباء السعودية"],
  "thenationalnews.com":["The National","ذا ناشيونال"],"thepeninsulaqatar.com":["The Peninsula","ذا بنينسولا"],
  "gulf-times.com":["Gulf Times","جلف تايمز"],"gulfbusiness.com":["Gulf Business","جلف بيزنس"],
  "enterprise.news":["Enterprise","إنتربرايز"],"dailynewsegypt.com":["Daily News Egypt","ديلي نيوز إيجيبت"],
  "english.ahram.org.eg":["Ahram Online","الأهرام"],
};
const press=Object.keys(publications);
export function pressName(source:News,lang:"ar"|"en"){
  if(source.publisher!=="press")return "";
  const host=new URL(source.url).hostname.replace(/^www\./,"");
  return publications[host]?.[lang==="en"?0:1]??"";
}
function words(raw:string){
  return raw.normalize("NFKC").toLowerCase().replace(/[\u064B-\u065F\u0640]/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
}
function entity(company:string){
  if(company.length>140||/[\r\n@<>]|https?:|instructions|تجاهل|(?:\d\D*){6}/i.test(company))return "";
  const name=words(company).replace(/ (?:inc|ltd|llc|plc|pjsc|ksc|qpsc|limited|l l c)$/,"");
  return name.length<4||/^(?:company|group|holdings|bank|technology|unknown|not set|example|الشركة|مجموعة)$/u.test(name)?"":name;
}
function publisherOf(link:URL,title:string,domain:string,company:string):News["publisher"]|null {
  const host=link.hostname.replace(/^www\./,"");
  if(host===domain||host.replace(/^(?:news|newsroom|media|press|blog|careers|jobs)\./,"")===domain)return "company";
  const name=entity(company);
  if(!name)return null;
  const headline=words(title);
  const named=(" "+headline+" ").includes(" "+name+" ");
  if(/^(?:[a-z]{2}\.)?linkedin\.com$/.test(host)){
    let post:string;
    try{post=decodeURIComponent(link.pathname)}catch{return null}
    const slug=post.match(/^\/posts\/([a-z0-9-]+)_[\p{L}\p{M}\p{N}_-]*activity-\d{15,22}(?:-[a-z0-9_-]+)?\/?$/iu)?.[1];
    if(!slug||!named)return null;
    const author=slug.toLowerCase().replaceAll("-","");
    return author===name.replaceAll(" ","")||author===domain.split(".")[0].replaceAll("-","")?"linkedin":null;
  }
  if(!press.includes(host)||!headline.startsWith(name+" "))return null;
  // Also reject a short name that is only a prefix of a different company.
  return /^(?:s )?(?:opens?|launches|hires|to (?:hire|open|launch|recruit)|expands?|expansion|announces|appoints|recruits?|unveils|welcomes|inaugurates|starts|plans|invites|hiring|graduate|recruitment|تفتتح|تعلن|تطلق|تستقطب|تعين|توظف|تدشن|يعلن|يطلق|يفتتح)(?: |$)/u.test(headline.slice(name.length+1))?"press":null;
}
// A search engine may date a refreshed vacancy list. Only a specific
// announcement belongs in News. The careers scanner handles the listings.
function isListing(link: URL, title: string) {
  let path:string;
  try { path=decodeURIComponent(link.pathname).toLowerCase().replace(/\/+$/, ""); } catch { return true; }
  if (/\/(?:careers?|jobs?|vacancies|openings|search-jobs|job-search|available-jobs|open-positions|career-opportunities|وظائف|الوظائف|التوظيف)(?:\.html?)?$/u.test(path) ||
      /\/(?:jobs?|vacancies|job-details?|positions?|requisitions?)\//.test(path) ||
      /^(?:jobs|careers)\./.test(link.hostname) && !/\/(?:news|blog|events|press)\//.test(path)) return true;
  if (/\/(?:news|newsroom|press-releases|media|press)$/.test(path)) return true;
  return /(?:^|[|–—:-]\s*)(?:(?:search|browse|find|explore|view|all|latest|current|open|available)(?: (?:our|all|open|current|available|for))? )?(?:jobs?(?: and vacancies)?|vacancies|careers?|career opportunities|open positions|الوظائف المتاحة|الوظائف|البحث عن وظائف)(?=\s*(?:[|–—:-]|$)| (?:at|with|in) )/iu.test(title);
}
export function validateNews(items: unknown, rawDomain: string,company=""): News | null {
  const domain = newsDomain(rawDomain);
  if (!domain || !Array.isArray(items)) return null;
  const matches: News[] = [];
  for (const item of items.slice(0, 10)) {
    if (typeof item?.url !== "string" || typeof item?.title !== "string" || item.url.length > 1000||/[\s\\<>]/.test(item.url)) continue;
    let link: URL;
    try { link = new URL(item.url); } catch { continue; }
    if (link.protocol !== "https:" || link.port || link.username || link.password ||
        link.pathname.length < 4||/\/(?:login|signin|redirect|search|share)(?:\/|$)/i.test(link.pathname)) continue;
    const title = item.title.trim();
    if (title.length < 8 || title.length > 185 || /[<>@{}\[\]\r\n\u202a-\u202e\u2066-\u2069]|\d(?:[ .()-]*\d){5}|https?:|ignore (?:previous|all)|instructions|تجاهل التعليمات/i.test(title)) continue;
    const kind = trigger(title),publisher=publisherOf(link,title,domain,company);
    if (!kind||!publisher||isListing(link,title)) continue;
    const lead = dateline(item.content);
    const date = publicationDate(item.published_date,lead);
    const now = Date.now();
    if (!Number.isFinite(date) || date > now || iso(date) < iso(now - 90*day) ||
        (Number.isFinite(lead) && Math.abs(date-lead) > 2*day)) continue;
    link.search = ""; link.hash = "";
    const topics=newsTopics(title,item.content);
    matches.push({url:link.href,title,kind,publisher,date:iso(date),...(topics.length?{topics}:{})});
  }
  const score = {graduates: 3, hiring: 3, leadership: 2, expansion: 1};
  const ranks={company:3,linkedin:2,press:1};
  return matches.sort((a,b)=>score[b.kind]-score[a.kind]||ranks[b.publisher]-ranks[a.publisher]||b.date.localeCompare(a.date))[0] ?? null;
}

const newsKey=(domain:string,company:string)=>["company-events-v5",domain,entity(company)];

function revalidate(value:unknown,domain:string,company:string):News|null {
  if(!value||typeof value!=="object")return null;
  const cached=value as News;
  const source=validateNews([{...cached,published_date:cached.date}],domain,company);
  if(!source)return null;
  const verifiedTopics=areas.map(([label])=>label).filter(label=>Array.isArray(cached.topics)&&cached.topics.includes(label)).slice(0,3);
  if(verifiedTopics.length)source.topics=verifiedTopics;
  return source;
}

function outcome(status:NewsResult["newsStatus"],source:News|null=null):NewsResult {
  const reasons={
    found:source?.publisher==="linkedin"?"Publicly indexed LinkedIn company post. Check the original post before sending.":
      source?.publisher==="press"?"Dated press coverage. Attribute it to the publication when referring to the announcement.":"Dated announcement from the company’s website.",
    empty:"No recent item matched the employer, event and publication date. Check the company domain or try a different angle.",
    missing_domain:"Add a verifiable employer website in HubSpot to search for news.",
    unavailable:"Search could not finish. Check the search provider and try later. No news is claimed.",
    limit:"The team has used today’s 15 web searches. Try again tomorrow.",
    disabled:"Web search is disabled. Ask the administrator to check the search configuration.",
  };
  return {source,newsStatus:status,newsReason:reasons[status]};
}

export function cachedNews(rawDomain:string,company=""):NewsResult|undefined {
  const domain=newsDomain(rawDomain||"");
  if(!domain)return;
  try {
    const source=revalidate(readNewsMemo(newsKey(domain,company)),domain,company);
    if(source)return outcome("found",source);
  }catch{ return; }
}

export async function research(rawDomain: string,company=""): Promise<NewsResult> {
  const domain = newsDomain(rawDomain||"");
  if (!domain) return outcome("missing_domain");
  const token = process.env.TAVILY_API_KEY?.trim();
  if (!token || process.env.DEMO_MODE === "true") return outcome("disabled");
  try {
    const {value} = await outreachMemo("news", newsKey(domain,company), async () => {
      const now = Date.now();
      // Use one bounded search. Search terms come only from the public host.
      // The full CRM employer label is used locally to disambiguate publishers.
      const broad=!!entity(company);
      const terms=broad?'"'+domain.split(".")[0].replaceAll("-"," ")+'" '+domain:"site:"+domain;
      const res = await fetch("https://api.tavily.com/search", {
        method:"POST", headers:{"Content-Type":"application/json", Authorization:"Bearer "+token},
        body:JSON.stringify({
          query:terms+" company news press releases expansion new facilities launches recruitment programme",
          include_domains:broad?[domain,"linkedin.com",...press]:[domain],topic:"general",start_date:iso(now-90*day),end_date:iso(now),
          include_published_date:true,max_results:10,search_depth:"basic",include_raw_content:false,include_answer:false
        }), cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)
      });
      if (!res.ok) throw Error("search-"+res.status);
      const {results} = await res.json();
      if (!Array.isArray(results)) throw Error("response");
      return validateNews(results,domain,company);
    });
    const source=revalidate(value,domain,company);
    return outcome(source?"found":"empty",source);
  } catch (error) {
    const code=error instanceof Error?error.message:"";
    if(code==="Daily news limit reached.")return outcome("limit");
    if(/^search-(?:401|403)$/.test(code))return {...outcome("unavailable"),newsReason:"The search provider refused access. Ask the administrator to check the search API key."};
    if(/^search-(?:402|429|432)$/.test(code))return {...outcome("unavailable"),newsReason:"The search provider is limiting requests. Check provider credits or try again later."};
    return outcome("unavailable");
  }
}
