"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, ExternalLink, Globe2, KeyRound, LoaderCircle, RefreshCw, Search, ShieldCheck, TriangleAlert } from "lucide-react";
import styles from "./LeadOperationsWorkspace.module.css";

type Provider = {
  configured: boolean; credentialSource: string; model: string;
  state: "ready" | "not_checked" | "missing" | "blocked" | "error";
  category: string | null; httpStatus: number | null; message: string; checkedAt: string | null;
};
type Budget = { researchDailyLimit: number; researchedToday: number | null; commandCodeDailyLimit: number | null; commandCodeRequestsToday: number | null; maxBatch: number };
type AtsEvidence = { status: "detected" | "no_ats_observed" | "unknown"; vendor: string | null; careerUrl: string | null; evidenceUrl: string | null; reason: string; checkedAt: string | null };
type ResearchAccount = {
  domain: string; name: string; country: string; employeeCount: number; eligible: boolean; eligibilityReason: string;
  ats: AtsEvidence; research: { lastCheckedAt: string | null; reusable: boolean; state: string; description: string }; hubspotCompanyId: string | null;
};
type ResearchData = {
  accounts: ResearchAccount[]; pagination: { limit: number; offset: number; returned: number; filteredTotal: number };
  provider: Provider; budget: Budget; policy: { country: string; minimumEmployees: number; cacheDays: number; unknownRetryHours: number };
};
type ResearchResult = { research?: ResearchAccount["research"]; domain: string; name: string; outcome: "verified" | "unknown" | "cached" | "skipped" | "failed"; ats: AtsEvidence; reason: string; aiUsed: boolean; saved: boolean };

function checkedDate(value: string | null | undefined) {
  if (!value || Number.isNaN(Date.parse(value))) return "Not researched";
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
}
function evidenceHref(value: string | null | undefined) {
  try { const url = new URL(value || ""); return ["https:", "http:"].includes(url.protocol) ? url.href : undefined; }
  catch { return undefined; }
}
function providerTitle(provider?: Provider) {
  if (!provider) return "Checking configuration";
  if (provider.state === "ready") return "Connection verified";
  if (provider.state === "not_checked") return "Configured · needs a live check";
  if (provider.state === "missing") return "API key needed";
  if (provider.category === "authentication" || provider.httpStatus === 401) return "API key rejected";
  return "Connection needs attention";
}

