"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { PhoneCall } from "lucide-react";
import { maqsamPhone } from "@/lib/maqsam-phone";
import { repLabel } from "@/lib/outreach-copy";
import { repHeaders, type ManagerMode } from "@/lib/rep-view";
import styles from "./MaqsamCallButton.module.css";

type Props = {
  owner: string;
  taskId: string;
  contactId: string;
  companyId: string;
  phone: string;
  country?: string;
  className?: string;
  disabled?: boolean;
  managerMode?: ManagerMode;
  onPending?: (value:boolean)=>void;
  onAccepted?: (restoredAt?:number)=>void;
  onOwnershipChange?: ()=>void;
};

const messages = {
  accepted: "Call requested. Check your Maqsam dialer.",
  uncertain: "Call status unknown. Check Maqsam before retrying.",
  forbidden: "Sign in as the SDR assigned to this task.",
  configuration: "Ask your manager to check your Maqsam account and calling permissions.",
  offline: "Sign in and open your Maqsam dialer first.",
  busy: "Finish the previous call and its wrap-up in Maqsam first.",
  restricted: "Maqsam has restricted calls to this number.",
  recent: "A previous request is still active. Check the Maqsam dialer before retrying.",
  throttled: "Maqsam has paused new calls. Try later.",
  rejected: "Maqsam declined the request. Check your dialer.",
  task: "Refresh the queue and check task eligibility.",
  ownership: "Assignment could not be verified. No call was placed.",
  phone: "Check the international phone number in HubSpot and refresh.",
  demo: "Calls are disabled in demo mode.",
  unavailable: "Could not verify this task. Refresh your queue first.",
} as const;
type Result = keyof typeof messages;
const previous = ["accepted", "same-number", "same-contact", "uncertain", "another-request"] as const;
type Receipt = { code: Result; prior?: typeof previous[number]; until: number };
const maxPause = 90;
const accepted = (r: Receipt) => r.code === "accepted" || (r.code === "recent" && r.prior === "accepted");
const remaining = (until: number) => Math.max(0, Math.ceil((until - Date.now()) / 1000));

// Store only the pause and its reason, scoped to an opaque owner/task key in this tab.
// No phone, contact details, or permission to place a call are stored.
const fallback = new Map<string, Receipt>();
async function receiptKey(owner: string, taskId: string) {
  try {
    const bytes = new TextEncoder().encode(owner + "/" + taskId);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return "sdr-dial-" + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  } catch { return ""; }
}
function remember(key: string, receipt?: Receipt) {
  if (!key) return;
  try {
    if (receipt) sessionStorage.setItem(key, JSON.stringify(receipt));
    else sessionStorage.removeItem(key);
  } catch {
    if (receipt) fallback.set(key, receipt);
    else fallback.delete(key);
  }
}
function restore(key: string) {
  if (!key) return;
  let receipt: Receipt | null | undefined;
  try { receipt = JSON.parse(sessionStorage.getItem(key) || "null"); }
  catch { receipt = fallback.get(key); }
  if (!receipt) return;
  if (["accepted", "recent", "uncertain"].includes(receipt.code) && Number.isSafeInteger(receipt.until) &&
    remaining(receipt.until) > 0 && remaining(receipt.until) <= maxPause) return receipt;
  remember(key);
}

function describe(result: Receipt, rep: string, manager: boolean) {
  const dialer = rep + "’s Maqsam dialer";
  if (result.code === "accepted") return "Call requested on " + dialer + ". Check the dialer for the outcome.";
  if (result.code === "recent") {
    switch (result.prior) {
      case "accepted": return "Maqsam already accepted this task’s request. Check " + dialer + " for the outcome.";
      case "same-contact": return "Another number for this contact was just dialed on " + dialer + ". Check the first outcome before trying again.";
      case "same-number": return "Maqsam accepted a request for this number on another task. Check " + dialer + " before retrying.";
      case "uncertain": return "The previous request for this number is unconfirmed. Check " + dialer + " before retrying.";
      case "another-request": return "A request for another number is pending on " + dialer + ". No new request was sent.";
    }
  }
  if (result.code === "uncertain") return "Call request unconfirmed. Check " + dialer + " before retrying.";
  if (manager && result.code === "forbidden") return "Check manager access and refresh this task.";
  if (manager && result.code === "configuration") return "Check " + rep + "’s Maqsam account and calling permissions.";
  if (manager && result.code === "offline") return rep + " must be signed in with the dialer open.";
  return messages[result.code];
}

export function MaqsamCallButton(props: Props) {
  const phone = maqsamPhone(props.phone, props.country);
  return <CallAction key={[props.owner, props.taskId, props.contactId, props.companyId, phone, props.managerMode].join("/")} {...props} phone={phone} />;
}

