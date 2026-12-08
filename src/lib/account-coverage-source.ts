import { CALL_DISPOSITION_LABELS, HUBSPOT_PORTAL_ID } from "@/lib/config";
import { batchRead, listOwners, readAssociations, searchAll } from "@/lib/hubspot";
import type { HubSpotRecord } from "@/lib/types";

const COMPANY_PROPERTIES = [
  "name", "domain", "country", "gtm_country", "sdr_owner", "notes_last_contacted",
  "num_associated_contacts", "hs_lead_status", "hs_last_logged_call_date",
] as const;
const CONTACT_PROPERTIES = [
  "firstname", "lastname", "jobtitle", "phone", "mobilephone", "email", "hs_email_optout",
  "phone_number_status", "sdr_outreach_outcome", "sdr_followup_signal", "notes_last_contacted",
  "sdr_owner", "hs_email_bounce", "hs_lead_status",
] as const;
const CALL_PROPERTIES = ["hs_timestamp", "hs_call_status", "hs_call_disposition", "hs_call_direction"] as const;
const TASK_PROPERTIES = ["hs_timestamp", "hs_task_subject", "hs_task_status", "hubspot_owner_id"] as const;
const OPEN_TASK_STATUSES = ["NOT_STARTED", "DEFERRED", "IN_PROGRESS", "WAITING"];
const PRIMARY_COMPANY_ASSOCIATION = { complete: true, hubspotDefinedTypeId: 2 } as const;
const COMPLETE_ASSOCIATIONS = { complete: true } as const;
const DEFAULT_REPS = [
  { id: "31644369", name: "Marita Chedid" },
  { id: "37624223", name: "Daniel Beaini" },
];
const FRESH_MS = 5 * 60_000;
const INCOMPLETE_MS = 15_000;
const STALE_MS = 60 * 60_000;

const DISPOSITIONS: Record<string, string> = {
  Busy: "busy",
  Connected: "connected",
  "Left live message": "live_message",
  "Left voicemail": "voicemail",
  "No answer": "no_answer",
  "Wrong number": "wrong_number",
};
const MEETING_BOOKED_DISPOSITION = "2e7360c1-6b71-40e9-ab2b-30ae98a4678c";
const CALL_STATUS_OUTCOMES: Record<string, string> = { BUSY: "busy", NO_ANSWER: "no_answer" };

function value(record: HubSpotRecord, property: string) {
  return String(record.properties[property] ?? "").trim();
}

function dateTime(input: string) {
  if (!input) return "";
  const date = /^\d{13}$/.test(input) ? new Date(Number(input)) : new Date(input);
  return Number.isFinite(date.getTime()) ? date.toISOString() : "";
}

function latestDate(inputs: string[]) {
  return inputs.reduce((latest, input) => input > latest ? input : latest, "");
}

function uniqueIds(...links: Map<string, string[]>[]) {
  return [...new Set(links.flatMap((map) => [...map.values()].flat()))];
}

function byId(records: HubSpotRecord[]) {
  return new Map(records.map((record) => [String(record.id), record]));
}

function hasPhone(contact: HubSpotRecord) {
  if (["Wrong Number", "Exhausted"].includes(value(contact, "phone_number_status"))) return false;
  return ["phone", "mobilephone"].some((field) => value(contact, field).replace(/\D/g, "").length >= 7);
}

function normalizeContact(contact: HubSpotRecord) {
  const firstName = value(contact, "firstname");
  const lastName = value(contact, "lastname");
  return {
    id: String(contact.id),
    name: [firstName, lastName].filter(Boolean).join(" ") || "Unnamed contact",
    title: value(contact, "jobtitle"),
    hasPhone: hasPhone(contact),
    hasEmail: value(contact, "email").includes("@")
      && value(contact, "hs_email_optout") !== "true"
      && !(Number(value(contact, "hs_email_bounce")) > 0),
    lastContacted: dateTime(value(contact, "notes_last_contacted")),
    ownerId: value(contact, "sdr_owner"),
    leadStatus: value(contact, "hs_lead_status"),
    outreachOutcome: value(contact, "sdr_outreach_outcome"),
    followupSignal: value(contact, "sdr_followup_signal"),
  };
}

function normalizeCall(call: HubSpotRecord, contactId: string) {
  const disposition = value(call, "hs_call_disposition");
  const status = value(call, "hs_call_status");
  const outcome = disposition === MEETING_BOOKED_DISPOSITION
    ? "meeting_booked"
    : DISPOSITIONS[CALL_DISPOSITION_LABELS[disposition]] ?? CALL_STATUS_OUTCOMES[status] ?? "unknown";
  return {
    id: String(call.id),
    contactId,
    at: dateTime(value(call, "hs_timestamp")),
    outcome,
    status,
    direction: value(call, "hs_call_direction"),
  };
}

function addLink(map: Map<string, Set<string>>, id: string, targetId: string) {
  const targets = map.get(id) ?? new Set();
  targets.add(targetId);
  map.set(id, targets);
}

