"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CalendarDays, ExternalLink, Settings2, X } from "lucide-react";
import { actorOrganizer, calendarOrganizer, type CalendarOrganizerId } from "@/lib/calendar-organizers";
import { canInvite, organizerSalesIds, validCalendarPair, type SchedulerStatus } from "@/lib/workspace-scheduler";
import { repHeaders, type ManagerMode } from "@/lib/rep-view";
import type { CalendarAvailabilityStatus } from "@/lib/calendar-availability";
import type { WorkspaceActor } from "@/lib/workspace-auth";
import type { WorkspaceTask } from "@/lib/workspace-task-types";
import { GmailSettings } from "./WorkspaceGmail";
import { CalendarReaders } from "./CalendarReaders";
import ui from "./OutreachHome.module.css";
import styles from "./WorkspaceScheduler.module.css";

type Slot = { date: string; time: string; durationMinutes: number; salesOwnerId: string; secondaryEmail?: string };
type Check = {
  status: CalendarAvailabilityStatus;
  message: string;
  hostStatus?: CalendarAvailabilityStatus;
  salesStatus?: CalendarAvailabilityStatus;
  secondaryStatus?: CalendarAvailabilityStatus;
  salesOwner?: { email: string; calendarEmail?: string; secondaryEmail?: string };
  reconnectRequired?: boolean;
};
type Booking = { success: true; hubspotMeetingId: string; calendarUrl: string; hubspotContactUrl: string };
const changed = "sdr-google-status";
const statusUrl = (organizer: CalendarOrganizerId) => "/api/google/status?organizer=" + organizer;

async function read<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const data = await response.json().catch(() => null);
  if (!data) throw new Error(url.endsWith("/meetings")
    ? "Meeting status unknown. Check Google Calendar and HubSpot before trying again."
    : "Calendar service is temporarily unavailable. Please check again in a moment.");
  if (!response.ok) throw new Error(data.error || "Could not verify the Google connection.");
  return data;
}

function post<T>(url: string, body: { organizerId: CalendarOrganizerId } & Record<string, unknown>, mode?: ManagerMode) {
  return read<T>(url, { method: "POST",
    headers: { "Content-Type": "application/json", ...repHeaders(body.organizerId, mode) }, body: JSON.stringify(body) });
}

