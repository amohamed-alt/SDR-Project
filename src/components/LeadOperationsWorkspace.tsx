"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Building2, CalendarDays, CheckCircle2, ChevronRight, ClipboardList, ExternalLink, Filter, Globe2, LoaderCircle, RefreshCw, Search, ShieldCheck, Target, TriangleAlert, UsersRound, X } from "lucide-react";
import { AtsDiscoveryPanel } from "./AtsDiscoveryPanel";
import type { LeadOperationsRow as OperationsRow } from "@/lib/lead-operations";
import type { LeadOperationsResponse as OperationsData } from "@/lib/lead-operations-source";
import styles from "./LeadOperationsWorkspace.module.css";

type Bucket = "new" | "follow_up" | "research" | "protected";
type Allocation = { target: number; existingTasks: number; ready: number; total: number; shortfall: number };
type PushResult = { companyId?: string; companyName?: string; status: "created" | "reused" | "blocked" | "uncertain"; taskId?: string; taskUrl?: string; dueAt?: string; reason?: string };
type View = "daily" | "research" | "ats";

function todayInRiyadh() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  return ["year", "month", "day"].map(type => parts.find(part => part.type === type)?.value).join("-");
}
function checkedTime(value?: string) {
  if (!value || Number.isNaN(Date.parse(value))) return "Not checked yet";
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short" }).format(new Date(value));
}
function bucketLabel(bucket: Bucket) {
  return ({ new: "New company", follow_up: "Follow-up", research: "Needs research", protected: "Protected" })[bucket];
}
function ownerLabel(ownerId: string) {
  return ownerId === "31644369" ? "Marita" : ownerId === "37624223" ? "Daniel" : "Review owner";
}

function AllocationBar({ title, data, kind }: { title: string; data: Allocation; kind: "new" | "follow_up" }) {
  return <div className={styles.allocation}>
    <div className={styles.allocationTitle}><span>{title}</span><strong>{data.total}<span> / {data.target}</span></strong></div>
    <div className={styles.track} role="meter" aria-label={`${title} coverage`} aria-valuemin={0} aria-valuemax={data.target} aria-valuenow={Math.min(data.total, data.target)}>
      <span data-kind={kind} style={{ width: `${Math.min(100, data.existingTasks / data.target * 100)}%` }} />
      <span className={styles.reviewedSegment} data-kind={kind} style={{ width: `${Math.min(Math.max(0, 100 - data.existingTasks / data.target * 100), data.ready / data.target * 100)}%` }} />
    </div>
    <div className={styles.allocationMeta}><span>{data.existingTasks} already scheduled · {data.ready} ready to review</span><strong>{data.shortfall ? `${data.shortfall} missing` : "Target covered"}</strong></div>
  </div>;
}

