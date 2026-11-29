import { normalizedCompanyDomain } from "./company-dedupe.ts";
import { normalizeSaudiMobile, CONNECTED_DISPOSITIONS, ATTEMPT_DISPOSITIONS, WRONG_NUMBER_DISPOSITION } from "./meeting-creator-queue.ts";
import { atsProduct, atsVendorForUrl, type InventoryAts } from "./saudi-ats-policy.ts";

export const LEAD_OPERATIONS_POLICY = {
  newTarget: 75, followUpTarget: 25, minEmployees: 250,
  timezone: "Asia/Riyadh", market: "Saudi Arabia",
} as const;
export const LEAD_OPERATIONS_OWNERS = [
  { ownerId: "31644369", name: "Marita" },
  { ownerId: "37624223", name: "Daniel" },
] as const;
export type LeadOperationsBucket = "new" | "follow_up" | "research" | "protected";
export type LeadOperationsContact = {
  id: string; name: string; title: string; phone: string; mobilePhone: string;
  ownerId: string; sdrOwnerId?: string; phoneStatus: string; suppressed: boolean;
  lastContacted?: string; lastReplied?: string;
};
export type LeadOperationsActivity = {
  id: string; kind: "call" | "email" | "communication" | "meeting";
  contactIds: string[]; ownerId: string; at: string; outcome: string;
  phone?: string; direction?: string;
};
export type LeadOperationsTask = {
  id: string; ownerId: string; status: string; dueAt: string; title: string;
  contactIds: string[]; plannedDate?: string; plannedBucket?: "new" | "follow_up";
};
export type LeadOperationsAccount = {
  companyId: string; companyName: string; domain: string; country: string;
  employeeCount: number; ownerId: string; detectedAts: string; atsStatus?: string; industry?: string;
  atsOwnerId?: string; atsEvidenceConflict?: boolean;
  customer: boolean; openDeal: boolean; completeHistory: boolean; identityConflict?: boolean;
  contacts: LeadOperationsContact[]; activities: LeadOperationsActivity[]; tasks: LeadOperationsTask[];
  priority?: number; source?: string; checkedAt: string;
};
export type LeadOperationsRow = {
  id: string; companyId: string; companyName: string; domain: string; employeeCount: number;
  contactId: string; contactName: string; contactTitle: string; phone: string;
  phoneVerified: boolean; phoneEvidence: "crm_verified" | "format_only" | "missing";
  ownerId: string; ownerName: string; bucket: LeadOperationsBucket; reason: string;
  existingTaskId: string; taskUrl: string; contactUrl: string; companyUrl: string;
  action: "reuse_task" | "push_new" | "push_follow_up" | "review";
  dueAt: string; priority: number; checkedAt: string; source: string;
};
export type LeadOperationsQuota = { target: number; existingTasks: number; ready: number; total: number; shortfall: number };
export type LeadOperationsOwnerPlan = {
  ownerId: string; name: string; newCompanies: LeadOperationsQuota; followUps: LeadOperationsQuota;
  total: number; rows: LeadOperationsRow[];
};
const OPS_OWNER = "31594536";
const OWNER_IDS: string[] = LEAD_OPERATIONS_OWNERS.map(owner => owner.ownerId);
const OPEN_STATUSES = new Set(["NOT_STARTED", "IN_PROGRESS", "WAITING", "DEFERRED"]);
const HR_TITLE = /\b(chro|chief human|chief people|head of hr|head of human|head of talent|hr director|human resources director|human resources manager|hr manager|human capital manager|talent acquisition manager|talent acquisition director|recruitment manager|recruitment director|people director|people and culture manager|hr business partner)\b|مدير الموارد البشرية|مدير التوظيف|رئيس الموارد البشرية|مدير استقطاب المواهب/i;
const NON_TARGET = /\b(ministry|government|municipality|authority|staffing|recruiting|recruitment agenc(?:y|ies)|staffing and recruiting)\b|وزارة|هيئة حكومية|بلدية/i;
const badPhone = (raw: string) => /^(wrong number|invalid|disconnected|exhausted|do not call)$/i.test(raw.trim());
const verifiedPhone = (raw: string) => /^(correct|valid|verified)$/i.test(raw.trim());
const explicitNoAts = (raw: string) => /^(no ats|confirmed no ats|no ats confirmed)$/i.test(raw.trim());
const explicitAts = (raw: string) => /^(SAP(?: SuccessFactors)?|SuccessFactors|Oracle(?: Recruiting| Taleo)?|Taleo|Workday|Greenhouse|Lever|SmartRecruiters|iCIMS|Teamtailor|Recruitee|Ashby|Workable|Jobvite|Talentera|Elevatus|BambooHR|Zoho Recruit)$/i.test(raw.trim());
const validDomain = (domain: string) => domain.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(domain);
export function isLeadOperationsNonTarget(name: string, industry = "", domain = "") {
  return NON_TARGET.test(`${name} ${industry}`.replace(/[_-]+/g, " ")) || /(?:^|\.)gov\.sa$/i.test(normalizedCompanyDomain(domain));
}
/** Bound the whole CRM search payload, including properties and paging reserve. */
export function leadOperationsDomainSearchBatches(observedDomains: string[], properties: readonly string[]) {
  const variants = [...new Set(observedDomains.flatMap(raw => {
    const domain = normalizedCompanyDomain(raw).toLowerCase(); if (!validDomain(domain)) return [];
    return [raw.trim().toLowerCase(), domain, `www.${domain}`, ...["http://", "https://"].flatMap(scheme => [domain, `www.${domain}`].flatMap(host => [`${scheme}${host}`, `${scheme}${host}/`]))];
  }))];
  const batches: string[][] = [];
  let current: string[] = [];
  const size = (values: string[]) => new TextEncoder().encode(JSON.stringify({ filterGroups: [{ filters: [{ propertyName: "domain", operator: "IN", values }] }], properties, sorts: [], limit: 200, after: "0".repeat(64) })).byteLength;
  for (const value of variants) {
    if (current.length && size([...current, value]) > 2_800) { batches.push(current); current = []; }
    if (size([value]) > 2_800) throw new Error("Company domain search cannot fit within the CRM request limit.");
    current.push(value);
  }
  if (current.length) batches.push(current);
  return batches;
}
const crmUrl = (type: "company" | "contact" | "task", id: string) => id
  ? `https://app-eu1.hubspot.com/contacts/145742477/record/${({ company: "0-2", contact: "0-1", task: "0-27" })[type]}/${id}` : "";
