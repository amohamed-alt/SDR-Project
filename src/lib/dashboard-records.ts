import { contactMotion, isMotionActivity, motionActivityClassifier, type Motion } from "./dashboard-motion.ts";
import { acquisitionMotion } from "./meeting-performance.ts";
import type { ActivityRow, CompanyRow, ContactRow, DailyActivityDatum, DashboardData, DashboardFilters, DealRow } from "./types.ts";

import { callSegmentValue, type CallSegment } from "./call-segment-values.ts";

export type RecordKind = "contacts" | "activities" | "companies" | "deals";
export type DashboardRecord = ContactRow | ActivityRow | CompanyRow | DealRow;
export type RecordCondition = { field: string; op?: "eq" | "contains" | "missing" | "present" | "pretty"; value?: string | number | boolean };
export const DASHBOARD_DAILY_ACTIVITIES = ["meetingsCreated", "meetingsBookedInHubSpot", "meetingsHeld", "outgoingEmailsLogged", "whatsAppMessages", "linkedinMessages"] as const;
export type DashboardDailyActivity = typeof DASHBOARD_DAILY_ACTIVITIES[number];
export type RecordSelection = {
  kind: RecordKind;
  motion?: Motion;
  callSegment?: CallSegment;
  scope?: "source" | "created" | "activity-period" | "task-status" | "workspace-online" | "workspace-untouched-online" | "workspace-meetings-today" | "workspace-upcoming-meetings";
  where?: RecordCondition[];
  signal?: string;
  alert?: string;
  day?: string;
  dailyActivity?: DashboardDailyActivity;
  funnel?: string;
  emailEngagement?: string;
  outcome?: string;
};
export type DashboardRecordSource = { filters: DashboardFilters; version: string; selection: RecordSelection };
export type DashboardRecordPage = { rows: DashboardRecord[]; total: number; offset: number; limit: number; version: string };

const dayFormatters = new Map<string, Intl.DateTimeFormat>();
export function dayInZone(value: string, timezone: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  let formatter = dayFormatters.get(timezone);
  if (!formatter) { formatter = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }); dayFormatters.set(timezone, formatter); }
  return formatter.format(date);
}

const unsentEmailStatuses = new Set(["draft", "failed", "failed to send", "scheduled", "sending"]);
const projectedDailyActivities = new WeakMap<DashboardData, DailyActivityDatum[]>();

function dailyActivityEvidence(data: DashboardData, activity: DashboardDailyActivity) {
  // Tracker rows have a meeting date but no HubSpot booking timestamp. The
  // original CRM evidence is retained on snapshots with a tracker overlay.
  const meetings = data.hubspotMeetingEvidence ?? data.recentActivities;
  switch (activity) {
    case "meetingsCreated": return data.hubspotMeetingCreatedEvidence ?? [];
    case "meetingsBookedInHubSpot": return meetings.filter(row => row.type === "Meeting" && row.bookedInPeriod === true);
    case "meetingsHeld": return meetings.filter(row => row.type === "Meeting" && row.heldInPeriod === true);
    case "outgoingEmailsLogged": return data.recentActivities.filter(row => row.type === "Email" && !unsentEmailStatuses.has(row.status?.trim().toLowerCase() ?? ""));
    case "whatsAppMessages": return data.recentActivities.filter(row => row.type === "WhatsApp");
    case "linkedinMessages": return data.recentActivities.filter(row => row.type === "LinkedIn");
  }
}

function dailyActivityDate(row: ActivityRow, activity: DashboardDailyActivity | undefined, timezone: string) {
  return dayInZone(activity === "meetingsHeld" ? row.occurredAt : row.metricAt, timezone || "Asia/Riyadh");
}

export function projectDailyDashboardActivity(data: DashboardData): DailyActivityDatum[] {
  const cached = projectedDailyActivities.get(data);
  if (cached) return cached;
  const daily = data.dailyActivities.map(day => ({
    ...day, meetingsBookedInHubSpot: 0, meetingsHeld: 0, outgoingEmailsLogged: 0, whatsAppMessages: 0,
    meetingsCreated: data.hubspotMeetingCreatedEvidence === undefined ? undefined : 0,
    linkedinMessages: day.linkedinMessages === undefined ? undefined : 0,
  }));
  const byDate = new Map(daily.map(day => [day.date, day]));
  for (const activity of DASHBOARD_DAILY_ACTIVITIES) {
    for (const row of dailyActivityEvidence(data, activity)) {
      const day = byDate.get(dailyActivityDate(row, activity, data.meta.timezone));
      const count = day?.[activity];
      if (day && count !== undefined) day[activity] = count + 1;
    }
  }
  projectedDailyActivities.set(data, daily);
  return daily;
}

