"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ExternalLink, Pin, Plus, Settings2, X } from "lucide-react";
import {TimeProposal,PrivateBrief} from "./MeetingPreparation";
import type {BuyerTopic} from "@/lib/meeting-prep";
import {slotTime} from "@/lib/market-time";
import { meetingDurations } from "@/lib/meeting-time";
import { regexes } from "zod/v4/core";
import { actorOrganizer, calendarOrganizer, type CalendarOrganizerId } from "@/lib/calendar-organizers";
import { BASSAM_OWNER_ID } from "@/lib/sales-reps";
import { canInvite, organizerSalesIds, privateBriefText, schedulerDomains, validCalendarPair, type SchedulerStatus } from "@/lib/workspace-scheduler";
import { repHeaders, type ManagerMode } from "@/lib/rep-view";
import type { CalendarAvailabilityStatus } from "@/lib/calendar-availability";
import type { WorkspaceActor } from "@/lib/workspace-auth";
import type { Ref } from "react";
import type { WorkspaceTask } from "@/lib/workspace-task-types";
import { productReview } from "@/lib/inbound-evidence";
import { reviewTaskNote } from "@/lib/prep-eligibility";
import { isRecoveryReminder } from "@/lib/workspace-call-source";
import { GmailSettings } from "./WorkspaceGmail";
import { CalendarReaders } from "./CalendarReaders";
import ui from "./WorkspaceTools.module.css";
import styles from "./WorkspaceScheduler.module.css";

type Slot = { date: string; time: string; durationMinutes: number; salesOwnerId: string; secondaryEmail?: string };
type Check = {
  checkedAt?:number;
  previousInvitation?:import("@/lib/meeting-feedback").InviteNotice;
  hostOnly?: boolean;
  status: CalendarAvailabilityStatus;
  message: string;
  hostStatus?: CalendarAvailabilityStatus | "skipped";
  canHost?: boolean;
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
    ...(url === "/api/google/meetings" && {signal: AbortSignal.timeout(90000)}),
    headers: { "Content-Type": "application/json", ...repHeaders(body.organizerId, mode) }, body: JSON.stringify(body) });
}

