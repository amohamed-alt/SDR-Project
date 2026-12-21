import type { WorkspaceTask } from "./workspace-task-types.ts";
import { canPrepare, isContactResearch } from "./prep-eligibility.ts";
import { publicAtsLink, workspaceAtsInfo, type WorkspaceAtsInfo } from "./workspace-ats-fields.ts";
import { lookupWorkspaceAts, reviewAtsSources, type AtsFinding } from "./workspace-ats-research.ts";
import { readPublicCareerResource } from "./workspace-ats-home.ts";
import { employerPage } from "./employer-jobs.ts";
import { cachedTaskHiring, selectedTaskHiring, type TaskHiring } from "./task-hiring.ts";
import { shouldExcludeHiringCompany } from "./hiring-signals-core.ts";
import { newsDomain } from "./workspace-news.ts";

export type PersonalizeEvidence = {
  ats: {
    status: "verified" | "recorded" | "not_found" | "unavailable" | "partial";
    vendor: string;
    careerUrl: string;
    evidenceUrl: string;
    reason: string;
  };
  jobs: {
    status: TaskHiring["status"];
    checkedAt: string;
    sourceUrl: string;
    activeJobs: number;
    items: Pick<TaskHiring["jobs"][number], "title" | "location" | "url" | "postedAt">[];
    reason: string;
  };
};

type Options = {
  now?: () => number;
  timeoutMs?: number;
  cached?: (task: WorkspaceTask) => Promise<TaskHiring | undefined>;
  scan?: (task: WorkspaceTask, waitMs: number) => Promise<TaskHiring | undefined>;
  lookup?: (domain: string) => Promise<AtsFinding>;
};

// Only the employer's own website can establish the link to an external
// platform here. Never fetch a third-party URL supplied by a CRM field.
export async function employerAts(domain: string, hint: string,
  read = (url: URL) => readPublicCareerResource(url, "text/html", 700_000, true),
  search = lookupWorkspaceAts,
): Promise<AtsFinding> {
  if (!domain || newsDomain(domain) !== domain) throw Error("Invalid domain");
  const known = publicAtsLink(hint);
  const page = known && employerPage(known, domain) ? known : "";
  const inspect = async (url: string) => {
    const body = await read(new URL(url)).catch(() => "");
    const {pages} = reviewAtsSources([{url, title:"Employer careers", raw_content:body}],domain);
    if (!pages.length) return;
    if (pages.some(p => p.multiple)) return {
      kind:"inconclusive" as const,vendor:"",careerUrl:"",evidenceUrl:url,
      reason:"More than one platform was linked. Check the application flow.",
    };
    const {vendor,kind,careerUrl,evidenceUrl,reason} = pages[0];
    return {vendor,kind,careerUrl,evidenceUrl,reason};
  };
  const direct = await bounded(async () => {
    const homepage = "https://www." + domain + "/";
    const first = await inspect(page || homepage);
    if (first?.kind === "vendor" || first?.kind === "inconclusive") return first;
    const next = page ? homepage : first?.careerUrl || "https://" + domain + "/";
    if (next !== homepage && !employerPage(next,domain) && next !== "https://" + domain + "/") return first;
    return (await inspect(next)) ?? first;
  }, 3200);
  if (direct?.kind === "vendor" || direct?.kind === "inconclusive") return direct;
  // The normal lookup shares the ATS cache, limits and provider checks.
  // Keep an employer link even if the paid fallback fails or is slow.
  const fallback = await bounded(() => search(domain).then(r => r.result), 3900).catch(() => undefined);
  if (fallback?.careerUrl) return fallback;
  if (direct || fallback) return (direct ?? fallback)!;
  throw Error("ATS unavailable");
}

// The shared workers can finish for the next request even if the rep moves on.
async function bounded<T>(run: () => Promise<T>, ms: number): Promise<T | undefined> {
  if (ms <= 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([run(), new Promise<undefined>(resolve => {
      timer = setTimeout(() => resolve(undefined), ms);
    })]);
  } finally { clearTimeout(timer); }
}

function jobs(hiring: TaskHiring | undefined, now: number): PersonalizeEvidence["jobs"] {
  const missing = {status: "unavailable" as const, checkedAt: "", sourceUrl: "", activeJobs: 0,
    items: [], reason: "The careers check was unavailable. Current openings are unknown."};
  if (!hiring) return missing;
  if (hiring.status === "pending") return {...missing, status: "pending", reason: "The employer check is still running. Try again shortly."};
  const sourceUrl = publicAtsLink(hiring.sourceUrl);
  const age = now - Date.parse(hiring.checkedAt);
  if (!sourceUrl || !(age >= 0 && age < 86_400_000)) return missing;
  const base = {...missing, checkedAt: hiring.checkedAt, sourceUrl};
  if (hiring.status === "unavailable") return base;
  if (hiring.status === "empty" && hiring.activeJobs === 0 && !hiring.jobs.length) {
    return {...base, status: "empty", reason: "The checked board listed no open roles."};
  }
  const items = hiring.jobs.slice(0, 3).map(({title, location, postedAt, url}) => ({
    title, location, postedAt, url: publicAtsLink(url),
  })).filter(j => j.title && j.url && (!j.postedAt || Date.parse(j.postedAt) <= now));
  if (hiring.status !== "verified" || !items.length || !Number.isSafeInteger(hiring.activeJobs) ||
      hiring.activeJobs < items.length || items.length !== Math.min(hiring.jobs.length, 3)) {
    return {...base, status: "unconfirmed", reason: "No opening could be verified. Check the careers page directly."};
  }
  return {...base, status: "verified", activeJobs: hiring.activeJobs, items,
    reason: "Verified listings on the checked board. The company may have other roles."};
}

