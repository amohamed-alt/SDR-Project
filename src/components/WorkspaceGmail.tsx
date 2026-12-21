"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, Mail, Send } from "lucide-react";
import { calendarOrganizer, type CalendarOrganizerId } from "@/lib/calendar-organizers";
import { withSender, type DraftSet, type OutreachLanguage } from "@/lib/outreach-copy";
import { repHeaders, type ManagerMode } from "@/lib/rep-view";
import { canInvite, gmailCompose, schedulerEmail } from "@/lib/workspace-scheduler";
import { hasTaskContact } from "@/lib/work-contact";
import type { WorkspaceTask } from "@/lib/workspace-task-types";
import { ctaHeaders, type CtaReceipt } from "@/lib/cta-test";
import { repairMailLog, type MailReceipt, type ReceiptUpdate } from "@/lib/mail-repair";
import ui from "./WorkspaceTools.module.css";
import preview from "./RepMessagePreview.module.css";
import styles from "./WorkspaceGmail.module.css";

type Mailbox = {
  configured: boolean;
  connected: boolean;
  delegated: boolean;
  email: string;
  evalufyEmail?: string;
  talenteraEmail?: string;
  primaryEmail?: string;
  canSend: boolean;
};
type GmailStatus = Mailbox & {
  delivery?: MailReceipt | null;
  managerMailbox?: Mailbox;
};
type Props = {
  ctaTest?: CtaReceipt;
  task: WorkspaceTask;
  draft: DraftSet;
  lang?: OutreachLanguage;
  managerMode?: ManagerMode;
  onPending?: (value: boolean) => void;
  onSent?: (reused: boolean) => void;
  onReceipt?: ReceiptUpdate;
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

function ConnectMailbox({organizerId,status,busy=false,quick=false,worklist}:{
  organizerId:CalendarOrganizerId;status:Mailbox;busy?:boolean;quick?:boolean;worklist?:"daniel"|"marita";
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
  const manager=organizerId==="abdullah";
  const multiple=!!(status.evalufyEmail||status.talenteraEmail);
  const login="/api/google/gmail/connect?organizer="+organizerId+"&delegate="+(!manager&&delegate?"1":"0")+
    (manager&&worklist?"&worklist="+worklist:"");
  return <>
    {!manager&&<label className={styles.consent}>
      <input type="checkbox" disabled={busy} checked={delegate} onChange={event => setDelegate(event.target.checked)}/>
      <span>Allow Abdullah to send individual work emails on my behalf after reviewing each message.</span>
    </label>}
    {status.connected && status.delegated && !delegate && <small>Reconnecting with this box unchecked removes manager access.</small>}
    <div className={ui.inline}>
      {!busy && (!multiple || status.primaryEmail) && <a className={ui.secondary} {...target} href={login}>
        {status.connected ? "Reconnect" : "Connect"}{manager?" my Gmail":" Gmail"}{multiple ? " · Bayt" : ""} <ExternalLink size={15} aria-hidden/>
      </a>}
      {!busy && status.talenteraEmail && <a className={ui.secondary} {...target} href={"/api/google/gmail/connect?organizer=daniel&account=talentera&delegate=" + (delegate ? "1" : "0")}>
        Connect Talentera Gmail <ExternalLink size={15} aria-hidden/>
      </a>}
      {!busy && status.evalufyEmail && <a className={ui.secondary} {...target} href={"/api/google/gmail/connect?organizer=daniel&account=evalufy&delegate=" + (delegate ? "1" : "0")}>
        Connect Evalufy Gmail <ExternalLink size={15} aria-hidden/>
      </a>}
      {quick && <button type="button" className={ui.light} onClick={refresh}>Check Gmail connection</button>}
    </div>
    {multiple && <small>Connecting another mailbox replaces the current sending account. Your calendar stays the same.</small>}
  </>;
}

// The Scheduler only mounts this in the signed-in user's own settings.
// Reconnecting without opting in also revokes an existing delegation.
export function GmailSettings({ organizerId }: { organizerId: CalendarOrganizerId }) {
  if (organizerId === "bassam") return null;
  return <OwnGmail key={organizerId} organizerId={organizerId}/>;
}

function DisconnectMailbox({ organizerId,status,disabled }: { organizerId: CalendarOrganizerId;status:Mailbox;disabled?:boolean }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function disconnect() {
    if (disabled || busy || !status.connected ||
      !window.confirm("Disconnect " + status.email + " and stop all dashboard email sends from this account?")) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(url(organizerId), { method: "DELETE" });
      if (!response.ok) throw Error();
      setMessage("Gmail disconnected.");
      window.dispatchEvent(new Event(changed));
    } catch {
      setMessage("Could not confirm disconnection. Refresh to check.");
    } finally {
      setBusy(false);
    }
  }
  return <>
    {status.connected&&<button type="button" className={ui.light} disabled={disabled||busy} onClick={disconnect}>Disconnect Gmail</button>}
    {message&&<small role="status">{message}</small>}
  </>;
}

function OwnGmail({ organizerId }: { organizerId: CalendarOrganizerId }) {
  const status = useGmail(organizerId);
  return <section className={styles.settings} aria-label="Gmail sending">
    <strong>Gmail · {status?.connected ? "Connected" : "Send from the dashboard"}</strong>
    {status === undefined ? <small>Checking Gmail…</small> : !status ? <small>Could not check Gmail. Reopen Scheduler.</small> :
      !status.configured || !schedulerEmail(status.email) ? <small>Ask your administrator to configure Gmail for your work account.</small> : <>
        <bdi dir="ltr">{status.email}</bdi>
        <small>Send individual emails after review. This connection does not read your inbox.</small>
        {status.connected && <small>{status.delegated ? "Abdullah can currently send on your behalf." : "Only you can currently send."}</small>}
        <ConnectMailbox key={String(status.connected)} organizerId={organizerId} status={status}/>
        <DisconnectMailbox organizerId={organizerId} status={status}/>
      </>}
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

type Choice = "abdullah"|"rep";
function senderPreference(owner:string){
  try{
    const value=sessionStorage.getItem("sdr-gmail-choice-"+owner);
    if(value==="abdullah"||value==="rep")return value;
  }catch{ /* The sender can still be chosen per task. */ }
}

function GmailAction({ task, draft, lang="en", managerMode, onPending, onSent, onReceipt, disabled, ctaTest }: Props) {
  const rep = useGmail(task.owner, managerMode,task);
  const own = managerMode==="live" ? rep?.managerMailbox : undefined;
  const [choice,choose] = useState<Choice|undefined>(()=>managerMode==="live"?senderPreference(task.owner):undefined);
  const sender=own ? choice ?? (own.connected||!rep?.canSend?"abdullah":"rep") : "rep";
  const status = sender==="abdullah" ? own : rep;
  const [delivery,setDelivery]=useState<GmailStatus["delivery"]>();
  const repName = calendarOrganizer(task.owner).shortName;
  const name = sender==="abdullah" ? "Abdullah" : repName;
  const dialog = useRef<HTMLDialogElement>(null);
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [review,setReview]=useState<{from:string;subject:string;body:string}>();
  const reviewing=!!review && !!status?.canSend && status.connected;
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
      await repairMailLog(task,managerMode);
      setDelivery("logged");onReceipt?.(task,"logged");setResult("Email sent · Logged in HubSpot.");
    }catch{setError("Check the HubSpot timeline. This retry did not send an email.");}
    finally{locked.current=false;setBusy(false);onPending?.(false);}
  }
  const receipt=task.mailReceipt==="logged"||delivery==="logged"||rep?.delivery==="logged"
    ?"logged":delivery??rep?.delivery??task.mailReceipt;
  useEffect(()=>{
    if(!onReceipt||!receipt||receipt===task.mailReceipt)return;
    onReceipt(task,receipt);
  },[receipt,task,onReceipt]);
  if(receipt==="uncertain")return <small className={ui.warning} role="alert">Delivery unconfirmed. Check Gmail’s Sent folder before continuing. Refresh after checking.</small>;
  if(result||receipt)return <div className={styles.action}>
    <small role="status">{result&&delivery===receipt?result:(receipt==="logged"?"Already sent · Logged in HubSpot.":"Already sent · HubSpot logging unconfirmed. Do not resend.")}</small>
    {receipt==="retry"&&<button type="button" className={ui.secondary} disabled={disabled||busy}
      onClick={retryLog}>{busy?"Checking HubSpot…":"Retry HubSpot log only"}</button>}
    {error&&<small role="alert" className={ui.warning}>{error}</small>}
  </div>;
  if (status === undefined) return <small>Checking Gmail…</small>;
  if (!hasTaskContact(task) || !canInvite(task,task.owner,task.contactId,task.email)) return <small>Check the contact, email and task ownership in HubSpot.</small>;
  const selectSender=own&&rep&&(task.owner==="daniel"||task.owner==="marita")&&<div className={styles.sender}>
    <label>From
      <select aria-label="Email sender" value={sender} disabled={disabled||busy||reviewing||verifying}
        onChange={event=>{
          const next=event.target.value==="abdullah"?"abdullah":"rep";
          choose(next);setError("");
          try{sessionStorage.setItem("sdr-gmail-choice-"+task.owner,next)}catch{ /* Tab storage is optional. */ }
        }}>
        <option value="abdullah">Abdullah · My Gmail</option>
        <option value="rep">{repName}{rep.canSend&&rep.delegated?" · Delegated":" · No permission"}</option>
      </select>
    </label>
    {sender==="abdullah"&&own.configured&&schedulerEmail(own.email)&&(own.connected?
      <details>
        <summary>Manage my Gmail</summary>
        <div className={styles.settings}>
          <bdi dir="ltr">{own.email}</bdi>
          <ConnectMailbox organizerId="abdullah" status={own} quick worklist={task.owner} busy={disabled||busy||reviewing}/>
          <DisconnectMailbox organizerId="abdullah" status={own} disabled={disabled||busy||reviewing}/>
        </div>
      </details>:
      <div className={styles.connect}>
        <small>Use <bdi dir="ltr">{own.email}</bdi> on {repName}’s tasks. Only sending is requested. Your draft stays here.</small>
        <ConnectMailbox organizerId="abdullah" status={own} quick worklist={task.owner} busy={disabled||busy}/>
      </div>)}
  </div>;
  if (!status?.configured || !schedulerEmail(status.email) || !status.canSend || !status.connected || (managerMode&&sender==="rep"&&!status.delegated)) {
    const href = !managerMode && status?.configured && !status.connected && verified && !disabled && gmailCompose(task, draft, status.email);
    return <div className={styles.action}>
      {selectSender}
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
        <Mail size={15} aria-hidden/>Open Gmail · Untracked <ExternalLink size={14} aria-hidden/>
      </a>}
      {(!status?.configured||sender!=="abdullah")&&<small>{!status?.configured?"Gmail unavailable · Check Scheduler settings.":managerMode?
        name+(status.connected?" must allow manager sending in Scheduler before you can send.":" must connect Gmail from Email or Scheduler and allow Abdullah to send."):
        "Connect Gmail to send and log in HubSpot. Drafts sent outside this workspace require a manual CRM log."}</small>}
    </div>;
  }
  // Only the connected sender or their explicit delegate reaches this review.
  const from = status.email;
  const reviewedDraft = sender==="abdullah" ? withSender(draft,task.owner,lang,sender) : draft;
  // Hold the reviewed copy steady even if a draft request resolves while the
  // dialog is open. A changed Gmail account must be reviewed again.
  const previewMail = {from,subject:reviewedDraft.subject.trim(),body:reviewedDraft.email.trim()};
  const message = {
    taskId: task.id, contactId: task.contactId, companyId: task.companyId,
    ...(review ?? previewMail), to: task.email, confirm: true,
  };
  const senderChanged=message.from!==from;
  async function send() {
    if (!reviewing || senderChanged || locked.current || disabled || !dialog.current?.open ||
      !verified || verification.expiresAt<=Date.now()) return;
    locked.current = true;
    setBusy(true);
    onPending?.(true);
    try {
      const response = await fetch(url(task.owner), {
        method: "POST", headers: { "Content-Type": "application/json", ...repHeaders(task.owner, managerMode), ...ctaHeaders(task,lang,message,ctaTest) },
        body: JSON.stringify(message),
      });
      const data = await response.json();
      if (response.ok && data.sent === true) {
        setResult((data.reused ? "Already sent" : "Email sent") + " from " + from +
          (data.logged===true ? " · Logged in HubSpot." : " · HubSpot logging unconfirmed. Do not resend."));
        setDelivery(data.logged===true?"logged":"retry");
        setError("");
        onSent?.(data.reused === true);
      } else {
        if(response.status>=500||response.ok||response.status===409&&/Sent folder|delivery unconfirmed/i.test(data.error||""))setDelivery("uncertain");
        setError(data.error || "Delivery unconfirmed. Check Gmail’s Sent folder before trying again.");
      }
    } catch {
      setDelivery("uncertain");
      setError("Delivery unconfirmed. Check Gmail’s Sent folder before trying again.");
    } finally {
      dialog.current?.close();
      locked.current = false;
      setBusy(false);
      onPending?.(false);
    }
  }
  return <div className={styles.action}>
    {selectSender}
    <button type="button" className={ui.primary} disabled={disabled || busy} onClick={() => {
      setReview(previewMail); dialog.current?.showModal(); void checkEmail();
    }}>
      <Mail size={16} aria-hidden/>Review email
    </button>
    <small>From {name} · <bdi dir="ltr">{from}</bdi></small>
    {!reviewing && verdict}
    {!reviewing && error && <small className={ui.warning} role="alert">{error}</small>}
    <dialog className={ui.dialog + " " + preview.modal} ref={dialog} aria-label="Review email"
      onClose={()=>setReview(undefined)}
      onCancel={event => { if (locked.current) event.preventDefault(); }}>
      <div className={ui.card}>
        <div className={ui.row}><h2>Review email</h2><strong>Live · {name}</strong></div>
        <div className={preview.address}>
          <small>From</small><bdi dir="ltr">{message.from}</bdi>
          <small>To</small><bdi dir="ltr">{message.to}</bdi>
          <small>Subject</small><strong dir="auto">{message.subject}</strong>
        </div>
        <div className={preview.message} dir="auto">{message.body}</div>
        {senderChanged && <small role="alert" className={ui.warning}>Your Gmail account changed. Return to the draft and review the new sender.</small>}
        {reviewing && verdict}
        {reviewing && error && <small className={ui.warning} role="alert">{error}</small>}
        {!verification && !verifying && <button type="button" className={ui.secondary} onClick={()=>checkEmail()}>Verify email</button>}
        <small>This sends one email from {name}’s Gmail and logs it in HubSpot{sender==="abdullah"?" on "+repName+"’s contact":""}.</small>
        <div className={ui.row}>
          <button type="button" className={ui.secondary} disabled={busy} onClick={() => dialog.current?.close()}>Back to draft</button>
          <button type="button" className={ui.primary} disabled={senderChanged || busy || disabled || !verified} onClick={send}>
            <Send size={16} aria-hidden/>{busy ? "Sending…" : "Send email"}
          </button>
        </div>
      </div>
    </dialog>
  </div>;
}
