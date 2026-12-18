"use client";

import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import ui from "./WorkspaceTools.module.css";
import styles from "./CalendarReaders.module.css";

const domains = ["bayt", "talentera"] as const;
type Domain = typeof domains[number];
type Reader = { configured: boolean; connected: boolean; email: string };
const labels = { bayt: "Bayt", talentera: "Talentera" };
const endpoint = "/api/google/readers";

export function CalendarReaders({ callback }: { callback: string }) {
  const [readers, setReaders] = useState<Record<Domain, Reader> | null>();
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!controller.signal.aborted) setReaders(data);
      } catch {
        if (!controller.signal.aborted) setReaders(null);
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  if (readers === null) return <small role="status">Reopen Scheduler to check team availability settings.</small>;
  if (!readers) return null;
  const enabled = domains.filter(domain => readers[domain]?.configured && readers[domain]?.email);
  if (!enabled.length) return null;

  return <section className={styles.panel} aria-label="Team availability">
    <h3>Team availability</h3>
    <small>Approve each work account once. The team can check free and busy times for the six approved sales hosts only.
      This read-only access hides event details and gives no booking rights.</small>
    {callback === "reader-connected" && <small role="status">Check the updated sharing status for each account below.</small>}
    {callback === "reader-denied" && <p role="alert">Google access was declined. You can try again below.</p>}
    {callback === "reader-error" && <p role="alert">Could not connect the account. Choose the exact work email shown below and allow availability checks.</p>}
    {enabled.map(domain => <ReaderAccount key={domain + readers[domain].email} domain={domain} reader={readers[domain]}/>)}
  </section>;
}

function ReaderAccount({ domain, reader }: { domain: Domain; reader: Reader }) {
  const [connected, setConnected] = useState(reader.connected);
  const [approved, setApproved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const label = labels[domain];
  async function stop() {
    if (busy || !window.confirm("Stop sharing " + label + " availability through " + reader.email + " with the team?")) return;
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(endpoint + "?domain=" + domain, { method: "DELETE" });
      if (!response.ok) throw Error();
      setConnected(false);
      setApproved(false);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return <div className={styles.account} role="group" aria-label={label + " availability"}>
    <div className={ui.row}>
      <strong>{label}</strong>
      <small role="status">{connected ? "Sharing availability" : "Sharing off"}</small>
    </div>
    <bdi dir="ltr">{reader.email}</bdi>
    {connected ? <button className={ui.secondary} type="button" disabled={busy} onClick={stop}>
      {busy ? "Stopping…" : "Stop sharing " + label + " availability"}
    </button> : <>
      <label className={styles.consent}>
        <input type="checkbox" checked={approved} onChange={event => setApproved(event.target.checked)}/>
        <span>Allow the team to check {label} availability through this account.</span>
      </label>
      {approved && <a className={ui.secondary} href={endpoint + "/connect?domain=" + domain + "&share=1"}>
        Connect {label} <ExternalLink size={15} aria-hidden/>
      </a>}
    </>}
    {error && <p role="alert">Could not confirm the change. Reopen Scheduler to check sharing.</p>}
  </div>;
}
