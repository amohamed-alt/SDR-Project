import { CONTACT_LINKEDIN_PROPERTIES, contactLinkedInProfile } from "./linkedin-profile.ts";
import { acquisitionMotion, meetingPerformance, verifiedEmailStatus, testedPhoneStatus } from "./meeting-performance.ts";
import { responseMilliseconds } from "./dashboard-values.ts";
import { meetingCreatorId } from "@/lib/owner-attribution";
import { reportingOwnerScope } from "@/lib/reporting-owner-scope";
import {
  BOOKING_MEETING_SOURCES,
  CALL_DISPOSITION_LABELS,
  CALL_PROPERTIES,
  COMMUNICATION_PROPERTIES,
  COMPANY_PROPERTIES,
  CONNECTED_CALL_DISPOSITION,
  CONTACT_PROPERTIES,
  DEAL_PROPERTIES,
  EMAIL_PROPERTIES,
  HUBSPOT_PORTAL_ID,
  HUBSPOT_TIMEZONE,
  MEETING_PROPERTIES,
  TASK_PROPERTIES,
  hubspotListUrl,
  hubspotRecordUrl,
} from "@/lib/config";
import {
  availablePropertyNames,
  batchRead,
  getPropertyDefinitions,
  listDealStages,
  listOwners,
  readAssociations,
  searchAll,
  type HubSpotPropertyDefinition,
  type SearchFilter,
} from "@/lib/hubspot";
import type {
  ActivityRow,
  AlertItem,
  ChartDatum,
  CompanyRow,
  ContactRow,
  DailyActivityDatum,
  DashboardData,
  DashboardFilters,
  DealRow,
  HubSpotOwner,
  HubSpotRecord,
  LabelOption,
  QualityMetric,
} from "@/lib/types";
import { normalizeCountry } from "@/lib/country-normalization";
import { calculateGtmIntelligenceSignals } from "@/lib/gtm-intelligence-signals";

const OPEN_TASK_STATUSES = ["NOT_STARTED", "IN_PROGRESS", "WAITING", "DEFERRED"];
const OUTCOME_PRIORITY = ["COMPLETED", "NO_SHOW", "CANCELED", "RESCHEDULED", "SCHEDULED"];
const OUTGOING_EMAIL_DIRECTIONS = new Set(["EMAIL", "OUTGOING", "OUTGOING_EMAIL"]);
const REPORTED_COMMUNICATION_CHANNELS = ["WHATS_APP", "LINKEDIN_MESSAGE"];
const activityDateTimeFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: HUBSPOT_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
});
const HUBSPOT_LABEL_FALLBACKS: Record<string, Record<string, string>> = {
  hs_analytics_source: {
    ORGANIC_SEARCH: "Organic Search", PAID_SEARCH: "Paid Search", EMAIL_MARKETING: "Email Marketing",
    SOCIAL_MEDIA: "Organic Social", REFERRALS: "Referrals", OTHER_CAMPAIGNS: "Other Campaigns",
    DIRECT_TRAFFIC: "Direct Traffic", OFFLINE: "Offline Sources", PAID_SOCIAL: "Paid Social", AI_REFERRALS: "AI Referrals",
  },
  hs_latest_source: {
    ORGANIC_SEARCH: "Organic Search", PAID_SEARCH: "Paid Search", EMAIL_MARKETING: "Email Marketing",
    SOCIAL_MEDIA: "Organic Social", REFERRALS: "Referrals", OTHER_CAMPAIGNS: "Other Campaigns",
    DIRECT_TRAFFIC: "Direct Traffic", OFFLINE: "Offline Sources", PAID_SOCIAL: "Paid Social", AI_REFERRALS: "AI Referrals",
  },
  hs_object_source_label: {
    INTEGRATION: "Integration", FORM: "Forms", IMPORT: "Import", CRM_UI: "CRM UI", CRM_UI_BULK_ACTION: "CRM UI Bulk Action",
    BATCH_UPDATE: "Batch Update", DATA_ENRICHMENT: "Data Enrichment", DI_WRITE_TO_CRM: "Data Integration",
  },
  hs_lead_status: {
    NEW: "New / Non contacted", IN_PROGRESS: "In Progress", OPEN_DEAL: "Open Deal", UNQUALIFIED: "Unqualified",
    ATTEMPTED_TO_CONTACT: "Attempted to Contact / No Reply", BAD_TIMING: "Bad Timing", "Existing Client": "Existing Client",
  },
  lifecyclestage: {
    "2259904717": "Prospect", "2259904712": "Subscriber", "2261180638": "Lead", "4588753129": "MQL",
    "2259904715": "Unqualified", "2261180639": "SQL", "2261180640": "Opportunity", "2261180641": "Customer",
    "2595963108": "Lost", "2261180642": "Churned",
  },
  gtm_icp_tier: { tier_1: "Tier 1", tier_2: "Tier 2", tier_3: "Tier 3", disqualified: "Disqualified" },
  gtm_contact_priority: { high: "High", medium: "Medium", low: "Low", skip: "Skip" },
  gtm_email_status: { valid: "Valid", catch_all: "Catch-all", invalid: "Invalid", unknown: "Unknown" },
  phone_number_status: {
    "Wrong Number": "Wrong Number", "No answer": "No answer", Correct: "Correct",
    Updated: "Updated", Pending: "Pending", Exhausted: "Exhausted",
  },
  contact_source: { "Inbound Marketing": "Inbound Marketing", "SDR Outbound": "SDR Outbound", "Sales Generated": "Sales Generated" },
  hs_meeting_outcome: { SCHEDULED: "Scheduled", COMPLETED: "Completed", CANCELED: "Canceled", NO_SHOW: "No show", RESCHEDULED: "Rescheduled" },
  hs_meeting_source: { BIDIRECTIONAL_API: "Meeting created on calendar from CRM", BIDIRECTIONAL_SYNC: "Meeting synced from calendar to CRM", MEETINGS_PUBLIC: "Meetings (Public)", MEETINGS_EMBEDDED: "Meetings (Embedded)", CRM_UI: "CRM UI" },
  hs_task_status: { NOT_STARTED: "Not Started", IN_PROGRESS: "In Progress", WAITING: "Waiting", DEFERRED: "Deferred", COMPLETED: "Completed" },
  hs_task_priority: { NONE: "None", LOW: "Low", MEDIUM: "Medium", HIGH: "High" },
};

function value(record: HubSpotRecord, key: string) {
  return record.properties[key]?.trim() ?? "";
}

