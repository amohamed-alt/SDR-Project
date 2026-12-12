import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { batchRead, searchAll } from "@/lib/hubspot";
import { listAcquisitionAccounts, type AcquisitionAccount } from "@/lib/acquisition-data-api";
import { normalizedCompanyDomain } from "@/lib/company-dedupe";
import type { HubSpotRecord } from "@/lib/types";
import {
  classifyLeadOperationsAccount, leadOperationsDay, planLeadOperations, leadOperationsAtsRouting, leadOperationsDomainSearchBatches,
  LEAD_OPERATIONS_OWNERS, LEAD_OPERATIONS_POLICY,
  type LeadOperationsAccount, type LeadOperationsActivity, type LeadOperationsRow,
} from "./lead-operations";

const TTL = 120_000;
const MAX_CONTACTS = 30;
const MAX_ACTIVITY_IDS = 3_000;
const COMPANY_PROPERTIES = ["name", "domain", "country", "gtm_country", "industry", "numberofemployees", "gtm_employee_count", "hubspot_owner_id", "account_type", "account_status", "hs_num_open_deals", "detected_ats", "ats_status", "hs_last_booked_meeting_date", "hs_last_open_task_date", "notes_last_contacted"];
const CONTACT_PROPERTIES = ["firstname", "lastname", "jobtitle", "phone", "mobilephone", "hubspot_owner_id", "sdr_owner", "phone_number_status", "notes_last_contacted", "hs_sales_email_last_replied", "hs_lead_status", "unqualified_sub_reason", "rm_meeting_outcome", "rm_validation_reason", "hs_email_optout", "hs_sequences_is_enrolled"];
const TASK_PROPERTIES = ["hs_task_subject", "hs_timestamp", "hs_task_status", "hs_task_type", "hubspot_owner_id"];
const TYPES = ["calls", "emails", "communications", "meetings", "tasks", "deals"] as const;
type ObjectType = typeof TYPES[number];
type AssociationRead = { ids: Map<string, string[]>; incomplete: Set<string> };
type TaskIndex = { records: HubSpotRecord[]; companyIds: string[]; companyTasks: Map<string, string[]>; warnings: string[]; warningsByOwner: Record<string, string[]>; companyIdsByOwner: Record<string, string[]>; readAt: string; totalByOwner: Record<string, number>; uniqueCompaniesByOwner: Record<string, number> };
const clean = (value: unknown) => String(value ?? "").trim();
const unique = (items: string[]) => [...new Set(items.filter(Boolean))];
const objectMap = (rows: HubSpotRecord[]) => new Map(rows.map(row => [String(row.id), row]));
const cacheState = globalThis as typeof globalThis & { __leadOperations?: {
  tasks: Map<string, { value: TaskIndex; expires: number }>; inflight: Map<string, Promise<TaskIndex>>;
  pages: Map<string, { value: LeadOperationsResponse; expires: number }>;
  pageInflight: Map<string, Promise<LeadOperationsResponse>>;
} };
const state = cacheState.__leadOperations ??= { tasks: new Map(), inflight: new Map(), pages: new Map(), pageInflight: new Map() };

/** Retain per-source paging evidence. The older shared helper drops that evidence. */
export async function readLeadOperationsAssociations(from: string, to: string, ids: string[]): Promise<AssociationRead> {
  const result: AssociationRead = { ids: new Map(), incomplete: new Set() };
  const token = process.env.HUBSPOT_PRIVATE_APP_TOKEN;
  if (!token) throw new Error("Server-side HubSpot connection is unavailable.");
  const requested = unique(ids);
  for (let start = 0; start < requested.length; start += 100) {
    const batch = requested.slice(start, start + 100);
    const response = await fetch(`https://api.hubapi.com/crm/v4/associations/${from}/${to}/batch/read`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ inputs: batch.map(id => ({ id })) }), cache: "no-store", signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`CRM ${from}/${to} association read failed (${response.status}). No readiness inferred.`);
    const payload = await response.json() as { results?: Array<{ from: { id: string }; to?: Array<{ toObjectId?: number | string; id?: string }>; paging?: { next?: unknown } }>; errors?: unknown[] };
    for (const item of payload.results || []) {
      const id = String(item.from.id);
      result.ids.set(id, unique((item.to || []).map(target => clean(target.toObjectId || target.id))));
      if (item.paging?.next) result.incomplete.add(id);
    }
    for (const id of batch) if (!result.ids.has(id)) result.incomplete.add(id);
  }
  return result;
}
const associations = readLeadOperationsAssociations;

