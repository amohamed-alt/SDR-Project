import { scanBoard } from "./hiring-board.ts";
import { jobMicrodata } from "./job-microdata.ts";
import { detectHiringSource, parseJobPostingJsonLd, type DiscoveredJob, type HiringSource } from "./hiring-signals-core.ts";
import { readEmployerHome, readPublicCareerResource } from "./workspace-ats-home.ts";
import { publicAtsLink } from "./workspace-ats-fields.ts";
import { newsDomain } from "./workspace-news.ts";
import { graduationSignal, type CareerChange } from "./career-intel.ts";

export type Journey = {
  steps: {kind:"careers"|"board"|"job"|"apply"; url:string}[];
  stop: "email"|"linkedin"|"form"|"account"|"external"|"incomplete"|"access"|"javascript"|"unreachable"|"empty";
  fields?: number;
  required?: number;
};
export type TaskHiring = {
  status: "verified" | "empty" | "unconfirmed" | "pending" | "unavailable";
  checkedAt: string;
  sourceUrl: string;
  activeJobs: number;
  newJobs7d: number;
  jobs: {title:string; url:string; postedAt:string; location:string; excerpt?:string}[];
  applyVia?: "email" | "linkedin" | "form";
  applyUrl?: string;
  graduate?: {kind:"tamheer"|"graduate"; title:string; url:string; postedAt:string};
  changes?: CareerChange[];
  previousAt?: string;
  journey?: Journey;
  issue?: "access" | "javascript" | "unreachable" | "quota" | "no_link" | "unverified" | "board";
};
export type HiringSubject = { domain: string; company: string; career: string; evidence: string; urls?: string[] };
const DAY = 86_400_000;

export function hiringState(status: TaskHiring["status"], checkedAt = "", sourceUrl = ""): TaskHiring {
  return { status, checkedAt, sourceUrl, activeJobs: 0, newJobs7d: 0, jobs: [] };
}

const compact = (s: string) => s.toLowerCase().replace(/[^\p{L}\d]/gu, "");
const ownHost = (host: string, domain: string) =>
  host === domain || host.replace(/^(?:www|careers?|jobs|recruitment|talent|apply)\./, "") === domain;
function employerPage(link: string, domain: string) {
  if (!link) return false;
  const url = new URL(link);
  if (/%(?![a-f0-9]{2})|%2[ef]|%5c/i.test(url.pathname)) return false;
  return ownHost(url.hostname, domain) && !/\/(?:admin|login|sign-?in|api|privacy|blog|news|unsubscribe|delete|remove|cancel|logout)(\/|$)/i.test(url.pathname)
    && (/^(?:careers?|jobs|recruitment|talent|apply)\./.test(url.hostname) ||
        /(?:^|[./_-])(?:careers?|jobs?|recruitment|vacancies|join-us|work-with-us|apply|openings|positions|talent|وظائف|التوظيف|الوظائف)(?:[./_-]|$)/iu.test(decodeURI(url.pathname)));
}

// Check the host and employer tenant before deriving any provider endpoint.
// A stored vendor name, a portal homepage or a hostname embedded in a path cannot authorize a lookup.
function board(link: string, s: HiringSubject, linkedByEmployer = false): HiringSource | null {
  if (!link) return null;
  const url = new URL(link);
  if (!/^(?:(?:boards|job-boards)\.greenhouse\.io|jobs(?:\.eu)?\.lever\.co|(?:jobs|careers)\.smartrecruiters\.com|jobs\.ashbyhq\.com|[\w-]+\.recruitee\.com|apply\.workable\.com)$/.test(url.hostname)) return null;
  const tenant = url.pathname.split("/")[1];
  if (!url.hostname.endsWith(".recruitee.com") && !/^[\w-]{2,90}$/.test(tenant)) return null;
  const source = detectHiringSource(url.origin + "/" + (url.hostname.endsWith(".recruitee.com") ? "" : tenant), "");
  const key = source.key.replace(/^(?:ashby|recruitee|workable):/, "");
  if (!/^[\w-]{2,90}$/.test(key) || /^(?:jobs?|careers?|home|www|login|support|search|help|apply|embed|api|privacy)$/i.test(key)) return null;
  const brand = compact(key);
  if (!linkedByEmployer && ![compact(s.domain.split(".")[0]), compact(s.company)].includes(brand)) return null;
  return source;
}