function CallAction({ owner, taskId, contactId, companyId, phone, disabled, className, managerMode, onPending, onAccepted, onOwnershipChange }: Props) {
  const simulate = managerMode === "simulate";
  const rep = repLabel(owner,"en");
  const [simulated, setSimulated] = useState(false);
  const [state, setState] = useState<Receipt | null>(null);
  const [key, setKey] = useState<string>();
  const [seconds, setSeconds] = useState(0);
  const [pending, setPending] = useState(false);
  const requesting = useRef(false);
  const resumeCheck = useEffectEvent((until:number) => onAccepted?.(until - maxPause * 1000));
  useEffect(() => {
    if (simulate || !phone) return;
    let current = true;
    void receiptKey(owner, taskId).then(storageKey => {
      if (!current) return;
      const saved = restore(storageKey);
      setKey(storageKey);
      if (!saved) return;
      setState(saved);
      setSeconds(remaining(saved.until));
      if (accepted(saved)) resumeCheck(saved.until);
    });
    return () => { current = false; };
  }, [owner, taskId, simulate, phone]);
  const until = state?.until;
  useEffect(() => {
    if (!until) return;
    const deadline = until;
    let timer: number;
    function tick() {
      window.clearTimeout(timer);
      const ms = Math.max(0, deadline - Date.now());
      setSeconds(Math.ceil(ms / 1000));
      if (ms) timer = window.setTimeout(tick, ms % 1000 || 1000);
      else if (key) remember(key);
    }
    timer = window.setTimeout(tick, 0);
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", tick); };
  }, [until, key]);
  const label = simulate ? "Simulate call" : pending ? "Requesting call…" : "Call via Maqsam";
  const blocked = disabled || !phone || pending || (!simulate && (key === undefined || seconds > 0));
  async function call() {
    if (requesting.current || blocked) return;
    if (simulate) { setSimulated(true); return; }
    // The live action names the dialer and destination before the single click.
    requesting.current = true;
    setState(null);
    setPending(true);
    onPending?.(true);
    try {
      const response = await fetch("/api/workspace/call", {
        method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: { "Content-Type": "application/json", ...repHeaders(owner,managerMode),
          ...(managerMode==="live" ? {"x-workspace-confirm":"dial"} : {}) },
        body: JSON.stringify({ owner, taskId, contactId, companyId, phone }),
      });
      const data = await response.json();
      const code = typeof data.code === "string" && Object.hasOwn(messages, data.code) && response.ok === (data.code === "accepted")
        ? data.code as Result : "uncertain";
      const prior = code === "recent" && response.status === 429 ? previous.find(value => value === data.prior) : undefined;
      const delay = data.retryAfterSeconds ?? Number(response.headers.get("Retry-After"));
      const pause = ["accepted", "recent", "uncertain"].includes(code) && Number.isInteger(delay) && delay > 0 && delay <= maxPause;
      const receipt = { code, prior, until: pause ? Date.now() + delay * 1000 : 0 };
      if (pause && key) remember(key, receipt);
      setState(receipt);
      setSeconds(remaining(receipt.until));
      if (accepted(receipt)) onAccepted?.(code==="recent"?receipt.until - maxPause * 1000:undefined);
      if (code === "ownership") onOwnershipChange?.();
    } catch {
      // A lost response may still have initiated the call. Never auto-retry or fall back to tel:.
      setState({ code: "uncertain", until: 0 });
    } finally {
      requesting.current = false;
      setPending(false);
      onPending?.(false);
    }
  }
  return <>
    <button type="button" className={[styles.call, className].filter(Boolean).join(" ")} onClick={call}
      disabled={blocked} aria-busy={pending}
      title={simulate ? "Practice without contacting Maqsam" : managerMode==="live" ? "Start a real call on "+rep+"’s dialer" : "Start a call now using your open Maqsam dialer"}>
      <PhoneCall size={15} aria-hidden="true" /> {label}{managerMode==="live"&&!pending&&" · "+rep}
      {phone && <bdi dir="ltr">{phone}</bdi>}
    </button>
    {seconds > 0 && <span className={styles.countdown} role="timer" aria-live="off">Manual retry in {seconds}s</span>}
    {simulated && <span className={styles.status} data-accepted="true" role="status">
      Simulated on {rep}’s dialer. No call was placed. Choose a practice outcome below.
    </span>}
    {(!phone || state) && <span className={styles.status} data-accepted={!!state && accepted(state)} role="status">
      {state ? describe(state, rep, managerMode === "live") : messages.phone}
    </span>}
  </>;
}
