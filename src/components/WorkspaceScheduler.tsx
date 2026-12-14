"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CalendarDays, ExternalLink, Mail, Settings2, X } from "lucide-react";
import { actorOrganizer, calendarOrganizer, type CalendarOrganizerId } from "@/lib/calendar-organizers";
import { canInvite, gmailCompose, type SchedulerStatus } from "@/lib/workspace-scheduler";
import { repHeaders, type ManagerMode } from "@/lib/rep-view";
import type { CalendarAvailabilityStatus } from "@/lib/calendar-availability";
import type { WorkspaceActor } from "@/lib/workspace-auth";
import type { WorkspaceTask } from "@/lib/workspace-task-types";
import type { DraftSet } from "@/lib/outreach-copy";
import ui from "./OutreachHome.module.css";
import styles from "./WorkspaceScheduler.module.css";

type Slot = { date: string; time: string; durationMinutes: number; salesOwnerId: string };
type Check = {
  status: CalendarAvailabilityStatus;
  message: string;
  hostStatus?: CalendarAvailabilityStatus;
  salesStatus?: CalendarAvailabilityStatus;
  salesOwner?: { email: string };
  reconnectRequired?: boolean;
};
type Booking = { success: true; hubspotMeetingId: string; calendarUrl: string; hubspotContactUrl: string };
const changed = "sdr-google-status";
const statusUrl = (organizer: CalendarOrganizerId) => "/api/google/status?organizer=" + organizer;

async function read<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Could not verify the Google connection.");
  return data;
}

function post<T>(url: string, body: { organizerId: CalendarOrganizerId } & Record<string, unknown>, mode?: ManagerMode) {
  return read<T>(url, { method: "POST",
    headers: { "Content-Type": "application/json", ...repHeaders(body.organizerId, mode) }, body: JSON.stringify(body) });
}

function useConnection(organizerId: CalendarOrganizerId | null, options: boolean, managerMode?: ManagerMode) {
  const [status, setStatus] = useState<SchedulerStatus>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!organizerId) return;
    let version = 0;
    async function load() {
      const request = ++version;
      setStatus(undefined);
      setError("");
      try {
        const data = await read<SchedulerStatus>(statusUrl(organizerId!) + (options ? "&options=1" : ""), {
          headers: repHeaders(organizerId!, managerMode),
        });
        if (request !== version) return;
        if (data.organizerId !== organizerId) throw new Error("Confirm your workspace sign-in and try again.");
        setStatus(data);
      } catch (e) {
        if (request === version) setError(e instanceof Error ? e.message : "Unable to load settings.");
      }
    }
    void load();
    window.addEventListener(changed, load);
    if (!options) window.addEventListener("focus", load);
    return () => {
      version++;
      window.removeEventListener(changed, load);
      window.removeEventListener("focus", load);
    };
  }, [organizerId, options, managerMode]);
  return { status: status?.organizerId === organizerId ? status : undefined, error };
}

export function WorkspaceGmail({ task, draft, managerMode }: { task: WorkspaceTask; draft: DraftSet; managerMode?: ManagerMode }) {
  const organizer = managerMode === "simulate" ? null : actorOrganizer(managerMode ? "manager" : task.owner);
  const { status, error } = useConnection(organizer, false);
  if (!organizer) return null;
  if (error) return <small>Gmail unavailable · Check Scheduler</small>;
  if (!status) return <small>Checking Gmail…</small>;
  // A delegated task never opens a rep's mailbox. The manager reviews and
  // sends manually from their own work account, independent of Calendar OAuth.
  const account = managerMode ? status.expectedEmail : status.connected ? status.email : "";
  const href = account ? gmailCompose(task, draft, account) : "";
  if (!href) return <small>{status.connected ? "Review the email and recipient." : "Connect Gmail in Scheduler."}</small>;
  return <div className={styles.gmail}>
    <a href={href} target="_blank" rel="noreferrer" className={ui.secondary}><Mail size={15}/>Open Gmail <ExternalLink size={14}/></a>
    <small>{managerMode ? "Your Gmail · Check From and the draft signature" : "Verify From in Gmail"} · {account}</small>
  </div>;
}