export async function readLeadOperationsTasks(date: string, force = false): Promise<TaskIndex> {
  const existing = state.tasks.get(date);
  if (!force && existing && existing.expires > Date.now()) return existing.value;
  const active = state.inflight.get(date);
  if (active) return active;
  const job = (async () => {
    const records = await searchAll("tasks", TASK_PROPERTIES, [
      { propertyName: "hubspot_owner_id", operator: "IN", values: LEAD_OPERATIONS_OWNERS.map(owner => owner.ownerId) },
      { propertyName: "hs_task_status", operator: "IN", values: ["NOT_STARTED", "IN_PROGRESS", "WAITING", "DEFERRED"] },
    ], ["hs_timestamp"]);
    const due = records.filter(record => { const day = leadOperationsDay(clean(record.properties.hs_timestamp)); return day && day <= date; });
    const direct = await associations("tasks", "companies", due.map(record => record.id));
    const people = await associations("tasks", "contacts", due.map(record => record.id));
    const related = await associations("contacts", "companies", unique([...people.ids.values()].flat()));
    const companyTasks = new Map<string, string[]>();
    const perOwner = new Map<string, Set<string>>();
    const unmappedByOwner: Record<string, number> = {};
    for (const task of due) {
      const ownerId = clean(task.properties.hubspot_owner_id);
      const companyIds = unique([...(direct.ids.get(task.id) || []), ...(people.ids.get(task.id) || []).flatMap(id => related.ids.get(id) || [])]);
      if (companyIds.length !== 1 || direct.incomplete.has(task.id) || people.incomplete.has(task.id) || (people.ids.get(task.id) || []).some(id => related.incomplete.has(id))) { unmappedByOwner[ownerId] = (unmappedByOwner[ownerId] || 0) + 1; continue; }
      const companyId = companyIds[0];
      companyTasks.set(companyId, [...(companyTasks.get(companyId) || []), task.id]);
      if (!perOwner.has(ownerId)) perOwner.set(ownerId, new Set());
      perOwner.get(ownerId)!.add(companyId);
    }
    const warningsByOwner = Object.fromEntries(LEAD_OPERATIONS_OWNERS.map(owner => {
      const undated = records.filter(record => clean(record.properties.hubspot_owner_id) === owner.ownerId && !leadOperationsDay(clean(record.properties.hs_timestamp))).length;
      const unmapped = unmappedByOwner[owner.ownerId] || 0;
      return [owner.ownerId, [...(unmapped ? [`${owner.name}: ${unmapped} due tasks have missing, multiple or incomplete company links and are excluded from company quota counts.`] : []), ...(undated ? [`${owner.name}: ${undated} open tasks have no valid due date and require review.`] : [])]];
    }));
    const warnings = Object.values(warningsByOwner).flat();
    const value = { records, companyIds: [...companyTasks.keys()], companyTasks, warnings, warningsByOwner,
      companyIdsByOwner: Object.fromEntries(LEAD_OPERATIONS_OWNERS.map(owner => [owner.ownerId, [...(perOwner.get(owner.ownerId) || [])]])), readAt: new Date().toISOString(),
      totalByOwner: Object.fromEntries(LEAD_OPERATIONS_OWNERS.map(owner => [owner.ownerId, due.filter(record => clean(record.properties.hubspot_owner_id) === owner.ownerId).length])),
      uniqueCompaniesByOwner: Object.fromEntries(LEAD_OPERATIONS_OWNERS.map(owner => [owner.ownerId, perOwner.get(owner.ownerId)?.size || 0])),
    };
    state.tasks.set(date, { value, expires: Date.now() + TTL }); return value;
  })().finally(() => state.inflight.delete(date));
  state.inflight.set(date, job); return job;
}

