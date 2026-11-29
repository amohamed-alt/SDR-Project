import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { request as httpRequest } from "node:http";
import { isIP } from "node:net";
import { atsVendorForUrl, careerMarkup, type InventoryAts } from "./saudi-ats-policy.ts";

export type AtsPage = { url: string; html: string };
export type AtsCandidate = { url: string; label: string };
const CAREER_WORDS = /career|recruit|jobs|join[-_/ ]?us|vacanc|work[-_/ ]with|employment|وظائف|توظيف|انضم|فرص العمل/i;
const ATS_HOST = /(?:^|\.)(?:myworkdayjobs\.com|greenhouse\.io|lever\.co|smartrecruiters\.com|successfactors\.(?:com|eu)|successfactors\.com\.cn|oraclecloud\.com|taleo\.net|icims\.com|teamtailor\.com|recruitee\.com|ashbyhq\.com|workable\.com|jobvite\.com|talentera\.com|elevatus\.io|bamboohr\.com|zohorecruit\.(?:com|eu))$/i;

export function publicResearchAddress(address: string) {
  const family = isIP(address);
  if (family === 4) {
    const [a, b, c] = address.split(".").map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99)))
      || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
  }
  // Public global-unicast IPv6 only. Reject mapped IPv4, local, multicast,
  // documentation, Teredo and 6to4 instead of trying to route them indirectly.
  return family === 6 && /^[23][0-9a-f]{0,3}:/i.test(address)
    && !/^(?:2001:(?:0:|db8:)|2002:)/i.test(address);
}

export function officialResearchUrl(raw: string, domain: string, allowAts = false) {
  const url = new URL(raw);
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const root = domain.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port || isIP(host)
    || !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)
    || /(?:^|\.)(?:localhost|local|internal|invalid|test)$/.test(host)
    || !(host === root || host.endsWith(`.${root}`) || (allowAts && ATS_HOST.test(host)))) {
    throw new Error("The research URL is outside the public company or observed ATS domain.");
  }
  url.hash = "";
  return url.href;
}

type PageReply = { status: number; location: string; contentType: string; html: string };
async function pinnedPageRequest(url: URL, deadline: number): Promise<PageReply> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.min(8_000, Math.max(1, deadline - Date.now())));
  try {
    const addresses = await Promise.race([
      lookup(url.hostname, { all: true, verbatim: true }),
      new Promise<never>((_, reject) => controller.signal.addEventListener("abort", () => reject(new Error("Public page lookup timed out.")), { once: true })),
    ]);
    if (!addresses.length || addresses.some(({ address }) => !publicResearchAddress(address))) throw new Error("Public research blocked a non-public DNS address.");
    const selected = addresses[0];
    // Resolve once and pin the checked address to the socket, so a second DNS
    // lookup cannot redirect an otherwise allowed hostname into a private network.
    return await new Promise<PageReply>((resolve, reject) => {
      const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(url, {
        method: "GET", signal: controller.signal, family: selected.family,
        lookup: (_hostname, options, callback) => options.all ? callback(null, [selected]) : callback(null, selected.address, selected.family),
        headers: { "User-Agent": "TalenteraGTM/2.2 (+https://talentera.com)", Accept: "text/html,application/xhtml+xml", "Accept-Encoding": "identity" },
      }, response => {
        const status = response.statusCode || 0;
        const contentType = String(response.headers["content-type"] || "");
        const location = String(response.headers.location || "");
        if (status >= 300 && status < 400) { response.destroy(); resolve({ status, location, contentType, html: "" }); return; }
        if (status !== 200 || !/text\/html|application\/xhtml\+xml/i.test(contentType)) { response.destroy(); reject(new Error("The public career page did not return readable HTML.")); return; }
        const chunks: Buffer[] = [];
        let bytes = 0;
        response.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > 1_000_000) { response.destroy(); reject(new Error("The public page exceeds the research size limit.")); return; }
          chunks.push(chunk);
        });
        response.on("end", () => resolve({ status, location, contentType, html: Buffer.concat(chunks).toString("utf8") }));
        response.on("error", () => reject(new Error("The public career page response was interrupted.")));
      });
      request.on("error", () => reject(new Error("The public career page could not be reached.")));
      request.end();
    });
  } finally { clearTimeout(timeout); }
}

export async function readOfficialAtsPage(raw: string, domain: string, deadline: number, allowObservedAts = false): Promise<AtsPage> {
  let url = officialResearchUrl(raw, domain, allowObservedAts);
  for (let attempt = 0; attempt < 4; attempt++) {
    if (Date.now() >= deadline) throw new Error("The bounded research time window ended.");
    const reply = await pinnedPageRequest(new URL(url), deadline);
    if (reply.status >= 300 && reply.status < 400) {
      if (!reply.location) throw new Error("The public website redirected without a target.");
      // A redirect received from the official company page is observed evidence,
      // but it may only continue to that company or a recognized ATS host.
      url = officialResearchUrl(new URL(reply.location, url).href, domain, true);
    } else return { url, html: reply.html };
  }
  throw new Error("The public career redirect chain exceeded the research limit.");
}

