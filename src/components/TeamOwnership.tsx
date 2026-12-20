"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, RefreshCw, ShieldCheck } from "lucide-react";
import type { OwnershipReport } from "@/lib/ownership-report";
import { SDR_OWNERS } from "@/lib/sdr-owners";
import { worklistHref } from "@/lib/worklist-entry";
import team from "./TeamView.module.css";
import s from "./TeamOwnership.module.css";

type Snapshot = {
  enabled: boolean;
  running: boolean;
  error?: string;
  report: OwnershipReport | null;
};
const owners = ["marita", "daniel"] as const;
const outcomes = { failed: "Repair failed", review: "Needs review", pending: "Pending", repaired: "Repaired" };
const time = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Riyadh", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
});
const format = (n: number) => n.toLocaleString("en-US");
const pageSize = 10;
const endpoint = "/api/workspace/ownership";

// Only render whole reports. A truncated response must not look like a clean queue.
function valid(data: Snapshot) {
  if (typeof data?.enabled !== "boolean" || typeof data.running !== "boolean") return false;
  const r = data.report;
  if (r === null) return true;
  if (!r?.total || !r.byRep || !Number.isFinite(Date.parse(r.at)) || !Array.isArray(r.issues)) return false;
  if (r.lastRepair && (!Number.isSafeInteger(r.lastRepair.count) || r.lastRepair.count < 0 ||
    !Number.isFinite(Date.parse(r.lastRepair.at)))) return false;
  const keys = ["open", "affected", "repaired", "outstanding"] as const;
  for (const counts of [r.total, ...owners.map(rep => r.byRep[rep])]) {
    if (!counts || !keys.every(k => Number.isSafeInteger(counts[k]) && counts[k] >= 0) ||
      counts.affected > counts.open || counts.repaired + counts.outstanding !== counts.affected) return false;
    if (counts.linkGaps !== undefined && (!Number.isSafeInteger(counts.linkGaps) ||
      counts.linkGaps < 0 || counts.linkGaps > counts.affected)) return false;
  }
  if (r.total.linkGaps !== undefined && (r.byRep.marita.linkGaps === undefined || r.byRep.daniel.linkGaps === undefined ||
    r.byRep.marita.linkGaps + r.byRep.daniel.linkGaps !== r.total.linkGaps)) return false;
  if (keys.some(k => r.byRep.marita[k] + r.byRep.daniel[k] !== r.total[k])) return false;
  return r.issues.length === r.total.affected && new Set(r.issues.map(i => i.id)).size === r.issues.length &&
    r.issues.every(i => /^[1-9]\d{0,19}$/.test(i.id) && typeof i.company === "string" && owners.includes(i.rep) &&
      (!i.target || owners.includes(i.target)) && Object.hasOwn(outcomes, i.result) && typeof i.reason === "string");
}

function IssueList({ report }: { report: OwnershipReport }) {
  const [rep, setRep] = useState("");
  const [result, setResult] = useState("");
  const [reason, setReason] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const rows = report.issues.filter(i => !rep || i.rep === rep);
  const filtered = rows.filter(i => !result || i.result === result);
  const reasons = new Map<string, number>();
  for (const i of filtered) reasons.set(i.reason, (reasons.get(i.reason) ?? 0) + 1);
  const sorted = filtered.filter(i => !reason || i.reason === reason)
    .sort((a, b) => Number(a.result === "repaired") - Number(b.result === "repaired"));
  return <details className={s.details}>
    <summary>View affected tasks · {format(report.total.affected)}</summary>
    <div className={s.filters}>
      <select aria-label="Original task owner" value={rep} onChange={e => {
        setRep(e.target.value); setReason(""); setResult(""); setLimit(pageSize);
      }}>
        <option value="">Both reps</option>
        {owners.map(key => <option key={key} value={key}>{SDR_OWNERS[key].shortName}</option>)}
      </select>
      <select aria-label="Repair result" value={result} onChange={e => {
        setResult(e.target.value); setReason(""); setLimit(pageSize);
      }}>
        <option value="">All results · {format(rows.length)}</option>
        {Object.entries(outcomes).map(([key, label]) => {
          const count = rows.filter(i => i.result === key).length;
          return <option key={key} value={key} disabled={!count}>{label} · {format(count)}</option>;
        })}
      </select>
      <select aria-label="Conflict reason" value={reason} onChange={e => {
        setReason(e.target.value); setLimit(pageSize);
      }}>
        <option value="">All reasons · {format(filtered.length)}</option>
        {[...reasons].sort((a, b) => b[1] - a[1]).map(([key, count]) =>
          <option key={key} value={key}>{key} · {format(count)}</option>)}
      </select>
    </div>
    <div className={s.issues}>
      {sorted.slice(0, limit).map(i => {
        const owner = i.result === "repaired" && i.target ? i.target : i.rep;
        const label = i.target && i.target !== i.rep && i.result === "repaired"
          ? SDR_OWNERS[i.rep].shortName + " → " + SDR_OWNERS[i.target].shortName
          : SDR_OWNERS[i.rep].shortName;
        return <a key={i.id} href={worklistHref({ rep: owner, scope: "all", signin: "manager" }) + "&task=" + i.id}>
          <span><strong dir="auto">{i.company || "Company unverified"}</strong>
            <small>{label} · Task {i.id}</small></span>
          <span>{i.reason}</span>
          <b data-result={i.result}>{outcomes[i.result]}</b>
          <ArrowUpRight size={15} aria-hidden/>
        </a>;
      })}
    </div>
    <div className={s.more}>
      <small role="status">Showing {format(Math.min(limit, sorted.length))} of {format(sorted.length)} tasks</small>
      {limit < sorted.length && <button type="button" onClick={() => setLimit(n => n + pageSize)}>Show more tasks</button>}
    </div>
  </details>;
}