function inPeriod(value: string, data: DashboardData) {
  const day = dayInZone(value, data.meta.timezone);
  return Boolean(day) && day >= data.meta.from && day <= data.meta.to;
}
function pretty(value: string) {
  return value && value !== "—" ? value.replace(/[_-]+/g, " ").toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase()) : "Unknown";
}
function signalIds(data: DashboardData, signal: string): Set<string> {
  const intelligence = data.intelligence;
  const value = signal === "response-overdue" ? intelligence.leadResponseSla.overdueIds
    : signal === "missing-contact-info" ? intelligence.missingContactInfo.missingAny.ids
    : signal in intelligence ? (intelligence[signal as keyof typeof intelligence] as { ids?: string[] }).ids : undefined;
  if (!value) throw new Error("Unknown dashboard signal");
  return new Set(value);
}

export function selectDashboardRecords(data: DashboardData, selection: RecordSelection): DashboardRecord[] {
  const now = new Date(data.meta.generatedAt).getTime();
  let rows: DashboardRecord[] = selection.kind === "contacts" ? data.priorityContacts
    : selection.kind === "activities" ? data.recentActivities
      : selection.kind === "companies" ? data.companies : data.deals;
  if (selection.kind === "activities" && selection.signal && ["meetingsWithoutFollowUp", "completedMeetingsWithoutProgression", "noShowMeetings"].includes(selection.signal) && data.hubspotMeetingEvidence) rows = data.hubspotMeetingEvidence;
  if (selection.kind === "activities" && selection.dailyActivity) rows = dailyActivityEvidence(data, selection.dailyActivity);
  if (selection.motion) {
    if (selection.kind === "contacts") rows = rows.filter(row => "originalSource" in row && contactMotion(row) === selection.motion);
    else if (selection.kind === "activities") {
      const classify = motionActivityClassifier(data);
      rows = rows.filter(row => "type" in row && isMotionActivity(row, data) && classify(row) === selection.motion);
    } else rows = [];
  }
  if (selection.callSegment) {
    const contacts = new Map(data.priorityContacts.map(contact => [contact.id, contact]));
    const segment = selection.callSegment;
    rows = rows.filter(row => "type" in row && row.type === "Call" && callSegmentValue(row, contacts.get(row.relatedContactId || ""), segment.field, data.meta.timezone || "Asia/Riyadh") === segment.value);
  }
  if (selection.scope === "workspace-online" || selection.scope === "workspace-untouched-online") {
    rows = rows.filter(row => "originalSource" in row && row.originalSource !== "Offline Sources" && row.originalSource !== "Unknown" && (selection.scope !== "workspace-untouched-online" || (!row.lastContacted && row.leadStatus.trim().toLowerCase() !== "unqualified")));
  }
  if (selection.scope === "workspace-meetings-today" || selection.scope === "workspace-upcoming-meetings") {
    rows = rows.filter(row => "type" in row && row.type === "Meeting" && row.isOpen && (selection.scope === "workspace-meetings-today" ? dayInZone(row.occurredAt, data.meta.timezone || "Asia/Riyadh") === dayInZone(data.meta.generatedAt, data.meta.timezone || "Asia/Riyadh") : Date.parse(row.occurredAt) >= now));
  }
  if (selection.scope === "activity-period") rows = rows.filter(row => "metricAt" in row && inPeriod(row.metricAt, data));
  if (selection.scope === "task-status") rows = rows.filter(row => "metricAt" in row && (row.isOpen || inPeriod(row.metricAt, data)));
  if (selection.scope === "source" || selection.scope === "created") {
    const created = rows.filter(row => "createdAt" in row && inPeriod(row.createdAt, data));
    rows = selection.scope === "source" && !created.length ? rows : created;
  }
  if (selection.signal) {
    const ids = signalIds(data, selection.signal);
    rows = rows.filter(row => ids.has(row.id));
  }
  if (selection.funnel) {
    const field = { Contacted: "lastContacted", Connected: "hasConnectedCall", Meeting: "hasMeeting", Deal: "hasDeal", "Open Deal": "hasOpenDeal" }[selection.funnel];
    if (field) rows = rows.filter(row => Boolean((row as unknown as Record<string, unknown>)[field]));
  }
  if (selection.day) rows = rows.filter(row => "metricAt" in row && dailyActivityDate(row, selection.dailyActivity, data.meta.timezone) === selection.day);
  if (selection.emailEngagement) {
    const field = { Opened: "opened", Clicked: "clicked", Replied: "replied" }[selection.emailEngagement];
    if (field) rows = rows.filter(row => Boolean((row as unknown as Record<string, unknown>)[field]));
  }
  if (selection.outcome) rows = rows.filter(row => {
    if (!("status" in row)) return false;
    if (row.type === "Call" && row.detail) return row.detail === selection.outcome || (selection.outcome === "Unknown" && row.detail === "No disposition");
    return row.status === selection.outcome || row.detail === selection.outcome;
  });
  if (selection.alert) {
    const alert = selection.alert;
    rows = rows.filter(row => {
      if ("type" in row) {
        if (alert === "meeting-outcomes" || alert === "outcomes") {
          if (row.type !== "Meeting" || !["Unknown", "Scheduled"].includes(row.status) || !inPeriod(row.occurredAt, data)) return false;
          if (data.meetingSheet?.status !== "ready") return Date.parse(row.occurredAt) <= now;
          const day = dayInZone(row.occurredAt, data.meta.timezone);
          return day <= dayInZone(data.meta.generatedAt, data.meta.timezone);
        }
        if (row.type !== "Task" || !row.isOpen) return false;
        if (alert === "due-today") return row.dueBucket === "Due today";
        if (alert === "due-tomorrow" || alert === "due") return row.dueBucket === "Due tomorrow";
        if (alert === "overdue") return Boolean(row.dueAt) && new Date(row.dueAt).getTime() < now;
        if (alert === "high-priority-tasks") return row.isHighPriority;
      }
      if ("lastContacted" in row) {
        if (alert === "untouched-24h") return !row.lastContacted && new Date(row.createdAt).getTime() < now - 86_400_000;
        if (alert === "no-next-activity") return !row.nextActivity;
        if (alert === "response-time-missing") return inPeriod(row.createdAt, data) && acquisitionMotion(row.contactSource, row.leadSource) === "Inbound" && row.leadResponseTimeHours === null;
        if (alert === "response-time-known") return inPeriod(row.createdAt, data) && acquisitionMotion(row.contactSource, row.leadSource) === "Inbound" && row.leadResponseTimeHours !== null;
        if (alert === "high-icp" || alert === "tier-a") return /^(a|tier a|tier[ _]1|high)$/i.test(row.tier) && !row.lastContacted;
        if (alert === "high-priority-untouched") return row.contactPriority === "High" && !row.lastContacted;
        if (alert === "wrong-phone" || alert === "phones") return /wrong/i.test(row.phoneStatus);
        if (alert === "missing-source") return row.qualityIssues.includes("hs_analytics_source");
      }
      return false;
    });
  }
  for (const condition of selection.where ?? []) {
    rows = rows.filter(row => {
      const value = (row as unknown as Record<string, unknown>)[condition.field];
      if (condition.op === "missing") return value == null || value === "";
      if (condition.op === "present") return value != null && value !== "";
      if (condition.op === "contains") return Array.isArray(value) ? value.includes(condition.value) : String(value ?? "").toLowerCase().includes(String(condition.value ?? "").toLowerCase());
      if (condition.op === "pretty") return pretty(String(value ?? "")) === condition.value;
      return value === condition.value;
    });
  }
  return rows;
}

