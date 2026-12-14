"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, Mail, Send } from "lucide-react";
import { calendarOrganizer, type CalendarOrganizerId } from "@/lib/calendar-organizers";
import type { DraftSet } from "@/lib/outreach-copy";
import { repHeaders, type ManagerMode } from "@/lib/rep-view";
import { canInvite, gmailCompose, schedulerEmail } from "@/lib/workspace-scheduler";
import type { WorkspaceTask } from "@/lib/workspace-task-types";
import ui from "./OutreachHome.module.css";
import preview from "./RepMessagePreview.module.css";
import styles from "./WorkspaceGmail.module.css";

type GmailStatus = {
  configured: boolean;
  connected: boolean;
  delegated: boolean;
  email: string;
  canSend: boolean;
};
type Props = {
  task: WorkspaceTask;
  draft: DraftSet;
  managerMode?: ManagerMode;
  onPending?: (value: boolean) => void;
  disabled?: boolean;
};
const url = (organizerId: CalendarOrganizerId) => "/api/google/gmail?organizer=" + organizerId;
const changed = "sdr-gmail-status";

function useGmail(organizerId: CalendarOrganizerId, mode?: ManagerMode) {
  const [status, setStatus] = useState<GmailStatus | null>();
  useEffect(() => {
    let controller: AbortController | undefined;
    async function load() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      try {
        const response = await fetch(url(organizerId), {
          headers: repHeaders(organizerId, mode), cache: "no-store", signal,
        });
        if (!response.ok) throw Error();
        const account: GmailStatus = await response.json();
        if (!signal.aborted) setStatus(account);
      } catch {
        if (!signal.aborted) setStatus(null);
      }
    }
    void load();
    window.addEventListener(changed, load);
    return () => {
      controller?.abort();
      window.removeEventListener(changed, load);
    };
  }, [organizerId, mode]);
  return status;
}

// The Scheduler only mounts this in the signed-in rep's own settings.
// Reconnecting without opting in also revokes an existing delegation.
export function GmailSettings({ organizerId }: { organizerId: CalendarOrganizerId }) {
  if (organizerId === "abdullah" || organizerId === "bassam") return null;
  return <OwnGmail key={organizerId} organizerId={organizerId}/>;
}

function OwnGmail({ organizerId }: { organizerId: CalendarOrganizerId }) {
  const status = useGmail(organizerId);
  const [delegate, setDelegate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function disconnect() {
    if (busy || !status?.connected ||
      !window.confirm("Disconnect " + status.email + " and stop all dashboard email sends from this account?")) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(url(organizerId), { method: "DELETE" });
      if (!response.ok) throw Error();
      setDelegate(false);
      setMessage("Gmail disconnected.");
      window.dispatchEvent(new Event(changed));
    } catch {
      setMessage("Could not confirm disconnection. Reopen Scheduler to check.");
    } finally {
      setBusy(false);
    }
  }
  return <section className={styles.settings} aria-label="Gmail sending">
    <strong>Gmail · {status?.connected ? "Connected" : "Send from the dashboard"}</strong>
    {status === undefined ? <small>Checking Gmail…</small> : !status ? <small>Could not check Gmail. Reopen Scheduler.</small> :
      !status.configured || !schedulerEmail(status.email) ? <small>Ask your administrator to configure Gmail for your work account.</small> : <>
        <bdi dir="ltr">{status.email}</bdi>
        <small>Send individual emails after review. This connection does not read your inbox.</small>
        {status.connected && <small>{status.delegated ? "Abdullah and Bassam can currently send on your behalf." : "Only you can currently send."}</small>}
        <label className={styles.consent}>
          <input type="checkbox" disabled={busy} checked={delegate} onChange={event => setDelegate(event.target.checked)}/>
          <span>Allow Abdullah and Bassam to send individual work emails on my behalf after reviewing each message.</span>
        </label>
        {status.connected && status.delegated && !delegate && <small>Reconnecting with this box unchecked removes manager access.</small>}
        <div className={ui.inline}>
          {!busy && <a className={ui.secondary} href={"/api/google/gmail/connect?organizer=" + organizerId + "&delegate=" + (delegate ? "1" : "0")}>
            {status.connected ? "Reconnect Gmail" : "Connect Gmail"} <ExternalLink size={15} aria-hidden/>
          </a>}
          {status.connected && <button type="button" className={ui.light} disabled={busy} onClick={disconnect}>Disconnect Gmail</button>}
        </div>
      </>}
    {message && <small role="status">{message}</small>}
  </section>;
}

