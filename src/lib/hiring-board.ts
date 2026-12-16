import type { DiscoveredJob, HiringSource } from "./hiring-signals-core.ts";

type FetchBoard = <T>(url: string) => Promise<T>;

export async function scanBoard(source: HiringSource, fetchJson: FetchBoard, includeDescription = false): Promise<ScanResponse> {
  if (source.kind === "greenhouse") return scanGreenhouse(source, fetchJson);
  if (source.kind === "lever") return scanLever(source, fetchJson, includeDescription);
  if (source.kind === "smartrecruiters") return scanSmartRecruiters(source, fetchJson);
  if (source.key.startsWith("ashby:")) return scanAshby(source, fetchJson, includeDescription);
  if (source.key.startsWith("recruitee:")) return scanRecruitee(source, fetchJson);
  if (source.key.startsWith("workable:")) return scanWorkable(source, fetchJson);
  throw Error("Unsupported public board");
}

export interface ScanResponse {
  jobs: DiscoveredJob[];
  sourceUrl: string;
  confidence: HiringSource["confidence"];
  reliableEmpty: boolean;
}

interface GreenhouseResponse {
  jobs?: Array<{
    id?: number | string;
    title?: string;
    absolute_url?: string;
    updated_at?: string;
    location?: { name?: string };
    departments?: Array<{ name?: string }>;
    offices?: Array<{ name?: string; location?: string }>;
  }>;
}

interface LeverPosting {
  descriptionPlain?: string;
  id?: string;
  text?: string;
  hostedUrl?: string;
  applyUrl?: string;
  createdAt?: number;
  categories?: {
    location?: string;
    team?: string;
    department?: string;
    commitment?: string;
  };
}

interface SmartRecruitersResponse {
  totalFound?: number;
  content?: Array<{
    id?: string;
    name?: string;
    uuid?: string;
    refNumber?: string;
    releasedDate?: string;
    company?: { identifier?: string; name?: string };
    location?: { city?: string; region?: string; country?: string; countryCode?: string };
    department?: { label?: string; id?: string };
    typeOfEmployment?: { label?: string };
  }>;
}

interface AshbyResponse {
  jobs?: Array<{
    descriptionPlain?: string;
    id?: string;
    title?: string;
    location?: string;
    department?: string;
    team?: string;
    publishedAt?: string;
    jobUrl?: string;
    applyUrl?: string;
    isListed?: boolean;
  }>;
}

interface RecruiteeOffer {
  id?: number | string;
  title?: string;
  slug?: string;
  careers_url?: string;
  url?: string;
  location?: unknown;
  department?: unknown;
  published_at?: string;
  created_at?: string;
}

interface RecruiteeResponse {
  offers?: RecruiteeOffer[];
  jobs?: RecruiteeOffer[];
}

interface WorkableJob {
  id?: string;
  shortcode?: string;
  title?: string;
  state?: string;
  department?: unknown;
  url?: string;
  shortlink?: string;
  location?: unknown;
  created_at?: string;
}

interface WorkableResponse {
  jobs?: WorkableJob[];
}

function isoFromMillis(value: number | undefined) {
  if (!value || !Number.isFinite(value)) return "";
  return new Date(value).toISOString();
}

export function isoIfDate(value: string | undefined) {
  if (!value) return "";
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : "";
}

function textFromUnknown(input: unknown): string {
  if (typeof input === "string") return input.trim();
  if (typeof input === "number") return String(input);
  if (Array.isArray(input)) return input.map(textFromUnknown).filter(Boolean).join(" · ");
  if (!input || typeof input !== "object") return "";
  const object = input as Record<string, unknown>;
  const direct = ["name", "label", "title", "location_str", "locationStr", "value"]
    .map((key) => textFromUnknown(object[key]))
    .find(Boolean);
  if (direct) return direct;
  return ["city", "region", "state", "country", "countryCode", "country_code"]
    .map((key) => textFromUnknown(object[key]))
    .filter(Boolean)
    .filter((item, index, values) => values.indexOf(item) === index)
    .join(", ");
}

async function scanGreenhouse(source: HiringSource, fetchJson: FetchBoard): Promise<ScanResponse> {
  const endpoint = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(source.key)}/jobs`;
  const payload = await fetchJson<GreenhouseResponse>(endpoint);
  if (!Array.isArray(payload.jobs)) throw Error("Invalid public board");
  const jobs: DiscoveredJob[] = (payload.jobs ?? []).map((job) => ({
    externalId: String(job.id ?? job.absolute_url ?? job.title ?? ""),
    title: job.title ?? "",
    location: job.location?.name || job.offices?.map((office) => office.location || office.name || "").filter(Boolean).join(" · ") || "",
    department: job.departments?.map((department) => department.name || "").filter(Boolean).join(" · ") || "",
    url: job.absolute_url || source.url,
    postedAt: job.updated_at || "",
  }));
  return { jobs, sourceUrl: endpoint, confidence: "high", reliableEmpty: true };
}

async function scanLever(source: HiringSource, fetchJson: FetchBoard, includeDescription: boolean): Promise<ScanResponse> {
  const european = /jobs\.eu\.lever\.co|api\.eu\.lever\.co/i.test(source.url);
  const host = european ? "api.eu.lever.co" : "api.lever.co";
  const endpoint = `https://${host}/v0/postings/${encodeURIComponent(source.key)}?mode=json`;
  const payload = await fetchJson<LeverPosting[]>(endpoint);
  if (!Array.isArray(payload)) throw Error("Invalid public board");
  const jobs: DiscoveredJob[] = (Array.isArray(payload) ? payload : []).map((job) => ({
    externalId: job.id || job.hostedUrl || job.applyUrl || job.text || "",
    title: job.text || "",
    location: job.categories?.location || "",
    department: job.categories?.department || job.categories?.team || "",
    url: job.hostedUrl || job.applyUrl || source.url,
    postedAt: isoFromMillis(job.createdAt),
    ...(includeDescription && typeof job.descriptionPlain === "string" ? {description:job.descriptionPlain.slice(0,2500)} : {}),
  }));
  return { jobs, sourceUrl: endpoint, confidence: "high", reliableEmpty: true };
}