// Only the employer-checked scanner can establish a board tenant. A stored
// ATS name or a link from a CRM field alone never counts as public proof.
function portal(hiring: TaskHiring | undefined, proof: PersonalizeEvidence["jobs"]): AtsFinding | undefined {
  if (!hiring || !(proof.status === "verified" || proof.status === "empty")) return;
  const host = new URL(proof.sourceUrl).hostname;
  const vendor = hiring.portalVendor ||
    (/^(?:boards|job-boards)\.greenhouse\.io$/.test(host) ? "Greenhouse" :
     /^jobs(?:\.eu)?\.lever\.co$/.test(host) ? "Lever" :
     /^(?:jobs|careers)\.smartrecruiters\.com$/.test(host) ? "SmartRecruiters" :
     host === "jobs.ashbyhq.com" ? "Ashby" : host === "apply.workable.com" ? "Workable" :
     /^[\w-]+\.recruitee\.com$/.test(host) ? "Recruitee" : "");
  if (vendor) return {kind: "vendor", vendor, careerUrl: proof.sourceUrl, evidenceUrl: proof.sourceUrl,
    reason: "The employer's checked job board identifies the platform."};
}

// Call only with a freshly resolved, owner-scoped task. Use the read-only
// lookup beneath checkWorkspaceAts, never the CRM patch or outreach routes.
export async function personalizeEvidence(task: WorkspaceTask, options: Options = {}): Promise<{
  ats?: WorkspaceAtsInfo; hiring?: TaskHiring; evidence: PersonalizeEvidence;
}> {
  const now = options.now ?? Date.now;
  const domain = newsDomain(task.domain || "");
  const contact = isContactResearch(task);
  const saved = contact ? workspaceAtsInfo({}, false) : task.ats;
  const missing = {vendor: "", careerUrl: "", evidenceUrl: ""};
  if (!task.id || !saved || (!contact && (!task.companyId || !saved.linked)) || !domain || !canPrepare(task) ||
      process.env.DEMO_MODE === "true" || shouldExcludeHiringCompany({name:task.company,domain})) {
    const reason = contact ? "No unique public employer website was confirmed. Drafts can still use the contact’s role." :
      "Check the linked employer and its public domain before researching.";
    return {evidence:{ats:{...missing,status:"unavailable",reason},jobs:{...jobs(undefined,now()),reason}}};
  }
  if (contact) task = {...task, ats:saved, hiring:undefined, recruiting:undefined};
  const max = Math.min(12_000, options.timeoutMs ?? 12_000);
  const end = now() + max;
  const cached = await bounded(() => (options.cached ?? cachedTaskHiring)(task), Math.min(600, max)).catch(() => undefined);
  let hiring = cached;
  let proof = jobs(hiring, now());
  let finding = portal(hiring, proof);
  let failure = "ATS research could not finish. No platform was confirmed.";
  if (!finding) {
    const lookup = options.lookup ?? ((domain: string) => employerAts(domain, saved.careerUrl || proof.sourceUrl));
    const reserve = proof.status === "verified" || proof.status === "empty" ? 0 : max * 0.4;
    finding = await bounded(() => lookup(domain), end - now() - reserve).catch(error => {
      if (error instanceof Error && error.message === "Daily news limit reached.") {
        failure = "Daily search limit reached. No new platform was confirmed.";
      }
      return undefined;
    });
  }
  if (proof.status !== "verified" && proof.status !== "empty") {
    const ats = {...saved};
    if (finding?.careerUrl && publicAtsLink(finding.careerUrl)) {
      ats.careerUrl = publicAtsLink(finding.careerUrl);
      ats.evidenceUrl = publicAtsLink(finding.evidenceUrl);
      ats.vendor = finding.vendor;
    }
    const scan = options.scan ?? selectedTaskHiring;
    const wait = end - now();
    let timedOut = true;
    hiring = await bounded(async () => {
      try { return await scan({...task,ats}, wait); }
      finally { timedOut = false; }
    }, wait).catch(() => undefined);
    proof = timedOut ? {...jobs(undefined,now()),status:"pending",reason:"The employer check is still running. Try again shortly."}
      : jobs(hiring, now());
    finding = portal(hiring,proof) ?? finding;
  }
  const board = proof.status === "verified" || proof.status === "empty" ? proof.sourceUrl : "";
  const careerUrl = publicAtsLink(finding?.careerUrl || "") || board;
  const evidenceUrl = publicAtsLink(finding?.evidenceUrl || "");
  let ats: PersonalizeEvidence["ats"];
  if (finding?.kind === "vendor" && finding.vendor && evidenceUrl && careerUrl) {
    ats = {status:"verified",vendor:finding.vendor,careerUrl,evidenceUrl,reason:finding.reason};
  } else if (saved.vendor) {
    ats = {status:"recorded",vendor:saved.vendor,careerUrl:careerUrl || publicAtsLink(saved.careerUrl),
      evidenceUrl:publicAtsLink(saved.evidenceUrl),reason:"HubSpot record only. The platform was not independently verified."};
  } else {
    const page = careerUrl || publicAtsLink(saved.careerUrl);
    ats = {status:page?"partial":finding?"not_found":"unavailable",vendor:"",careerUrl:page,evidenceUrl,
      reason:finding?.reason || failure};
  }
  return {
    evidence:{ats,jobs:proof},
    ats:{linked:saved.linked,careerUrl,careerNotFound:false,evidenceUrl,
      status:ats.status==="verified"?"detected":"",vendor:ats.status==="verified"?ats.vendor:""},
    hiring:hiring && proof.status==="verified" ? {...hiring,sourceUrl:proof.sourceUrl,jobs:proof.items} : undefined,
  };
}