function pretty(raw: string) {
  if (!raw) return "Unknown";
  return raw
    .replace(/[_-]+/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function compactText(raw: string, maxLength = 180) {
  const normalized = raw.replace(/\s+/g, " ").trim();
  if (!normalized) return "No message body";
  return normalized.length > maxLength ? normalized.slice(0, maxLength - 1) + "…" : normalized;
}

function number(raw: string) {
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function contactPhone(record: HubSpotRecord | undefined) {
  if (!record) return "";
  return value(record, "whatsapp_number")
    || value(record, "hs_whatsapp_phone_number")
    || value(record, "whatsapp_phone_number")
    || value(record, "mobilephone")
    || value(record, "phone");
}

function isBetween(raw: string, from: string, to: string) {
  if (!raw) return false;
  const timestamp = new Date(raw).getTime();
  return timestamp >= new Date(`${from}T00:00:00+03:00`).getTime() && timestamp <= new Date(`${to}T23:59:59.999+03:00`).getTime();
}

function localParts(raw: string) {
  if (!raw) return { day: "", hour: "" };
  const parts = activityDateTimeFormatter.formatToParts(new Date(raw));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return { day: `${part("year")}-${part("month")}-${part("day")}`, hour: part("hour") };
}

function localDay(raw: string) {
  return localParts(raw).day;
}

function eachDay(from: string, to: string) {
  const days: string[] = [];
  const cursor = new Date(`${from}T12:00:00Z`);
  const end = new Date(`${to}T12:00:00Z`);
  while (cursor <= end && days.length < 370) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

function countBy(records: HubSpotRecord[], getter: (record: HubSpotRecord) => string, labels: Record<string, string> = {}): ChartDatum[] {
  const counts = new Map<string, number>();
  for (const record of records) {
    const raw = getter(record) || "Unknown";
    const label = labels[raw] ?? pretty(raw);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()].map(([name, count]) => ({ name, value: count })).sort((a, b) => b.value - a.value);
}

function propertyOptions(definitions: HubSpotPropertyDefinition[], propertyName: string) {
  return {
    ...(HUBSPOT_LABEL_FALLBACKS[propertyName] ?? {}),
    ...Object.fromEntries(
    (definitions.find((definition) => definition.name === propertyName)?.options ?? [])
      .filter((option) => !option.hidden)
      .map((option) => [option.value, option.label]),
    ),
  };
}

function displayValue(raw: string, labels: Record<string, string>) {
  return labels[raw] ?? pretty(raw);
}

function uniqueOptions(records: HubSpotRecord[], key: string, labels: Record<string, string> = {}): LabelOption[] {
  return [...new Set(records.map((record) => value(record, key)).filter(Boolean))]
    .map((item) => ({ value: item, label: labels[item] ?? pretty(item) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function uniqueCountryOptions(records: HubSpotRecord[]): LabelOption[] {
  return [...new Set(records.map((record) => normalizeCountry(value(record, "country"))).filter(Boolean))]
    .map((country) => ({ value: country, label: country }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function completeness(key: string, label: string, records: HubSpotRecord[], predicate?: (record: HubSpotRecord) => boolean): QualityMetric {
  const complete = records.filter((record) => (predicate ? predicate(record) : Boolean(value(record, key)))).length;
  return { key, label, complete, total: records.length, rate: records.length ? Math.round((complete / records.length) * 1000) / 10 : 0 };
}

function filterAssociated(records: HubSpotRecord[], map: Map<string, string[]>, selectedIds: Set<string>, enabled: boolean) {
  if (!enabled) return records;
  return records.filter((record) => (map.get(record.id) ?? []).some((contactId) => selectedIds.has(contactId)));
}

function dedupeMeetings(meetings: HubSpotRecord[], associations: Map<string, string[]>) {
  const groups = new Map<string, HubSpotRecord[]>();
  for (const meeting of meetings) {
    const timestamp = value(meeting, "hs_meeting_start_time") || value(meeting, "hs_timestamp") || value(meeting, "hs_createdate");
    const { day, hour } = localParts(timestamp);
    const contactKey = (associations.get(meeting.id) ?? []).sort().join(",");
    const title = value(meeting, "hs_meeting_title").toLowerCase().replace(/\s+/g, " ").slice(0, 80);
    const key = contactKey ? `${contactKey}|${day}|${hour}` : `${title || meeting.id}|${day}|${hour}`;
    groups.set(key, [...(groups.get(key) ?? []), meeting]);
  }

  return [...groups.values()].map((records) => {
    const booking = records.find((record) => BOOKING_MEETING_SOURCES.has(value(record, "hs_meeting_source"))) ?? records[0];
    const outcome = OUTCOME_PRIORITY.find((candidate) => records.some((record) => value(record, "hs_meeting_outcome") === candidate)) ?? "UNKNOWN";
    return {
      records,
      booking,
      outcome,
      ownerId: value(booking, "hubspot_owner_id"),
      source: value(booking, "hs_meeting_source") || "CRM_UI",
      createdAt: value(booking, "hs_createdate") || value(booking, "hs_timestamp"),
      startAt: value(booking, "hs_meeting_start_time") || value(booking, "hs_timestamp"),
      contactIds: associations.get(booking.id) ?? [],
    };
  });
}

async function optional<T>(label: string, warnings: string[], action: () => Promise<T>, fallback: T) {
  try {
    return await action();
  } catch (error) {
    warnings.push(`${label}: ${error instanceof Error ? error.message : "unavailable"}`);
    return fallback;
  }
}

function activityFilters(ownerId: string, dateProperty: string, from: string, to: string, ownerProperty = "hubspot_owner_id"): SearchFilter[] {
  return [
    { propertyName: ownerProperty, operator: "EQ", value: ownerId },
    { propertyName: dateProperty, operator: "GTE", value: `${from}T00:00:00+03:00` },
    { propertyName: dateProperty, operator: "LTE", value: `${to}T23:59:59.999+03:00` },
  ];
}

export async function buildDashboard(filters: DashboardFilters): Promise<DashboardData> {
  const warnings: string[] = [];
  const [reportingOwners, availableContactProperties] = await Promise.all([
    optional("Owners", warnings, () => listOwners(), [] as HubSpotOwner[]),
    optional("LinkedIn property discovery", warnings, () => availablePropertyNames("contacts"), new Set<string>()),
  ]);
  const linkedInProperties = CONTACT_LINKEDIN_PROPERTIES.filter((field) => field === "gtm_linkedin_url" || availableContactProperties.has(field));
  const contactProperties = [...new Set([...CONTACT_PROPERTIES, ...linkedInProperties])];
  const creatorId = meetingCreatorId(reportingOwners, filters.ownerId);
  const ownerScope = reportingOwnerScope(filters.ownerId, creatorId);
  if (!ownerScope.meetingOwner) warnings.push("Meeting creator mapping unavailable; meeting totals are incomplete.");
  const cohortFilterEnabled = Boolean(filters.country || filters.originalSource || filters.latestSource || filters.tier || filters.persona);

  const [
    allContacts,
    callsRaw,
    fetchedMeetings,
    tasksDueRaw,
    tasksCompletedRaw,
    emailsRaw,
    fetchedCommunications,
    owners,
    stageLabels,
    contactDefinitions,
    meetingDefinitions,
    taskDefinitions,
    ...openTaskGroups
  ] = await Promise.all([
    searchAll("contacts", contactProperties, [{ propertyName: ownerScope.contactProperty, operator: "EQ", value: filters.ownerId }], ["createdate"]),
    optional("Calls", warnings, () => searchAll("calls", CALL_PROPERTIES, activityFilters(filters.ownerId, "hs_timestamp", filters.from, filters.to), ["hs_timestamp"]), []),
    optional("Meetings", warnings, async () => {
      if (!ownerScope.meetingOwner) return null;
      const groups = await Promise.all(["hs_createdate", "hs_meeting_start_time"].map(dateProperty => searchAll("meetings", MEETING_PROPERTIES, activityFilters(ownerScope.meetingOwner!, dateProperty, filters.from, filters.to, ownerScope.meetingProperty), [dateProperty])));
      return [...new Map(groups.flat().map(record => [record.id, record])).values()];
    }, null),
    optional("Tasks due", warnings, () => searchAll("tasks", TASK_PROPERTIES, activityFilters(filters.ownerId, "hs_timestamp", filters.from, filters.to), ["hs_timestamp"]), []),
    optional("Tasks completed", warnings, () => searchAll("tasks", TASK_PROPERTIES, activityFilters(filters.ownerId, "hs_task_completion_date", filters.from, filters.to), ["hs_task_completion_date"]), []),
    optional("Emails", warnings, () => searchAll("emails", EMAIL_PROPERTIES, activityFilters(filters.ownerId, "hs_timestamp", filters.from, filters.to), ["hs_timestamp"]), []),
    optional("Communications", warnings, () => searchAll("communications", COMMUNICATION_PROPERTIES, [
      ...activityFilters(filters.ownerId, "hs_timestamp", filters.from, filters.to),
      { propertyName: "hs_communication_channel_type", operator: "IN", values: REPORTED_COMMUNICATION_CHANNELS },
    ], ["hs_timestamp"]), null),
    Promise.resolve(reportingOwners),
    optional("Deal stages", warnings, () => listDealStages(), new Map<string, string>()),
    optional("Contact property labels", warnings, () => getPropertyDefinitions("contacts", [
      "hs_analytics_source", "hs_latest_source", "hs_object_source_label", "hs_lead_status",
      "lifecyclestage", "contact_source", "gtm_icp_tier", "gtm_persona", "gtm_contact_priority",
      "gtm_email_status", "phone_number_status",
    ]), [] as HubSpotPropertyDefinition[]),
    optional("Meeting property labels", warnings, () => getPropertyDefinitions("meetings", [
      "hs_meeting_outcome", "hs_meeting_source",
    ]), [] as HubSpotPropertyDefinition[]),
    optional("Task property labels", warnings, () => getPropertyDefinitions("tasks", ["hs_task_status", "hs_task_priority"]), [] as HubSpotPropertyDefinition[]),
    ...OPEN_TASK_STATUSES.map((status) =>
      optional(`Open tasks (${status})`, warnings, () => searchAll("tasks", TASK_PROPERTIES, [
        { propertyName: "hubspot_owner_id", operator: "EQ", value: filters.ownerId },
        { propertyName: "hs_task_status", operator: "EQ", value: status },
      ]), []),
    ),
  ]);

  const originalSourceLabels = propertyOptions(contactDefinitions, "hs_analytics_source");
  const latestSourceLabels = propertyOptions(contactDefinitions, "hs_latest_source");
  const recordSourceLabels = propertyOptions(contactDefinitions, "hs_object_source_label");
  const leadStatusLabels = propertyOptions(contactDefinitions, "hs_lead_status");
  const lifecycleStageLabels = propertyOptions(contactDefinitions, "lifecyclestage");
  const contactSourceLabels = propertyOptions(contactDefinitions, "contact_source");
  const tierLabels = propertyOptions(contactDefinitions, "gtm_icp_tier");
  const personaLabels = propertyOptions(contactDefinitions, "gtm_persona");
  const contactPriorityLabels = propertyOptions(contactDefinitions, "gtm_contact_priority");
  const emailStatusLabels = propertyOptions(contactDefinitions, "gtm_email_status");
  const phoneStatusLabels = propertyOptions(contactDefinitions, "phone_number_status");
  const meetingOutcomeLabels = propertyOptions(meetingDefinitions, "hs_meeting_outcome");
  const meetingSourceLabels = propertyOptions(meetingDefinitions, "hs_meeting_source");
  const taskStatusLabels = propertyOptions(taskDefinitions, "hs_task_status");
  const taskPriorityLabels = propertyOptions(taskDefinitions, "hs_task_priority");

  const selectedContacts = allContacts.filter((contact) => {
    if (filters.country && normalizeCountry(value(contact, "country")) !== normalizeCountry(filters.country)) return false;
    if (filters.originalSource && value(contact, "hs_analytics_source") !== filters.originalSource) return false;
    if (filters.latestSource && value(contact, "hs_latest_source") !== filters.latestSource) return false;
    if (filters.tier && value(contact, "gtm_icp_tier") !== filters.tier) return false;
    if (filters.persona && value(contact, "gtm_persona") !== filters.persona) return false;
    return true;
  });
  const selectedIds = new Set(selectedContacts.map((contact) => contact.id));
  const communicationRecords = [...new Map((fetchedCommunications ?? []).filter(record =>
    !record.archived && REPORTED_COMMUNICATION_CHANNELS.includes(value(record, "hs_communication_channel_type"))
      && value(record, "hubspot_owner_id") === filters.ownerId
      && isBetween(value(record, "hs_timestamp"), filters.from, filters.to),
  ).map(record => [record.id, record])).values()];

  const meetingsRaw = fetchedMeetings ?? [];
  const [callContacts, fetchedMeetingContacts, taskContacts, emailContacts, fetchedCommunicationContacts, contactDeals] = await Promise.all([
    optional("Call associations", warnings, () => readAssociations("calls", "contacts", callsRaw.map((record) => record.id)), new Map<string, string[]>()),
    optional("Meeting associations", warnings, () => readAssociations("meetings", "contacts", meetingsRaw.map((record) => record.id)), null),
    optional("Task associations", warnings, () => readAssociations("tasks", "contacts", [...tasksDueRaw, ...tasksCompletedRaw, ...openTaskGroups.flat()].map((record) => record.id)), new Map<string, string[]>()),
    optional("Email associations", warnings, () => readAssociations("emails", "contacts", emailsRaw.map((record) => record.id)), new Map<string, string[]>()),
    optional("Communication associations", warnings, () => readAssociations("communications", "contacts", communicationRecords.map(record => record.id)), null),
    optional("Deal associations", warnings, () => readAssociations("contacts", "deals", selectedContacts.map((record) => record.id)), new Map<string, string[]>()),
  ]);

  const calls = filterAssociated(callsRaw, callContacts, selectedIds, cohortFilterEnabled);
  const meetingContacts = fetchedMeetingContacts ?? new Map<string, string[]>();
  const meetings = filterAssociated(meetingsRaw, meetingContacts, selectedIds, cohortFilterEnabled);
  const tasksDue = filterAssociated(tasksDueRaw, taskContacts, selectedIds, cohortFilterEnabled);
  const tasksCompleted = filterAssociated(tasksCompletedRaw, taskContacts, selectedIds, cohortFilterEnabled).filter((task) => value(task, "hs_task_status") === "COMPLETED");
  const openTasks = filterAssociated(openTaskGroups.flat(), taskContacts, selectedIds, cohortFilterEnabled);
  const emails = filterAssociated(emailsRaw, emailContacts, selectedIds, cohortFilterEnabled);
  const communicationContacts = fetchedCommunicationContacts ?? new Map<string, string[]>();
  const communicationCoverage = fetchedCommunications !== null && fetchedCommunicationContacts !== null;
  const communications = filterAssociated(communicationRecords, communicationContacts, selectedIds, cohortFilterEnabled);
  const whatsAppMessages = communications.filter(message => value(message, "hs_communication_channel_type") === "WHATS_APP");
  const linkedinMessages = communications.filter(message => value(message, "hs_communication_channel_type") === "LINKEDIN_MESSAGE");

  const companyContactCounts = new Map<string, number>();
  for (const contact of selectedContacts) {
    const companyId = value(contact, "company_id");
    if (companyId) companyContactCounts.set(companyId, (companyContactCounts.get(companyId) ?? 0) + 1);
  }
  const companyIds = [...companyContactCounts.keys()];
  const dealIds = [...new Set([...contactDeals.values()].flat())];
  // Tasks may belong to this owner while their associated contact belongs to a
  // different portfolio. Hydrate only those missing task contacts in batches;
  // this does not add them to the reporting cohort or change any totals.
  const knownContactIds = new Set(allContacts.map((contact) => contact.id));
  const taskContactIds = [...new Set([...tasksDue, ...tasksCompleted, ...openTasks].flatMap((task) => taskContacts.get(task.id) ?? []))];
  const missingTaskContactIds = taskContactIds.filter((id) => !knownContactIds.has(id));
  const [companiesRaw, dealsRaw, taskActionContacts] = await Promise.all([
    optional("Companies", warnings, () => batchRead("companies", companyIds, COMPANY_PROPERTIES), []),
    optional("Deals", warnings, async () => {
      if (!ownerScope.isRm) return batchRead("deals", dealIds, DEAL_PROPERTIES);
      const owned = await searchAll("deals", DEAL_PROPERTIES, [{ propertyName: "hubspot_owner_id", operator: "EQ", value: filters.ownerId }]);
      return cohortFilterEnabled ? owned.filter(deal => dealIds.includes(deal.id)) : owned;
    }, []),
    optional("Task contact actions", warnings, () => batchRead("contacts", missingTaskContactIds, [
      "firstname", "lastname", "phone", "mobilephone", "whatsapp_number", "hs_whatsapp_phone_number", "whatsapp_phone_number", ...linkedInProperties,
    ]), []),
  ]);

  const ownerMap = new Map(owners.map((owner) => [owner.id, owner.name]));
  const ownerName = ownerMap.get(filters.ownerId) ?? (filters.ownerId === "31644369" ? "Marita Chedid" : filters.ownerId);
  const actionContacts = [...allContacts, ...taskActionContacts];
  const contactNameMap = new Map(actionContacts.map((contact) => [
    contact.id,
    [value(contact, "firstname"), value(contact, "lastname")].filter(Boolean).join(" ") || "Unnamed contact",
  ]));
  const contactRecordMap = new Map(actionContacts.map((contact) => [contact.id, contact]));
  const activityContact = (contactIds: string[], fallbackType: "call" | "meeting" | "task" | "email" | "communication") => {
    const contactId = contactIds.find((id) => selectedIds.has(id)) ?? contactIds[0];
    if (!contactId) {
      return {
        relatedContactId: undefined,
        relatedContactName: undefined,
        relatedContactUrl: undefined,
        url: hubspotListUrl(fallbackType),
      };
    }
    const contactUrl = hubspotRecordUrl("contact", contactId);
    return {
      relatedContactId: contactId,
      relatedContactName: contactNameMap.get(contactId) ?? `Contact #${contactId}`,
      relatedContactUrl: contactUrl,
      relatedContactHasPhone: Boolean(contactPhone(contactRecordMap.get(contactId))),
      relatedContactLinkedinUrl: contactLinkedInProfile(contactRecordMap.get(contactId)?.properties),
      url: contactUrl,
    };
  };
  const allMeetingGroups = dedupeMeetings(meetings, meetingContacts);
  const meetingContactRecords = new Map(allContacts.map(contact => [contact.id, contact]));
  const missingMeetingContactIds = [...new Set(allMeetingGroups.flatMap(meeting => meeting.contactIds))].filter(id => !meetingContactRecords.has(id));
  const extraMeetingContacts = await optional("Meeting classification", warnings, () => batchRead("contacts", missingMeetingContactIds, ["contact_source", "lead_source"]), []);
  for (const contact of extraMeetingContacts) meetingContactRecords.set(contact.id, contact);
  const meetingFacts = allMeetingGroups.map(meeting => {
    const motions = [...new Set(meeting.contactIds.map(id => { const contact = meetingContactRecords.get(id); return contact ? acquisitionMotion(value(contact, "contact_source"), value(contact, "lead_source")) : "Unknown"; }))];
    return { ...meeting, motion: motions.length === 1 ? motions[0] : "Unknown" as const };
  });
  const meetingSummary = meetingPerformance(meetingFacts, filters.from, filters.to, new Date(), HUBSPOT_TIMEZONE);
  const meetingGroups = allMeetingGroups.filter(meeting => isBetween(meeting.createdAt, filters.from, filters.to) && new Date(meeting.createdAt).getTime() <= Date.now() && (!meeting.startAt || new Date(meeting.createdAt) <= new Date(meeting.startAt)));
  const connectedCalls = calls.filter((call) => value(call, "hs_call_disposition") === CONNECTED_CALL_DISPOSITION);
  const outgoingEmails = emails.filter(email => OUTGOING_EMAIL_DIRECTIONS.has(value(email, "hs_email_direction").toUpperCase()));
  const emailReplies = outgoingEmails.filter((email) => number(value(email, "hs_email_reply_count")) > 0).length;
  const newContacts = selectedContacts.filter((contact) => isBetween(value(contact, "createdate"), filters.from, filters.to));
  const sourceContacts = newContacts.length ? newContacts : selectedContacts;
  const integrationContacts = sourceContacts.filter((contact) => value(contact, "hs_object_source_label") === "INTEGRATION");
  const extensiveLighterContacts = integrationContacts.filter((contact) =>
    value(contact, "hs_object_source_detail_1").toLowerCase() === "extensive-lighter",
  );
  const formContacts = sourceContacts.filter((contact) => value(contact, "hs_object_source_label") === "FORM");
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 86_400_000);
  const todayDay = localDay(now.toISOString());
  const tomorrowDay = localDay(tomorrow.toISOString());
  const overdueTasks = openTasks.filter((task) => value(task, "hs_timestamp") && new Date(value(task, "hs_timestamp")) < now).length;
  const dueToday = openTasks.filter((task) => localDay(value(task, "hs_timestamp")) === todayDay).length;
  const dueTomorrow = openTasks.filter((task) => localDay(value(task, "hs_timestamp")) === tomorrowDay).length;
  const highPriorityOpenTasks = openTasks.filter((task) => value(task, "hs_task_priority") === "HIGH").length;
  const completedMeetings = meetingSummary.held;
  const openDeals = dealsRaw.filter((deal) => value(deal, "hs_is_closed") !== "true");
  const openDealIds = new Set(openDeals.map((deal) => deal.id));
  const dealsCreated = dealsRaw.filter((deal) => isBetween(value(deal, "createdate"), filters.from, filters.to));
  const untouchedContacts = selectedContacts.filter((contact) => !value(contact, "notes_last_contacted")).length;
  const untouchedCutoff = now.getTime() - 86_400_000;
  const untouchedOver24h = selectedContacts.filter((contact) =>
    !value(contact, "notes_last_contacted") && new Date(value(contact, "createdate")).getTime() < untouchedCutoff,
  ).length;
  const nextActivityCount = selectedContacts.filter((contact) => Boolean(value(contact, "notes_next_activity_date"))).length;
  const noNextActivity = selectedContacts.length - nextActivityCount;
  const responseCohort = newContacts.filter(contact => acquisitionMotion(value(contact, "contact_source"), value(contact, "lead_source")) === "Inbound");
  const leadResponseTimes = responseCohort
    .map((contact) => responseMilliseconds(value(contact, "hs_time_to_first_engagement")))
    .filter((item): item is number => item !== null)
    .sort((a, b) => a - b);
  const leadResponseCoverage = responseCohort.length ? Math.round((leadResponseTimes.length / responseCohort.length) * 1000) / 10 : 0;
  const medianResponseMilliseconds = leadResponseTimes.length
    ? (leadResponseTimes[Math.floor((leadResponseTimes.length - 1) / 2)] + leadResponseTimes[Math.floor(leadResponseTimes.length / 2)]) / 2
    : 0;
  const medianLeadResponseHours = Math.round((medianResponseMilliseconds / 3_600_000) * 10) / 10;
  const taskDueBucket = (task: HubSpotRecord) => {
    const day = localDay(value(task, "hs_timestamp"));
    if (!day) return "No due date";
    if (day < todayDay) return "Overdue before today";
    if (day === todayDay) return "Due today";
    if (day === tomorrowDay) return "Due tomorrow";
    return "Future";
  };
  const taskDueBuckets: ChartDatum[] = [
    { name: "Overdue before today", value: openTasks.filter((task) => taskDueBucket(task) === "Overdue before today").length },
    { name: "Due today", value: dueToday },
    { name: "Due tomorrow", value: dueTomorrow },
    { name: "Future", value: openTasks.filter((task) => taskDueBucket(task) === "Future").length },
    { name: "No due date", value: openTasks.filter((task) => taskDueBucket(task) === "No due date").length },
  ].filter((item) => item.value > 0);

  const dailyMap = new Map<string, DailyActivityDatum>(eachDay(filters.from, filters.to).map((date) => [date, {
    date, calls: 0, connected: 0, tasksCompleted: 0, tasksDue: 0, meetingsBooked: 0, emailsSent: 0, whatsAppMessages: 0,
    ...(communicationCoverage ? { linkedinMessages: 0 } : {}),
  }]));
  for (const call of calls) {
    const day = localDay(value(call, "hs_timestamp"));
    const datum = dailyMap.get(day);
    if (datum) { datum.calls += 1; if (value(call, "hs_call_disposition") === CONNECTED_CALL_DISPOSITION) datum.connected += 1; }
  }
  for (const task of tasksDue) { const datum = dailyMap.get(localDay(value(task, "hs_timestamp"))); if (datum) datum.tasksDue += 1; }
  for (const task of tasksCompleted) { const datum = dailyMap.get(localDay(value(task, "hs_task_completion_date"))); if (datum) datum.tasksCompleted += 1; }
  for (const meeting of meetingGroups) { const datum = dailyMap.get(localDay(meeting.createdAt)); if (datum) datum.meetingsBooked += 1; }
  for (const email of outgoingEmails) { const datum = dailyMap.get(localDay(value(email, "hs_timestamp"))); if (datum) datum.emailsSent += 1; }
  for (const message of whatsAppMessages) { const datum = dailyMap.get(localDay(value(message, "hs_timestamp"))); if (datum) datum.whatsAppMessages += 1; }
  for (const message of linkedinMessages) {
    const datum = dailyMap.get(localDay(value(message, "hs_timestamp")));
    if (datum?.linkedinMessages !== undefined) datum.linkedinMessages++;
  }

  const quality: QualityMetric[] = [
    completeness("email", "Email coverage", selectedContacts),
    completeness("gtm_email_status", "Verified email", selectedContacts, (contact) => verifiedEmailStatus(value(contact, "gtm_email_status"))),
    completeness("phone", "Phone coverage", selectedContacts, (contact) => Boolean(contactPhone(contact))),
    completeness("phone_number_status", "Tested phone", selectedContacts, (contact) => testedPhoneStatus(value(contact, "phone_number_status"))),
    completeness("gtm_linkedin_url", "LinkedIn coverage", selectedContacts, (contact) => Boolean(contactLinkedInProfile(contact.properties))),
    completeness("company_id", "Company association", selectedContacts),
    completeness("country", "Country coverage", selectedContacts),
    completeness("hs_analytics_source", "Original source coverage", selectedContacts),
    completeness("gtm_icp_tier", "ICP tier coverage", selectedContacts),
    completeness("signalhire_match_status", "SignalHire enrichment", selectedContacts),
    completeness("hs_time_to_first_engagement", "Lead response time coverage", responseCohort, (contact) => responseMilliseconds(value(contact, "hs_time_to_first_engagement")) !== null),
  ];

  const connectedContactIds = new Set(connectedCalls.flatMap((call) => callContacts.get(call.id) ?? []).filter((id) => selectedIds.has(id)));
  const meetingContactIds = new Set(meetingGroups.flatMap((meeting) => meeting.contactIds).filter((id) => selectedIds.has(id)));
  const dealContactIds = new Map<string, string[]>();
  for (const [contactId, associatedDealIds] of contactDeals) {
    for (const dealId of associatedDealIds) {
      const items = dealContactIds.get(dealId) ?? [];
      items.push(contactId);
      dealContactIds.set(dealId, items);
    }
  }
  const intelligence = calculateGtmIntelligenceSignals({
    contacts: selectedContacts.map((contact) => {
      const response = responseMilliseconds(value(contact, "hs_time_to_first_engagement"));
      return {
        id: contact.id,
        acquisitionMotion: acquisitionMotion(value(contact, "contact_source"), value(contact, "lead_source")),
        companyId: value(contact, "company_id"),
        createdAt: value(contact, "createdate"),
        lastSalesActivityAt: value(contact, "hs_last_sales_activity_timestamp"),
        nextActivityAt: value(contact, "notes_next_activity_date"),
        firstEngagementMs: response,
        hasPhone: Boolean(contactPhone(contact)),
        hasEmail: Boolean(value(contact, "email")),
        hasLinkedIn: Boolean(contactLinkedInProfile(contact.properties)),
      };
    }),
    deals: dealsRaw.map((deal) => ({
      id: deal.id,
      contactIds: dealContactIds.get(deal.id) ?? [],
      createdAt: value(deal, "createdate"),
      closeDate: value(deal, "closedate"),
      nextActivityAt: value(deal, "notes_next_activity_date"),
      isOpen: value(deal, "hs_is_closed") !== "true",
    })),
    meetings: allMeetingGroups.map((meeting) => ({
      id: meeting.booking.id,
      contactIds: meeting.contactIds.filter((contactId) => selectedIds.has(contactId)),
      createdAt: meeting.createdAt,
      startAt: meeting.startAt,
      endAt: value(meeting.booking, "hs_meeting_end_time") || meeting.startAt,
      outcome: meeting.outcome,
    })),
    activities: [
      ...calls.map((call) => ({
        id: call.id,
        contactIds: (callContacts.get(call.id) ?? []).filter((contactId) => selectedIds.has(contactId)),
        occurredAt: value(call, "hs_timestamp"),
        kind: "call" as const,
        connected: value(call, "hs_call_disposition") === CONNECTED_CALL_DISPOSITION,
      })),
      ...outgoingEmails.map((email) => ({
        id: email.id,
        contactIds: (emailContacts.get(email.id) ?? []).filter((contactId) => selectedIds.has(contactId)),
        occurredAt: value(email, "hs_timestamp"),
        kind: "email" as const,
        emailOpenCount: number(value(email, "hs_email_open_count")),
        emailClickCount: number(value(email, "hs_email_click_count")),
        emailReplyCount: number(value(email, "hs_email_reply_count")),
      })),
      ...whatsAppMessages.map((message) => ({
        id: message.id,
        contactIds: (communicationContacts.get(message.id) ?? []).filter((contactId) => selectedIds.has(contactId)),
        occurredAt: value(message, "hs_timestamp"),
        kind: "whatsapp" as const,
      })),
      ...meetingGroups.map((meeting) => ({
        id: meeting.booking.id,
        contactIds: meeting.contactIds.filter((contactId) => selectedIds.has(contactId)),
        occurredAt: meeting.startAt,
        kind: "meeting" as const,
      })),
    ],
    from: filters.from,
    to: filters.to,
    now,
  });
  const priorityContacts: ContactRow[] = selectedContacts.map((contact) => {
    const tier = value(contact, "gtm_icp_tier");
    const icpScore = number(value(contact, "gtm_icp_score"));
    const lastContacted = value(contact, "notes_last_contacted");
    const nextActivity = value(contact, "notes_next_activity_date");
    const emailStatus = value(contact, "gtm_email_status");
    const phoneStatus = value(contact, "phone_number_status");
    const contactPriority = value(contact, "gtm_contact_priority");
    let priorityScore = Math.min(icpScore, 100) * 0.3;
    if (/^a$|tier a|tier_1|tier 1|high/i.test(tier)) priorityScore += 30;
    if (contactPriority === "high") priorityScore += 20;
    if (contactPriority === "medium") priorityScore += 10;
    if (contactPriority === "skip") priorityScore -= 30;
    if (!lastContacted) priorityScore += 25;
    if (!nextActivity) priorityScore += 10;
    if (verifiedEmailStatus(emailStatus)) priorityScore += 3;
    if (testedPhoneStatus(phoneStatus)) priorityScore += 2;
    const associatedDealIds = contactDeals.get(contact.id) ?? [];
    const responseMs = responseMilliseconds(value(contact, "hs_time_to_first_engagement"));
    return {
      id: contact.id,
      name: [value(contact, "firstname"), value(contact, "lastname")].filter(Boolean).join(" ") || "Unnamed contact",
      email: value(contact, "email"), phone: contactPhone(contact),
      linkedinUrl: contactLinkedInProfile(contact.properties),
      title: value(contact, "jobtitle"), company: value(contact, "company"), country: normalizeCountry(value(contact, "country")),
      originalSource: displayValue(value(contact, "hs_analytics_source"), originalSourceLabels),
      originalSourceDetail: value(contact, "hs_analytics_source_data_1") || "—",
      latestSource: displayValue(value(contact, "hs_latest_source"), latestSourceLabels),
      latestSourceDetail: value(contact, "hs_latest_source_data_1") || "—",
      recordSource: displayValue(value(contact, "hs_object_source_label"), recordSourceLabels),
      recordSourceDetail: value(contact, "hs_object_source_detail_1") || "—",
      leadSource: value(contact, "lead_source") || "—",
      contactSource: displayValue(value(contact, "contact_source"), contactSourceLabels),
      leadStatus: displayValue(value(contact, "hs_lead_status"), leadStatusLabels),
      lifecycleStage: displayValue(value(contact, "lifecyclestage"), lifecycleStageLabels),
      tier: displayValue(tier, tierLabels), contactPriority: displayValue(contactPriority, contactPriorityLabels),
      persona: displayValue(value(contact, "gtm_persona"), personaLabels),
      emailStatus: displayValue(emailStatus, emailStatusLabels), phoneStatus: displayValue(phoneStatus, phoneStatusLabels),
      createdAt: value(contact, "createdate"), lastContacted, nextActivity,
      leadResponseTimeHours: responseMs !== null
        ? Math.round((responseMs / 3_600_000) * 10) / 10
        : null,
      hasConnectedCall: connectedContactIds.has(contact.id), hasMeeting: meetingContactIds.has(contact.id),
      hasDeal: associatedDealIds.length > 0, hasOpenDeal: associatedDealIds.some((dealId) => openDealIds.has(dealId)),
      qualityIssues: [
        !value(contact, "email") && "email",
        !verifiedEmailStatus(emailStatus) && "gtm_email_status",
        !contactPhone(contact) && "phone",
        !testedPhoneStatus(phoneStatus) && "phone_number_status",
        !contactLinkedInProfile(contact.properties) && "gtm_linkedin_url",
        !value(contact, "company_id") && "company_id",
        !value(contact, "country") && "country",
        !value(contact, "hs_analytics_source") && "hs_analytics_source",
        !value(contact, "gtm_icp_tier") && "gtm_icp_tier",
        !value(contact, "signalhire_match_status") && "signalhire_match_status",
        responseMs === null && "hs_time_to_first_engagement",
      ].filter((item): item is string => Boolean(item)),
      priorityScore: Math.max(0, Math.round(priorityScore)), url: hubspotRecordUrl("contact", contact.id),
      companyUrl: value(contact, "company_id") ? hubspotRecordUrl("company", value(contact, "company_id")) : undefined,
    };
  }).sort((a, b) => b.priorityScore - a.priorityScore);

  const companyRows: CompanyRow[] = companiesRaw.map((company) => ({
    id: company.id, name: value(company, "name") || "Unnamed company", domain: value(company, "domain"),
    country: normalizeCountry(value(company, "gtm_country") || value(company, "country")), industry: value(company, "gtm_industry") || value(company, "industry"),
    employees: value(company, "gtm_employee_count") || value(company, "numberofemployees"), tier: value(company, "company_tier"),
    ats: value(company, "detected_ats") || value(company, "ats_status"), atsCategory: value(company, "ats_category"),
    atsConfidence: value(company, "ats_confidence"), associatedContacts: companyContactCounts.get(company.id) ?? 0,
    url: hubspotRecordUrl("company", company.id),
  })).sort((a, b) => b.associatedContacts - a.associatedContacts);

  const dealRows: DealRow[] = dealsRaw.map((deal) => ({
    id: deal.id, name: value(deal, "dealname") || "Unnamed deal", stage: stageLabels.get(value(deal, "dealstage")) ?? pretty(value(deal, "dealstage")),
    owner: ownerMap.get(value(deal, "hubspot_owner_id")) ?? value(deal, "hubspot_owner_id"),
    amount: number(value(deal, "amount_in_home_currency") || value(deal, "amount")), createdAt: value(deal, "createdate"),
    closeDate: value(deal, "closedate"), isOpen: value(deal, "hs_is_closed") !== "true",
    url: hubspotRecordUrl("deal", deal.id),
  })).sort((a, b) => b.amount - a.amount);

  const taskRecords = [...new Map(
    [...tasksDue, ...tasksCompleted, ...openTasks].map((task) => [task.id, task]),
  ).values()];
  // Use each CRM record's own creation timestamp and identity before legacy booking/outcome grouping.
  const hubspotMeetingCreatedEvidence = fetchedMeetings !== null && fetchedMeetingContacts !== null
    ? meetings.flatMap<ActivityRow>(meeting => {
      const createdAt = value(meeting, "hs_createdate");
      if (meeting.archived || value(meeting, ownerScope.meetingProperty) !== ownerScope.meetingOwner
        || !isBetween(createdAt, filters.from, filters.to)) return [];
      return [{
        id: meeting.id,
        type: "Meeting",
        subject: value(meeting, "hs_meeting_title") || "Meeting",
        status: "Created",
        detail: "",
        assignedTo: ownerMap.get(value(meeting, "hubspot_owner_id")) ?? ownerName,
        occurredAt: value(meeting, "hs_meeting_start_time") || value(meeting, "hs_timestamp") || createdAt,
        metricAt: createdAt,
        dueAt: "", dueBucket: "", isOpen: false, isHighPriority: false,
        opened: false, clicked: false, replied: false,
        ...activityContact(meetingContacts.get(meeting.id) ?? [], "meeting"),
      }];
    }) : undefined;
  const communicationRow = (message: HubSpotRecord, type: "LinkedIn" | "WhatsApp"): ActivityRow => ({
    id: message.id,
    type,
    subject: `${type} message`,
    status: "Logged",
    detail: type === "WhatsApp" ? compactText(value(message, "hs_communication_body")) : "",
    assignedTo: ownerMap.get(value(message, "hubspot_owner_id")) ?? ownerName,
    occurredAt: value(message, "hs_timestamp"),
    metricAt: value(message, "hs_timestamp"),
    dueAt: "", dueBucket: "", isOpen: false, isHighPriority: false,
    opened: false, clicked: false, replied: false,
    ...activityContact(communicationContacts.get(message.id) ?? [], "communication"),
  });
  const recentActivities: ActivityRow[] = [
    ...calls.map((call): ActivityRow => ({
      id: call.id,
      type: "Call",
      subject: value(call, "hs_call_title") || "Logged call",
      status: CALL_DISPOSITION_LABELS[value(call, "hs_call_disposition")] ?? pretty(value(call, "hs_call_status")),
      detail: CALL_DISPOSITION_LABELS[value(call, "hs_call_disposition")] ?? (value(call, "hs_call_disposition") ? pretty(value(call, "hs_call_disposition")) : "No disposition"),
      assignedTo: ownerMap.get(value(call, "hubspot_owner_id")) ?? ownerName,
      occurredAt: value(call, "hs_timestamp"), metricAt: value(call, "hs_timestamp"), dueAt: "", dueBucket: "", isOpen: false, isHighPriority: false,
      opened: false, clicked: false, replied: false,
      ...activityContact(callContacts.get(call.id) ?? [], "call"),
    })),
    ...allMeetingGroups.map((meeting): ActivityRow => ({
      id: meeting.booking.id,
      bookedInPeriod: meetingGroups.some(group => group.booking.id === meeting.booking.id),
      heldInPeriod: isBetween(meeting.startAt, filters.from, filters.to) && new Date(meeting.startAt) <= now && meeting.outcome === "COMPLETED",
      type: "Meeting",
      subject: value(meeting.booking, "hs_meeting_title") || "Meeting",
      status: displayValue(meeting.outcome, meetingOutcomeLabels),
      detail: displayValue(meeting.source, meetingSourceLabels),
      assignedTo: ownerMap.get(meeting.ownerId) ?? (meeting.ownerId || "Unassigned"),
      occurredAt: meeting.startAt || meeting.createdAt, metricAt: meeting.createdAt, dueAt: "", dueBucket: "",
      isOpen: !["COMPLETED", "CANCELED"].includes(meeting.outcome), isHighPriority: false,
      opened: false, clicked: false, replied: false,
      ...activityContact(meeting.contactIds, "meeting"),
    })),
    ...taskRecords.map((task): ActivityRow => ({
      id: task.id,
      type: "Task",
      subject: value(task, "hs_task_subject") || "Task",
      status: displayValue(value(task, "hs_task_status"), taskStatusLabels),
      detail: displayValue(value(task, "hs_task_priority"), taskPriorityLabels),
      assignedTo: ownerMap.get(value(task, "hubspot_owner_id")) ?? ownerName,
      occurredAt: value(task, "hs_task_completion_date") || value(task, "hs_timestamp") || value(task, "hs_createdate"),
      metricAt: value(task, "hs_task_completion_date") || value(task, "hs_timestamp") || value(task, "hs_createdate"),
      dueAt: value(task, "hs_timestamp"), dueBucket: taskDueBucket(task),
      isOpen: value(task, "hs_task_status") !== "COMPLETED", isHighPriority: value(task, "hs_task_priority") === "HIGH",
      opened: false, clicked: false, replied: false,
      ...activityContact(taskContacts.get(task.id) ?? [], "task"),
    })),
    ...outgoingEmails.map((email): ActivityRow => ({
      id: email.id,
      type: "Email",
      subject: value(email, "hs_email_subject") || "Sales email",
      status: pretty(value(email, "hs_email_status") || "Logged"),
      detail: number(value(email, "hs_email_reply_count")) > 0 ? "Replied" : "No reply",
      assignedTo: ownerMap.get(value(email, "hubspot_owner_id")) ?? ownerName,
      occurredAt: value(email, "hs_timestamp"), metricAt: value(email, "hs_timestamp"), dueAt: "", dueBucket: "", isOpen: false, isHighPriority: false,
      opened: number(value(email, "hs_email_open_count")) > 0,
      clicked: number(value(email, "hs_email_click_count")) > 0,
      replied: number(value(email, "hs_email_reply_count")) > 0,
      ...activityContact(emailContacts.get(email.id) ?? [], "email"),
    })),
    ...whatsAppMessages.map(message => communicationRow(message, "WhatsApp")),
    ...linkedinMessages.map(message => communicationRow(message, "LinkedIn")),
  ].sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());

  const highIcpUntouched = selectedContacts.filter((contact) => /^a$|tier a|tier_1|tier 1|high/i.test(value(contact, "gtm_icp_tier")) && !value(contact, "notes_last_contacted")).length;
  const highPriorityUntouched = selectedContacts.filter((contact) => value(contact, "gtm_contact_priority") === "high" && !value(contact, "notes_last_contacted")).length;
  const wrongPhones = selectedContacts.filter((contact) => /wrong/i.test(value(contact, "phone_number_status"))).length;
  const missingMeetingOutcomes = meetingSummary.missingOutcomes;
  const alertCandidates: AlertItem[] = [
    { id: "due-today", severity: dueToday > 75 ? "critical" : "warning", title: "Tasks due today", detail: "Today’s execution queue needs immediate capacity.", count: dueToday, action: "Open today’s tasks" },
    { id: "high-priority-tasks", severity: highPriorityOpenTasks > 75 ? "critical" : "warning", title: "High-priority open tasks", detail: "Open tasks marked High priority in HubSpot.", count: highPriorityOpenTasks, action: "Open priority queue" },
    { id: "due-tomorrow", severity: dueTomorrow > 75 ? "critical" : "warning", title: "Tasks due tomorrow", detail: "Review capacity and redistribute overloaded days.", count: dueTomorrow, action: "Open task workload" },
    { id: "overdue", severity: overdueTasks ? "critical" : "info", title: "Overdue tasks", detail: "Open tasks with a due date before now.", count: overdueTasks, action: "Clear overdue queue" },
    { id: "untouched-24h", severity: untouchedOver24h ? "critical" : "info", title: "Untouched for more than 24h", detail: "Contacts created over 24 hours ago with no logged contact.", count: untouchedOver24h, action: "Start outreach" },
    { id: "no-next-activity", severity: noNextActivity > 100 ? "warning" : "info", title: "No next activity", detail: "Contacts without a scheduled next activity in HubSpot.", count: noNextActivity, action: "Plan follow-up" },
    { id: "response-time-missing", severity: leadResponseCoverage < 80 ? "warning" : "info", title: "Missing lead response time", detail: `Coverage is ${leadResponseCoverage}% for the reporting cohort.`, count: responseCohort.length - leadResponseTimes.length, action: "Audit activity logging" },
    { id: "high-icp", severity: highIcpUntouched ? "critical" : "info", title: "Tier A untouched", detail: "High-value leads with no logged outreach.", count: highIcpUntouched, action: "Start outreach" },
    { id: "high-priority-untouched", severity: highPriorityUntouched ? "critical" : "info", title: "High-priority untouched", detail: "Contacts marked High priority with no logged outreach.", count: highPriorityUntouched, action: "Start priority outreach" },
    { id: "wrong-phone", severity: wrongPhones ? "warning" : "info", title: "Wrong phone numbers", detail: "Contacts that need SignalHire fallback enrichment.", count: wrongPhones, action: "Run enrichment" },
    { id: "meeting-outcomes", severity: missingMeetingOutcomes ? "warning" : "info", title: "Missing meeting outcomes", detail: "Deduplicated meetings without a final outcome.", count: missingMeetingOutcomes, action: "Update outcomes" },
    { id: "missing-source", severity: "warning", title: "Missing original source", detail: "Contacts without first-touch attribution.", count: selectedContacts.filter((contact) => !value(contact, "hs_analytics_source")).length, action: "Audit imports" },
  ];
  const alerts = alertCandidates.filter((alert) => alert.count > 0);

  const meetingOwnerCounts = new Map<string, number>();
  const meetingOutcomeCounts = new Map<string, number>();
  const meetingSourceCounts = new Map<string, number>();
  for (const meeting of meetingGroups) {
    const assigned = ownerMap.get(meeting.ownerId) ?? (meeting.ownerId || "Unassigned");
    meetingOwnerCounts.set(assigned, (meetingOwnerCounts.get(assigned) ?? 0) + 1);
    const outcome = displayValue(meeting.outcome, meetingOutcomeLabels); meetingOutcomeCounts.set(outcome, (meetingOutcomeCounts.get(outcome) ?? 0) + 1);
    const source = displayValue(meeting.source, meetingSourceLabels); meetingSourceCounts.set(source, (meetingSourceCounts.get(source) ?? 0) + 1);
  }
  const mapToChart = (map: Map<string, number>) => [...map.entries()].map(([name, itemValue]) => ({ name, value: itemValue })).sort((a, b) => b.value - a.value);

  const contactedCount = selectedContacts.filter((contact) => Boolean(value(contact, "notes_last_contacted"))).length;

  return {
    meetingPerformance: meetingSummary,
    meta: {
      generatedAt: now.toISOString(), from: filters.from, to: filters.to, timezone: HUBSPOT_TIMEZONE,
      ownerId: filters.ownerId, ownerName, portalId: HUBSPOT_PORTAL_ID, isDemo: false, warnings,
      hubspotUrls: {
        contacts: hubspotListUrl("contact"), companies: hubspotListUrl("company"), calls: hubspotListUrl("call"),
        meetings: hubspotListUrl("meeting"), tasks: hubspotListUrl("task"), emails: hubspotListUrl("email"),
        communications: hubspotListUrl("communication"), deals: hubspotListUrl("deal"),
      },
    },
    kpis: {
      portfolioContacts: selectedContacts.length, newContacts: newContacts.length, companies: companiesRaw.length,
      calls: calls.length, connectedCalls: connectedCalls.length, connectionRate: calls.length ? Math.round((connectedCalls.length / calls.length) * 1000) / 10 : 0,
      bookedMeetings: meetingGroups.length, completedMeetings, meetingCompletionRate: meetingSummary.attendanceRate,
      openTasks: openTasks.length, overdueTasks, dueToday, dueTomorrow, highPriorityOpenTasks, completedTasks: tasksCompleted.length,
      emailsSent: outgoingEmails.length, emailReplies, emailReplyRate: outgoingEmails.length ? Math.round((emailReplies / outgoingEmails.length) * 1000) / 10 : 0,
      dealsCreated: dealsCreated.length, openDeals: openDeals.length, pipelineValue: openDeals.reduce((sum, deal) => sum + number(value(deal, "amount_in_home_currency") || value(deal, "amount")), 0),
      untouchedContacts, untouchedOver24h, noNextActivity,
      nextActivityCoverage: selectedContacts.length ? Math.round((nextActivityCount / selectedContacts.length) * 1000) / 10 : 0,
      leadResponseCoverage, medianLeadResponseHours,
    },
    dailyActivities: [...dailyMap.values()],
    hubspotMeetingCreatedEvidence,
    funnel: [
      { name: "Portfolio", value: selectedContacts.length }, { name: "Contacted", value: contactedCount },
      { name: "Connected", value: connectedContactIds.size }, { name: "Meeting", value: meetingContactIds.size },
      { name: "Deal", value: selectedContacts.filter(contact => (contactDeals.get(contact.id) ?? []).length > 0).length }, { name: "Open Deal", value: selectedContacts.filter(contact => (contactDeals.get(contact.id) ?? []).some(id => openDealIds.has(id))).length },
    ],
    originalSources: countBy(sourceContacts, (record) => value(record, "hs_analytics_source"), originalSourceLabels),
    latestSources: countBy(sourceContacts, (record) => value(record, "hs_latest_source"), latestSourceLabels),
    recordSources: countBy(sourceContacts, (record) => value(record, "hs_object_source_label"), recordSourceLabels),
    integrationSources: countBy(integrationContacts, (record) => value(record, "hs_object_source_detail_1")),
    sourceAudit: {
      integrationRecords: integrationContacts.length,
      extensiveLighterRecords: extensiveLighterContacts.length,
      formRecords: formContacts.length,
      apiShare: sourceContacts.length ? Math.round((integrationContacts.length / sourceContacts.length) * 1000) / 10 : 0,
    },
    leadStatuses: countBy(selectedContacts, (record) => value(record, "hs_lead_status"), leadStatusLabels),
    lifecycleStages: countBy(selectedContacts, (record) => value(record, "lifecyclestage"), lifecycleStageLabels),
    callOutcomes: countBy(calls, (record) => value(record, "hs_call_disposition"), CALL_DISPOSITION_LABELS),
    meetingOutcomes: mapToChart(meetingOutcomeCounts), meetingOwners: mapToChart(meetingOwnerCounts), meetingSources: mapToChart(meetingSourceCounts),
    taskStatuses: countBy([...openTasks, ...tasksCompleted], (record) => value(record, "hs_task_status"), taskStatusLabels),
    taskDueBuckets,
    emailPerformance: [
      { name: "Sent", value: outgoingEmails.length }, { name: "Opened", value: outgoingEmails.filter((email) => number(value(email, "hs_email_open_count")) > 0).length },
      { name: "Clicked", value: outgoingEmails.filter((email) => number(value(email, "hs_email_click_count")) > 0).length }, { name: "Replied", value: emailReplies },
    ],
    countries: countBy(companiesRaw, (record) => normalizeCountry(value(record, "gtm_country") || value(record, "country"))),
    industries: countBy(companiesRaw, (record) => value(record, "gtm_industry") || value(record, "industry")).slice(0, 15),
    atsPlatforms: countBy(companiesRaw, (record) => value(record, "detected_ats") || value(record, "ats_status")).slice(0, 15),
    dealStages: dealRows.reduce<ChartDatum[]>((acc, deal) => {
      const existing = acc.find((item) => item.name === deal.stage);
      if (existing) { existing.value += 1; existing.amount = (existing.amount ?? 0) + deal.amount; } else acc.push({ name: deal.stage, value: 1, amount: deal.amount });
      return acc;
    }, []).sort((a, b) => b.value - a.value),
    quality, intelligence, alerts, priorityContacts, recentActivities, companies: companyRows, deals: dealRows,
    filterOptions: {
      countries: uniqueCountryOptions(allContacts), originalSources: uniqueOptions(allContacts, "hs_analytics_source", originalSourceLabels),
      latestSources: uniqueOptions(allContacts, "hs_latest_source", latestSourceLabels), tiers: uniqueOptions(allContacts, "gtm_icp_tier", tierLabels),
      personas: uniqueOptions(allContacts, "gtm_persona", personaLabels), owners,
    },
  };
}