function publicText(value: string, max: number) {
  if (typeof value !== "string" || value.length > max ||
      /[<>{}@\u0000-\u001f\u202a-\u202e\u2066-\u2069]|https?:|www\.|\d(?:[ .()-]*\d){6}|ignore.*instruction|تجاهل التعليمات/i.test(value)) return "";
  return value.replace(/\s+/g, " ").trim();
}
function roleExcerpt(raw = "") {
  const text = markup(raw.slice(0,2500)).replace(/<[^>]*>|&(?:#\d+|\w+);/g," ").replace(/\s+/g," ").trim();
  if (!text || /(?:prompt|instructions?|ignore|assistant|click here|تجاهل|تعليمات|اضغط هنا|@|https?:|www\.|\d(?:[ .()-]*\d){6})/i.test(text)) return "";
  return publicText(text.slice(0,280),280);
}
function calendar(raw: string) {
  const date = raw.match(/^(20\d\d-\d\d-\d\d)(?:T| |$)/)?.[1];
  if (!date || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date) return NaN;
  return Date.parse(raw);
}
function eligibleEmployer(job: DiscoveredJob, s: HiringSubject) {
  if (job.employerUrl && newsDomain(job.employerUrl)) return newsDomain(job.employerUrl) === s.domain;
  if (!job.employerName) return true;
  const name = compact(job.employerName), brand = compact(s.domain.split(".")[0]), crm = compact(s.company);
  return !!name && (crm === name || brand === name);
}
function summarize(candidates: DiscoveredJob[], s: HiringSubject, sourceUrl: string, checkedAt: string,
    explicitEmpty: boolean, provider?: HiringSource) {
  const now = Date.parse(checkedAt), distinct = new Map<string,TaskHiring["jobs"][number]>();
  for (const job of candidates.slice(0, 500)) {
    if (!provider && !eligibleEmployer(job, s)) continue;
    const title = publicText(job.title, 125), location = publicText(job.location, 90);
    if (!title || /no (?:jobs|vacancies)|positions? closed|لا توجد وظائف/i.test(title)) continue;
    // A provider "updated" or internal creation time isn't a public posting date.
    const hasPublishedDate = !provider || provider.kind === "smartrecruiters" || provider.key.startsWith("ashby:");
    const posted = hasPublishedDate && job.postedAt ? calendar(job.postedAt) : NaN;
    if (posted > now || (hasPublishedDate && job.postedAt && !Number.isFinite(posted))) continue;
    if (!provider && (!Number.isFinite(posted) || posted < now - 30 * DAY)) continue;
    if (job.validThrough && !(calendar(job.validThrough) >= now)) continue;
    let url = publicAtsLink(job.url) || sourceUrl;
    const vendor = board(url, s, true);
    if (!ownHost(new URL(url).hostname, s.domain) &&
        !(provider && vendor && vendor.kind === provider.kind && vendor.key === provider.key)) url = sourceUrl;
    const id = compact(title) + "|" + compact(location);
    const postedAt = Number.isFinite(posted) ? new Date(posted).toISOString() : "";
    const excerpt = roleExcerpt(job.description);
    if (!distinct.has(id) || postedAt > distinct.get(id)!.postedAt) distinct.set(id, {title, location, url, postedAt, ...(excerpt?{excerpt}:{})});
  }
  const jobs = [...distinct.values()].sort((a,b) => b.postedAt.localeCompare(a.postedAt));
  if (!jobs.length) return hiringState(explicitEmpty && !candidates.length ? "empty" : "unconfirmed", checkedAt, sourceUrl);
  const graduate = graduationSignal(jobs);
  return { ...hiringState("verified", checkedAt, sourceUrl), activeJobs: jobs.length, ...(graduate?{graduate}:{}),
    newJobs7d: jobs.filter(job => Date.parse(job.postedAt) >= now - 7 * DAY).length, jobs: jobs.slice(0,3) };
}

function markup(html: string) {
  return html.replace(/<!--[\s\S]*?-->|<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
}
function* links(html: string, base: string) {
  for (const match of html.matchAll(/<a\b[^>]{0,1200}?\shref\s*=\s*["']([^"'<>]{1,1000})["'][^>]{0,1200}>([\s\S]{1,600}?)<\/a\s*>/gi)) {
    const label = match[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    let href: string;
    try { href = publicAtsLink(new URL(match[1].replace(/&amp;/gi, "&"), base).href); } catch { continue; }
    if (href && label) yield {href,label};
  }
}
const careers = /^(?:(?:view|our|explore|current|open|all) )?(?:careers?|jobs?|vacancies|join us|join our team|work with us|open positions|job openings|فرص العمل|وظائف|الوظائف|التوظيف|انضم إلينا)$/iu;

function application(html: string, sourceUrl: string, domain: string): Pick<TaskHiring, "applyVia"|"applyUrl"> {
  const choices = new Set<NonNullable<TaskHiring["applyVia"]>>();
  const submission = /(?:submit|apply|send|forward|email|upload|إرسال|أرسل|ارسل|تقديم|قدم|قدّم|تقدم)/iu;
  const resume = /\b(?:cv|résumé|resume|application)\b|السيرة الذاتية|سيرتك الذاتية/iu;
  const visible = html.replace(/<[^>]{0,1500}>/g," ").replace(/\s+/g," ");
  for (const match of visible.matchAll(/\b(?:careers?|jobs?|recruitment|talent|hr)@([\w.-]+\.[a-z]{2,63})\b/gi)) {
    const context = visible.slice(Math.max(0,match.index - 100), match.index);
    if (match[1].toLowerCase() === domain && submission.test(context) && resume.test(context) &&
        !/(?:not|never|avoid)\b|لا ترسل|عدم إرسال/i.test(context)) choices.add("email");
  }
  for (const a of html.matchAll(/<a\b[^>]{0,500}\shref=["']mailto:(?:careers?|jobs?|recruitment|talent|hr)@([\w.-]+)(?:\?[^"']*)?["'][^>]{0,500}>([^<>]{1,90})<\/a>/gi)) {
    if (a[1].toLowerCase() === domain && /^(?:apply|تقديم|قدم|قدّم|تقدم)|^(?:email|send|submit|أرسل|ارسل).{0,25}(?:cv|resume|السيرة|سيرتك)/iu.test(a[2].trim())) choices.add("email");
  }
  for (const {href,label} of links(html,sourceUrl)) {
    if (/^https:\/\/(?:www\.)?linkedin\.com\/(?:jobs\/view\/[\w-]+|company\/[\w-]+\/jobs)\/?$/i.test(href) &&
        /^(?:apply|تقديم|قدم|قدّم|تقدم).{0,30}(?:linkedin|لينكد\s*إن)/iu.test(label)) choices.add("linkedin");
  }
  for (const m of html.matchAll(/<form\b[^>]*>([\s\S]{0,30000}?)<\/form>/gi)) {
    if (/<input\b[^>]{0,600}\stype\s*=\s*["']?file\b/i.test(m[1]) && resume.test(m[1]) && submission.test(m[1])) choices.add("form");
  }
  return choices.size === 1 ? {applyVia:[...choices][0],applyUrl:sourceUrl} : {};
}

type Reader = (url: URL, accept: "text/html" | "application/json") => Promise<string>;
const needsScript = /(?:javascript (?:is )?(?:disabled|required)|enable (?:your )?javascript|يتطلب جافاسكربت|تفعيل جافا سكريبت)/i;
const restricted = /access denied|captcha|just a moment|you have been blocked|الدخول محظور/i;
const signIn = /(?:log in|sign in|create an account|register) to apply|تسجيل الدخول للتقديم|أنشئ حساب/i;
const closed = /(?:job|vacancy|position) (?:is |has been )?(?:closed|expired|filled)|applications? (?:are |is |have )?(?:now )?closed|no longer accepting applications|انتهى التقديم|انتهت فترة التقديم|تم إغلاق التقديم/i;

// Inspect the first public application step. Never submit, authenticate,
// retain form values or follow external redirects. A link is not a form.
function formSize(html:string) {
  for (const [,body] of html.matchAll(/<form\b[^>]*>([\s\S]{0,30000}?)<\/form>/gi)) {
    if(!/type\s*=\s*["']?file\b/i.test(body)||!/\b(?:cv|resume|résumé|application)\b|السيرة الذاتية/iu.test(body))continue;
    const controls = Array.from(body.matchAll(/<(?:input|textarea|select)\b[^>]{0,650}>/gi),m=>m[0])
      .filter(x=>!/\btype\s*=\s*["']?(?:hidden|button|submit|reset|image)\b|\s(?:hidden|disabled)\b/i.test(x));
    return {fields:controls.length,required:controls.filter(x=>/\srequired(?:\s|=|\/?>)|aria-required\s*=\s*["']?true/i.test(x)).length};
  }
  return {};
}
async function trace(result:TaskHiring,s:HiringSubject,read:Reader,page?:string,body="",details=new Map<string,string>()):Promise<TaskHiring>{
  const steps:Journey["steps"]=[];
  const add=(kind:Journey["steps"][number]["kind"],url:string)=>{
    if(publicAtsLink(url)&&!steps.some(t=>t.url===url))steps.push({kind,url});
  };
  if(page)add("careers",page);
  if(result.sourceUrl&&result.sourceUrl!==page)add("board",result.sourceUrl);
  const done=(stop:Journey["stop"],extra:Partial<Journey>={})=>({...result,journey:{steps,stop,...extra}});
  if(result.status==="empty")return done("empty");
  if(result.status==="unavailable")return done(result.issue==="access"?"access":"unreachable");
  const job=result.jobs[0];
  let url=page||result.sourceUrl;
  let html=body;
  const via=result.applyVia, evidence=result.applyUrl;
  if(job&&job.url!==url&&job.url!==result.sourceUrl&&(!evidence||evidence===job.url)) {
    const target=new URL(job.url);
    const sameEmployer=ownHost(target.hostname,s.domain)&&/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:jobs?|careers?|vacancies|positions)\/[\w-]{3,150}\/?$/i.test(target.pathname);
    const hosted=board(job.url,s,true), original=board(result.sourceUrl,s,true);
    const sameBoard=hosted&&original&&hosted.kind===original.kind&&hosted.key===original.key&&
      /^\/(?:[\w-]+\/){1,3}[\w-]{2,160}\/?$/.test(target.pathname);
    const linked = details.has(job.url)||[...links(body,url)].some(link=>link.href===job.url);
    if(((sameEmployer&&linked)||sameBoard)&&!/delete|remove|unsubscribe|logout|login|submit|withdraw|cancel/i.test(target.pathname)){
      url=job.url;
      add("job",url);
      html=details.get(url)??markup(await read(target,"text/html").catch(()=>""));
    }
  }
  // Follow at most one explicit Apply action to an allowlisted public path.
  for(let hop=0;hop<=1;hop++){
    if(restricted.test(html.slice(0,1200)))return done("access");
    if(signIn.test(html))return done("account");
    const route=(via&&url===evidence)?via:application(html,url,s.domain).applyVia;
    if(route){
      const journey=done(route,route==="form"?formSize(html):{});
      return {...journey,applyVia:route,applyUrl:url};
    }
    if(needsScript.test(html)||(hop===0&&result.issue==="javascript"&&url===page))return done("javascript");
    if(hop===1)break;
    const action=[...links(html,url)].find(x=>/^(?:apply(?: now| here)?|start application|تقدم الآن|قدم الآن|تقديم|قدم طلبك)$/iu.test(x.label));
    if(!action)break;
    const target=new URL(action.href);
    if(target.hostname!==new URL(url).hostname)return done("external");
    if(!/^\/(?:[\w-]+\/){0,3}(?:apply|application|apply-now)(?:\/[\w-]{1,128})?\/?$/i.test(target.pathname)||
       /delete|remove|unsubscribe|logout|login|submit|withdraw|cancel/i.test(target.pathname)||action.href===url)break;
    if(!ownHost(target.hostname,s.domain)&&board(action.href,s,true)?.url!==board(result.sourceUrl,s,true)?.url)break;
    url=action.href;
    add("apply",url);
    html=markup(await read(target,"text/html").catch(()=>""));
    if(!html)return done("unreachable");
  }
  return done(html?"incomplete":"unreachable");
}

export async function scanTaskHiring(s: HiringSubject, checkedAt: string, read: Reader = readPublicCareerResource,
    home = readEmployerHome): Promise<TaskHiring> {
  const valid = [s.career, s.evidence, ...(s.urls || [])].map(publicAtsLink).filter(Boolean);
  let page = valid.find(link => employerPage(link, s.domain));
  let portal = valid.map(link => board(link, s)).find(Boolean);
  // A single Careers navigation hop on the employer's website when HubSpot
  // has no usable URL. Don't guess paths or crawl arbitrary job links.
  if (!page && !portal) {
    let host = "www." + s.domain;
    const html = await home(s.domain, host).catch(() => { host = s.domain; return home(s.domain, host); });
    for (const {href,label} of links(markup(html), "https://"+host+"/")) {
      if (!careers.test(label)) continue;
      if (employerPage(href, s.domain)) {page = href; break;}
      portal = board(href, s, true);
      if (portal) break;
    }
  }
  let result:TaskHiring = {...hiringState("unconfirmed", checkedAt),issue:"no_link"};
  let rootBody="";
  const detailPages=new Map<string,string>();
  if (page) {
    const html = await read(new URL(page), "text/html").catch(() => "");
    if (!html || restricted.test(html.slice(0,1200)) || /page not found/i.test(html.slice(0,1200))) {
      result = {...hiringState("unavailable", checkedAt, page), issue:restricted.test(html.slice(0,1200))?"access":"unreachable"};
    } else {
      const body = markup(html);
      rootBody=body;
      const empty = /(?:no (?:current |open )?(?:vacancies|openings|jobs|positions) (?:available|at this time|right now)|لا توجد (?:وظائف|شواغر) (?:حالياً|حاليا|متاحة))/iu.test(body);
      // Discard inactive examples hidden in HTML comments or templates.
      const structured = (raw:string,link:string) => {
        const json = parseJobPostingJsonLd(
          raw.replace(/<!--[\s\S]*?-->|<template\b[^>]*>[\s\S]*?<\/template\s*>/gi, " "), link,true);
        return json.length ? json : jobMicrodata(markup(raw),link,s.domain);
      };
      // A closed vacancy notice takes precedence over stale structured metadata.
      const roles = empty || closed.test(body) ? [] : structured(html,page);
      const methods = new Map<string,Pick<TaskHiring,"applyVia"|"applyUrl">>();
      // Many career indexes link to details and only expose JSON-LD there.
      // Read a maximum of two read-only detail URLs on the same employer host.
      if (!roles.length && !empty && !portal) {
        const details = new Set<string>();
        for (const {href} of links(body,page)) {
          const target = new URL(href);
          if (target.hostname === new URL(page).hostname && href !== page &&
            /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:jobs?|careers?|vacancies|positions)\/[\w-]{3,150}\/?$/i.test(target.pathname)
            && !/edit|cancel|unsubscribe|remove|delete|logout|withdraw|sign[-_]?out|apply|submit/i.test(target.pathname)) details.add(href);
          if (details.size === 2) break;
        }
        for (const detail of details) {
          const raw = await read(new URL(detail), "text/html").catch(() => "");
          if(restricted.test(raw.slice(0,1200))||closed.test(markup(raw)))continue;
          detailPages.set(detail,markup(raw));
          for (const job of structured(raw,detail)) {
            const url = publicAtsLink(job.url) || detail;
            roles.push({...job,url});
            methods.set(url,application(markup(raw),detail,s.domain));
          }
        }
      }
      result = summarize(roles,s,page,checkedAt,empty);
      const detailRoute = methods.get(result.jobs[0]?.url);
      result = { ...result, ...(detailRoute?.applyVia ? detailRoute : application(body,page,s.domain)) };
      if (result.status === "verified" || result.status === "empty") return trace(result,s,read,page,body,detailPages);
      result.issue=needsScript.test(html)?"javascript":"unverified";
      for (const {href,label} of links(body,page)) {
        if (!careers.test(label) && !/^(?:apply|تقديم|قدم|قدّم|تقدم)/iu.test(label)) continue;
        const found = board(href, s, true);
        if (found) { portal = found; break; }
      }
    }
  }
  if (portal) {
    try {
      const list = await scanBoard(portal, async url => JSON.parse(await read(new URL(url), "application/json")),true);
      const current = summarize(list.jobs,s,portal.url,checkedAt,list.reliableEmpty,portal);
      return trace(result.applyVia?{...current,applyVia:result.applyVia,applyUrl:result.applyUrl}:current,s,read,page,rootBody,detailPages);
    } catch {
      return {...result,status:"unavailable",sourceUrl:portal.url,issue:"board"};
    }
  }
  return page?trace(result,s,read,page,rootBody,detailPages):result;
}