export function LeadOperationsWorkspace() {
  const [date, setDate] = useState(todayInRiyadh);
  const [data, setData] = useState<OperationsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("daily");
  const [owner, setOwner] = useState("all");
  const [bucket, setBucket] = useState("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [pushResults, setPushResults] = useState<PushResult[]>([]);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const stopPush = useRef(false);
  const latestRead = useRef(0);

  const load = useCallback(async (options: { offset?: number; refresh?: boolean; signal?: AbortSignal } = {}) => {
    const read = ++latestRead.current;
    try {
      const params = new URLSearchParams({ date, limit: "80", offset: String(options.offset || 0) });
      if (options.refresh) params.set("refresh", "1");
      const response = await fetch(`/api/lead-operations?${params}`, { cache: "no-store", signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(120_000)]) : AbortSignal.timeout(120_000) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Unable to read the daily plan.");
      if (read === latestRead.current && !options.signal?.aborted) { setData(payload); setSelected([]); setConfirming(false); }
    } catch (cause) {
      if (read === latestRead.current && !options.signal?.aborted) setError(cause instanceof Error ? cause.message : "Unable to read the daily plan.");
    } finally { if (read === latestRead.current && !options.signal?.aborted) setLoading(false); }
  }, [date]);

  useEffect(() => {
    const controller = new AbortController();
    const scheduled = window.setTimeout(() => void load({ signal: controller.signal }), 0);
    return () => { window.clearTimeout(scheduled); controller.abort(); };
  }, [load]);

  function changeDate(value: string) {
    if (!value || value === date) return;
    latestRead.current += 1;
    setLoading(true); setError(""); setData(null); setSelected([]); setPushResults([]); setConfirming(false); setDate(value);
  }
  function refreshPlan(offset = 0, refresh = true) {
    setLoading(true); setError("");
    void load({ offset, refresh });
  }

  const allRows = useMemo(() => {
    if (!data) return [];
    const rows = [...data.owners.flatMap(item => item.rows), ...data.queues.research, ...data.queues.protected, ...data.queues.unselected];
    return [...new Map(rows.map(row => [row.id, row])).values()];
  }, [data]);
  const shown = useMemo(() => allRows.filter(row => {
    const matchesView = view === "research" ? row.bucket === "research" || row.bucket === "protected" : row.bucket === "new" || row.bucket === "follow_up";
    return matchesView && (owner === "all" || row.ownerId === owner) && (bucket === "all" || row.bucket === bucket) && `${row.companyName} ${row.domain} ${row.contactName} ${row.contactTitle} ${row.reason}`.toLowerCase().includes(query.trim().toLowerCase());
  }), [allRows, view, owner, bucket, query]);
  const selectedRows = allRows.filter(row => selected.includes(row.id));
  const canPrepare = (row: OperationsRow) => (row.bucket === "new" || row.bucket === "follow_up") && !row.existingTaskId && row.action !== "review" && row.action !== "reuse_task" && Boolean(row.contactId && row.phone);
  const scheduled = data?.owners.reduce((sum, item) => sum + item.newCompanies.existingTasks + item.followUps.existingTasks, 0) || 0;
  const ready = data?.owners.reduce((sum, item) => sum + item.newCompanies.ready + item.followUps.ready, 0) || 0;
  const shortfall = data?.owners.reduce((sum, item) => sum + item.newCompanies.shortfall + item.followUps.shortfall, 0) || 0;

  function switchView(next: View) { setView(next); setBucket("all"); setSelected([]); setConfirming(false); }
  function toggleSelection(row: OperationsRow) {
    setConfirming(false);
    setSelected(previous => previous.includes(row.id) ? previous.filter(id => id !== row.id) : previous.length < 25 ? [...previous, row.id] : previous);
  }
  async function prepareTasks() {
    const choices = [...selectedRows];
    if (!choices.length || pushing) return;
    stopPush.current = false; setPushing(true); setConfirming(false); setError(""); setPushResults([]); setProgress({ done: 0, total: choices.length });
    const results: PushResult[] = [];
    try {
      for (let index = 0; index < choices.length && !stopPush.current; index += 5) {
        const batch = choices.slice(index, index + 5);
        const response = await fetch("/api/lead-operations/push", {
          method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(180_000),
          body: JSON.stringify({ date, choices: batch.map(row => ({ companyId: row.companyId, contactId: row.contactId, ownerId: row.ownerId, bucket: row.bucket })) }),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Task preparation failed. Refresh the plan before retrying.");
        results.push(...(payload.results as PushResult[]).map(result => ({ ...result, companyName: batch.find(row => row.companyId === result.companyId)?.companyName || result.companyName }))); setPushResults([...results]); setProgress({ done: Math.min(index + batch.length, choices.length), total: choices.length });
        if (results.some(row => row.status === "uncertain")) { stopPush.current = true; setError("A task needs readback reconciliation. The run stopped; check its result before trying again."); }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Task preparation failed. Refresh the plan before retrying.");
    } finally {
      setPushing(false); setSelected([]);
      // Reload without discarding a consequential action error.
      const previousError = results.some(row => row.status === "uncertain");
      if (!previousError) {
        const read = ++latestRead.current;
        void fetch(`/api/lead-operations?date=${date}&limit=80&refresh=1`, { cache: "no-store", signal: AbortSignal.timeout(120_000) })
          .then(async response => { const payload = response.ok ? await response.json() : null; if (payload && read === latestRead.current) setData(payload); })
          .catch(() => { /* Keep the explicit action results visible if refresh fails. */ });
      }
    }
  }

  return <main className={styles.page}>
    <div className={styles.shell}>
      <header className={styles.header}>
        <div><Link href="/" className={styles.back}><ArrowLeft size={15} /> Dashboard</Link><div className={styles.eyebrow}>TALENTERA + EVALUFY · OPERATIONS</div><h1>Lead Operations</h1><p>Build the account pool. Fill each SDR’s day. Keep every next step visible.</p></div>
        <div className={styles.headerActions}><label className={styles.date}><CalendarDays size={16} /><span>Workday</span><input aria-label="Workday" type="date" value={date} disabled={pushing} onChange={event => changeDate(event.target.value)} /></label><button className={styles.secondary} disabled={loading || pushing} onClick={() => refreshPlan()}><RefreshCw size={16} className={loading ? styles.spin : ""} />Refresh plan</button></div>
      </header>

      <div className={styles.context}><span><span className={styles.dot} />Saudi Arabia · 250+ employees · unique companies</span><span>Checked {checkedTime(data?.generatedAt)} · Riyadh time</span></div>
      <section className={styles.ownerGrid} aria-label="Daily allocation by SDR">
        {(data?.owners || ["Marita", "Daniel"].map((name, index) => ({ ownerId: index ? "37624223" : "31644369", name, rows: [], total: 0, newCompanies: { target: 75, existingTasks: 0, ready: 0, total: 0, shortfall: 75 }, followUps: { target: 25, existingTasks: 0, ready: 0, total: 0, shortfall: 25 } }))).map(item => <article className={styles.ownerCard} key={item.ownerId} data-owner={item.name.toLowerCase()}>
          <div className={styles.ownerHead}><div className={styles.avatar}>{item.name.slice(0, 1)}</div><div><h2>{item.name}</h2><span>{item.name === "Marita" ? "Talentera" : "Evalufy"} · daily allocation</span></div><button className={styles.textButton} disabled={pushing} onClick={() => { setOwner(item.ownerId); switchView("daily"); }}>View queue <ChevronRight size={15} /></button></div>
          {data ? <><AllocationBar title="New companies" data={item.newCompanies} kind="new" /><AllocationBar title="Follow-ups" data={item.followUps} kind="follow_up" /></> : <div className={styles.loadingCard}><strong>75 new + 25 follow-ups</strong><span>{loading ? "Checking existing tasks and account history…" : "Allocation unavailable until the plan loads."}</span></div>}
        </article>)}
      </section>

      <section className={styles.summary} aria-label="Plan readiness">
        <div><ClipboardList size={18} /><span><strong>{data ? scheduled : "—"}</strong> scheduled companies</span></div>
        <div><CheckCircle2 size={18} /><span><strong>{data ? ready : "—"}</strong> ready for review</span></div>
        <div><Target size={18} /><span><strong>{data ? shortfall : "—"}</strong> still to source</span></div>
        <button onClick={() => switchView("research")} disabled={pushing}><Search size={18} /><span><strong>{data ? data.queues.research.length : "—"}</strong> need research</span><ArrowRight size={15} /></button>
      </section>

      {error ? <div className={styles.error} role="alert"><TriangleAlert size={18} /><div><strong>Action needs attention</strong><p>{error}</p>{data ? <small>The last loaded plan remains visible; refresh before preparing more tasks.</small> : null}</div><button aria-label="Dismiss error" onClick={() => setError("")}><X size={16} /></button></div> : null}
      {data?.source.warnings?.length ? <details className={styles.coverage} open><summary><TriangleAlert size={15} />Data coverage · {data.source.complete ? "Reviewed source" : "Partial scan"}<span>{data.source.scannedCompanies} companies checked</span></summary><ul>{data.source.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details> : null}

      <nav className={styles.tabs} aria-label="Operations views">
        <button aria-current={view === "daily" ? "page" : undefined} disabled={pushing} onClick={() => switchView("daily")}><UsersRound size={17} />Daily execution</button>
        <button aria-current={view === "research" ? "page" : undefined} disabled={pushing} onClick={() => switchView("research")}><Search size={17} />Research & exceptions</button>
        <button aria-current={view === "ats" ? "page" : undefined} disabled={pushing} onClick={() => switchView("ats")}><Globe2 size={17} />Career pages & ATS</button>
        <Link href="/lead-inventory">Import companies <ArrowRight size={14} /></Link>
      </nav>

      {view === "ats" ? <AtsDiscoveryPanel /> : <section className={styles.panel}>
        <div className={styles.panelHeader}><div><span className={styles.eyebrow}>{view === "daily" ? "TODAY’S WORK" : "FILL THE GAPS"}</span><h2>{view === "daily" ? "One company. One owner. One next step." : "Resolve what is keeping companies out of the queue."}</h2><p>{view === "daily" ? "Existing tasks count toward the target. Review new tasks before scheduling." : "Missing contacts and numbers stay here until ready. Protected relationships keep their owner."}</p></div><Link href="/meeting-creator" className={styles.secondary}><Search size={15} />Find alternate contacts</Link></div>
        <div className={styles.filters}>
          <label className={styles.search}><Search size={16} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Company, domain, contact or reason…" aria-label="Search daily companies" /></label>
          <label><span>SDR</span><select aria-label="Filter SDR" value={owner} onChange={event => setOwner(event.target.value)}><option value="all">Both SDRs</option><option value="31644369">Marita</option><option value="37624223">Daniel</option></select></label>
          <label><span>Queue</span><select aria-label="Filter queue" value={bucket} onChange={event => setBucket(event.target.value)}><option value="all">All {view === "daily" ? "daily work" : "exceptions"}</option>{view === "daily" ? <><option value="new">New companies</option><option value="follow_up">Follow-ups</option></> : <><option value="research">Needs research</option><option value="protected">Protected</option></>}</select></label>
        </div>

        {view === "daily" ? <div className={styles.selectionBar}><span><Filter size={14} />{shown.length} companies shown · {selected.length} selected</span><div><button className={styles.textButton} disabled={pushing || loading || !shown.some(canPrepare)} onClick={() => { setSelected(shown.filter(canPrepare).slice(0, 25).map(row => row.id)); setConfirming(false); }}>Select up to 25 ready</button>{selected.length ? <button className={styles.textButton} disabled={pushing} onClick={() => { setSelected([]); setConfirming(false); }}>Clear</button> : null}<button className={styles.primary} disabled={pushing || loading || !selected.length || Boolean(error)} onClick={() => setConfirming(true)}><ClipboardList size={16} />Review {selected.length || "selected"} tasks</button></div></div> : null}

        {confirming ? <div className={styles.confirmation} role="region" aria-label="Confirm task preparation"><div><strong>Schedule {selectedRows.length} reviewed companies for {date}?</strong><p>{selectedRows.filter(row => row.bucket === "new").length} new · {selectedRows.filter(row => row.bucket === "follow_up").length} follow-ups. HubSpot ownership, activity and the 75/25 limits will be checked again. Existing tasks are reused.</p></div><div><button className={styles.secondary} onClick={() => setConfirming(false)}>Keep reviewing</button><button className={styles.primary} onClick={() => void prepareTasks()}>Prepare in HubSpot <ArrowRight size={16} /></button></div></div> : null}
        {pushing ? <div className={styles.running} role="status"><LoaderCircle size={17} className={styles.spin} /><span>Rechecking and scheduling · {progress.done} of {progress.total} companies reviewed</span><button className={styles.secondary} onClick={() => { stopPush.current = true; }}>Stop after this batch</button></div> : null}
        {pushResults.length ? <div className={styles.results} aria-live="polite"><strong>{pushResults.filter(row => row.status === "created").length} created · {pushResults.filter(row => row.status === "reused").length} reused · {pushResults.filter(row => row.status === "blocked" || row.status === "uncertain").length} need attention</strong><details><summary>Review task results</summary><ul>{pushResults.map((result, index) => <li key={`${result.companyId}-${index}`}><b>{result.companyName || result.companyId || "Company"}</b> · {result.status} {result.reason ? `· ${result.reason}` : ""}{result.taskId ? <> · <a href={result.taskUrl || `https://app.hubspot.com/contacts/145742477/record/0-27/${result.taskId}`} target="_blank" rel="noopener noreferrer">Open task</a></> : null}</li>)}</ul></details></div> : null}

        <div className={styles.tableScroll}><table className={styles.table}><thead><tr>{view === "daily" ? <th scope="col"><span className={styles.srOnly}>Select</span></th> : null}<th scope="col">Company / owner</th><th scope="col">Contact / phone</th><th scope="col">Queue & evidence</th><th scope="col">Next step</th></tr></thead><tbody>
          {shown.map(row => <tr key={row.id}>{view === "daily" ? <td><input type="checkbox" aria-label={`Select ${row.companyName} for a task`} checked={selected.includes(row.id)} disabled={pushing || loading || !canPrepare(row) || (!selected.includes(row.id) && selected.length >= 25)} onChange={() => toggleSelection(row)} /></td> : null}
            <td><strong>{row.companyName || row.domain}</strong><small>{row.domain || "Company domain needs review"}</small><span className={styles.ownerTag}>{ownerLabel(row.ownerId)}</span>{row.companyUrl ? <a className={styles.recordLink} href={row.companyUrl} target="_blank" rel="noopener noreferrer">Company record <ExternalLink size={12} /></a> : null}</td>
            <td><strong>{row.contactName || "Find a decision-maker"}</strong><small>{row.contactTitle || "Contact not yet qualified"}</small>{row.phone ? <><a className={styles.phone} href={`tel:${row.phone}`}>{row.phone}</a><small>{row.phoneVerified ? "CRM phone status verified" : "Mobile format only · not dial-verified"}</small></> : <span className={styles.missing}>Suitable phone needed</span>}</td>
            <td><span className={styles.badge} data-kind={row.bucket}>{bucketLabel(row.bucket)}</span><p className={styles.reason}>{row.reason}</p></td>
            <td>{row.existingTaskId && row.taskUrl ? <><a href={row.taskUrl} className={styles.taskLink} target="_blank" rel="noopener noreferrer">Open existing task <ExternalLink size={14} /></a><small>Already counted · reuse it</small></> : canPrepare(row) ? <span className={styles.readyLabel}><CheckCircle2 size={15} />Ready to review</span> : row.bucket === "research" ? <Link className={styles.taskLink} href="/meeting-creator">Review contact <ArrowRight size={14} /></Link> : <span className={styles.muted}><ShieldCheck size={15} />Review account history</span>}</td>
          </tr>)}
          {!shown.length ? <tr><td colSpan={view === "daily" ? 5 : 4}><div className={styles.empty}>{loading ? <LoaderCircle size={27} className={styles.spin} /> : <Building2 size={27} />}<strong>{loading ? "Checking the company history…" : query || owner !== "all" || bucket !== "all" ? "No companies match these filters" : view === "daily" ? "No companies are ready in this scan" : "No exceptions in the loaded scan"}</strong><span>{loading ? "Existing tasks and relationships are checked before allocation." : view === "daily" ? "Scan more inventory or resolve the research queue. Targets stay visible until filled." : "Open Career pages & ATS to research more of the account pool."}</span></div></td></tr> : null}
        </tbody></table></div>
        <footer className={styles.panelFooter}><span>{data ? `${data.source.scannedCompanies} companies checked · ${data.source.complete ? "source scan complete" : "partial source coverage"}` : "Company counts are available after the first scan."}</span>{data?.source.nextOffset != null ? <button className={styles.secondary} disabled={loading || pushing} onClick={() => refreshPlan(data.source.nextOffset!, false)}>Scan next batch <ArrowRight size={15} /></button> : null}</footer>
      </section>}
      <p className={styles.footnote}><ShieldCheck size={15} />75 new + 25 follow-ups per SDR is a daily target. Counts use distinct companies; incomplete research and protected accounts do not fill it.</p>
    </div>
  </main>;
}