export function leadOperationsDay(raw: string | Date) {
  const date = new Date(raw);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("en-CA", {
    timeZone: LEAD_OPERATIONS_POLICY.timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date) : "";
}
export function isLeadOperationsOpenTask(task: LeadOperationsTask) { return OPEN_STATUSES.has(task.status.toUpperCase()); }

/** A fresh saved recruiting observation may route an otherwise unassigned account. */
export function leadOperationsAtsRouting(evidence: Record<string, unknown> = {}, crmAts = "", crmStatus = "", now = Date.now()) {
  const historical = evidence.inventoryAts as Partial<InventoryAts> | undefined;
  const observation = (evidence.atsDiscovery as { observation?: Partial<InventoryAts> } | undefined)?.observation;
  const raw = observation && (!historical?.checkedAt || Date.parse(String(observation.checkedAt)) >= Date.parse(historical.checkedAt)) ? observation : historical;
  const crmNoAts = explicitNoAts(crmStatus) || explicitNoAts(crmAts), crmHasAts = explicitAts(crmAts);
  const crmOwner = crmNoAts ? "31644369" : crmHasAts ? "37624223" : "";
  let inventoryOwner = "";
  if (raw && typeof raw === "object") {
    const ats: InventoryAts = { status: raw.status || "unknown", vendor: String(raw.vendor || ""), careerUrl: String(raw.careerUrl || ""), evidenceUrl: String(raw.evidenceUrl || ""), reason: String(raw.reason || ""), checkedAt: String(raw.checkedAt || "") };
    const product = atsProduct(ats, now);
    if (product === "Evalufy" && [atsVendorForUrl(ats.evidenceUrl), atsVendorForUrl(ats.careerUrl)].includes(ats.vendor)) inventoryOwner = "37624223";
    if (product === "Talentera" && /direct|application form|mailto|email/i.test(ats.reason)) inventoryOwner = "31644369";
  }
  const conflict = (crmNoAts && crmHasAts) || Boolean(crmOwner && inventoryOwner && crmOwner !== inventoryOwner);
  return { ownerId: conflict ? "" : inventoryOwner || crmOwner, conflict };
}

/** Count distinct companies, including a company with multiple contact tasks once. */
export function summarizeLeadOperationsCapacity(items: Array<{ companyId: string; domain?: string; bucket: LeadOperationsBucket | "unknown" }>) {
  const companies = new Map<string, Set<string>>();
  for (const item of items) {
    const key = normalizedCompanyDomain(item.domain) || `company:${item.companyId}`;
    if (!companies.has(key)) companies.set(key, new Set());
    companies.get(key)!.add(["new", "follow_up"].includes(item.bucket) ? item.bucket : "unknown");
  }
  const value = { newCompanies: 0, followUps: 0, unknownCompanies: 0, total: companies.size };
  for (const buckets of companies.values()) {
    if (buckets.size !== 1 || buckets.has("unknown")) value.unknownCompanies++;
    else if (buckets.has("new")) value.newCompanies++;
    else value.followUps++;
  }
  return value;
}

/** One company, one daily slot. An alternate person is not a genuine follow-up. */
export function classifyLeadOperationsAccount(account: LeadOperationsAccount, date: string): LeadOperationsRow {
  const domain = normalizedCompanyDomain(account.domain);
  const openTasks = account.tasks.filter(isLeadOperationsOpenTask);
  const dueTasks = openTasks.filter(task => { const day = leadOperationsDay(task.dueAt); return day && day <= date; });
  const historicalOwners = [...new Set(account.activities.map(activity => activity.ownerId).filter(Boolean))];
  const taskOwners = [...new Set(openTasks.map(task => task.ownerId).filter(Boolean))];
  const candidateOwners = [...new Set([account.ownerId, ...taskOwners, ...historicalOwners].filter(id => OWNER_IDS.includes(id)))];
  let ownerId = candidateOwners.length === 1 ? candidateOwners[0] : "";
  if (!ownerId && !candidateOwners.length) {
    const peopleOwners = [...new Set(account.contacts.flatMap(person => [person.sdrOwnerId || "", person.ownerId]).filter(id => OWNER_IDS.includes(id)))];
    if (peopleOwners.length === 1) ownerId = peopleOwners[0];
    else if (!peopleOwners.length) ownerId = account.atsOwnerId || leadOperationsAtsRouting({}, account.detectedAts, account.atsStatus).ownerId;
  }
  const row: LeadOperationsRow = {
    id: account.companyId || `research:${domain}`, companyId: account.companyId,
    companyName: account.companyName, domain, employeeCount: account.employeeCount,
    contactId: "", contactName: "", contactTitle: "", phone: "", phoneVerified: false, phoneEvidence: "missing",
    ownerId, ownerName: LEAD_OPERATIONS_OWNERS.find(owner => owner.ownerId === ownerId)?.name || "Unassigned",
    bucket: "research", reason: "Company/contact evidence needs review.", existingTaskId: "", taskUrl: "",
    contactUrl: "", companyUrl: crmUrl("company", account.companyId), action: "review", dueAt: "",
    priority: account.priority || 0, checkedAt: account.checkedAt, source: account.source || "HubSpot",
  };
  const hold = (reason: string, protectedAccount = false) => ({ ...row, bucket: protectedAccount ? "protected" as const : "research" as const, reason });
  if (!validDomain(domain) || account.identityConflict) return hold("Company domain or duplicate CRM identity requires review.");
  if (!/^(saudi arabia|ksa|saudi|السعودية|المملكة العربية السعودية)$/i.test(account.country.trim()) || !Number.isFinite(account.employeeCount) || account.employeeCount < 250 || isLeadOperationsNonTarget(account.companyName, account.industry, domain)) return hold("Outside the approved Saudi 250+ employee account scope.", true);
  if (account.customer || account.openDeal) return hold("Customer, retention or active opportunity: preserve current Sales handling.", true);
  if (account.ownerId && ![...OWNER_IDS, OPS_OWNER].includes(account.ownerId)) return hold("Another active owner controls this company.", true);
  if (candidateOwners.length > 1 || taskOwners.some(id => id !== ownerId) || historicalOwners.some(id => ![ownerId, OPS_OWNER].includes(id))) return hold("Company-wide activity or open tasks belong to another owner; do not reassign.", true);
  if (!account.companyId) return hold("Company not yet matched to CRM. Research decision makers and resolve company identity first.");
  if (!account.completeHistory) return hold("Some company/contact associations or activity history were not fully read.");
  if (account.atsEvidenceConflict) return hold("Saved recruiting ATS evidence conflicts with CRM. Review it before routing.");
  if (!ownerId) return hold("Confirm one SDR owner and recruiting ATS before routing this account.");
  if (openTasks.some(task => !leadOperationsDay(task.dueAt))) return hold("An existing open task has no due date; review it before adding work.");
  if (account.activities.some(activity => activity.kind === "meeting" && !["CANCELED", "NO_SHOW", "RESCHEDULED"].includes(activity.outcome))) return hold("Meeting history already exists. Continue through the RM follow-up workspace.", true);
  if (account.activities.some(activity => activity.kind === "call" && !CONNECTED_DISPOSITIONS.has(activity.outcome) && !ATTEMPT_DISPOSITIONS.has(activity.outcome))) return hold("An unknown call outcome prevents reliable new/follow-up classification.");
  if (account.activities.some(activity => !leadOperationsDay(activity.at) || !activity.ownerId
    || (activity.kind === "email" && !/OUTGOING|INCOMING|EMAIL/.test(activity.direction || "")))) return hold("An activity is missing its date, responsible owner or direction; review before classification.");
  if (openTasks.length && !dueTasks.length) return hold("An existing future task already covers this account; preserve its due date.", true);
  const actionableActivities = account.activities.filter(activity => activity.kind !== "email" || /OUTGOING|INCOMING|EMAIL/.test(activity.direction || ""));
  const hasCompanyTouch = actionableActivities.length > 0 || account.contacts.some(person => person.lastContacted || person.lastReplied);
  const wrongPhones = new Set(account.activities.filter(activity => activity.kind === "call" && activity.outcome === WRONG_NUMBER_DISPOSITION).map(activity => normalizeSaudiMobile(activity.phone)).filter(Boolean));
  const touched = (person: LeadOperationsContact) => actionableActivities.some(activity => activity.contactIds.includes(person.id) && activity.outcome !== WRONG_NUMBER_DISPOSITION)
    || Boolean(person.lastContacted || person.lastReplied);
  const usable = account.contacts.filter(person => !person.suppressed && !badPhone(person.phoneStatus)
    && (!person.ownerId || [ownerId, OPS_OWNER].includes(person.ownerId))
    && (!person.sdrOwnerId || person.sdrOwnerId === ownerId)
    && HR_TITLE.test(person.title))
    .map(person => ({ person, phone: normalizeSaudiMobile(person.mobilePhone) || normalizeSaudiMobile(person.phone) }))
    .filter(({ person, phone }) => phone && !wrongPhones.has(phone) && !account.activities.some(activity => activity.kind === "call" && activity.outcome === WRONG_NUMBER_DISPOSITION && activity.contactIds.includes(person.id) && !normalizeSaudiMobile(activity.phone)));
  const ranked = usable.sort((a, b) => Number(verifiedPhone(b.person.phoneStatus)) - Number(verifiedPhone(a.person.phoneStatus)) || a.person.id.localeCompare(b.person.id));
  const selectedTask = [...dueTasks].sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.id.localeCompare(b.id))
    .find(task => ranked.some(({ person }) => task.contactIds.includes(person.id) && (!hasCompanyTouch || touched(person))));
  const selected = selectedTask
    ? ranked.find(({ person }) => selectedTask.contactIds.includes(person.id) && (!hasCompanyTouch || touched(person)))
    : ranked.find(({ person }) => !hasCompanyTouch || touched(person));
  if (!selected) return hold(!account.contacts.length ? "No CRM contacts. Research a current HR decision maker and suitable phone."
    : hasCompanyTouch && ranked.length ? "Account has prior activity but this is an untouched alternate person. Keep in reactivation research, not the follow-up quota."
      : "No eligible HR decision maker with a suitable phone. Research or correct the contact first.");
  if (dueTasks.length && !selectedTask) return hold("Existing due task is not linked to the eligible contact; review the task instead of duplicating it.");
  const { person, phone } = selected;
  // Keep today's explicit new-company allocation after the first call. Otherwise
  // a first attempt would free a new slot and refill the daily allocation.
  const allocatedNewToday = selectedTask?.plannedDate === date && selectedTask.plannedBucket === "new" && leadOperationsDay(selectedTask.dueAt) === date;
  const bucket = allocatedNewToday || !hasCompanyTouch ? "new" : "follow_up";
  return {
    ...row, bucket, contactId: person.id, contactName: person.name, contactTitle: person.title, phone,
    phoneVerified: verifiedPhone(person.phoneStatus), phoneEvidence: verifiedPhone(person.phoneStatus) ? "crm_verified" : "format_only",
    contactUrl: crmUrl("contact", person.id), existingTaskId: selectedTask?.id || "", taskUrl: crmUrl("task", selectedTask?.id || ""),
    dueAt: selectedTask?.dueAt || "", action: selectedTask ? "reuse_task" : bucket === "new" ? "push_new" : "push_follow_up",
    reason: selectedTask ? `${allocatedNewToday ? "New-company allocation already scheduled today" : bucket === "new" ? "Untouched company" : "Previously contacted person"}; reuse the existing ${leadOperationsDay(selectedTask.dueAt) < date ? "overdue" : "due"} task.`
      : bucket === "new" ? "Company-wide history is clear; eligible HR contact and suitable phone are present."
        : "Previously contacted person under the same SDR; no competing open task or active opportunity.",
  };
}