function Report({ report }: { report: OwnershipReport }) {
  const { byRep, total } = report;
  const breakdown = total.linkGaps !== undefined;
  return <>
    <table className={s.counts} aria-label="Open tasks by original owner">
      <thead><tr><th scope="col">Owner</th><th scope="col">Open</th><th scope="col">Affected</th>
        {breakdown && <><th scope="col">Confirmed conflicts</th><th scope="col">Link gaps</th></>}
        <th scope="col">Repaired</th><th scope="col">Outstanding</th></tr></thead>
      <tbody>
        {([...owners, "total"] as const).map(key => {
          const c = key === "total" ? total : byRep[key];
          return <tr key={key}>
            <th scope="row">{key === "total" ? "Total" : SDR_OWNERS[key].shortName}</th>
            <td data-label="Open">{format(c.open)}</td>
            <td data-label="Affected">{format(c.affected)}</td>
            {breakdown && c.linkGaps !== undefined && <>
              <td data-label="Confirmed conflicts" className={c.affected > c.linkGaps ? s.conflict : undefined}>{format(c.affected - c.linkGaps)}</td>
              <td data-label="Link gaps">{format(c.linkGaps)}</td>
            </>}
            <td data-label="Repaired">{format(c.repaired)}</td>
            <td data-label="Outstanding" className={c.outstanding ? s.outstanding : undefined}>{format(c.outstanding)}</td>
          </tr>;
        })}
      </tbody>
    </table>
    <small>Each open task counts once under its owner at the start of the scan. Includes overdue and future tasks.
      {breakdown && " Affected includes confirmed conflicts and tasks with missing or ambiguous links."}</small>
    {total.affected ? <IssueList report={report}/> :
      <p>{total.open ? "No ownership conflicts found in this scan." : "Neither rep had open tasks in this scan."}</p>}
  </>;
}

export function TeamOwnership() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [state, setState] = useState<"loading" | "ready" | "scanning" | "unavailable" | "denied">("loading");
  const controller = useRef<AbortController | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const load = useCallback(async function read(scan = false) {
    if (controller.current) return;
    const c = controller.current = new AbortController();
    window.clearTimeout(timer.current);
    try {
      const response = await fetch(endpoint, {
        cache: "no-store", signal: AbortSignal.any([c.signal, AbortSignal.timeout(30000)]),
        ...(scan && { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "scan" }) }),
      });
      if (c.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        setSnapshot(undefined);
        setState("denied");
        return;
      }
      if (!response.ok) throw Error();
      const data: Snapshot = await response.json();
      if (c.signal.aborted) return;
      if (!valid(data)) throw Error();
      setSnapshot(data);
      setState("ready");
      if (data.running || data.enabled) timer.current = window.setTimeout(() => void read(), data.running ? 6000 : 60000);
    } catch {
      if (c.signal.aborted) return;
      setSnapshot(undefined);
      setState("unavailable");
    } finally {
      if (controller.current === c) controller.current = null;
    }
  }, []);
  useEffect(() => {
    timer.current = window.setTimeout(() => void load(), 0);
    return () => {
      controller.current?.abort();
      controller.current = null;
      window.clearTimeout(timer.current);
    };
  }, [load]);

  const report = snapshot?.report;
  const busy = state === "scanning" || snapshot?.running;
  const unavailable = state === "unavailable";
  return <section className={team.attention + " " + s.panel} aria-label="Task ownership">
    <div className={team.heading}>
      <h3><ShieldCheck size={17} aria-hidden/>Task ownership</h3>
      <div>
        {snapshot && <small>{snapshot.enabled ? "Automatic repairs every 30 min" : "Automatic repairs off"}</small>}
        {state !== "denied" && <button type="button" disabled={busy || state === "loading"}
          title="Check both reps in HubSpot without moving any tasks"
          onClick={() => { setState(unavailable ? "loading" : "scanning"); void load(!unavailable); }}>
          <RefreshCw size={14} aria-hidden/>{busy ? "Scanning…" : unavailable ? "Reload report" : "Scan all open tasks"}
        </button>}
      </div>
    </div>
    {state === "loading" && <p role="status">Loading ownership report…</p>}
    {state === "denied" && <p role="alert" className={team.warn}>Manager access required. Check your session.</p>}
    {unavailable && <p role="alert" className={team.warn}>A complete HubSpot report is unavailable. Reload to check again.</p>}
    {busy ? <p role="status">Checking all open tasks for Marita and Daniel…</p> :
      snapshot?.error ? <p role="alert" className={team.warn}>The latest scan was incomplete. Run a new scan before using these counts.</p> :
      snapshot && !report && <p>No completed scan yet. Scan both queues to check task owners and company links.</p>}
    {report && <>
      <small className={s.stamp}>
        <span>{busy || snapshot?.error ? "Previous complete scan" : "Last complete scan"} · {time.format(new Date(report.at))} KSA · {report.mode === "scan" ? "Read-only" : "Automatic"}</span>
        {report.lastRepair && <span>Last automatic repair · {format(report.lastRepair.count)} {report.lastRepair.count === 1 ? "task" : "tasks"} · {time.format(new Date(report.lastRepair.at))} KSA</span>}
      </small>
      <Report key={report.at} report={report}/>
    </>}
  </section>;
}
