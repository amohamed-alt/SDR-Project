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
  preview: "HubSpot is unchanged. Select Enable live actions, then Search ATS & save.",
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

function Source({ url, label }: { url: string; label: string }) {
  return <a href={url} target="_blank" rel="noopener noreferrer" title={url}>
    {label} <ExternalLink size={13} aria-hidden/>
  </a>;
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
  const unverified = result?.kind === "not_found" || result?.kind === "inconclusive";
  const state = info?.vendor || (info?.status === "detected" ? "Detected · vendor unknown"
    : result || info?.careerNotFound || info?.status === "not_detected" || info?.status === "unclear" ? "Unverified" : "Unknown");
  // Separate new evidence from existing CRM fields if the write was blocked.
  const career = publicAtsLink(info?.careerUrl || "");
  const evidence = publicAtsLink(info?.evidenceUrl || "");
  const foundCareer = publicAtsLink(result?.careerUrl || "");
  const foundEvidence = publicAtsLink(result?.evidenceUrl || "");
  const showCareer = foundCareer && foundCareer !== career && foundCareer !== evidence;
  const showEvidence = foundEvidence && ![career, evidence, foundCareer].includes(foundEvidence);
  const foundVendor = result?.vendor && result.vendor !== info?.vendor ? result.vendor : "";
  const separate = foundVendor || showCareer || (showEvidence && !unverified);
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
      <span>{separate ? "HubSpot ATS" : "ATS"} · <strong dir="auto">{state}</strong></span>
      {career ? <Source url={career} label="Careers"/>
        : <span>Careers · {info?.careerNotFound || unverified ? "Unverified" : "Unknown"}</span>}
      {evidence && evidence !== career && <Source url={evidence} label="Evidence"/>}
      {search && !response && <button type="button" className={styles.light} onClick={check} disabled={busy || disabled}>
        <Search size={14} aria-hidden/>{busy ? "Checking…" : managerMode==="live" ? "Search ATS & save" : "Search ATS"}
      </button>}
    </div>
    {search && !response && !error && <small>{ai ? "OpenAI helps compare pages. " : ""}
      {simulate ? "Real search. To save findings to HubSpot, select Enable live actions first." : "Verified findings auto-save to empty HubSpot fields."}
    </small>}
    {canWork && (!info?.linked || !task.domain) && <small>Check the company link and domain in HubSpot to enable search.</small>}
    <div role="status" aria-live="polite">
      {error && <small className={panel.notice}>{error}</small>}
      {response && <>
        {(separate || showEvidence) && <div className={panel.links}>
          {foundVendor && <span>Search result · <strong dir="auto">{foundVendor}</strong></span>}
          {showCareer && <Source label="Found careers page" url={foundCareer}/>}
          {showEvidence && <Source label={unverified ? "Page checked" : "Search evidence"} url={foundEvidence}/>}
        </div>}
        <small className={["protected", "schema", "unconfirmed"].includes(response.status) ? panel.notice : ""}>
          {unverified ? "The pages checked didn’t confirm a careers page or an ATS." : result?.reason} {messages[response.status]}
          {"cached" in response && response.cached && " Cached search."}
          {"ai" in response && response.ai === "ranked" && " Ranked with OpenAI."}
          {"ai" in response && response.ai === "unavailable" && " AI ranking unavailable."}
        </small>
      </>}
    </div>
  </section>;
}