export function WorkspaceScheduler({ actor, task, managerMode }: { actor: WorkspaceActor; task?: WorkspaceTask; managerMode?: ManagerMode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  const organizerId = actorOrganizer(actor);
  const [callback, setCallback] = useState("");
  useEffect(() => {
    if (!organizerId || task || managerMode) return;
    const url = new URL(location.href);
    const result = url.searchParams.get("calendar");
    if (!result || url.searchParams.get("signin") !== actor) return;
    const timer = window.setTimeout(() => {
      url.searchParams.delete("calendar");
      history.replaceState(history.state, "", url);
      setCallback(result);
      setOpen(true);
      dialog.current?.showModal();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [actor, organizerId, task, managerMode]);
  if (!organizerId) return null;
  return <>
    <button type="button" className={task ? ui.secondary : ui.light} onClick={() => {
      setOpen(true);
      dialog.current?.showModal();
    }}>
      {task ? <CalendarDays size={16}/> : <Settings2 size={16}/>}
      {task ? "Schedule meeting" : "Scheduler"}
    </button>
    <dialog aria-labelledby={id} ref={dialog} className={styles.dialog} onClose={() => {
      setOpen(false);
      setCallback("");
    }}>
      <div className={styles.head}>
        <h2 id={id}>{task ? "Schedule meeting" : "Scheduler settings"}</h2>
        <button type="button" aria-label="Close scheduler" onClick={() => dialog.current?.close()}><X size={18}/></button>
      </div>
      {open && <SchedulerPanel key={[organizerId, task?.id, managerMode].join("/")} organizerId={organizerId}
        task={task} callback={callback} managerMode={managerMode}/>}
    </dialog>
  </>;
}

function SchedulerPanel({ organizerId, task, callback, managerMode }: {
  organizerId: CalendarOrganizerId; task?: WorkspaceTask; callback: string; managerMode?: ManagerMode;
}) {
  const { status, error } = useConnection(organizerId, true, managerMode);
  const [disconnecting, setDisconnecting] = useState(false);
  const [issue, setIssue] = useState("");
  const refresh = () => window.dispatchEvent(new Event(changed));
  const organizer = calendarOrganizer(organizerId);
  async function disconnect() {
    if (managerMode) return;
    if (!window.confirm("Disconnect your Google account from this workspace? Existing meetings will stay on your calendar.")) return;
    setDisconnecting(true);
    setIssue("");
    try {
      await read(statusUrl(organizerId), { method: "DELETE" });
      refresh();
    } catch { setIssue("Could not disconnect. Refresh to verify your connection."); }
    finally { setDisconnecting(false); }
  }
  if (error) return <div className={styles.body}>
    <p role="alert">{error}</p><button type="button" className={ui.secondary} onClick={refresh}>Retry</button>
  </div>;
  if (!status) return <p className={styles.body} role="status">Checking Google and HubSpot…</p>;
  return <div className={styles.body}>
    {callback && callback !== "connected" && <p role="alert">Google connection was not completed. Use the work account shown below and allow Calendar access.</p>}
    <div className={styles.identity}>
      <div><strong>{organizer.shortName} · Google organizer</strong>
        <p>{status.email || status.expectedEmail}</p></div>
      {status.connected && <strong>Connected</strong>}
      {status.connected && !task && !managerMode && <button type="button" disabled={disconnecting} className={ui.light} onClick={disconnect}>Disconnect</button>}
    </div>
    {managerMode && <div className={managerMode === "simulate" ? styles.identity : styles.notice}>
      <strong>{managerMode === "simulate" ? "Simulation · No invitations or HubSpot changes" : "Live · Abdullah managing " + organizer.shortName + "’s calendar"}</strong>
      {!status.connected && <p>{organizer.shortName} must connect their own work calendar for live availability and invitations.</p>}
    </div>}
    {issue && <p role="alert">{issue}</p>}
    {!status.configured && <p role="alert">Google OAuth is unavailable. Ask your administrator to check the server configuration.</p>}
    {!managerMode && status.configured && !status.connected && <a className={ui.primary} href={"/api/google/connect?organizer=" + organizerId}>Connect Google account <ExternalLink size={15}/></a>}
    {!managerMode && (!task || !status.connected) && <p>Calendar access lets you check busy times and book meetings. Email opens in Gmail for review and sending. The dashboard has no inbox or mail sending permission.</p>}
    {!status.salesOwners?.length && <div>
      <p role="alert">No eligible sales calendars returned by HubSpot.</p>
      <button type="button" className={ui.secondary} onClick={refresh}>Retry</button>
    </div>}
    {(!!status.salesOwners?.length || (task && managerMode === "simulate")) &&
      <ScheduleForm connection={status} task={task} managerMode={managerMode}/>}
  </div>;
}

function localDay(zone: string) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(new Date());
}

function ScheduleForm({ connection, task, managerMode }: { connection: SchedulerStatus; task?: WorkspaceTask; managerMode?: ManagerMode }) {
  const sales = connection.salesOwners ?? [];
  const { organizerId, timeZone } = connection;
  const simulate = managerMode === "simulate";
  const storageKey = "sdr-scheduler-defaults-" + (managerMode ? "manager-" : "") + organizerId;
  const durations = [15, 30, 45, 60];
  const [slot, setSlot] = useState<Slot>(() => {
    let saved: Partial<Slot> = {};
    try { saved = JSON.parse(localStorage.getItem(storageKey) || "{}") || {}; } catch {}
    return {
      date: localDay(timeZone), time: "",
      salesOwnerId: sales.find(owner => owner.id === saved.salesOwnerId)?.id ?? "",
      durationMinutes: durations.find(v => v === saved.durationMinutes) ?? 30,
    };
  });
  const [title, setTitle] = useState((task?.owner === "daniel" ? "Evalufy" : "Talentera") + (task?.company ? " × " + task.company : ""));
  const [agenda, setAgenda] = useState("");
  const [check, setCheck] = useState<Check>();
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const [saved, setSaved] = useState(false);
  const [booking, setBooking] = useState<Booking>();
  const bookingId = useRef("");
  const owner = sales.find(row => row.id === slot.salesOwnerId);
  const allowed = !task || canInvite(task, organizerId, task.contactId, task.email);
  function invalidate(change?: Partial<Slot>) {
    setCheck(undefined); setIssue("");
    bookingId.current = "";
    if (change) { setSaved(false); setSlot(current => ({ ...current, ...change })); }
  }
  function saveSettings() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ salesOwnerId: slot.salesOwnerId, durationMinutes: slot.durationMinutes }));
      setSaved(true);
    } catch { setIssue("Browser storage is unavailable."); }
  }
  async function preview(local: boolean) {
    if (busy || !allowed || !slot.time || !slot.date) return;
    if (local && task && simulate) {
      setCheck({ status:"unavailable", message:"Preview only · Calendar availability has not been checked." });
      setIssue("");
      return;
    }
    if (!connection.connected || !owner) return;
    setBusy(true);
    setCheck(undefined);
    setIssue("");
    try {
      const result = await post<Check>("/api/google/availability", { ...slot, organizerId }, managerMode);
      if (result.status === "available" && (result.salesOwner?.email !== owner.email
        || result.hostStatus !== "available" || result.salesStatus !== "available")) {
        throw Error("Calendar data changed. Reopen Scheduler to check again.");
      }
      if (task && !simulate && !bookingId.current) bookingId.current = crypto.randomUUID();
      setCheck(result);
    } catch (e) { setIssue(e instanceof Error ? e.message : "Could not check calendars."); }
    finally { setBusy(false); }
  }
  async function send() {
    if (simulate || busy || !bookingId.current || !task || !owner || !allowed || !connection.connected || !connection.email || check?.status !== "available") return;
    setBusy(true);
    setIssue("");
    try {
      const result = await post<Booking>("/api/google/meetings", {
        requestId: bookingId.current, organizerId, taskId: task.id, contactIds: [task.contactId],
        ...slot, title, agenda, meetingType: "google-meet",
        reviewed: { invitationConfirmed: true, contactEmail: task.email, salesEmail: owner.email, organizerEmail: connection.email },
      }, managerMode);
      if (!result.success || !result.hubspotMeetingId) throw Error("Meeting confirmation missing.");
      setBooking(result);
    } catch (e) {
      setCheck(undefined);
      setIssue((e instanceof Error ? e.message : "Confirmation unavailable.") + " Check Calendar and HubSpot before retrying.");
    } finally { setBusy(false); }
  }
  if (booking) return <div className={styles.review} role="status">
    <strong>Invitations sent · Logged in HubSpot</strong>
    <div className={ui.inline}>
      <a target="_blank" rel="noreferrer" href={booking.calendarUrl}>Open Calendar <ExternalLink size={14}/></a>
      <a target="_blank" rel="noreferrer" href={booking.hubspotContactUrl}>Open HubSpot <ExternalLink size={14}/></a>
    </div>
  </div>;
  if (!allowed) return <p role="alert">Review contact details and email preferences in HubSpot before scheduling.</p>;
  return <>
    <fieldset disabled={busy} className={styles.fields}>
      <label>Sales host · HubSpot meeting owner
        <select value={slot.salesOwnerId} onChange={e => invalidate({ salesOwnerId: e.target.value })}>
          <option value="">Select a sales host</option>
          {sales.map(row => <option key={row.id} value={row.id}>{row.name} · {row.email}</option>)}
        </select>
      </label>
      <p>{owner ? owner.email : "Talentera and Bayt calendars use the work addresses listed in HubSpot."}</p>
      <div className={styles.interval}>
        <label>Date<input type="date" min={localDay(timeZone)} value={slot.date} onChange={e => invalidate({ date: e.target.value })}/></label>
        <label>Start time<input type="time" value={slot.time} onChange={e => invalidate({ time: e.target.value })}/></label>
        <label>Duration<select value={slot.durationMinutes} onChange={e => invalidate({ durationMinutes: Number(e.target.value) })}>
          {durations.map(minutes => <option key={minutes} value={minutes}>{minutes} min</option>)}
        </select></label>
      </div>
      <small>All times in {timeZone}. Each domain must share Free/Busy access with the organizer.</small>
      {task ? <>
        <p>Invitee · {task.email}</p>
        <label>Meeting title<input value={title} maxLength={180} onChange={e => { invalidate(); setTitle(e.target.value); }}/></label>
        <label>Agenda · visible to guests<textarea rows={2} maxLength={2000} value={agenda} onChange={e => { invalidate(); setAgenda(e.target.value); }}/></label>
      </> : !simulate && <div className={ui.inline}>
        <button type="button" className={ui.secondary} disabled={!owner} onClick={saveSettings}>Save host & duration</button>
        <small>{saved ? "Saved in this browser." : "Used when scheduling from a task on this device."}</small>
      </div>}
      {simulate && task && <button type="button" className={ui.primary}
        disabled={!slot.time || !slot.date || title.trim().length < 3} onClick={() => preview(true)}>Preview meeting</button>}
      {(!simulate || connection.connected) && <button type="button" className={simulate ? ui.secondary : ui.primary}
        disabled={!connection.connected || !owner || !slot.time || !slot.date || (!!task && title.trim().length < 3)} onClick={() => preview(false)}>
        <CalendarDays size={16}/>{busy ? "Checking…" : task && !simulate ? "Check availability & preview" : "Check availability"}
      </button>}
    </fieldset>
    {issue && <p role="alert">{issue}</p>}
    {check && <div role="status" className={check.status === "available" ? styles.review : styles.notice}>
      <strong>{check.message}</strong>
      {check.hostStatus && check.salesStatus && <p>Organizer · {check.hostStatus} / Sales host · {check.salesStatus}</p>}
      {check.reconnectRequired && !managerMode && <a href={"/api/google/connect?organizer=" + organizerId}>Reconnect Google account</a>}
      {task && (simulate || (owner && check.status === "available")) && <>
        <strong>{title}</strong>
        <p>{slot.date} · {slot.time} ({timeZone}) · {slot.durationMinutes} min · Google Meet</p>
        <p>From {connection.email || connection.expectedEmail} to {task.email}{owner && " and " + owner.email}. HubSpot owner · {owner?.name || "Not selected"}</p>
        {agenda && <p>{agenda}</p>}
        {simulate ? <small>Nothing was sent, booked or logged.</small> : <button type="button" className={ui.primary} disabled={busy} onClick={send}>
          {busy ? "Rechecking and booking…" : managerMode ? "Send from " + calendarOrganizer(organizerId).shortName + "’s calendar & log in HubSpot" : "Send invitations & log in HubSpot"}
        </button>}
      </>}
    </div>}
  </>;
}
