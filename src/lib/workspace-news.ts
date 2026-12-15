import { outreachMemo, readNewsMemo } from "./commandcode-outreach.ts";
import { isThirdPartyCompanyDomain } from "./company-domain-safety.ts";

export type News = {
  url: string; title: string; date: string;
  kind: "graduates" | "hiring" | "leadership" | "expansion";
  topics?:string[];
};
export type NewsResult = {
  source: News | null;
  newsStatus: "found" | "empty" | "missing_domain" | "unavailable" | "limit" | "disabled";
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
  if (/freeze|layoffs?|job cuts?|hiring scams?|suspends|fake job|fraud|student recruitment|graduates? from|graduation ceremony|تجميد|احتيال|تسريح|حفل تخرج/i.test(title)) return null;
  if (/\b(?:graduates?|internships?|apprenticeships?|trainees?)\b|خريج|تدريب تعاوني|متدربين/i.test(title)) return "graduates";
  if (/\b(?:hiring|hires|recruits?|recruitment|recruiting|jobs|vacancies|career opportunities|career fair|job fair|talent acquisition)\b|توظيف|وظائف|استقطاب المواهب|شواغر/i.test(title)) return "hiring";
  if (/(appoints?|names|welcomes|تعيين|تعيّن|تعين)/i.test(title) && /chief|director|head of|CEO|CHRO|مدير|رئيس/i.test(title)) return "leadership";
  if (/expands?|expansion|open(?:s|ing|ed)?|launches|افتتاح|توسع|توسّع|تفتتح/i.test(title)
      && /branch|plant|offices?|hub|facilit|distribution cent|factory|store|operations|campus|مقر|مكتب|فرع|فروع|مصنع|مركز/i.test(title)) return "expansion";
  return null;
}

// General search can omit published_date. Accept a press dateline at the start
// of the extract, never an arbitrary number, image filename or application deadline.
const arabicMonths = "يناير فبراير مارس أبريل مايو يونيو يوليو أغسطس سبتمبر أكتوبر نوفمبر ديسمبر".split(" ");
function dateline(content: unknown) {
  if (typeof content !== "string") return NaN;
  const lead = content.slice(0, 650).replace(/\s+/g, " ").replace(/[٠-٩]/g, s=>String("٠١٢٣٤٥٦٧٨٩".indexOf(s)));
  const match = lead.match(/(?:^|[،,|–—]\s*|(?:published(?: on)?|تاريخ النشر)\s*[:：]?\s*)(\d{1,2}) ([a-z]{3,9}|[ء-ي]+) (20\d\d)(?=\s*[:：|–—-]|\s*$)/i);
  if (!match) return NaN;
  const m = arabicMonths.indexOf(match[2]);
  const ms = m >= 0 ? Date.UTC(+match[3],m,+match[1]) : Date.parse(match[1]+" "+match[2]+" "+match[3]+" GMT");
  return new Date(ms).getUTCDate() === +match[1] ? ms : NaN;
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
export function validateNews(items: unknown, rawDomain: string): News | null {
  const domain = newsDomain(rawDomain);
  if (!domain || !Array.isArray(items)) return null;
  const matches: News[] = [];
  for (const item of items.slice(0, 10)) {
    if (typeof item?.url !== "string" || typeof item?.title !== "string" || item.url.length > 1000) continue;
    let link: URL;
    try { link = new URL(item.url); } catch { continue; }
    const host = link.hostname.replace(/^(?:www|news|newsroom|media|press)\./,"");
    if (link.protocol !== "https:" || link.port || link.username || link.password ||
        (host !== domain && link.hostname !== domain) || link.pathname.length < 4) continue;
    const title = item.title.trim();
    if (title.length < 8 || title.length > 185 || /[<>@{}\[\]\r\n\u202a-\u202e\u2066-\u2069]|\d(?:[ .()-]*\d){5}|https?:|ignore (?:previous|all)|instructions|تجاهل التعليمات/i.test(title)) continue;
    const kind = trigger(title);
    if (!kind) continue;
    const stamp = item.published_date;
    const lead = dateline(item.content);
    const date = stamp == null || stamp === "" ? lead :
      typeof stamp === "string" && /\b20\d{2}\b|^20\d{2}-/.test(stamp) ? Date.parse(stamp) : NaN;
    const now = Date.now();
    if (!Number.isFinite(date) || date > now || iso(date) < iso(now - 90*day) ||
        (Number.isFinite(lead) && Math.abs(date-lead) > 2*day)) continue;
    link.search = ""; link.hash = "";
    const topics=newsTopics(title,item.content);
    matches.push({url:link.href,title,kind,date:iso(date),...(topics.length?{topics}:{})});
  }
  const score = {graduates: 3, hiring: 3, leadership: 2, expansion: 1};
  return matches.sort((a,b)=>score[b.kind]-score[a.kind] || b.date.localeCompare(a.date))[0] ?? null;
}

const newsKey=(domain:string)=>["company-topics-v3",domain];

export function cachedNews(rawDomain:string):NewsResult|undefined {
  const domain=newsDomain(rawDomain||"");
  if(!domain)return;
  try {
    const value=readNewsMemo(newsKey(domain)) as News|undefined;
    if(!value)return;
    const source=validateNews([{...value,published_date:value.date}],domain);
    if(!source)return;
    const verifiedTopics=areas.map(([label])=>label).filter(label=>value.topics?.includes(label)).slice(0,3);
    if(verifiedTopics.length)source.topics=verifiedTopics;
    return {source,newsStatus:"found"};
  }catch{ return; }
}

export async function research(rawDomain: string): Promise<NewsResult> {
  const domain = newsDomain(rawDomain);
  if (!domain) return {source:null,newsStatus:"missing_domain"};
  const token = process.env.TAVILY_API_KEY?.trim();
  if (!token || process.env.DEMO_MODE === "true") return {source:null,newsStatus:"disabled"};
  try {
    const {value} = await outreachMemo("news", newsKey(domain), async () => {
      const now = Date.now();
      const res = await fetch("https://api.tavily.com/search", {
        method:"POST", headers:{"Content-Type":"application/json", Authorization:"Bearer "+token},
        body:JSON.stringify({
          query:"site:"+domain+" graduate programmes career opportunities recruitment hiring new facilities expansion",
          include_domains:[domain],topic:"general",start_date:iso(now-90*day),end_date:iso(now),
          include_published_date:true,max_results:10,search_depth:"basic",include_raw_content:false,include_answer:false
        }), cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)
      });
      if (!res.ok) throw Error("search");
      const {results} = await res.json();
      if (!Array.isArray(results)) throw Error("response");
      return validateNews(results,domain);
    });
    // Re-check freshness even on cache hits at the edge of the 90-day window.
    const source = value && value.date >= iso(Date.now()-90*day) ? value : null;
    return {source,newsStatus:source ? "found" : "empty"};
  } catch (error) {
    return {source:null,newsStatus:error instanceof Error && error.message === "Daily news limit reached." ? "limit" : "unavailable"};
  }
}