async function coverageReps(warnings: string[]) {
  const roster = [...DEFAULT_REPS];
  const thirdId = process.env.SDR_COVERAGE_THIRD_OWNER_ID?.trim();
  if (thirdId && !roster.some(({ id }) => id === thirdId)) {
    const activeOwner = /^\d+$/.test(thirdId)
      ? await listOwners().then((owners) => owners.find(({ id }) => id === thirdId), () => undefined)
      : undefined;
    if (activeOwner) roster.push({ id: activeOwner.id, name: activeOwner.name });
    else warnings.push("The configured third SDR could not be verified as an active HubSpot owner.");
  }
  return roster.map((rep) => ({ ...rep, newLimit: 60, totalLimit: 85 }));
}

async function readContacts(companyIds: string[]) {
  const companyContacts = await readAssociations("companies", "contacts", companyIds, PRIMARY_COMPANY_ASSOCIATION);
  const contactIds = uniqueIds(companyContacts);
  const records = await batchRead("contacts", contactIds, CONTACT_PROPERTIES);
  return {
    companyContacts,
    contactIds,
    contactRecords: byId(records),
    complete: records.length === contactIds.length,
  };
}

async function readCalls(companyIds: string[], contactIds: string[]) {
  const [direct, throughContact] = await Promise.all([
    readAssociations("companies", "calls", companyIds, COMPLETE_ASSOCIATIONS),
    readAssociations("contacts", "calls", contactIds, COMPLETE_ASSOCIATIONS),
  ]);
  const ids = uniqueIds(direct, throughContact);
  const records = byId(await batchRead("calls", ids, CALL_PROPERTIES));
  return { direct, throughContact, records, complete: records.size === ids.length };
}

async function readTasks(companyIds: string[], primaryContacts: Map<string, string[]>, ownerIds: string[]) {
  const linkedContactTasks = readAssociations("companies", "contacts", companyIds, COMPLETE_ASSOCIATIONS)
    .then(async (companyContacts) => ({
      companyContacts,
      tasks: await readAssociations("contacts", "tasks", uniqueIds(companyContacts), COMPLETE_ASSOCIATIONS),
    }));
  const [directResult, contactResult, repResult] = await Promise.allSettled([
    readAssociations("companies", "tasks", companyIds, COMPLETE_ASSOCIATIONS),
    linkedContactTasks,
    searchAll("tasks", TASK_PROPERTIES, [
      { propertyName: "hubspot_owner_id", operator: "IN", values: ownerIds },
      { propertyName: "hs_task_status", operator: "IN", values: OPEN_TASK_STATUSES },
    ], ["hs_object_id"]),
  ]);
  const direct = directResult.status === "fulfilled" ? directResult.value : new Map<string, string[]>();
  const throughContact = contactResult.status === "fulfilled" ? contactResult.value : null;
  const repTasks = repResult.status === "fulfilled" ? repResult.value : [];
  const taskCompanies = new Map<string, Set<string>>();
  const taskContactsByCompany = new Map<string, Map<string, string>>();
  for (const companyId of companyIds) {
    for (const taskId of direct.get(companyId) ?? []) addLink(taskCompanies, taskId, companyId);
    for (const contactId of throughContact?.companyContacts.get(companyId) ?? []) {
      for (const taskId of throughContact?.tasks.get(contactId) ?? []) {
        addLink(taskCompanies, taskId, companyId);
        const contacts = taskContactsByCompany.get(taskId) ?? new Map();
        if (!contacts.has(companyId) || primaryContacts.get(companyId)?.includes(contactId)) contacts.set(companyId, contactId);
        taskContactsByCompany.set(taskId, contacts);
      }
    }
  }

  const repTaskMap = byId(repTasks);
  const additionalIds = [...taskCompanies.keys()].filter((id) => !repTaskMap.has(id));
  const additionalTasks = byId(await batchRead("tasks", additionalIds, TASK_PROPERTIES).catch(() => []));
  const tasks = [];
  for (const [id, record] of [...repTaskMap, ...additionalTasks]) {
    const status = value(record, "hs_task_status");
    if (status === "COMPLETED") continue;
    const accountIds = [...(taskCompanies.get(id) ?? [])].sort();
    const contactLinks = taskContactsByCompany.get(id);
    const primaryCompany = [...(contactLinks ?? [])].find(([companyId, contactId]) => primaryContacts.get(companyId)?.includes(contactId));
    const preferredCompany = primaryCompany?.[0] ?? contactLinks?.keys().next().value;
    const accountId = preferredCompany ?? accountIds[0] ?? "";
    tasks.push({
      id,
      accountId,
      otherAccountIds: accountIds.filter((companyId) => companyId !== accountId),
      contactId: taskContactsByCompany.get(id)?.get(accountId) ?? "",
      ownerId: value(record, "hubspot_owner_id"),
      subject: value(record, "hs_task_subject") || "Untitled follow-up",
      dueAt: dateTime(value(record, "hs_timestamp")),
      status,
    });
  }
  return {
    tasks,
    complete: directResult.status === "fulfilled"
      && contactResult.status === "fulfilled"
      && repResult.status === "fulfilled"
      && additionalTasks.size === additionalIds.length,
  };
}

