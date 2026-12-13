"use client";
import type { DashboardData } from "@/lib/types";
import { Section } from "./dashboard/DashboardPrimitives";
import { useMeetingSheet } from "@/hooks/use-meeting-sheet";
import { SDR_OWNERS } from "@/lib/sdr-owners";
export function MeetingSheetEvidence({source: summary,ownerId,from,to}:{source:DashboardData["meetingSheet"];ownerId:string;from:string;to:string}) {
  const restricted = ownerId===SDR_OWNERS.daniel.ownerId && summary?.status==="ready" && !summary.url;
  const detail = useMeetingSheet(ownerId,from,to,0,restricted);
  const source = restricted && detail.data?.url ? {...detail.data,scope:summary?.scope} : summary;
  if(!source)return null;
  if(source.status==="ready" && !source.url) return <Section title="Meeting tracker" description={source.scope || "Approved Google Sheet · owner and meeting date"}>
    <p>{from} – {to} · {source.rows.length} meetings. {detail.error || (detail.data ? "Private rows and source links require Daniel or manager access." : "Checking access to private rows…")}</p>
  </Section>;
  return <Section title="Meeting tracker · source of truth" description={source.scope || "Approved Google Sheet · owner and meeting date"}>
    {source.status!=="ready"?<p role="alert">{source.error}. HubSpot meeting activity is shown as a labelled fallback; sheet targets are unavailable.</p>:<>
      <p style={{fontSize:13}}>{from} – {to} · {source.rows.length} rows · last read {new Date(source.syncedAt).toLocaleString("en-GB")} · refreshes automatically. <a href={source.url} target="_blank" rel="noreferrer">Open source sheet ↗</a></p>
      <details><summary style={{cursor:"pointer",fontSize:14}}>Review meeting rows and source links</summary><div style={{overflowX:"auto"}}><table style={{minWidth:600,fontSize:13}}><thead><tr><th>Date</th><th>Company</th><th>Source</th><th>Status</th><th>Sales rep</th><th>Evidence</th></tr></thead><tbody>{source.rows.map(r=><tr key={r.id}><td>{r.date}</td><td>{r.company}</td><td>{r.motion}</td><td>{r.status==="Completed"?"Attended":r.status}</td><td>{r.salesRep||"Unassigned"}</td><td><a href={r.sheetUrl} target="_blank" rel="noreferrer">Sheet row ↗</a>{r.hubspotUrl ? <> · <a href={r.hubspotUrl} target="_blank" rel="noreferrer">HubSpot ↗</a></>:null}</td></tr>)}</tbody></table></div></details>
    </>}
  </Section>;
}