export function AtsDiscoveryPanel() {
  const [data, setData] = useState<ResearchData | null>(null);
  const [offset, setOffset] = useState(0);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [useCommandCode, setUseCommandCode] = useState(true);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [results, setResults] = useState<ResearchResult[]>([]);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const stopRun = useRef(false);
  const mounted = useRef(true);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; stopRun.current = true; }; }, []);
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const params = new URLSearchParams({ limit: "50", offset: String(offset), q: appliedQuery });
      const response = await fetch(`/api/ats-discovery?${params}`, { cache: "no-store", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(45_000)]) : AbortSignal.timeout(45_000) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Unable to read the ATS account pool.");
      if (!signal?.aborted && mounted.current) { setData(payload); setSelected([]); }
    } catch (cause) { if (!signal?.aborted && mounted.current) setError(cause instanceof Error ? cause.message : "Unable to read the account pool."); }
    finally { if (!signal?.aborted && mounted.current) setLoading(false); }
  }, [offset, appliedQuery]);
  useEffect(() => {
    const controller = new AbortController();
    const scheduled = window.setTimeout(() => void load(controller.signal), 0);
    return () => { window.clearTimeout(scheduled); controller.abort(); };
  }, [load]);

  const shown = (data?.accounts || []).filter(account => {
    if (status === "all") return true;
    if (status === "not_checked") return account.research.state === "not_checked";
    return account.ats.status === status;
  });
  function pageTo(nextOffset: number) { setLoading(true); setError(""); setSelected([]); setOffset(nextOffset); }
  function searchInventory() {
    const nextQuery = query.trim();
    setLoading(true); setError(""); setSelected([]);
    if (nextQuery === appliedQuery && offset === 0) void load();
    else { setOffset(0); setAppliedQuery(nextQuery); }
  }
  function updateProvider(provider: Provider, budget?: Budget) {
    if (mounted.current) setData(previous => previous ? { ...previous, provider, ...(budget ? { budget } : {}) } : previous);
  }
  async function diagnose() {
    setChecking(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/ats-discovery/provider", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "diagnose" }), signal: AbortSignal.timeout(45_000) });
      const payload = await response.json();
      if (!response.ok && !payload.provider) throw new Error(payload.error || "Unable to check the provider.");
      updateProvider(payload.provider, payload.budget);
      if (mounted.current) setNotice(payload.provider.state === "ready" ? "CommandCode answered a real test request. The connection is verified." : payload.provider.message);
    } catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : "Connection check failed."); }
    finally { if (mounted.current) setChecking(false); }
  }
  async function researchSelected() {
    const domains = [...selected];
    if (!domains.length || running) return;
    stopRun.current = false; setStopping(false); setRunning(true); setError(""); setNotice(""); setResults([]); setProgress({ done: 0, total: domains.length });
    const completed: ResearchResult[] = [];
    let modelEnabled = useCommandCode;
    let completedCount = 0;
    try {
      for (let index = 0; index < domains.length && !stopRun.current; index += 3) {
        const batch = domains.slice(index, index + 3);
        const response = await fetch("/api/ats-discovery", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ domains: batch, useCommandCode: modelEnabled }), signal: AbortSignal.timeout(240_000) });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Research stopped. Saved evidence remains in the account pool.");
        completed.push(...payload.results as ResearchResult[]); completedCount += batch.length;
        if (!mounted.current) break;
        setResults([...completed]); setProgress({ done: completedCount, total: domains.length }); updateProvider(payload.provider, payload.budget);
        if (payload.providerBlock) { modelEnabled = false; setNotice(`${payload.providerBlock.message} Continuing with website evidence only for this run.`); }
        setData(previous => previous ? { ...previous, accounts: previous.accounts.map(account => {
          const result = (payload.results as ResearchResult[]).find(item => item.domain === account.domain);
          return result?.saved ? { ...account, ats: result.ats, research: result.research || { lastCheckedAt: result.ats.checkedAt, reusable: false, state: "unknown", description: result.reason } } : account;
        }) } : previous);
      }
    } catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : "Research stopped. Review the saved results before retrying."); }
    finally { if (mounted.current) { setRunning(false); setStopping(false); setSelected(domains.slice(completedCount)); } }
  }

  return <section className={styles.atsWorkspace}>
    <div className={styles.providerCard}>
      <div className={styles.providerIdentity}><span className={styles.providerIcon}><Globe2 size={23} /></span><div><span className={styles.eyebrow}>CAREER & ATS RESEARCH</span><h2>Find the evidence before the outreach.</h2><p>Verified career links, observed ATS providers and dated sources, saved to your existing company inventory.</p></div></div>
      <div className={styles.providerStatus}><span className={styles.connectionBadge} data-state={data?.provider.state || "not_checked"}>{data?.provider.state === "ready" ? <CheckCircle2 size={15} /> : <KeyRound size={15} />}{providerTitle(data?.provider)}</span><button className={styles.secondary} disabled={checking || running || !data} onClick={() => void diagnose()}>{checking ? <LoaderCircle size={15} className={styles.spin} /> : <RefreshCw size={15} />}{checking ? "Checking…" : "Check connection"}</button><small>One small API request · {checkedDate(data?.provider.checkedAt)}</small></div>
    </div>
    {data?.provider && data.provider.state !== "ready" ? <details className={styles.keyHelp} open={data.provider.state === "missing" || data.provider.httpStatus === 401}><summary><KeyRound size={15} />CommandCode connection <ChevronDown size={14} /></summary><p>{data.provider.message}</p><p>Update the existing <code>COMMANDCODE_API</code> secret in <a href="https://github.com/amohamed-alt/SDR-Project/settings/secrets/actions" target="_blank" rel="noopener noreferrer">GitHub Actions secrets <ExternalLink size={12} /></a> with the raw API token, then run the canonical deployment. The primary secret takes precedence over <code>COMMANDCODE_API_KEY</code>.</p><small>Website research works independently. A configured key is only marked verified after a successful completion.</small></details> : null}
    {error ? <div className={styles.error} role="alert"><TriangleAlert size={18} /><div><strong>Research needs attention</strong><p>{error}</p></div></div> : null}
    {notice ? <div className={styles.notice} role="status"><ShieldCheck size={17} /><span>{notice}</span></div> : null}
    <div className={styles.researchControls}>
      <div><h3>Research a reviewed batch</h3><p>Fresh results are reused. Unknown ATS stays unknown; an unrecognised page does not prove that a company has no ATS.</p></div>
      <div className={styles.researchOptions}><label><input type="checkbox" checked={useCommandCode} disabled={running} onChange={event => setUseCommandCode(event.target.checked)} />Use CommandCode for evidence-assisted research</label><span>{data ? `${data.budget.researchedToday ?? "Unavailable"} / ${data.budget.researchDailyLimit} research operations today · ${data.budget.commandCodeRequestsToday ?? "Unavailable"} / ${data.budget.commandCodeDailyLimit ?? "Unavailable"} gateway AI requests` : "Reading daily usage…"}</span></div>
    </div>
    <div className={styles.panel}>
      <form className={styles.filters} onSubmit={event => { event.preventDefault(); searchInventory(); }}>
        <label className={styles.search}><Search size={16} /><input value={query} disabled={running} onChange={event => setQuery(event.target.value)} aria-label="Search ATS inventory" placeholder="Company or domain…" /></label>
        <label><span>Evidence</span><select aria-label="Filter ATS evidence" value={status} disabled={running} onChange={event => setStatus(event.target.value)}><option value="all">All evidence</option><option value="detected">ATS detected</option><option value="no_ats_observed">No ATS observed</option><option value="unknown">Unknown</option><option value="not_checked">Not researched</option></select></label>
        <button className={styles.secondary} type="submit" disabled={running || loading}><Search size={15} />Search inventory</button>
      </form>
      <div className={styles.selectionBar}><span>{selected.length} selected · up to 15 per run</span><div><button className={styles.textButton} disabled={running || loading || !shown.some(account => account.eligible)} onClick={() => setSelected(shown.filter(account => account.eligible && !account.research.reusable).slice(0, 15).map(account => account.domain))}>Select unresearched</button>{selected.length ? <button className={styles.textButton} disabled={running} onClick={() => setSelected([])}>Clear</button> : null}<button className={styles.primary} disabled={running || checking || loading || !selected.length} onClick={() => void researchSelected()}><Globe2 size={16} />{running ? "Researching…" : `Research ${selected.length || "selected"} companies`}</button></div></div>
      {running ? <div className={styles.running} role="status"><LoaderCircle size={17} className={styles.spin} /><span>{progress.done} of {progress.total} companies checked. Each batch is saved before the next one.</span><button className={styles.secondary} disabled={stopping} onClick={() => { stopRun.current = true; setStopping(true); }}>{stopping ? "Stopping after this batch…" : "Stop after this batch"}</button></div> : null}
      {results.length ? <div className={styles.results} aria-live="polite"><strong>{results.filter(result => result.outcome === "verified" && result.saved).length} verified & saved · {results.filter(result => result.outcome === "cached").length} reused · {results.filter(result => result.outcome === "unknown").length} unknown · {results.filter(result => result.outcome === "skipped" || result.outcome === "failed").length} need attention</strong><details><summary>Review research results</summary><ul>{results.map((result, index) => <li key={`${result.domain}-${index}`}><b>{result.name || result.domain}</b> · {result.outcome} · {result.reason}{result.aiUsed ? " · AI used" : ""}</li>)}</ul></details></div> : null}
      <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th scope="col"><span className={styles.srOnly}>Select</span></th><th scope="col">Company</th><th scope="col">Career page / ATS</th><th scope="col">Evidence & freshness</th><th scope="col">Research status</th></tr></thead><tbody>
        {shown.map(account => <tr key={account.domain}><td><input type="checkbox" aria-label={`Research ${account.name || account.domain}`} checked={selected.includes(account.domain)} disabled={running || loading || !account.eligible || (!selected.includes(account.domain) && selected.length >= 15)} onChange={() => setSelected(previous => previous.includes(account.domain) ? previous.filter(domain => domain !== account.domain) : [...previous, account.domain])} /></td><td><strong>{account.name || account.domain}</strong><small>{account.domain}</small><small>{account.country || "Country unknown"} · {account.employeeCount ? `${account.employeeCount.toLocaleString()} employees` : "Size unknown"}</small></td><td><span className={styles.badge} data-kind={account.ats.status}>{account.ats.status === "detected" ? account.ats.vendor || "ATS detected" : account.ats.status === "no_ats_observed" ? "No ATS observed" : "ATS unknown"}</span>{evidenceHref(account.ats.careerUrl) ? <a className={styles.recordLink} href={evidenceHref(account.ats.careerUrl)} target="_blank" rel="noopener noreferrer">Open career page <ExternalLink size={13} /></a> : <small>Career page not verified yet</small>}</td><td><p className={styles.reason}>{account.ats.reason || "Awaiting website research."}</p>{evidenceHref(account.ats.evidenceUrl) ? <a className={styles.recordLink} href={evidenceHref(account.ats.evidenceUrl)} target="_blank" rel="noopener noreferrer">View source <ExternalLink size={12} /></a> : null}<small>{checkedDate(account.ats.checkedAt)}</small></td><td><span className={styles.badge} data-kind={!account.eligible ? "protected" : account.research.reusable ? "cached" : "research"}>{!account.eligible ? "Outside scope" : account.research.reusable ? "Cached result" : "Needs research"}</span><p className={styles.reason}>{!account.eligible ? account.eligibilityReason : account.research.description}</p></td></tr>)}
        {!shown.length ? <tr><td colSpan={5}><div className={styles.empty}>{loading ? <LoaderCircle size={27} className={styles.spin} /> : <Globe2 size={27} />}<strong>{loading ? "Reading the account pool…" : "No matching companies in this page"}</strong><span>{loading ? "Checking saved evidence and research budgets." : "Adjust the filters or import company domains into the existing inventory."}</span>{!loading ? <Link className={styles.secondary} href="/lead-inventory">Open company inventory <ArrowRight size={14} /></Link> : null}</div></td></tr> : null}
      </tbody></table></div>
      <footer className={styles.panelFooter}><span>{data ? `Inventory ${data.pagination.offset + (data.pagination.returned ? 1 : 0)}–${data.pagination.offset + data.pagination.returned} of ${data.pagination.filteredTotal} · evidence filter applies to this page` : "Inventory unavailable"}</span><div><button className={styles.secondary} disabled={loading || running || offset === 0} onClick={() => pageTo(Math.max(0, offset - 50))}><ArrowLeft size={14} />Previous</button><button className={styles.secondary} disabled={loading || running || !data || offset + data.pagination.returned >= data.pagination.filteredTotal} onClick={() => pageTo(offset + 50)}>Next <ArrowRight size={14} /></button></div></footer>
    </div>
  </section>;
}