export function queryDashboardRecords(data: DashboardData, selection: RecordSelection, options: { q?: string; sort?: string; direction?: "asc" | "desc"; offset?: number; limit?: number } = {}): DashboardRecordPage {
  let rows = selectDashboardRecords(data, selection);
  const term = (options.q ?? "").trim().toLocaleLowerCase();
  if (term) rows = rows.filter(row => Object.values(row).some(value => String(value ?? "").toLocaleLowerCase().includes(term)));
  if (options.sort) {
    const key = options.sort;
    const direction = options.direction === "desc" ? -1 : 1;
    rows = [...rows].sort((a, b) => {
      const left = (a as unknown as Record<string, unknown>)[key];
      const right = (b as unknown as Record<string, unknown>)[key];
      const comparison = typeof left === "number" && typeof right === "number" ? left - right : String(left ?? "").localeCompare(String(right ?? ""), "en", { numeric: true });
      return comparison * direction || a.id.localeCompare(b.id);
    });
  }
  const offset = options.offset ?? 0;
  const limit = options.limit ?? 50;
  return { rows: rows.slice(offset, offset + limit), total: rows.length, offset, limit, version: data.meta.generatedAt };
}

export function dashboardRecordsCsv(rows: DashboardRecord[]) {
  const fields = [...new Set(rows.flatMap(row => Object.keys(row)))].filter(field => field !== "qualityIssues");
  const cell = (value: unknown) => {
    let text = value == null ? "" : String(value);
    if (/^[=+@\-\t\r]/.test(text)) text = "'" + text;
    return `"${text.replaceAll('"', '""')}"`;
  };
  return "\uFEFF" + [fields.map(cell).join(","), ...rows.map(row => fields.map(field => cell((row as unknown as Record<string, unknown>)[field])).join(","))].join("\r\n");
}