/** Fresh company-wide facts for both previews and reviewed actions. No CRM writes. */
export async function readLeadOperationsAccounts(companyIds: string[], inventory: AcquisitionAccount[] = []): Promise<LeadOperationsAccount[]> {
  const byIds = await batchRead("companies", unique([...companyIds, ...inventory.map(account => clean(account.hubspotCompanyId)).filter(id => /^\d+$/.test(id))]), COMPANY_PROPERTIES);
  // Search CRM globally, including the common stored URL/www variants, before
  // treating a company identity as unique. A supplied ID alone is not evidence.
  const observedDomains = unique([...inventory.map(account => account.domain), ...byIds.map(company => clean(company.properties.domain))]);
  const byDomain: HubSpotRecord[] = [];
  for (const values of leadOperationsDomainSearchBatches(observedDomains, COMPANY_PROPERTIES)) byDomain.push(...await searchAll("companies", COMPANY_PROPERTIES, [{ propertyName: "domain", operator: "IN", values }]));
  const companies = [...objectMap([...byIds, ...byDomain]).values()];
  const ids = companies.map(company => company.id);
  const companyPeople = await associations("companies", "contacts", ids);
  const peopleIds = unique(ids.flatMap(id => (companyPeople.ids.get(id) || []).slice(0, MAX_CONTACTS)));
  const contacts = objectMap(await batchRead("contacts", peopleIds, CONTACT_PROPERTIES));
  const companyLinks = new Map<ObjectType, AssociationRead>(), contactLinks = new Map<ObjectType, AssociationRead>();
  // Bounded independent requests; do not turn every UI refresh into an unbounded CRM sweep.
  for (const type of TYPES) {
    const [company, contact] = await Promise.all([associations("companies", type, ids), associations("contacts", type, peopleIds)]);
    companyLinks.set(type, company); contactLinks.set(type, contact);
  }
  const properties: Record<ObjectType, string[]> = {
    calls: ["hs_timestamp", "hubspot_owner_id", "hs_call_disposition", "hs_call_to_number"],
    emails: ["hs_timestamp", "hubspot_owner_id", "hs_email_direction"],
    communications: ["hs_timestamp", "hubspot_owner_id", "hs_communication_channel_type"],
    meetings: ["hs_meeting_start_time", "hubspot_owner_id", "hs_meeting_outcome"],
    tasks: [...TASK_PROPERTIES, "hs_task_body"],
    deals: ["dealstage", "pipeline", "hs_is_closed", "hs_is_closed_won", "hubspot_owner_id"],
  };
  const records = new Map<ObjectType, Map<string, HubSpotRecord>>();
  for (const type of TYPES) {
    const allIds = unique([...companyLinks.get(type)!.ids.values(), ...contactLinks.get(type)!.ids.values()].flat());
    records.set(type, objectMap(await batchRead(type, allIds.slice(0, MAX_ACTIVITY_IDS), properties[type])));
  }
  const now = new Date().toISOString();
  const accountFacts = companies.map(company => {
    const cp = company.properties;
    const allContacts = companyPeople.ids.get(company.id) || [];
    const contactIds = allContacts.slice(0, MAX_CONTACTS);
    const linked = (type: ObjectType) => unique([...(companyLinks.get(type)!.ids.get(company.id) || []), ...contactIds.flatMap(id => contactLinks.get(type)!.ids.get(id) || [])]);
    const completeHistory = !companyPeople.incomplete.has(company.id) && allContacts.length <= MAX_CONTACTS
      && contactIds.every(id => contacts.has(id)) && TYPES.every(type => !companyLinks.get(type)!.incomplete.has(company.id)
        && contactIds.every(id => !contactLinks.get(type)!.incomplete.has(id)) && linked(type).every(id => records.get(type)!.has(id)))
      && !(cp.hs_last_booked_meeting_date && !linked("meetings").length)
      && !(cp.hs_last_open_task_date && !linked("tasks").length)
      && !(cp.notes_last_contacted && !["calls", "emails", "communications", "meetings"].some(type => linked(type as ObjectType).length));
    const activities: LeadOperationsActivity[] = (["calls", "emails", "communications", "meetings"] as const).flatMap(type => linked(type).flatMap(id => {
      const record = records.get(type)!.get(id); if (!record) return [];
      return [{ id, kind: ({ calls: "call", emails: "email", communications: "communication", meetings: "meeting" })[type] as LeadOperationsActivity["kind"],
        contactIds: contactIds.filter(contactId => contactLinks.get(type)!.ids.get(contactId)?.includes(id)),
        ownerId: clean(record.properties.hubspot_owner_id), at: clean(record.properties.hs_timestamp || record.properties.hs_meeting_start_time),
        outcome: clean(record.properties.hs_call_disposition || record.properties.hs_meeting_outcome),
        direction: clean(record.properties.hs_email_direction), phone: clean(record.properties.hs_call_to_number),
      }];
    }));
    const domain = normalizedCompanyDomain(cp.domain);
    const seed = inventory.find(account => normalizedCompanyDomain(account.domain) === domain);
    const atsRouting = leadOperationsAtsRouting(seed?.evidence, clean(cp.detected_ats), clean(cp.ats_status));
    return {
      companyId: company.id, companyName: clean(cp.name), domain, country: clean(cp.country || cp.gtm_country),
      employeeCount: Number(cp.numberofemployees || cp.gtm_employee_count || 0), ownerId: clean(cp.hubspot_owner_id),
      detectedAts: clean(cp.detected_ats), atsStatus: clean(cp.ats_status), industry: clean(cp.industry), atsOwnerId: atsRouting.ownerId, atsEvidenceConflict: atsRouting.conflict,
      customer: /retention|customer|active client|churned/i.test(`${cp.account_type || ""} ${cp.account_status || ""}`),
      openDeal: Number(cp.hs_num_open_deals || 0) > 0 || linked("deals").some(id => {
        const deal = records.get("deals")!.get(id)?.properties;
        return deal && (deal.pipeline === "1026934003" || deal.hs_is_closed_won === "true" || deal.hs_is_closed !== "true");
      }),
      identityConflict: companies.filter(other => normalizedCompanyDomain(other.properties.domain) === domain).length > 1,
      completeHistory, contacts: contactIds.flatMap(id => {
        const p = contacts.get(id)?.properties; if (!p) return [];
        return [{ id, name: [clean(p.firstname), clean(p.lastname)].filter(Boolean).join(" "), title: clean(p.jobtitle),
          phone: clean(p.phone), mobilePhone: clean(p.mobilephone), ownerId: clean(p.hubspot_owner_id), sdrOwnerId: clean(p.sdr_owner),
          phoneStatus: clean(p.phone_number_status), lastContacted: clean(p.notes_last_contacted), lastReplied: clean(p.hs_sales_email_last_replied),
          suppressed: p.hs_lead_status === "UNQUALIFIED" || p.rm_meeting_outcome === "Unqualified" || p.rm_validation_reason === "No need"
            || p.unqualified_sub_reason === "No Need" || p.hs_email_optout === "true" || p.hs_sequences_is_enrolled === "true",
        }];
      }), activities,
      tasks: linked("tasks").flatMap(id => {
        const p = records.get("tasks")!.get(id)?.properties; if (!p) return [];
        const marker = clean(p.hs_task_body).match(/Run: lead-operations:(\d{4}-\d{2}-\d{2}):(\d+)/);
        const plannedBucket = marker?.[2] === company.id ? /\| New company$/i.test(clean(p.hs_task_subject)) ? "new" as const : /\| Follow-up$/i.test(clean(p.hs_task_subject)) ? "follow_up" as const : undefined : undefined;
        return [{ id, ownerId: clean(p.hubspot_owner_id), status: clean(p.hs_task_status), dueAt: clean(p.hs_timestamp), title: clean(p.hs_task_subject), contactIds: contactIds.filter(contactId => contactLinks.get("tasks")!.ids.get(contactId)?.includes(id)), ...(plannedBucket ? { plannedDate: marker![1], plannedBucket } : {}) }];
      }),
      priority: Number(seed?.gtmScore || 0), source: seed ? "Stored inventory + HubSpot" : "Existing HubSpot workload", checkedAt: now,
    } satisfies LeadOperationsAccount;
  });
  const matchedDomains = new Set(accountFacts.map(account => account.domain));
  for (const seed of inventory.filter(account => !matchedDomains.has(normalizedCompanyDomain(account.domain)))) {
    accountFacts.push({ companyId: "", companyName: seed.name, domain: normalizedCompanyDomain(seed.domain), country: seed.country, employeeCount: seed.employeeCount,
      ownerId: seed.assignedOwnerId || "", detectedAts: seed.detectedAts, atsStatus: "", industry: seed.industry, atsOwnerId: "", atsEvidenceConflict: false, customer: false, openDeal: false, completeHistory: false, identityConflict: false,
      contacts: [], activities: [], tasks: [], priority: seed.gtmScore, source: "Stored inventory; CRM identity unresolved", checkedAt: now });
  }
  return accountFacts;
}

