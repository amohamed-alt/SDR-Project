"use client";

import { useRef, useState } from "react";
import { PhoneCall } from "lucide-react";
import { maqsamPhone } from "@/lib/maqsam-phone";
import styles from "./MaqsamCallButton.module.css";

type Props = {
  owner: string;
  taskId: string;
  phone: string;
  country?: string;
  className?: string;
  disabled?: boolean;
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
  return <CallAction key={[props.owner, props.taskId, phone].join("/")} {...props} phone={phone} />;
}

function CallAction({ owner, taskId, phone, disabled, className }: Props) {
  const [state, setState] = useState<Result | "pending" | null>(null);
  const requesting = useRef(false);
  const pending = state === "pending";
  const result = !phone ? "phone" : state && state !== "pending" ? state : null;
  const label = pending ? "Requesting call…" : "Call via Maqsam";
  async function call() {
    if (requesting.current || disabled || !phone) return;
    requesting.current = true;
    setState("pending");
    try {
      const response = await fetch("/api/workspace/call", {
        method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner, taskId, phone }),
      });
      const { code } = await response.json();
      setState(typeof code === "string" && Object.hasOwn(messages, code) && response.ok === (code === "accepted")
        ? code as Result : "uncertain");
    } catch {
      // A lost response may still have initiated the call. Never auto-retry or fall back to tel:.
      setState("uncertain");
    } finally {
      requesting.current = false;
    }
  }
  return <>
    <button type="button" className={[styles.call, className].filter(Boolean).join(" ")} onClick={call}
      disabled={disabled || !phone || pending} aria-busy={pending}
      title="Start a call now using your open Maqsam dialer">
      <PhoneCall size={15} aria-hidden="true" /> {label}
      {phone && <bdi dir="ltr">{phone}</bdi>}
    </button>
    {result && <span className={styles.status} data-accepted={result === "accepted"} role="status">
      {messages[result]}
    </span>}
  </>;
}
