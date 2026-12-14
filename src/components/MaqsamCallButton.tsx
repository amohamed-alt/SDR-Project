"use client";

import { useRef, useState } from "react";
import { PhoneCall } from "lucide-react";
import { maqsamPhone } from "@/lib/maqsam-phone";
import { repLabel } from "@/lib/outreach-copy";
import { repHeaders, type ManagerMode } from "@/lib/rep-view";
import styles from "./MaqsamCallButton.module.css";

type Props = {
  owner: string;
  taskId: string;
  phone: string;
  country?: string;
  className?: string;
  disabled?: boolean;
  managerMode?: ManagerMode;
  onPending?: (value:boolean)=>void;
  onAccepted?: ()=>void;
};

const messages = {
  accepted: "Call requested. Check your Maqsam dialer.",
  uncertain: "Call status unknown. Check Maqsam before retrying.",
  forbidden: "Sign in as the SDR assigned to this task.",
  configuration: "Ask your manager to check your Maqsam account and calling permissions.",
  offline: "Sign in and open your Maqsam dialer first.",
  busy: "Finish the previous call and its wrap-up in Maqsam first.",
  restricted: "Maqsam has restricted calls to this number.",
  recent: "Recent request. Check Maqsam and wait 90 seconds before retrying.",
  throttled: "Maqsam has paused new calls. Try later.",
  rejected: "Maqsam declined the request. Check your dialer.",
  task: "Refresh the queue and check task eligibility.",
  phone: "Check the international phone number in HubSpot and refresh.",
  demo: "Calls are disabled in demo mode.",
  unavailable: "Could not verify this task. Refresh your queue first.",
} as const;
type Result = keyof typeof messages;

export function MaqsamCallButton(props: Props) {
  const phone = maqsamPhone(props.phone, props.country);
  return <CallAction key={[props.owner, props.taskId, phone, props.managerMode].join("/")} {...props} phone={phone} />;
}

function CallAction({ owner, taskId, phone, disabled, className, managerMode, onPending, onAccepted }: Props) {
  const simulate = managerMode === "simulate";
  const rep = repLabel(owner,"en");
  const [simulated, setSimulated] = useState(false);
  const [state, setState] = useState<Result | "pending" | null>(null);
  const requesting = useRef(false);
  const pending = state === "pending";
  const result = !phone ? "phone" : state && state !== "pending" ? state : null;
  const label = simulate ? "Simulate call" : pending ? "Requesting call…" : "Call via Maqsam";
  async function call() {
    if (requesting.current || disabled || !phone) return;
    if (simulate) { setSimulated(true); return; }
    if (managerMode === "live" && !window.confirm("Call "+phone+" now using "+rep+"’s Maqsam dialer? This starts a real call.")) return;
    requesting.current = true;
    setState("pending");
    onPending?.(true);
    try {
      const response = await fetch("/api/workspace/call", {
        method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: { "Content-Type": "application/json", ...repHeaders(owner,managerMode),
          ...(managerMode==="live" ? {"x-workspace-confirm":"dial"} : {}) },
        body: JSON.stringify({ owner, taskId, phone }),
      });
      const { code } = await response.json();
      if (response.ok && code==="accepted") onAccepted?.();
      setState(typeof code === "string" && Object.hasOwn(messages, code) && response.ok === (code === "accepted")
        ? code as Result : "uncertain");
    } catch {
      // A lost response may still have initiated the call. Never auto-retry or fall back to tel:.
      setState("uncertain");
    } finally {
      requesting.current = false;
      onPending?.(false);
    }
  }
  return <>
    <button type="button" className={[styles.call, className].filter(Boolean).join(" ")} onClick={call}
      disabled={disabled || !phone || pending} aria-busy={pending}
      title={simulate ? "Practice without contacting Maqsam" : managerMode==="live" ? "Start a real call on "+rep+"’s dialer" : "Start a call now using your open Maqsam dialer"}>
      <PhoneCall size={15} aria-hidden="true" /> {label}
      {phone && <bdi dir="ltr">{phone}</bdi>}
    </button>
    {simulated && <span className={styles.status} data-accepted="true" role="status">
      Simulated on {rep}’s dialer. No call was placed. Choose a practice outcome below.
    </span>}
    {result && <span className={styles.status} data-accepted={result === "accepted"} role="status">
      {managerMode==="live" && result==="forbidden" ? "Check manager access and refresh this task." :
       managerMode==="live" && result==="configuration" ? "Check "+rep+"’s Maqsam account and calling permissions." :
       managerMode==="live" && result==="offline" ? rep+" must be signed in with the dialer open." :
       managerMode==="live" && result==="accepted" ? "Call requested on "+rep+"’s Maqsam dialer." : messages[result]}
    </span>}
  </>;
}