async function checkAvailableSlot(body:{ organizerId:CalendarOrganizerId } & Record<string,unknown>,mode?:ManagerMode) {
  // The proposal clock starts with the request, so a slow response cannot
  // extend the time that a calendar lookup remains usable.
  const checkedAt=Date.now();
  const result=await post<Check>("/api/google/availability",body,mode);
  return {...result,checkedAt};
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

export function invitationRestriction(task: WorkspaceTask | undefined, organizerId: CalendarOrganizerId) {
  if (!task?.id || !task.insights || !task.companyId || !task.contactId || task.ownershipConflict)
    return "Check the task owner, contact and company before scheduling.";
  if (task.doNotContact !== false || task.workspaceStop || task.emailOptOut || task.workspaceChannels?.email)
    return "This contact’s preferences prevent email invitations.";
  if (task.trials?.wrong || task.trials?.exhausted || task.trials?.evidenceUnavailable ||
    productReview(task.form, task.owner) || reviewTaskNote(task) || isRecoveryReminder(task))
    return "Review the contact’s history before scheduling.";
  const domain = task.email?.split("@")[1]?.toLowerCase();
  if (!domain || schedulerDomains.some(d => domain === d || domain.endsWith("." + d)))
    return "A customer email address is required for this invitation.";
  if (!canInvite(task, organizerId, task.contactId, task.email))
    return "Check the task, email address and last reply before scheduling.";
}

export function WorkspaceScheduler({ actor, task, managerMode, managerName, triggerRef, suggestedAgenda, topic, compact, disabled }: {
  compact?: boolean; disabled?: boolean;
  triggerRef?: Ref<HTMLButtonElement>; suggestedAgenda?: string; topic?:BuyerTopic;
  actor: WorkspaceActor; task?: WorkspaceTask; managerMode?: ManagerMode; managerName?: "Abdullah" | "Bassam";
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [booking, setBooking] = useState(false);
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
  // The outreach toolbar has its own modal and styles. Mount only an open
  // scheduler outside it, so the browser traps focus in the active dialog.
  useEffect(() => {
    if (compact && open) dialog.current?.showModal();
  }, [compact, open]);
  if (!organizerId) return null;
  const restricted = compact ? invitationRestriction(task, organizerId) : undefined;
  const panel = <dialog aria-labelledby={id} ref={dialog} className={compact ? styles.dialog + " " + ui.app : styles.dialog}
    onCancel={event => {
      event.stopPropagation();
      if (booking) event.preventDefault();
    }}
    onClose={event => {
      event.stopPropagation();
      setOpen(false);
      setCallback("");
    }}>
      <div className={styles.head}>
        <div>
          <h2 id={id}>{task ? "Schedule meeting" : "Scheduler settings"}</h2>
          {compact && task && <p className={styles.recipient} dir="auto">
            {[[task.firstName, task.lastName].filter(Boolean).join(" "), task.company].filter(Boolean).join(" · ")}
          </p>}
        </div>
        <button type="button" aria-label="Close scheduler" disabled={booking} onClick={() => dialog.current?.close()}><X size={18}/></button>
      </div>
      {restricted ? <p className={styles.body} role="alert">{restricted}</p> :
        open && <SchedulerPanel key={[organizerId, task?.id, task?.contactId, task?.companyId, task?.email, managerMode].join("/")} organizerId={organizerId}
          task={task} callback={callback} managerMode={managerMode} suggestedAgenda={suggestedAgenda} topic={topic} onBooking={setBooking}/>}
    </dialog>;
  return <>
    <button ref={triggerRef} type="button" aria-haspopup="dialog" disabled={disabled || !!restricted}
      title={restricted}
      className={compact ? styles.compactTrigger : task ? ui.secondary : ui.light} onClick={() => {
        setOpen(true);
        if (!compact) dialog.current?.showModal();
      }}>
      {task ? <CalendarDays size={16}/> : <Settings2 size={16}/>}
      {task ? "Schedule meeting" : "Scheduler"}
    </button>
    {compact ? open && createPortal(panel, document.body) : panel}
  </>;
}

function SchedulerPanel({ organizerId, task, callback, managerMode, suggestedAgenda, topic, onBooking }: {
  onBooking: (sending: boolean) => void;
  suggestedAgenda?:string; topic?:BuyerTopic;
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
      <div><strong>{organizer.shortName} · Booking account</strong>
        <p>{status.email || status.expectedEmail}</p></div>
      {status.connected && <strong>Connected</strong>}
      {status.connected && !task && !managerMode && <button type="button" disabled={disconnecting} className={ui.light} onClick={disconnect}>Disconnect</button>}
    </div>
    {managerMode && <div className={managerMode === "simulate" ? styles.identity : styles.notice}>
      <strong>{managerMode === "simulate" ? "Simulation · No invitations or HubSpot changes" : "Live · Managing " + organizer.shortName + "’s calendar"}</strong>
      {!status.connected && <p>Check both sales calendars here. {organizer.shortName} only needs to connect Calendar to book or check their own schedule.</p>}
    </div>}
    {issue && <p role="alert">{issue}</p>}
    {!status.configured && <p role="alert">Google OAuth is unavailable. Ask your administrator to check the server configuration.</p>}
    {!managerMode && status.configured && !status.connected && <a className={ui.primary} href={"/api/google/connect?organizer=" + organizerId}>Connect Google account <ExternalLink size={15}/></a>}
    {!managerMode && status.configured && !status.connected && <p>You can check sales availability now. Connect your calendar to book.</p>}
    <ScheduleForm connection={status} task={task} managerMode={managerMode} refresh={refresh} suggestedAgenda={suggestedAgenda} topic={topic} onBooking={onBooking}>
    {!managerMode && !task && status.connected && Object.hasOwn(organizerSalesIds, organizerId) &&
      <div className={styles.identity}>
        <div><strong>Share my free/busy status with the team</strong>
          <p>When Google blocks a cross-domain check, the scheduler can check this calendar directly. Event details stay private.</p>
        </div>
        <button type="button" className={ui.secondary} onClick={() => setSharing(!status.shareOwnAvailability)}
          disabled={disconnecting}>{status.shareOwnAvailability ? "Stop sharing" : "Share availability"}</button>
      </div>}
    {!managerMode && !task && organizerId !== "bassam" &&
      <GmailSettings organizerId={organizerId}/>}
    {!managerMode && !task && organizerId==="abdullah" && <CalendarReaders callback={callback}/>}
    </ScheduleForm>
  </div>;
}

function localDay(zone: string) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(new Date());
}

function ScheduleForm({ connection, task, managerMode, refresh, children, suggestedAgenda, topic, onBooking }: {
  onBooking: (sending: boolean) => void;
  suggestedAgenda?:string; topic?:BuyerTopic;
  connection: SchedulerStatus; task?: WorkspaceTask; managerMode?: ManagerMode; refresh: () => void; children: ReactNode;
}) {
  const sales = connection.salesOwners ?? [];
  const { organizerId, timeZone } = connection;
  const simulate = managerMode === "simulate";
  const storageKey = "sdr-scheduler-defaults-" + (managerMode ? "manager-" : "") + organizerId;
  const durations = meetingDurations;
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
  const [invitation, setInvitation] = useState(!!task);
  const [title, setTitle] = useState((organizerId === "daniel" ? "Evalufy" : "Talentera") + (task?.company ? " × " + task.company : ""));
  const [agenda, setAgenda] = useState("");
  const [includeOrganizerAsAttendee, setIncludeOrganizerAsAttendee] = useState(true);
  const [guestEmails, setGuestEmails] = useState<string[]>([]);
  const [guestDraft, setGuestDraft] = useState("");
  const [guestIssue, setGuestIssue] = useState("");
  const guestId = useId();
  const [check, setCheck] = useState<Check>();
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const [saved, setSaved] = useState(false);
  const [booking, setBooking] = useState<Booking>();
  const bookingId = useRef("");
  const sending = useRef(false);
  const previewPanel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (check) previewPanel.current?.scrollIntoView({ block: "nearest" });
  }, [check]);
  const owner = sales.find(row => row.id === slot.salesOwnerId);
  const account = connection.email || connection.expectedEmail;
  const bassamEmail = connection.bassamEmail || sales.find(row => row.id === BASSAM_OWNER_ID)?.email;
  const bassamHosting = owner?.id === BASSAM_OWNER_ID;
  const hostEmail = owner?.calendarEmail ?? owner?.email;
  const includeLabel = managerMode ? "Include " + calendarOrganizer(organizerId).shortName + " as a guest" : "Include me as a guest";
  const maxGuests = task ? 19 : 20;
  const secondaryEmail = slot.secondaryEmail?.trim().toLowerCase() || undefined;
  const invalidPair = !!owner && (owner.pairInvalid || (!!secondaryEmail &&
    (secondaryEmail === connection.email || !validCalendarPair(owner.email, secondaryEmail))));
  const market=task&&slotTime(task.country,slot.date,slot.time,timeZone);
  const allowed = !task || canInvite(task, organizerId, task.contactId, task.email);
  const reserved = new Set([task?.email, bassamEmail, account, owner?.email, hostEmail, secondaryEmail]
    .map(email => email?.trim().toLowerCase()).filter(Boolean));
  const duplicate = guestEmails.find(email => reserved.has(email));
  const recipients = [...new Set([task?.email, !bassamHosting && bassamEmail,
    includeOrganizerAsAttendee && organizerId !== "bassam" && account, ...guestEmails]
    .filter((email): email is string => !!email).map(email => email.trim().toLowerCase()))];
  const privateText = privateBriefText(title) || privateBriefText(agenda);
  const incomplete = invitation && (privateText || title.trim().length < 3 || !!guestDraft.trim()
    || !!duplicate || (!task && !guestEmails.length) || (!simulate && !bassamEmail));
  function invalidate(change?: Partial<Slot>) {
    setCheck(undefined); setIssue("");
    bookingId.current = "";
    if (change) { setSaved(false); setSlot(current => ({ ...current, ...change })); }
  }
  function addGuests() {
    const addresses = [...new Set(guestDraft.trim().toLowerCase().split(/[\s,;،؛]+/).filter(Boolean))];
    const invalid = addresses.find(email => email.length > 254 || !regexes.email.test(email));
    if (!addresses.length || invalid) {
      setGuestIssue(invalid ? "Check this email address · " + invalid : "Enter a guest email address.");
      return;
    }
    const additions = addresses.filter(email => !reserved.has(email) && !guestEmails.includes(email));
    if (guestEmails.length + additions.length > maxGuests) {
      setGuestIssue("Add up to " + maxGuests + (task ? " extra guests." : " guests."));
      return;
    }
    invalidate();
    setGuestEmails([...guestEmails, ...additions]);
    setGuestDraft("");
    setGuestIssue(additions.length < addresses.length ? "Skipped addresses already on the guest list or reserved for the host and booking account." : "");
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
  async function preview(local: boolean, hostOnly = false) {
    if (busy || !allowed || (!hostOnly && incomplete) || !slot.time || !slot.date) return;
    if (local && invitation && simulate) {
      setCheck({ status:"unavailable", message:"Preview only · Calendar availability has not been checked." });
      setIssue("");
      return;
    }
    if ((!hostOnly && !connection.connected) || !owner || invalidPair) return;
    if (hostOnly) bookingId.current = "";
    setBusy(true);
    setCheck(undefined);
    setIssue("");
    try {
      const result = await checkAvailableSlot({ ...slot, secondaryEmail, organizerId,
        ...(hostOnly ? {hostOnly: true} : invitation && !simulate && { salesHostBooking: true, includeOrganizerAsAttendee, ...(task?{taskId:task.id}:{}) }),
      }, managerMode);
      if ((result.hostOnly === true) !== hostOnly || (result.status === "available" && (result.salesOwner?.email !== owner.email
        || result.salesOwner.calendarEmail !== owner.calendarEmail
        || result.salesOwner.secondaryEmail !== secondaryEmail
        || (secondaryEmail && result.secondaryStatus !== "available")
        || result.hostStatus !== (hostOnly || (invitation && !includeOrganizerAsAttendee && !simulate) ? "skipped" : "available")
        || result.salesStatus !== "available"))) {
        throw Error("Calendar data changed. Reopen Scheduler to check again.");
      }
      if (!hostOnly && invitation && !simulate && result.canHost === true && !bookingId.current) bookingId.current = crypto.randomUUID();
      setCheck(result);
    } catch (e) { setIssue(e instanceof Error ? e.message : "Could not check calendars."); }
    finally { setBusy(false); }
  }
  async function send() {
    if (simulate || check?.hostOnly || busy || sending.current || !bookingId.current || !invitation || !owner || !allowed || incomplete
      || !connection.connected || !connection.email || check?.status !== "available" || check.canHost !== true) return;
    sending.current = true;
    onBooking(true);
    setBusy(true);
    setIssue("");
    try {
      const result = await post<Booking>("/api/google/meetings", {
        requestId: bookingId.current, organizerId, salesHostBooking: true, includeOrganizerAsAttendee, guestEmails,
        ...(task && { taskId: task.id, contactIds: [task.contactId] }),
        ...slot, secondaryEmail, title, agenda, meetingType: "google-meet",
        reviewed: { invitationConfirmed: true, ...(task&&check.previousInvitation&&{previousInvitation:check.previousInvitation.key}), ...(task && { contactEmail: task.email, companyId: task.companyId || undefined }), salesEmail: owner.email,
          guestEmails, includeOrganizerAsAttendee, bassamEmail,
          secondaryEmail, calendarEmail: owner.calendarEmail, organizerEmail: connection.email },
      }, managerMode);
      if (!result.success || !result.hubspotMeetingId) throw Error("Meeting confirmation missing.");
      setBooking(result);
    } catch (e) {
      setCheck(undefined);
      setIssue((e instanceof Error ? e.message : "Confirmation unavailable.") + " Check Calendar and HubSpot before retrying.");
    } finally {
      sending.current = false;
      onBooking(false);
      setBusy(false);
    }
  }
  const prep=topic&&task&&owner&&topic.owner===task.owner&&allowed?
    <PrivateBrief key={[owner.name,topic.example,topic.evidence?.revision,topic.evidence?.value].join("/")} host={owner.name} topic={topic}/>:null;
  const proposal=check&&topic&&task&&topic.owner===task.owner&&owner&&secondaryEmail&&!invalidPair&&
    check.salesOwner?.email===owner.email&&check.salesOwner.secondaryEmail===secondaryEmail&&
    check.salesOwner.calendarEmail===owner.calendarEmail?
      <TimeProposal key={check.checkedAt} topic={topic} slot={slot} bookZone={timeZone}
        state={{check,allowed,paired:true,invitation,simulate,checkedAt:check.checkedAt??0,busy,reply:topic.evidence?.value}}/>:null;
  if (booking) return <div className={styles.review} role="status">
    <strong>Invitations sent · Logged in HubSpot</strong>
    {prep}
    <div className={ui.inline}>
      <a target="_blank" rel="noreferrer" href={booking.calendarUrl}>Open Calendar <ExternalLink size={14}/></a>
      <a target="_blank" rel="noreferrer" href={booking.hubspotContactUrl}>Open HubSpot <ExternalLink size={14}/></a>
    </div>
  </div>;
  if (!allowed) return <p role="alert">Review contact details and email preferences in HubSpot before scheduling.</p>;
  if (!sales.length && !simulate) return <>
    {children}
    <p role="alert">No eligible sales calendars returned by HubSpot.</p>
    <button type="button" className={ui.secondary} onClick={refresh}>Retry</button>
  </>;
  return <>
    {!task && <div role="group" aria-label="Scheduler mode" className={styles.modes}>
      <button type="button" disabled={busy} aria-pressed={!invitation}
        onClick={() => { invalidate(); setInvitation(false); }}>Availability & settings</button>
      <button type="button" disabled={busy} aria-pressed={invitation}
        onClick={() => { invalidate(); setInvitation(true); }}><Plus size={15} aria-hidden/>New invitation</button>
    </div>}
    {!invitation && children}
    <fieldset disabled={busy} className={styles.fields}>
      <label>{invitation ? "Sales host · Google organizer & HubSpot owner" : "Sales host · HubSpot meeting owner"}
        <select value={slot.salesOwnerId} onChange={e => {
          setGuestIssue("");
          invalidate({ salesOwnerId: e.target.value, secondaryEmail: calendarFor(e.target.value) });
        }}>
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
            secondaryEmail ? <small>Both calendars must be free. The second address is only for availability.</small> :
            <small>Checking one host calendar.</small>}
        </div>}
      <div className={styles.interval}>
        <label>Date<input type="date" min={localDay(timeZone)} value={slot.date} onChange={e => invalidate({ date: e.target.value })}/></label>
        <label>Start time<input type="time" value={slot.time} onChange={e => invalidate({ time: e.target.value })}/></label>
        <label>Duration<select value={slot.durationMinutes} onChange={e => invalidate({ durationMinutes: Number(e.target.value) })}>
          {durations.map(minutes => <option key={minutes} value={minutes}>{minutes} min</option>)}
        </select></label>
      </div>
      <small>All times in {timeZone}.</small>
      {market&&<small>Market time · {market} · confirm the guest’s time zone</small>}
      {(invitation || !connection.connected) && <>
        <button type="button" className={connection.connected ? ui.secondary : ui.primary}
          disabled={!owner || invalidPair || !slot.time || !slot.date} onClick={() => preview(false, true)}>
          <CalendarDays size={16}/>{busy ? "Checking…" : "Check availability"}
        </button>
        {check?.hostOnly ? <div ref={previewPanel} role="status" className={check.status === "available" ? styles.review : styles.notice}>
          <strong>{check.message}</strong>
          <div className={styles.calendars}>
            <p>{hostEmail} · <strong>{check.salesStatus}</strong></p>
            <p>{secondaryEmail} · <strong>{check.secondaryStatus}</strong></p>
          </div>
          <small>Sales host only. {calendarOrganizer(organizerId).shortName}’s calendar was not checked. Nothing was booked.</small>
          {proposal}
        </div> : <small>Checks the sales host’s two calendars. No guest email needed.</small>}
      </>}
      {invitation ? <>
        <section className={styles.guests} aria-label="Meeting guests">
          <div className={styles.guestHead}><strong>Guests</strong>
            <small>{guestEmails.length} / {maxGuests} {task ? "additional guests" : "manual guests"}</small>
          </div>
          {task && <p><b>Task contact</b> · {task.email}</p>}
          {bassamEmail ? <p className={styles.pinned}><Pin size={14} aria-hidden/>
            <span><b>Bassam Hamed</b> · {bassamHosting ? "Hosting" : "Always included"} · {bassamEmail}</span>
          </p> : <p role="alert">Bassam’s work email is missing. Check his HubSpot owner record.</p>}
          {organizerId !== "bassam" && <label className={styles.include}>
            <input type="checkbox" aria-label={includeLabel} checked={includeOrganizerAsAttendee} onChange={e => {
              invalidate(); setIncludeOrganizerAsAttendee(e.target.checked);
            }}/>
            <span>{includeLabel} · {account}</span>
          </label>}
          {guestEmails.length > 0 && <ul className={styles.guestList} aria-label="Added guests">
            {guestEmails.map(email => <li key={email}><span>{email}</span>
              <button type="button" aria-label={"Remove " + email} onClick={() => {
                invalidate(); setGuestIssue(""); setGuestEmails(guestEmails.filter(other => other !== email));
              }}><X size={15} aria-hidden/></button>
            </li>)}
          </ul>}
          <div className={styles.addRow}>
            <label htmlFor={guestId}>Guest emails</label>
            <textarea id={guestId} rows={1} inputMode="email" autoComplete="off" autoCapitalize="none"
              spellCheck={false} maxLength={5400} placeholder="name@company.com"
              aria-describedby={guestId + "-hint"} value={guestDraft}
              onChange={e => { invalidate(); setGuestIssue(""); setGuestDraft(e.target.value); }}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault(); addGuests();
                }
              }}/>
            <button type="button" className={ui.secondary} disabled={!guestDraft.trim()} onClick={addGuests}>
              <Plus size={15} aria-hidden/>Add guests
            </button>
          </div>
          <small id={guestId + "-hint"}>{guestDraft.trim() ? "Press Enter or Add guests to include these addresses." :
            (!task && !guestEmails.length ? "Add at least one guest. " : "") + "Separate emails with commas or line breaks."}</small>
          {guestIssue && <p role="alert">{guestIssue}</p>}
          {duplicate && <p role="alert">Remove {duplicate} from added guests. That address is already in use.</p>}
        </section>
        {prep}
        {privateText && <p role="alert">Remove the private sales brief from the title or agenda. Guests can see both.</p>}
        <label>Meeting title<input value={title} maxLength={180} onChange={e => { invalidate(); setTitle(e.target.value); }}/></label>
        {task&&suggestedAgenda&&!agenda&&<button type="button" className={ui.light} disabled={busy} onClick={()=>{
          invalidate({durationMinutes:10});
          setAgenda(suggestedAgenda);
        }}>Use 10-minute agenda</button>}
        <label>Agenda · visible to guests<textarea dir="auto" rows={agenda?4:2} maxLength={2000} value={agenda} onChange={e => { invalidate(); setAgenda(e.target.value); }}/></label>
      </> : !simulate && <div className={ui.inline}>
        <button type="button" className={ui.secondary} disabled={!owner || invalidPair} onClick={saveSettings}>Save host & duration</button>
        <small>{saved ? "Saved in this browser." : "Used when scheduling from a task on this device."}</small>
      </div>}
      {simulate && invitation && <button type="button" className={ui.primary}
        disabled={!slot.time || !slot.date || incomplete} onClick={() => preview(true)}>Preview meeting</button>}
      {connection.connected && (!invitation || !simulate) && <button type="button" className={ui.primary}
        disabled={!connection.connected || !owner || invalidPair || !slot.time || !slot.date || incomplete} onClick={() => preview(false)}>
        <CalendarDays size={16}/>{busy ? "Checking…" : invitation && !simulate ? "Check availability & preview" : "Check availability"}
      </button>}
    </fieldset>
    {issue && <p role="alert">{issue}</p>}
    {check && !check.hostOnly && <div ref={previewPanel} role="status" className={check.status === "available" ? styles.review : styles.notice}>
      <strong>{check.message}</strong>
      {check.hostStatus && check.salesStatus && <div className={styles.calendars}>
        {check.hostStatus !== "skipped" && <p>Booking account · {connection.email} · <strong>{check.hostStatus}</strong></p>}
        <p>Sales host · {check.salesOwner?.calendarEmail ?? check.salesOwner?.email} · <strong>{check.salesStatus}</strong></p>
        {check.secondaryStatus && <p>Second calendar · {check.salesOwner?.secondaryEmail} · <strong>{check.secondaryStatus}</strong></p>}
      </div>}
      {check.reconnectRequired && !managerMode && <a href={"/api/google/connect?organizer=" + organizerId}>Reconnect Google account</a>}
      {invitation && (simulate || (owner && check.status === "available")) && <>
        <strong>{title}</strong>
        <p>{slot.date} · {slot.time} ({timeZone}) · {slot.durationMinutes} min · Google Meet</p>
        <p><b>Host</b> · {owner?.name || "Not selected"}{hostEmail && " · " + hostEmail}</p>
        <p><b>Invitations to</b> · {recipients.join(", ")}</p>
        {agenda && <p>{agenda}</p>}
        {proposal}
        {task&&check.previousInvitation&&<p role="alert" className={styles.notice}>
          An invitation was already sent for this contact on {new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone}).format(check.previousInvitation.at)}
          {check.previousInvitation.operator==="manager"?" by a manager":check.previousInvitation.operator==="rep"?" by the SDR":""}.
          {check.previousInvitation.end&&<> Original end · {new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone}).format(check.previousInvitation.end)} ({timeZone}).</>}
          {" "}Check Calendar for changes. Continue only for a separate agreed meeting.
        </p>}
        {simulate ? <small>Nothing was sent, booked or logged.</small> : check.canHost !== true ?
          <p role="alert">Booking access could not be verified. Ask {owner?.name} to share their Google Calendar with {account} using “Make changes to events”, then check again.</p> :
          <><small>Send only after the buyer has agreed to this date, time and time zone. Check all guests.</small>
          <button type="button" className={ui.primary} disabled={busy} onClick={send}>
          {busy ? "Rechecking and booking…" : check.previousInvitation ? "Send another invitation & log in HubSpot" : "Send invitations & log in HubSpot"}
        </button></>}
      </>}
    </div>}
  </>;
}