async function buildCoverageSnapshot() {
  if (HUBSPOT_PORTAL_ID !== "145742477") throw new Error("Account coverage is not configured for this HubSpot portal.");
  const warnings: string[] = [];
  const reps = await coverageReps(warnings);
  const ownerIds = reps.map((rep) => rep.id);
  const companies = await searchAll("companies", COMPANY_PROPERTIES, [
    { propertyName: "sdr_owner", operator: "IN", values: ownerIds },
  ], ["hs_object_id"]);
  const companyIds = companies.map(({ id }) => String(id));
  const contactResult = await readContacts(companyIds).catch(() => null);
  if (!contactResult?.complete) warnings.push("Primary contact history is incomplete.");
  const companyContacts = contactResult?.companyContacts ?? new Map<string, string[]>();
  const contactRecords = contactResult?.contactRecords ?? new Map<string, HubSpotRecord>();
  const callResult = readCalls(companyIds, contactResult?.contactIds ?? []).catch(() => null);
  const taskResult = readTasks(companyIds, companyContacts, ownerIds).catch(() => null);
  const [calls, tasks] = await Promise.all([callResult, taskResult]);
  if (!calls?.complete) warnings.push("HubSpot call history is incomplete.");
  if (!tasks?.complete) warnings.push("Open HubSpot tasks could not all be verified.");

  const accounts = companies.map((company) => {
    const id = String(company.id);
    const contacts = (companyContacts.get(id) ?? []).flatMap((contactId) => {
      const contact = contactRecords.get(contactId);
      return contact ? [normalizeContact(contact)] : [];
    });
    const callContacts = new Map<string, Set<string>>();
    for (const callId of calls?.direct.get(id) ?? []) callContacts.set(callId, new Set());
    for (const contact of contacts) {
      for (const callId of calls?.throughContact.get(contact.id) ?? []) addLink(callContacts, callId, contact.id);
    }
    const accountCalls = [...callContacts].flatMap(([callId, linkedContacts]) => {
      const record = calls?.records.get(callId);
      const contactId = linkedContacts.size === 1 ? [...linkedContacts][0] : "";
      return record ? [normalizeCall(record, contactId)] : [];
    });
    const lastLoggedCall = dateTime(value(company, "hs_last_logged_call_date"));
    const lastObservedCall = latestDate(accountCalls.map(({ at }) => at));
    const callHistoryMatches = !lastLoggedCall || lastObservedCall >= lastLoggedCall;
    return {
      id,
      name: value(company, "name") || value(company, "domain") || "Unnamed account",
      domain: value(company, "domain"),
      country: value(company, "country") || value(company, "gtm_country"),
      ownerId: value(company, "sdr_owner"),
      lastContacted: latestDate([dateTime(value(company, "notes_last_contacted")), ...contacts.map((contact) => contact.lastContacted)]),
      contactCount: Number(value(company, "num_associated_contacts")) || contacts.length,
      closed: value(company, "hs_lead_status") === "UNQUALIFIED",
      coverageComplete: Boolean(contactResult?.complete && calls?.complete && callHistoryMatches),
      contacts,
      calls: accountCalls,
    };
  });
  if (calls?.complete && accounts.some((account) => !account.coverageComplete) && contactResult?.complete) {
    warnings.push("Some companies show a logged call that the activity links did not return.");
  }
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    portalId: HUBSPOT_PORTAL_ID,
    scope: "HubSpot companies assigned through SDR Owner, with primary contacts, linked call history, and open team tasks",
    coverageComplete: Boolean(contactResult?.complete && calls?.complete),
    tasksComplete: Boolean(contactResult?.complete && tasks?.complete),
    stale: false,
    warnings,
    reps,
    accounts,
    tasks: tasks?.tasks ?? [],
  };
}

type Snapshot = Awaited<ReturnType<typeof buildCoverageSnapshot>>;
let cached: { snapshot: Snapshot; expiresAt: number } | undefined;
let inflight: Promise<Snapshot> | undefined;

export function getCoverageSnapshot(): Promise<Snapshot> {
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.snapshot);
  if (inflight) return inflight;

  inflight = buildCoverageSnapshot().then((snapshot) => {
    const ttl = snapshot.coverageComplete && snapshot.tasksComplete ? FRESH_MS : INCOMPLETE_MS;
    cached = { snapshot, expiresAt: Date.now() + ttl };
    return snapshot;
  }).catch((error) => {
    const previous = cached?.snapshot;
    if (!previous || Date.now() - Date.parse(previous.generatedAt) > STALE_MS) throw error;
    const snapshot = {
      ...previous,
      stale: true,
      coverageComplete: false,
      tasksComplete: false,
      warnings: [...previous.warnings.filter((warning) => warning !== "HubSpot refresh failed. Showing the last available snapshot."),
        "HubSpot refresh failed. Showing the last available snapshot."],
    };
    cached = { snapshot, expiresAt: Date.now() + INCOMPLETE_MS };
    return snapshot;
  }).finally(() => {
    inflight = undefined;
  });
  return inflight;
}
