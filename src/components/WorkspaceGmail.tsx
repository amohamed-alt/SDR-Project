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
  delivery?: "logged" | "retry" | "review" | "uncertain" | null;
  configured: boolean;
  connected: boolean;
  delegated: boolean;
  email: string;
  evalufyEmail?: string;
  primaryEmail?: string;
  canSend: boolean;
};
type Props = {
  task: WorkspaceTask;
  draft: DraftSet;
  managerMode?: ManagerMode;
  onPending?: (value: boolean) => void;
  onSent?: () => void;
  disabled?: boolean;
};
const url = (organizerId: CalendarOrganizerId) => "/api/google/gmail?organizer=" + organizerId;
const changed = "sdr-gmail-status";

function useGmail(organizerId: CalendarOrganizerId, mode?: ManagerMode,task?:WorkspaceTask) {
  const query=task?"&"+new URLSearchParams({taskId:task.id,contactId:task.contactId,companyId:task.companyId}):"";
  const [status, setStatus] = useState<GmailStatus | null>();
  useEffect(() => {
    let controller: AbortController | undefined;
    async function load() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      try {
        const response = await fetch(url(organizerId)+query, {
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
  }, [organizerId, mode, query]);
  return status;
}

// The readiness check exposes no grant controls or mailbox addresses.
export function GmailReadiness(){
  return <section aria-label="Gmail connections" className={styles.readiness}>
    <strong>Gmail connections</strong>
    <SenderStatus owner="daniel"/><SenderStatus owner="marita"/>
    <small>Each rep can connect from Email in a task. The rep decides whether to allow manager sending.</small>
  </section>;
}

function SenderStatus({owner}:{owner:"daniel"|"marita"}){
  const status=useGmail(owner,"live");
  const label=status===undefined?"Checking…":!status?"Check unavailable":!status.configured?"Check Google settings":
    !status.connected?"Connect Gmail":status.delegated&&status.canSend?"Rep and Abdullah can send":"Rep only";
  return <span>{calendarOrganizer(owner).shortName} · {label}</span>;
}

function ConnectMailbox({organizerId,status,busy=false,quick=false}:{
  organizerId:CalendarOrganizerId;status:GmailStatus;busy?:boolean;quick?:boolean;
}){
  const [delegate,setDelegate]=useState(false);
  const pending=useRef(false);
  const refresh=()=>window.dispatchEvent(new Event(changed));
  useEffect(()=>{
    if(!quick)return;
    const onReturn=()=>{
      if(!pending.current)return;
      pending.current=false;
      window.dispatchEvent(new Event(changed));
    };
    window.addEventListener("focus",onReturn);
    return ()=>window.removeEventListener("focus",onReturn);
  },[quick]);
  const target=quick?{target:"_blank",rel:"noopener",onClick:()=>{pending.current=true;}}:{};
  return <>
    <label className={styles.consent}>
      <input type="checkbox" disabled={busy} checked={delegate} onChange={event => setDelegate(event.target.checked)}/>
      <span>Allow Abdullah to send individual work emails on my behalf after reviewing each message.</span>
    </label>
    {status.connected && status.delegated && !delegate && <small>Reconnecting with this box unchecked removes manager access.</small>}
    <div className={ui.inline}>
      {!busy && (!status.evalufyEmail || status.primaryEmail) && <a className={ui.secondary} {...target} href={"/api/google/gmail/connect?organizer=" + organizerId + "&delegate=" + (delegate ? "1" : "0")}>
        {status.connected ? "Reconnect Gmail" : "Connect Gmail"}{status.evalufyEmail ? " · Bayt" : ""} <ExternalLink size={15} aria-hidden/>
      </a>}
      {!busy && status.evalufyEmail && <a className={ui.secondary} {...target} href={"/api/google/gmail/connect?organizer=daniel&account=evalufy&delegate=" + (delegate ? "1" : "0")}>
        Connect Evalufy Gmail <ExternalLink size={15} aria-hidden/>
      </a>}
      {quick && <button type="button" className={ui.light} onClick={refresh}>Check Gmail connection</button>}
    </div>
    {status.evalufyEmail && <small>Connecting {status.evalufyEmail} replaces the current sending account. Your calendar stays the same.</small>}
  </>;
}

// The Scheduler only mounts this in the signed-in rep's own settings.
// Reconnecting without opting in also revokes an existing delegation.
export function GmailSettings({ organizerId }: { organizerId: CalendarOrganizerId }) {
  if (organizerId === "abdullah" || organizerId === "bassam") return null;
  return <OwnGmail key={organizerId} organizerId={organizerId}/>;
}

function OwnGmail({ organizerId }: { organizerId: CalendarOrganizerId }) {
  const status = useGmail(organizerId);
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
        {status.connected && <small>{status.delegated ? "Abdullah can currently send on your behalf." : "Only you can currently send."}</small>}
        <ConnectMailbox key={String(status.connected)} organizerId={organizerId} status={status} busy={busy}/>
        {status.connected && <button type="button" className={ui.light} disabled={busy} onClick={disconnect}>Disconnect Gmail</button>}
      </>}
    {message && <small role="status">{message}</small>}
  </section>;
}

export function WorkspaceGmail(props: Props) {
  const { task, managerMode } = props;
  if (managerMode === "simulate") return null;
  return <GmailAction key={[task.owner, task.id, task.contactId, task.companyId, task.email, managerMode].join("/")} {...props}/>;
}

const verificationLabels = {
  ok:"Verified", catch_all:"Catch-all", unknown:"Unknown", disposable:"Disposable", invalid:"Invalid", error:"Check failed",
};
type Verification = {result:keyof typeof verificationLabels; checkedAt:number; expiresAt:number;
  sync?:import("@/lib/workspace-verification-sync").MailboxSync};

function GmailAction({ task, draft, managerMode, onPending, onSent, disabled }: Props) {
  const status = useGmail(task.owner, managerMode,task);
  const [delivery,setDelivery]=useState<GmailStatus["delivery"]>();
  const name = calendarOrganizer(task.owner).shortName;
  const dialog = useRef<HTMLDialogElement>(null);
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [reviewing,setReviewing]=useState(false);
  const [setup,setSetup]=useState(false);
  const [verifying,setVerifying]=useState(false);
  const [verification,setVerification]=useState<Verification>();
  useEffect(()=>{
    if (!verification) return;
    const id=window.setTimeout(()=>setVerification(undefined),Math.max(0,verification.expiresAt-Date.now()));
    return ()=>window.clearTimeout(id);
  },[verification]);
  const verified=verification?.result==="ok";
  const verdict=verifying ? <small role="status">Checking with MillionVerifier…</small> :
    verification ? <small role="status" className={verified ? undefined : ui.warning}>
      MillionVerifier · {verificationLabels[verification.result]} · {new Date(verification.checkedAt).toLocaleString("en-GB")}
      {verification.sync==="saved"?" · Saved in HubSpot":verification.sync==="current"?" · Up to date in HubSpot":
        verification.sync==="skipped"?" · HubSpot unchanged":verification.sync==="unconfirmed"?" · HubSpot update unconfirmed":null}
      {!verified && " · Sending blocked. Check the address in HubSpot."}
      {verification.sync==="unconfirmed"&&<button type="button" className={ui.light} disabled={busy||disabled}
        onClick={()=>checkEmail(true)}>Retry HubSpot sync</button>}
    </small> : null;
  async function checkEmail(retry=false) {
    if (verifying || disabled || locked.current || (!retry && verification && verification.expiresAt>Date.now())) return;
    setError(""); setVerifying(true); setVerification(undefined);
    try {
      const response=await fetch(url(task.owner),{
        method:"POST",headers:{"Content-Type":"application/json",...repHeaders(task.owner,managerMode)},
        body:JSON.stringify({action:"verify",taskId:task.id,contactId:task.contactId,companyId:task.companyId,to:task.email}),
      });
      const data=await response.json();
      if (!response.ok || !Object.hasOwn(verificationLabels,data.result) || !Number.isFinite(data.expiresAt)
        || !Number.isFinite(data.checkedAt) || data.expiresAt<=Date.now()) {
        setError(data.error || "Could not verify this address. No email sent.");
      } else {
        // Reopen the CRM gate on older tabs even when the address-level
        // verdict is still reusable. No new vendor credit for a fresh result.
        setVerification({...data,expiresAt:Math.min(data.expiresAt,Date.now()+5*60_000)});
      }
    } catch {
      setError("Could not verify this address. No email sent.");
    } finally { setVerifying(false); }
  }
  async function retryLog(){
    if(locked.current||busy||disabled)return;
    locked.current=true;setBusy(true);onPending?.(true);setError("");
    try{
      const r=await fetch(url(task.owner),{
        method:"POST",headers:{"Content-Type":"application/json",...repHeaders(task.owner,managerMode)},
        body:JSON.stringify({action:"retryLog",taskId:task.id,contactId:task.contactId,companyId:task.companyId}),
      });
      if(!r.ok||!(await r.json()).logged)throw Error();
      setDelivery("logged");setResult("Email sent · Logged in HubSpot.");
    }catch{setError("Check the HubSpot timeline. This retry did not send an email.");}
    finally{locked.current=false;setBusy(false);onPending?.(false);}
  }
  const receipt=delivery??status?.delivery;
  if(receipt==="uncertain")return <small className={ui.warning} role="alert">Delivery unconfirmed. Check Gmail’s Sent folder before continuing.</small>;
  if(result||receipt)return <div className={styles.action}>
    <small role="status">{result||(receipt==="logged"?"Already sent · Logged in HubSpot.":"Already sent · HubSpot logging unconfirmed. Do not resend.")}</small>
    {receipt==="retry"&&<button type="button" className={ui.secondary} disabled={disabled||busy}
      onClick={retryLog}>{busy?"Checking HubSpot…":"Retry HubSpot log only"}</button>}
    {error&&<small role="alert" className={ui.warning}>{error}</small>}
  </div>;
  if (status === undefined) return <small>Checking Gmail…</small>;
  if (!task.companyId || !canInvite(task,task.owner,task.contactId,task.email)) return <small>Check the contact, company and task ownership in HubSpot.</small>;
  if (!status?.configured || !schedulerEmail(status.email) || !status.canSend || !status.connected || (managerMode&&!status.delegated)) {
    const href = !managerMode && status?.configured && !status.connected && verified && !disabled && gmailCompose(task, draft, status.email);
    return <div className={styles.action}>
      {!managerMode && status?.configured && !status.connected && schedulerEmail(status.email) &&
        <><button type="button" className={ui.primary} disabled={disabled||verifying} aria-expanded={setup}
          onClick={()=>setSetup(value=>!value)}><Mail size={16} aria-hidden/>{setup?"Close setup":"Set up Gmail"}</button>
          {setup&&<section aria-label="Connect your Gmail" className={styles.settings}>
            <strong>Connect your Gmail</strong>
            <small>Google opens in a new tab. Return here to keep your draft. This allows sending only, without inbox access.</small>
            <bdi dir="ltr">{status.email}</bdi>
            <ConnectMailbox organizerId={task.owner} status={status} quick/>
          </section>}</>}
      {verdict}
      {error && <small role="alert" className={ui.warning}>{error}</small>}
      {!verification && <button type="button" className={ui.secondary} disabled={disabled||verifying}
        onClick={()=>checkEmail()}>Verify email</button>}
      {href && <a className={ui.secondary} href={href} target="_blank" rel="noreferrer"
        onClick={event=>{if (!verification || verification.expiresAt<=Date.now()) {event.preventDefault();setVerification(undefined);}}}>
        <Mail size={15} aria-hidden/>Open Gmail <ExternalLink size={14} aria-hidden/>
      </a>}
      <small>{!status?.configured?"Gmail unavailable · Check Scheduler settings.":managerMode?
        name+(status.connected?" must allow manager sending in Scheduler before you can send.":" must connect Gmail from Email or Scheduler and allow Abdullah to send."):
        "Connect Gmail to send and log automatically. External drafts cannot be tracked here."}</small>
    </div>;
  }
  // Only the connected sender or their explicit delegate reaches this review.
  const from = status.email;
  const message = {
    taskId: task.id, contactId: task.contactId, companyId: task.companyId,
    from, to: task.email, subject: draft.subject, body: draft.email, confirm: true,
  };
  async function send() {
    if (locked.current || disabled || !dialog.current?.open || !verified || verification.expiresAt<=Date.now()) return;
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
        setDelivery(data.logged?"logged":"retry");
        setError("");
        onSent?.();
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
    <button type="button" className={ui.primary} disabled={disabled || busy} onClick={() => {
      dialog.current?.showModal(); setReviewing(true); void checkEmail();
    }}>
      <Mail size={16} aria-hidden/>Review email
    </button>
    <small>From {name} · <bdi dir="ltr">{from}</bdi></small>
    {!reviewing && verdict}
    {!reviewing && error && <small className={ui.warning} role="alert">{error}</small>}
    <dialog className={ui.dialog + " " + preview.modal} ref={dialog} aria-label="Review email"
      onClose={()=>setReviewing(false)}
      onCancel={event => { if (locked.current) event.preventDefault(); }}>
      <div className={ui.card}>
        <div className={ui.row}><h2>Review email</h2><strong>Live · {name}</strong></div>
        <div className={preview.address}>
          <small>From</small><bdi dir="ltr">{from}</bdi>
          <small>To</small><bdi dir="ltr">{message.to}</bdi>
          <small>Subject</small><strong dir="auto">{message.subject}</strong>
        </div>
        <div className={preview.message} dir="auto">{message.body}</div>
        {reviewing && verdict}
        {reviewing && error && <small className={ui.warning} role="alert">{error}</small>}
        {!verification && !verifying && <button type="button" className={ui.secondary} onClick={()=>checkEmail()}>Verify email</button>}
        <small>This sends one email from {name}’s Gmail and logs it in HubSpot.</small>
        <div className={ui.row}>
          <button type="button" className={ui.secondary} disabled={busy} onClick={() => dialog.current?.close()}>Back to draft</button>
          <button type="button" className={ui.primary} disabled={busy || disabled || !verified} onClick={send}>
            <Send size={16} aria-hidden/>{busy ? "Sending…" : "Send email"}
          </button>
        </div>
      </div>
    </dialog>
  </div>;
}
