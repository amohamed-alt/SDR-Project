import { outreachMemo, readNewsMemo, workspaceCanResearch } from "./commandcode-outreach.ts";
import { shouldExcludeHiringCompany } from "./hiring-signals-core.ts";
import { readEmployerHome } from "./workspace-ats-home.ts";
import { workDomain } from "./work-company.ts";
import type { WorkspaceTask } from "./workspace-task-types.ts";

type Contact = Pick<WorkspaceTask,"firstName"|"lastName">;
const words = (s:string) => s.normalize("NFKC").toLowerCase().replace(/&amp;/g,"&")
  .replace(/[^\p{L}\p{N}]+/gu," ").trim();

// Only a bounded organization label may leave the workspace. A CRM company
// field can accidentally contain a person's details or copied free text.
export function researchName(raw:string, contact:Contact) {
  const label = raw.trim();
  if (label.length > 100 || !/^[\p{L}\p{M}\p{N} .,&'’()–-]+$/u.test(label) ||
      /(?:\d\D*){5}|\b(?:https?|www|ignore|prompt|instructions?|phone|mobile|email|private|personal|unknown|none|unavailable)\b|تجاهل|التعليمات|الهاتف|غير معروف/iu.test(label)) return "";
  const name = words(label);
  if (!/\p{L}/u.test(name) || name.split(" ").length > 12 ||
      /^(?:company|group|holding|holdings|n a|not set|no company|الشركة|مجموعة)$/.test(name)) return "";
  if ([contact.firstName,contact.lastName].some(part => part && (" "+name+" ").includes(" "+words(part)+" "))) return "";
  return label;
}

const titleMatches = (s:string, name:string) =>
  s.split(/\s*[|–—:]\s*|\s+-\s+/).some(part => words(part)===name);

// Search results are leads only. Require a single matching site and an
// independent match on its HTTPS homepage. Never derive a HubSpot ID here.
async function candidate(results:unknown, name:string, read:typeof readEmployerHome) {
  if (!Array.isArray(results)) throw Error("Search unavailable");
  const sites = new Map<string,string>();
  for (const item of results.slice(0,6)) {
    if (typeof item?.title!=="string" || item.title.length>200 || !titleMatches(item.title,name) ||
        typeof item.url!=="string" || item.url.length>300 || /[\s\\@]/.test(item.url)) continue;
    let u:URL;
    try {u=new URL(item.url)} catch {continue}
    const domain = workDomain(u.hostname);
    if (!domain || u.protocol!=="https:" || u.port || u.username || u.password || u.search || u.hash ||
        !/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/?)?$/i.test(u.pathname) ||
        shouldExcludeHiringCompany({domain,name})) continue;
    sites.set(domain,u.hostname);
  }
  if(sites.size!==1)return null;
  const [domain,host] = [...sites][0];
  const html = await read(domain,host).catch(()=>"");
  const title = html.match(/<title\b[^>]*>([^<]{1,250})<\/title>/i)?.[1];
  return title && titleMatches(title,name) ? domain : null;
}

export async function publicEmployerByName(label:string, contact:Contact, search:boolean, read=readEmployerHome) {
  const name = words(researchName(label,contact));
  if (name.length<4 || shouldExcludeHiringCompany({name}) || process.env.DEMO_MODE==="true") return "";
  const key = ["public-employer-name-v1",name];
  try {
    const cached = readNewsMemo(key);
    if (cached!==undefined) return typeof cached==="string" ? workDomain(cached) : "";
    const token = process.env.TAVILY_API_KEY?.trim();
    if (!search || !token || !workspaceCanResearch()) return "";
    const {value} = await outreachMemo("news",key,async()=>{
      const response = await fetch("https://api.tavily.com/search",{
        method:"POST", headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
        body:JSON.stringify({query:'"'+name+'" official company website',topic:"general",
          search_depth:"basic",max_results:6,include_answer:false,include_raw_content:false}),
        cache:"no-store",redirect:"error",signal:AbortSignal.timeout(4000),
      });
      if (!response.ok) throw Error("Search unavailable");
      return candidate((await response.json()).results,name,read);
    });
    return value || "";
  } catch { return ""; }
}