function useConnection(organizerId: CalendarOrganizerId, managerMode?: ManagerMode) {
  const [status, setStatus] = useState<SchedulerStatus>();
  const [error, setError] = useState("");
  useEffect(() => {
    let version = 0;
    async function load() {
      const request = ++version;
      setStatus(undefined);
      setError("");
      try {
        const data = await read<SchedulerStatus>(statusUrl(organizerId) + "&options=1", {
          headers: repHeaders(organizerId, managerMode),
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
    return () => {
      version++;
      window.removeEventListener(changed, load);
    };
  }, [organizerId, managerMode]);
  return { status: status?.organizerId === organizerId ? status : undefined, error };
}

export function WorkspaceScheduler({ actor, task, managerMode, managerName }: {
  actor: WorkspaceActor; task?: WorkspaceTask; managerMode?: ManagerMode; managerName?: "Abdullah" | "Bassam";
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  const organizerId = actorOrganizer(actor, managerName);
  const [callback, setCallback] = useState("");
  useEffect(() => {
    if (!organizerId || task || managerMode) return;
    const url = new URL(location.href);
    const gmail = url.searchParams.get("gmail");
    const reader = url.searchParams.get("reader");
    const result = reader || gmail || url.searchParams.get("calendar");
    if (!result || url.searchParams.get("signin") !== actor) return;
    const timer = window.setTimeout(() => {
      url.searchParams.delete("calendar");
      url.searchParams.delete("gmail");
      url.searchParams.delete("reader");
      history.replaceState(history.state, "", url);
      setCallback(reader ? "reader-" + result : gmail ? "gmail-" + result : result);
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
  const { status, error } = useConnection(organizerId, managerMode);
  const [disconnecting, setDisconnecting] = useState(false);
  const [issue, setIssue] = useState("");
  const refresh = () => window.dispatchEvent(new Event(changed));
  const organizer = calendarOrganizer(organizerId);
  async function disconnect() {
    if (managerMode) return;
    if (!window.confirm("Disconnect Google Calendar? Existing meetings and your Gmail settings will stay in place.")) return;
    setDisconnecting(true);
    setIssue("");
    try {
      await read(statusUrl(organizerId), { method: "DELETE" });
      refresh();
    } catch { setIssue("Could not disconnect. Refresh to verify your connection."); }
    finally { setDisconnecting(false); }
  }
  async function setSharing(enabled: boolean) {
    if (managerMode || task || !status?.email) return;
    setDisconnecting(true);
    setIssue("");
    try {
      await read(statusUrl(organizerId), {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shareOwnAvailability: enabled, email: status.email }),
      });
      refresh();
    } catch { setIssue("Could not confirm sharing. Refresh to check your settings."); }
    finally { setDisconnecting(false); }
  }
  if (error) return <div className={styles.body}>
    <p role="alert">{error}</p><button type="button" className={ui.secondary} onClick={refresh}>Retry</button>
  </div>;
  if (!status) return <p className={styles.body} role="status">Checking Google and HubSpot…</p>;
  return <div className={styles.body}>
    {callback.startsWith("reader-") ? null : callback.startsWith("gmail-") ? callback !== "gmail-connected" &&
      <p role="alert">Gmail connection was not completed. Choose the work account shown below and allow sending.</p> :
      callback && callback !== "connected" && <p role="alert">Google connection was not completed. Use the work account shown below and allow Calendar access.</p>}
    <div className={styles.identity}>
      <div><strong>{organizer.shortName} · Google organizer</strong>
        <p>{status.email || status.expectedEmail}</p></div>
      {status.connected && <strong>Connected</strong>}
      {status.connected && !task && !managerMode && <button type="button" disabled={disconnecting} className={ui.light} onClick={disconnect}>Disconnect</button>}
    </div>
    {managerMode && <div className={managerMode === "simulate" ? styles.identity : styles.notice}>
      <strong>{managerMode === "simulate" ? "Simulation · No invitations or HubSpot changes" : "Live · Managing " + organizer.shortName + "’s calendar"}</strong>
      {!status.connected && <p>{organizer.shortName} must connect their own work calendar for live availability and invitations.</p>}
    </div>}
    {issue && <p role="alert">{issue}</p>}
    {!status.configured && <p role="alert">Google OAuth is unavailable. Ask your administrator to check the server configuration.</p>}
    {!managerMode && status.configured && !status.connected && <a className={ui.primary} href={"/api/google/connect?organizer=" + organizerId}>Connect Google account <ExternalLink size={15}/></a>}
    {!managerMode && status.configured && !status.connected && <p>Connect Calendar to check availability and schedule meetings.</p>}
    {!managerMode && !task && status.connected && Object.hasOwn(organizerSalesIds, organizerId) &&
      <div className={styles.identity}>
        <div><strong>Share my free/busy status with the team</strong>
          <p>When Google blocks a cross-domain check, the scheduler can check this calendar directly. Event details stay private.</p>
        </div>
        <button type="button" className={ui.secondary} onClick={() => setSharing(!status.shareOwnAvailability)}
          disabled={disconnecting}>{status.shareOwnAvailability ? "Stop sharing" : "Share availability"}</button>
      </div>}
    {!managerMode && !task && organizerId !== "abdullah" && organizerId !== "bassam" &&
      <GmailSettings organizerId={organizerId}/>}
    {!managerMode && !task && organizerId==="abdullah" && <CalendarReaders callback={callback}/>}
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
  function calendarFor(id: string) {
    const row = sales.find(owner => owner.id === id);
    if (!row || row.pairInvalid) return undefined;
    if (row.secondaryEmail) return row.secondaryEmail;
    try {
      const saved = localStorage.getItem(storageKey + "-pair-" + id);
      return saved && validCalendarPair(row.email, saved) ? saved : undefined;
    } catch { return undefined; }
  }
  const [slot, setSlot] = useState<Slot>(() => {
    let saved: Partial<Slot> = {};
    try { saved = JSON.parse(localStorage.getItem(storageKey) || "{}") || {}; } catch {}
    const salesOwnerId = sales.find(owner => owner.id === saved.salesOwnerId)?.id ?? "";
    return {
      date: localDay(timeZone), time: "",
      salesOwnerId, secondaryEmail: calendarFor(salesOwnerId),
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
  const secondaryEmail = slot.secondaryEmail?.trim().toLowerCase() || undefined;
  const invalidPair = !!owner && (owner.pairInvalid || (!!secondaryEmail &&
    (secondaryEmail === connection.email || !validCalendarPair(owner.email, secondaryEmail))));
  const allowed = !task || canInvite(task, organizerId, task.contactId, task.email);
  function invalidate(change?: Partial<Slot>) {
    setCheck(undefined); setIssue("");
    bookingId.current = "";
    if (change) { setSaved(false); setSlot(current => ({ ...current, ...change })); }
  }
  function saveSettings() {
    if (!owner || invalidPair) return;
    try {
      const pairKey = storageKey + "-pair-" + owner.id;
      if (secondaryEmail && !owner.secondaryEmail) localStorage.setItem(pairKey, secondaryEmail);
      else localStorage.removeItem(pairKey);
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
    if (!connection.connected || !owner || invalidPair) return;
    setBusy(true);
    setCheck(undefined);
    setIssue("");
    try {
      const result = await post<Check>("/api/google/availability", { ...slot, secondaryEmail, organizerId }, managerMode);
      if (result.status === "available" && (result.salesOwner?.email !== owner.email
        || result.salesOwner.calendarEmail !== owner.calendarEmail
        || result.salesOwner.secondaryEmail !== secondaryEmail
        || (secondaryEmail && result.secondaryStatus !== "available")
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
        ...slot, secondaryEmail, title, agenda, meetingType: "google-meet",
        reviewed: { invitationConfirmed: true, contactEmail: task.email, salesEmail: owner.email,
          secondaryEmail, calendarEmail: owner.calendarEmail, organizerEmail: connection.email },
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
        <select value={slot.salesOwnerId} onChange={e => invalidate({
          salesOwnerId: e.target.value, secondaryEmail: calendarFor(e.target.value),
        })}>
          <option value="">Select a sales host</option>
          {sales.map(row => <option key={row.id} value={row.id}>{row.name} · {row.email}</option>)}
        </select>
      </label>
      {!owner ? <p>Choose a host to check their Talentera and Bayt calendars.</p> : owner.pairInvalid ?
        <p role="alert">The configured work addresses do not match this host. Ask the manager to verify them.</p> :
        <div className={styles.calendars}>
          <p><strong>Host calendar</strong> · {owner.calendarEmail ?? owner.email}</p>
          {owner.secondaryEmail ? <p><strong>Also check</strong> · {owner.secondaryEmail}</p> :
            !owner.email.endsWith("@evalufy.com") && <label>
              {owner.name}’s {owner.email.endsWith("@talentera.com") ? "Bayt" : "Talentera"} address · optional
              <input type="email" autoComplete="off" maxLength={254} value={slot.secondaryEmail ?? ""}
                placeholder="Add a second work calendar" onChange={e => invalidate({ secondaryEmail: e.target.value })}/>
            </label>}
          {invalidPair ? <p role="alert">Enter this host’s work address on the other domain.</p> :
            secondaryEmail ? <small>Both must be free. Only the HubSpot address receives an invitation.</small> :
            <small>Checking the organizer and one host calendar.</small>}
        </div>}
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
        <button type="button" className={ui.secondary} disabled={!owner || invalidPair} onClick={saveSettings}>Save host & duration</button>
        <small>{saved ? "Saved in this browser." : "Used when scheduling from a task on this device."}</small>
      </div>}
      {simulate && task && <button type="button" className={ui.primary}
        disabled={!slot.time || !slot.date || title.trim().length < 3} onClick={() => preview(true)}>Preview meeting</button>}
      {(!simulate || connection.connected) && <button type="button" className={simulate ? ui.secondary : ui.primary}
        disabled={!connection.connected || !owner || invalidPair || !slot.time || !slot.date || (!!task && title.trim().length < 3)} onClick={() => preview(false)}>
        <CalendarDays size={16}/>{busy ? "Checking…" : task && !simulate ? "Check availability & preview" : "Check availability"}
      </button>}
    </fieldset>
    {issue && <p role="alert">{issue}</p>}
    {check && <div role="status" className={check.status === "available" ? styles.review : styles.notice}>
      <strong>{check.message}</strong>
      {check.hostStatus && check.salesStatus && <div className={styles.calendars}>
        <p>Organizer · {connection.email} · <strong>{check.hostStatus}</strong></p>
        <p>Sales host · {check.salesOwner?.calendarEmail ?? check.salesOwner?.email} · <strong>{check.salesStatus}</strong></p>
        {check.secondaryStatus && <p>Second calendar · {check.salesOwner?.secondaryEmail} · <strong>{check.secondaryStatus}</strong></p>}
      </div>}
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