export function WorkspaceGmail(props: Props) {
  const { task, managerMode } = props;
  if (managerMode === "simulate") return null;
  return <GmailAction key={[task.owner, task.id, task.contactId, task.companyId, task.email, managerMode].join("/")} {...props}/>;
}

function GmailAction({ task, draft, managerMode, onPending, disabled }: Props) {
  const status = useGmail(task.owner, managerMode);
  const name = calendarOrganizer(task.owner).shortName;
  const dialog = useRef<HTMLDialogElement>(null);
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  if (result) return <small role="status">{result}</small>;
  if (status === undefined) return <small>Checking Gmail…</small>;
  if (!status || !status.configured || !schedulerEmail(status.email)) return <small>Gmail unavailable · Check Scheduler settings.</small>;
  if (!status.connected) {
    if (managerMode) return <small>{name} must connect Gmail in Scheduler and allow managers to send.</small>;
    const href = !disabled && gmailCompose(task, draft, status.email);
    return <div className={styles.action}>
      {href && <a className={ui.secondary} href={href} target="_blank" rel="noreferrer">
        <Mail size={15} aria-hidden/>Open Gmail <ExternalLink size={14} aria-hidden/>
      </a>}
      <small>Connect Gmail in Scheduler to send from here.</small>
    </div>;
  }
  if (managerMode && !status.delegated) return <small>{name} must allow manager sending in Scheduler before you can send.</small>;
  if (!status.canSend) return <small>{name} must reconnect Gmail in Scheduler.</small>;
  if (!task.companyId || !canInvite(task, task.owner, task.contactId, task.email)) return <small>Check the contact, company and task ownership in HubSpot.</small>;
  const from = status.email;
  const message = {
    taskId: task.id, contactId: task.contactId, companyId: task.companyId,
    from, to: task.email, subject: draft.subject, body: draft.email, confirm: true,
  };
  async function send() {
    if (locked.current || disabled || !dialog.current?.open) return;
    locked.current = true;
    setBusy(true);
    onPending?.(true);
    try {
      const response = await fetch(url(task.owner), {
        method: "POST", headers: { "Content-Type": "application/json", ...repHeaders(task.owner, managerMode) },
        body: JSON.stringify(message),
      });
      const data = await response.json();
      if (response.ok && data.sent === true) {
        setResult((data.reused ? "Already sent" : "Email sent") + " from " + from +
          (data.logged ? " · Logged in HubSpot." : " · HubSpot logging unconfirmed. Do not resend."));
      } else {
        setError(data.error || "Delivery unconfirmed. Check Gmail’s Sent folder before trying again.");
      }
    } catch {
      setError("Delivery unconfirmed. Check Gmail’s Sent folder before trying again.");
    } finally {
      dialog.current?.close();
      locked.current = false;
      setBusy(false);
      onPending?.(false);
    }
  }
  return <div className={styles.action}>
    <button type="button" className={ui.primary} disabled={disabled || busy} onClick={() => dialog.current?.showModal()}>
      <Mail size={16} aria-hidden/>Review email
    </button>
    <small>From {name} · <bdi dir="ltr">{from}</bdi></small>
    {error && <small className={ui.warning} role="alert">{error}</small>}
    <dialog className={ui.dialog + " " + preview.modal} ref={dialog} aria-label="Review email"
      onCancel={event => { if (locked.current) event.preventDefault(); }}>
      <div className={ui.card}>
        <div className={ui.row}><h2>Review email</h2><strong>Live · {name}</strong></div>
        <div className={preview.address}>
          <small>From</small><bdi dir="ltr">{from}</bdi>
          <small>To</small><bdi dir="ltr">{message.to}</bdi>
          <small>Subject</small><strong dir="auto">{message.subject}</strong>
        </div>
        <div className={preview.message} dir="auto">{message.body}</div>
        <small>This sends one email from {name}’s Gmail and logs it in HubSpot.</small>
        <div className={ui.row}>
          <button type="button" className={ui.secondary} disabled={busy} onClick={() => dialog.current?.close()}>Back to draft</button>
          <button type="button" className={ui.primary} disabled={busy || disabled} onClick={send}>
            <Send size={16} aria-hidden/>{busy ? "Sending…" : "Send email"}
          </button>
        </div>
      </div>
    </dialog>
  </div>;
}
