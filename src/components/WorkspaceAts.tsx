"use client";

import { useState } from "react";
import { ExternalLink, Search } from "lucide-react";
import type { WorkspaceTask } from "@/lib/workspace-task-types";
import type { WorkspaceAtsResponse } from "@/lib/workspace-ats";
import { publicAtsLink } from "@/lib/workspace-ats-fields";
import { repHeaders, type ManagerMode } from "@/lib/rep-view";
import styles from "./OutreachHome.module.css";
import panel from "./WorkspaceAts.module.css";

const messages = {
  preview: "Preview only. HubSpot is unchanged.",
  saved: "Saved and verified in HubSpot.",
  unchanged: "Already in HubSpot.",
  protected: "Existing HubSpot evidence differs. No changes made.",
  schema: "Could not verify the company fields. No changes made.",
  unconfirmed: "HubSpot did not confirm the update. Check the company record.",
  insufficient: "No changes made.",
};

// Returning to a skipped task should show the confirmed update. A fresh
// worklist response always wins and discarded tasks do not stay in memory.
const verified = new WeakMap<WorkspaceTask, WorkspaceAtsResponse>();

function Source({ url, label, simulate }: { url: string; label: string; simulate:boolean }) {
  const link = publicAtsLink(url);
  if (link && simulate) return <small>{label} · <bdi dir="ltr">{link}</bdi></small>;
  return link ? <a href={link} target="_blank" rel="noreferrer" title={link}>
    {label} <ExternalLink size={13} aria-hidden/>
  </a> : null;
}

export function WorkspaceAts({ task, canWork, ai, onPending, disabled, managerMode }: {
  task: WorkspaceTask;
  managerMode?: ManagerMode;
  canWork: boolean;
  ai: boolean;
  onPending?: (pending: boolean) => void;
  disabled?: boolean;
}) {
  const simulate = managerMode === "simulate";
  const [response, setResponse] = useState<WorkspaceAtsResponse | undefined>(() => simulate ? undefined : verified.get(task));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const info = response?.info ?? task.ats;
  if (!task.companyId) return null;
  const result = response && "result" in response ? response.result : undefined;
  const search = canWork && info?.linked && !task.doNotContact && !!task.domain && !(info.vendor && info.careerUrl);
  const state = info?.vendor || (info?.status === "not_detected" ? "Not detected publicly"
    : info?.status === "detected" ? "Detected · vendor unknown" : info?.status === "unclear" ? "Unclear"
    : result?.kind === "not_found" ? "Not found publicly" : "Unknown");
  async function check() {
    if (!search || busy || disabled) return;
    setBusy(true);
    onPending?.(true);
    setError("");
    try {
      const request = await fetch("/api/workspace/ats", {
        method: "POST", headers: { "Content-Type": "application/json", ...repHeaders(task.owner,managerMode) },
        body: JSON.stringify({ action: "search", taskId: task.id, companyId: task.companyId }),
      });
      const data = await request.json();
      if (!request.ok || !data.info || !(data.status in messages)) {
        setError(typeof data.error === "string" ? data.error : "Could not verify the lookup. Check HubSpot.");
      } else {
        if (!simulate && (data.status === "saved" || data.status === "unchanged")) verified.set(task, data);
        setResponse(data);
      }
    } catch { setError("Search interrupted. Check HubSpot before trying again."); }
    finally { setBusy(false); onPending?.(false); }
  }
  return <section className={panel.box} aria-label="Company hiring tools">
    <div className={panel.links}>
      <span>ATS · <strong dir="auto">{state}</strong></span>
      {info?.careerUrl ? <Source url={info.careerUrl} label="Careers" simulate={simulate}/>
        : <span>Careers · {info?.careerNotFound ? "Not found" : "Unknown"}</span>}
      {info?.evidenceUrl && info.evidenceUrl !== info.careerUrl && <Source url={info.evidenceUrl} label="Evidence" simulate={simulate}/>}
      {search && !response && <button type="button" className={styles.light} onClick={check} disabled={busy || disabled}>
        <Search size={14} aria-hidden/>{busy ? "Checking…" : managerMode==="live" ? "Search ATS & save" : "Search ATS"}
      </button>}
    </div>
    {search && !response && !error && <small>{ai ? "OpenAI helps compare pages. " : ""}
      {simulate ? "Real search with a preview only. HubSpot stays unchanged." : "Verified findings auto-save to empty HubSpot fields."}
    </small>}
    {canWork && (!info?.linked || !task.domain) && <small>Check the company link and domain in HubSpot to enable search.</small>}
    <div role="status" aria-live="polite">
      {error && <small className={panel.notice}>{error}</small>}
      {response && <>
        <small className={["protected", "schema", "unconfirmed"].includes(response.status) ? panel.notice : ""}>
          {result?.reason} {messages[response.status]}
          {"cached" in response && response.cached && " Cached search."}
          {"ai" in response && response.ai === "ranked" && " Ranked with OpenAI."}
          {"ai" in response && response.ai === "unavailable" && " AI ranking unavailable."}
        </small>
        {result && <div className={panel.links}>
          {result.careerUrl && info?.careerUrl !== result.careerUrl && <Source label="Found careers page" url={result.careerUrl} simulate={simulate}/>}
          {result.evidenceUrl && result.evidenceUrl !== result.careerUrl && info?.evidenceUrl !== result.evidenceUrl &&
            <Source label="Search evidence" url={result.evidenceUrl} simulate={simulate}/>}
        </div>}
      </>}
    </div>
  </section>;
}