export function observedCareerCandidates(page: AtsPage, domain: string): AtsCandidate[] {
  const candidates = new Map<string, AtsCandidate>();
  for (const match of page.html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    try {
      const url = officialResearchUrl(new URL(match[1].replace(/&amp;/g, "&"), page.url).href, domain, true);
      const label = match[2].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
      if (url !== page.url && !/\.(?:pdf|png|jpe?g|webp|css|js|zip)(?:\?|$)/i.test(url)) candidates.set(url, { url, label });
    } catch { /* External and non-public links cannot become research targets. */ }
  }
  return [...candidates.values()].sort((a, b) => Number(CAREER_WORDS.test(`${b.label} ${b.url}`)) - Number(CAREER_WORDS.test(`${a.label} ${a.url}`))).slice(0, 30);
}

export function deterministicCareerCandidates(candidates: AtsCandidate[]) {
  return candidates.filter(candidate => CAREER_WORDS.test(`${candidate.label} ${candidate.url}`) || ATS_HOST.test(new URL(candidate.url).hostname)).slice(0, 3);
}

export function parseAtsDiscoveryPages(pages: AtsPage[], checkedAt: string): InventoryAts {
  let direct: InventoryAts | undefined;
  let career: AtsPage | undefined;
  for (const page of pages) {
    const found = careerMarkup(page.html, page.url);
    const heading = [...page.html.matchAll(/<(?:title|h1)\b[^>]*>([\s\S]*?)<\/(?:title|h1)>/gi)].map(match => match[1].replace(/<[^>]*>/g, " ")).join(" ");
    const isCareer = CAREER_WORDS.test(`${new URL(page.url).pathname} ${heading}`) && !/not found|page unavailable|404|الصفحة غير موجودة/i.test(heading);
    if (isCareer) career = page;
    for (const link of [page.url, ...found.links]) {
      let url: URL;
      try { url = new URL(link); } catch { continue; }
      if (!/^https?:$/.test(url.protocol) || !ATS_HOST.test(url.hostname) || url.username || url.password) continue;
      const vendor = atsVendorForUrl(link);
      // Product logos/footer links are not evidence that this company uses an
      // ATS. Require an application route, a recognizable tenant, or a board.
      const applicationRoute = /(?:^|[./_-])(?:jobs?|careers?|recruiting|recruitment|candidate|apply|vacancy|vacancies)(?:[./_?=-]|$)/i.test(`${url.hostname}${url.pathname}${url.search}`);
      const tenantPortal = /^(?!www\.|blog\.|docs\.|assets\.|cdn\.|api\.)[a-z0-9-]+\.(?:myworkdayjobs|taleo|talentera|elevatus|bamboohr|recruitee|teamtailor)\.(?:com|net|io)$/i.test(url.hostname);
      const namedBoard = /^(?:boards\.greenhouse\.io|jobs\.lever\.co|jobs\.smartrecruiters\.com|jobs\.ashbyhq\.com|apply\.workable\.com)$/i.test(url.hostname) && url.pathname !== "/";
      if (vendor && (applicationRoute || tenantPortal || namedBoard)) return {
        status: "detected", vendor, careerUrl: isCareer ? page.url : link, evidenceUrl: page.url,
        reason: `The fetched official website links to the ${vendor} application portal: ${link}`, checkedAt,
      };
    }
    const directApplication = found.direct || (/<form\b/i.test(page.html) && /type\s*=\s*["']?file|upload.{0,30}(?:cv|resume)|السيرة الذاتية/i.test(page.html))
      || /mailto:(?:careers?|recruitment|jobs?|hr|talent)[^"'<> ]*@/i.test(page.html);
    if (directApplication && isCareer) direct = { status: "no_ats_observed", vendor: "", careerUrl: page.url, evidenceUrl: page.url,
      reason: "The fetched official career page accepts a CV through a direct upload form or recruitment email. No recognized ATS was observed in the checked public application process; internal systems are not established.", checkedAt };
  }
  return direct || { status: "unknown", vendor: "", careerUrl: career?.url || "", evidenceUrl: career?.url || "", checkedAt,
    reason: career ? "The official career page was fetched and verified. Its ATS or direct application process remains unknown; further research is required." : pages.length ? "The checked public pages did not establish a recognized ATS or a direct CV application process. Further research is required." : "The official website could not be verified. No ATS conclusion was made." };
}
