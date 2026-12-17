import { AcquisitionDashboard } from "@/components/AcquisitionDashboard";
import localFont from "next/font/local";
import { redirect } from "next/navigation";
import { legacyWorklistHref } from "@/lib/worklist-entry";
import { OutreachHome } from "@/components/OutreachHome";
import { projectDashboardSummary, projectDashboardWorkspace } from "@/lib/dashboard-payload";
import { dashboardFilterSchema } from "@/lib/dashboard-query";
import { dashboardRequestKey } from "@/lib/dashboard-request";
import { peekDashboardSnapshot } from "@/lib/dashboard-snapshot";
import { readDashboardView } from "@/lib/dashboard-url-state";
import { dashboardMonthRange } from "@/lib/dashboard-values";
import { createMockDashboard } from "@/lib/mock-data";
import { SDR_OWNERS } from "@/lib/sdr-owners";

export const dynamic = "force-dynamic";
const montserrat = localFont({src:"./fonts/montserrat-latin.woff2", weight:"100 900", display:"swap", variable:"--font-sdr"});

type AcquisitionOwnerKey = "marita" | "daniel" | "comparison" | "ursula" | "zein" | "intelligence";

function initialOwner(value: string | string[] | undefined): AcquisitionOwnerKey {
  const candidate = Array.isArray(value) ? value[0] : value;
  return candidate === "daniel" || candidate === "comparison" || candidate === "ursula" || candidate === "zein" || candidate === "intelligence"
    ? candidate
    : "marita";
}

function serializedSearch(params: Record<string, string | string[] | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) search.append(key, item);
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const owner = initialOwner(params.acq);
  const search = serializedSearch(params);
  // Keep bookmarked reports, presentation mode and operational tools on their
  // own explicit routes. A date range by itself opens the daily workspace.
  // A worklist link cannot set execution mode or switch into the report app.
  const workLink = params.screen==="worklist" || params.screen==="outreach";
  const report = ["acq","view","studio","tab","present","workspace","tier","country","persona","ownerId"].some(k=>!!params[k])
    || (!!params.mode && !workLink);
  if(!report){
    if (params.screen === "worklist") redirect(legacyWorklistHref(params));
    const range=dashboardMonthRange();
    const valid=(x:unknown):x is string=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x));
    const from=valid(params.from)?params.from:range.from;
    const to=valid(params.to)?params.to:range.to;
    const isRep = (key:unknown): key is keyof typeof SDR_OWNERS => typeof key==="string" && Object.hasOwn(SDR_OWNERS,key);
    const login=params.signin==="manager"||isRep(params.signin)?params.signin:undefined;
    const rep=isRep(login)?login:isRep(params.rep)?params.rep:"marita";
    return <div className={montserrat.variable}><OutreachHome today={range.to} from={from<=to?from:range.from} to={from<=to?to:range.to} initialOwner={rep} initialLogin={login}/></div>;
  }
  return <AcquisitionDashboard initialOwner={owner} initialSearch={search} initialSnapshot={firstSnapshot(owner, search)}/>;
}

function firstSnapshot(owner: AcquisitionOwnerKey, search: string) {
  if (owner === "comparison" || owner === "intelligence") return;
  const params = new URLSearchParams(search);
  const core = owner === "marita" || owner === "daniel";
  const requestedView = params.get("view");
  if (core && requestedView && requestedView !== "core") return;

  const view = readDashboardView(search, { ...dashboardMonthRange(), ownerId: SDR_OWNERS[owner].ownerId });
  const parsed = dashboardFilterSchema.safeParse(view.filters);
  if (!parsed.success) return;
  const filters = parsed.data;
  const profile = core && view.mode === "workspace" ? "workspace" : "summary";
  const demoLanding = !params.size || (params.size === 1 && params.has("acq"));
  const snapshot = process.env.DEMO_MODE === "true"
    ? profile === "summary" && demoLanding
      ? { data: createMockDashboard(filters.from, filters.to, filters.ownerId), refreshing: false }
      : null
    : peekDashboardSnapshot(filters);
  if (!snapshot) return;

  const project = profile === "workspace" ? projectDashboardWorkspace : projectDashboardSummary;
  return { key: dashboardRequestKey(filters, profile), data: project(snapshot.data), refreshing: snapshot.refreshing, servedAt: Date.now() };
}
