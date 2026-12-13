export const ATS_FIELDS = ["career_page_url", "career_page_status", "detected_ats", "ats_status",
  "ats_confidence", "ats_evidence_url", "ats_evidence_reason"] as const;

export type WorkspaceAtsInfo = {
  vendor: string;
  status: string;
  careerUrl: string;
  careerNotFound: boolean;
  evidenceUrl: string;
  linked: boolean;
};

// Never expose credentials, tracking IDs or unsafe schemes from stored URLs.
export function publicAtsLink(raw: string) {
  if (!raw || raw.length > 1000 || /[\s\\<>"@]/.test(raw)) return "";
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.port || url.username || url.password ||
        !/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/.test(url.hostname) ||
        /\.(?:internal|test|local|localhost|invalid|example|onion|arpa)$/.test(url.hostname)) return "";
    url.search = "";
    url.hash = "";
    return url.href;
  } catch { return ""; }
}

export function workspaceAtsInfo(fields: Record<string, unknown>, linked: boolean): WorkspaceAtsInfo {
  const val = (key: string) => String(fields[key] ?? "").trim();
  const vendor = val("detected_ats");
  const placeholder = /^(?:none|n\/?a|not[ _-](?:detected|found)|unknown|unclear|no[ _-]ats|direct application form)$/i.test(vendor);
  return {
    vendor: placeholder ? "" : vendor.slice(0, 90),
    status: val("ats_status"),
    careerUrl: publicAtsLink(val("career_page_url")),
    careerNotFound: val("career_page_status") === "not_found",
    evidenceUrl: publicAtsLink(val("ats_evidence_url")),
    linked,
  };
}