async function scanSmartRecruiters(source: HiringSource, fetchJson: FetchBoard): Promise<ScanResponse> {
  const endpoint = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(source.key)}/postings?limit=100&offset=0`;
  const payload = await fetchJson<SmartRecruitersResponse>(endpoint);
  if (!Array.isArray(payload.content)) throw Error("Invalid public board");
  const jobs: DiscoveredJob[] = (payload.content ?? []).map((job) => {
    const location = [job.location?.city, job.location?.region, job.location?.country || job.location?.countryCode].filter(Boolean).join(", ");
    const id = job.id || job.uuid || job.refNumber || "";
    return {
      externalId: id,
      title: job.name || "",
      location,
      department: job.department?.label || "",
      url: id ? `https://jobs.smartrecruiters.com/${encodeURIComponent(source.key)}/${encodeURIComponent(id)}` : source.url,
      postedAt: job.releasedDate || "",
    };
  });
  return { jobs, sourceUrl: endpoint, confidence: "high", reliableEmpty: true };
}

async function scanAshby(source: HiringSource, fetchJson: FetchBoard, includeDescription: boolean): Promise<ScanResponse> {
  const key = source.key.replace(/^ashby:/, "");
  if (!key) throw new Error("Ashby job-board key could not be determined");
  const endpoint = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(key)}`;
  const payload = await fetchJson<AshbyResponse>(endpoint);
  if (!Array.isArray(payload.jobs)) throw Error("Invalid public board");
  const jobs: DiscoveredJob[] = (payload.jobs ?? [])
    .filter((job) => job.isListed !== false)
    .map((job) => ({
      externalId: job.id || job.jobUrl || job.applyUrl || job.title || "",
      title: job.title || "",
      location: job.location || "",
      department: job.department || job.team || "",
      url: job.jobUrl || job.applyUrl || source.url,
      postedAt: isoIfDate(job.publishedAt),
      ...(includeDescription && typeof job.descriptionPlain === "string" ? {description:job.descriptionPlain.slice(0,2500)} : {}),
    }));
  return { jobs, sourceUrl: endpoint, confidence: "high", reliableEmpty: true };
}

async function scanRecruitee(source: HiringSource, fetchJson: FetchBoard): Promise<ScanResponse> {
  const key = source.key.replace(/^recruitee:/, "");
  if (!key) throw new Error("Recruitee company key could not be determined");
  const endpoint = `https://${encodeURIComponent(key)}.recruitee.com/api/offers/`;
  const payload = await fetchJson<RecruiteeResponse | RecruiteeOffer[]>(endpoint);
  const offers = Array.isArray(payload) ? payload : payload.offers ?? payload.jobs;
  if (!Array.isArray(offers)) throw Error("Invalid public board");
  const jobs: DiscoveredJob[] = offers.map((job) => ({
    externalId: String(job.id ?? job.slug ?? job.careers_url ?? job.url ?? job.title ?? ""),
    title: job.title || "",
    location: textFromUnknown(job.location),
    department: textFromUnknown(job.department),
    url: job.careers_url || job.url || (job.slug ? `https://${key}.recruitee.com/o/${job.slug}` : source.url),
    postedAt: isoIfDate(job.published_at || job.created_at),
  }));
  return { jobs, sourceUrl: endpoint, confidence: "high", reliableEmpty: true };
}

async function scanWorkable(source: HiringSource, fetchJson: FetchBoard): Promise<ScanResponse> {
  const key = source.key.replace(/^workable:/, "");
  if (!key) throw new Error("Workable account key could not be determined");
  const endpoint = `https://www.workable.com/api/accounts/${encodeURIComponent(key)}?details=true`;
  const payload = await fetchJson<WorkableResponse | WorkableJob[]>(endpoint);
  const records = Array.isArray(payload) ? payload : payload.jobs;
  if (!Array.isArray(records)) throw Error("Invalid public board");
  const jobs: DiscoveredJob[] = records
    .filter((job) => !job.state || /^(published|active|open)$/i.test(job.state))
    .map((job) => ({
      externalId: job.id || job.shortcode || job.url || job.shortlink || job.title || "",
      title: job.title || "",
      location: textFromUnknown(job.location),
      department: textFromUnknown(job.department),
      url: job.url || job.shortlink || source.url,
      postedAt: isoIfDate(job.created_at),
    }));
  return { jobs, sourceUrl: endpoint, confidence: "high", reliableEmpty: true };
}