export function planLeadOperations(rows: readonly LeadOperationsRow[]) {
  const assignedDomains = new Set<string>();
  const duplicates: LeadOperationsRow[] = [];
  const sorted = [...rows].sort((a, b) => Number(Boolean(b.existingTaskId)) - Number(Boolean(a.existingTaskId)) || b.priority - a.priority || a.id.localeCompare(b.id));
  const conflicts = new Set<string>();
  const identityGroups = new Map<string, LeadOperationsRow[]>();
  for (const row of sorted) {
    const domain = normalizedCompanyDomain(row.domain);
    if (domain) identityGroups.set(domain, [...(identityGroups.get(domain) || []), row]);
  }
  for (const [domain, group] of identityGroups) {
    if (new Set(group.map(row => row.companyId).filter(Boolean)).size > 1 || new Set(group.map(row => row.ownerId).filter(Boolean)).size > 1) conflicts.add(domain);
  }
  const unique = sorted.filter(row => {
    const key = normalizedCompanyDomain(row.domain) || `company:${row.companyId}`;
    if (conflicts.has(key)) { duplicates.push({ ...row, bucket: "protected", action: "review", reason: "Company domain appears under multiple CRM identities or SDR owners. Resolve ownership before planning." }); return false; }
    if (assignedDomains.has(key)) { duplicates.push({ ...row, bucket: "protected", action: "review", reason: "Duplicate company domain: one daily company slot only." }); return false; }
    assignedDomains.add(key); return true;
  });
  const selected = new Set<string>();
  const owners: LeadOperationsOwnerPlan[] = LEAD_OPERATIONS_OWNERS.map(owner => {
    const byBucket = (bucket: "new" | "follow_up", target: number) => {
      const candidates = unique.filter(row => row.ownerId === owner.ownerId && row.bucket === bucket).slice(0, target);
      candidates.forEach(row => selected.add(row.id));
      const existingTasks = candidates.filter(row => row.existingTaskId).length;
      return { rows: candidates, quota: { target, existingTasks, ready: candidates.length - existingTasks, total: candidates.length, shortfall: target - candidates.length } };
    };
    const fresh = byBucket("new", 75), followUp = byBucket("follow_up", 25);
    return { ...owner, newCompanies: fresh.quota, followUps: followUp.quota, total: fresh.quota.total + followUp.quota.total, rows: [...fresh.rows, ...followUp.rows] };
  });
  return { owners, queues: {
    research: unique.filter(row => row.bucket === "research"),
    protected: [...unique.filter(row => row.bucket === "protected"), ...duplicates],
    unselected: unique.filter(row => ["new", "follow_up"].includes(row.bucket) && !selected.has(row.id)),
  } };
}