export type LeadOperationsResponse = ReturnType<typeof planLeadOperations> & {
  generatedAt: string; date: string; timezone: string; readOnly: true; policy: typeof LEAD_OPERATIONS_POLICY;
  source: { status: "ready" | "partial"; complete: boolean; warnings: string[]; scannedCompanies: number; nextOffset: number | null; offset: number; inventoryTotal: number; workloadCompanies: number; workloadReadAt: string; dueTaskCounts: Record<string, number>; dueCompanyCounts: Record<string, number> };
};
export async function loadLeadOperations(date: string, offset = 0, limit = 80, refresh = false): Promise<LeadOperationsResponse> {
  const key = `${date}:${offset}:${limit}`;
  const cached = state.pages.get(key);
  if (!refresh && cached && cached.expires > Date.now()) return cached.value;
  const active = state.pageInflight.get(key); if (active) return active;
  const job = (async () => {
    const tasks = await readLeadOperationsTasks(date, refresh);
    const warnings = [...tasks.warnings];
    for (const owner of LEAD_OPERATIONS_OWNERS) if (tasks.uniqueCompaniesByOwner[owner.ownerId] >= 100) warnings.push(`${owner.name} already has ${tasks.uniqueCompaniesByOwner[owner.ownerId]} distinct due/overdue companies. Reuse existing tasks; extra task creation is held until capacity is available.`);
    let inventory: AcquisitionAccount[] = [], inventoryTotal = 0;
    try { const data = await listAcquisitionAccounts({ country: "Saudi Arabia", includeExcluded: true, offset, limit }); inventory = data.accounts; inventoryTotal = data.pagination?.filteredTotal ?? inventory.length; }
    catch { warnings.push("Stored company inventory is unavailable; existing CRM workload remains visible."); }
    const accounts = await readLeadOperationsAccounts(tasks.companyIds.slice(offset, offset + limit), inventory);
    const currentRows = accounts.map(account => classifyLeadOperationsAccount(account, date));
    const directory = process.env.LEAD_OPERATIONS_CACHE_DIR || "/app/data/lead-operations-preview";
    let oldRows: LeadOperationsRow[] = [];
    try { const saved = JSON.parse(await readFile(path.join(directory, `${date}.json`), "utf8")) as { rows?: LeadOperationsRow[] }; oldRows = saved.rows || []; } catch { /* An absent optional preview cache is not CRM evidence. */ }
    const merged = new Map(oldRows.filter(row => Date.now() - Date.parse(row.checkedAt) < 10 * 60_000).map(row => [row.id, row]));
    currentRows.forEach(row => merged.set(row.id, row));
    const rows = [...merged.values()].slice(-2_000);
    try { await mkdir(directory, { recursive: true }); const temporary = path.join(directory, `${date}.${randomUUID()}.tmp`); await writeFile(temporary, JSON.stringify({ rows }), { mode: 0o600 }); await rename(temporary, path.join(directory, `${date}.json`)); }
    catch { warnings.push("Reviewed-page cache could not be persisted; page results still reflect current reads."); }
    const nextOffset = offset + limit < Math.max(inventoryTotal, tasks.companyIds.length) ? offset + limit : null;
    if (nextOffset !== null) warnings.push("This is a reviewed subset. Load more accounts to fill any remaining new/follow-up shortfall.");
    else if (offset > 0) warnings.push("The last available page was reached. This plan combines recently reviewed pages; expired or capped prior-page evidence is not claimed as a complete inventory scan.");
    const value: LeadOperationsResponse = { ...planLeadOperations(rows), generatedAt: new Date().toISOString(), date, timezone: LEAD_OPERATIONS_POLICY.timezone, readOnly: true, policy: LEAD_OPERATIONS_POLICY,
      source: { status: warnings.length ? "partial" : "ready", complete: nextOffset === null && !warnings.length, warnings, scannedCompanies: rows.length, nextOffset, offset, inventoryTotal, workloadCompanies: tasks.companyIds.length, workloadReadAt: tasks.readAt, dueTaskCounts: tasks.totalByOwner, dueCompanyCounts: tasks.uniqueCompaniesByOwner },
    };
    if (state.pages.size > 24) state.pages.clear(); state.pages.set(key, { value, expires: Date.now() + TTL }); return value;
  })().finally(() => state.pageInflight.delete(key));
  state.pageInflight.set(key, job); return job;
}
export function invalidateLeadOperations() { state.tasks.clear(); state.pages.clear(); }
