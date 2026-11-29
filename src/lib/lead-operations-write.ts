import { batchRead, searchAll } from "@/lib/hubspot";
import { createJournaledTask, FollowupTaskError } from "@/lib/rm-task-journal";
import { normalizedCompanyName, normalizedCompanyDomain } from "@/lib/company-dedupe";
import { getAcquisitionAccount } from "@/lib/acquisition-data-api";
import type { HubSpotRecord } from "@/lib/types";
import { classifyLeadOperationsAccount, leadOperationsDay, LEAD_OPERATIONS_POLICY, summarizeLeadOperationsCapacity, type LeadOperationsBucket, type LeadOperationsRow } from "./lead-operations";
import { readLeadOperationsAccounts, readLeadOperationsAssociations, readLeadOperationsTasks, invalidateLeadOperations } from "./lead-operations-source";

export type LeadOperationsChoice = { companyId: string; contactId: string; ownerId: string; bucket: "new" | "follow_up" };
export type LeadOperationsPushResult = LeadOperationsChoice & { status: "created" | "reused" | "blocked" | "uncertain"; taskId?: string; dueAt?: string; taskUrl?: string; reason?: string };
const taskUrl = (id: string) => `https://app-eu1.hubspot.com/contacts/145742477/record/0-27/${id}`;
const clean = (value: unknown) => String(value ?? "").trim();

/** Reviewed, single-company action. Shares the existing durable task journal. */
export async function pushLeadOperationsChoice(date: string, choice: LeadOperationsChoice): Promise<LeadOperationsPushResult> {
  let attempted = false;
  let createdId = "";
  let verifiedRow: LeadOperationsRow | undefined;
  const today = leadOperationsDay(new Date());
  if (date < today || [5, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay())) return { ...choice, status: "blocked", reason: "Choose today or a future Sunday–Thursday workday." };
  const dueAt = new Date(Math.max(Date.parse(`${date}T09:00:00+03:00`), Date.now() + 15 * 60_000)).toISOString();
  if (leadOperationsDay(dueAt) !== date) return { ...choice, status: "blocked", reason: "There is no remaining same-day scheduling window. Choose the next workday." };
  try {
    const identity = (await batchRead("companies", [choice.companyId], ["domain"]))[0];
    const inventory = identity ? await getAcquisitionAccount(normalizedCompanyDomain(identity.properties.domain)).catch(() => null) : null;
    const initial = (await readLeadOperationsAccounts([choice.companyId], inventory ? [inventory] : [])).find(account => account.companyId === choice.companyId);
    if (!initial) throw new FollowupTaskError("Company no longer exists.");
    const row = classifyLeadOperationsAccount(initial, date);
    if (row.ownerId !== choice.ownerId || row.contactId !== choice.contactId || row.bucket !== choice.bucket) throw new FollowupTaskError("The selected contact, owner or eligibility changed. Refresh the plan.");
    if (row.existingTaskId) return { ...choice, status: "reused", taskId: row.existingTaskId, dueAt: row.dueAt, taskUrl: row.taskUrl, reason: "Existing open task retained; no duplicate created." };
    if (!["push_new", "push_follow_up"].includes(row.action)) throw new FollowupTaskError(row.reason);
    const title = `Call: ${row.contactName} | ${row.companyName} | ${choice.bucket === "new" ? "New company" : "Follow-up"}`.slice(0, 200);
    // Identity is stable across retries; the stored journal preserves the actual due time.
    const payload = { date, ...choice, title };
    const verify = async (id: string) => {
      const [records, contacts, companies] = await Promise.all([
        batchRead("tasks", [id], ["hs_task_subject", "hubspot_owner_id", "hs_task_type", "hs_task_status", "hs_timestamp"]),
        readLeadOperationsAssociations("tasks", "contacts", [id]), readLeadOperationsAssociations("tasks", "companies", [id]),
      ]);
      const task = records[0];
      if (!task || task.properties.hs_task_subject !== title || task.properties.hubspot_owner_id !== choice.ownerId
        || task.properties.hs_task_type !== "CALL" || !["NOT_STARTED", "IN_PROGRESS", "WAITING", "DEFERRED"].includes(clean(task.properties.hs_task_status))
        || leadOperationsDay(clean(task.properties.hs_timestamp)) !== date || contacts.incomplete.has(id) || companies.incomplete.has(id)
        || !contacts.ids.get(id)?.includes(choice.contactId) || !companies.ids.get(id)?.includes(choice.companyId)) throw new FollowupTaskError(`Task ${id} could not be fully verified. Reconcile it in HubSpot before retrying.`, 502);
      return task;
    };
    const result = await createJournaledTask<HubSpotRecord>({
      key: `lead-operations:${date}:${choice.companyId}`, lockKey: "lead-operations-all-owners", payload,
      directory: process.env.LEAD_OPERATIONS_JOURNAL_DIR || "/app/data/lead-operations-tasks",
      check: async () => {
        const workload = await readLeadOperationsTasks(date, true);
        if (workload.warningsByOwner[choice.ownerId]?.length) throw new FollowupTaskError(`This SDR has unresolved existing workload: ${workload.warningsByOwner[choice.ownerId].join(" ")}`);
        const ownerCompanyIds = workload.companyIdsByOwner[choice.ownerId] || [];
        if (ownerCompanyIds.length >= 100) throw new FollowupTaskError(`This SDR already has ${ownerCompanyIds.length} distinct due/overdue companies. Reuse or resolve existing tasks before adding daily companies.`);
        // Completed scheduled work also consumes capacity. Resolve company links
        // before counting; two contacts/tasks at one company occupy one slot.
        const completed = await searchAll("tasks", ["hs_task_subject", "hs_timestamp"], [
          { propertyName: "hubspot_owner_id", operator: "EQ", value: choice.ownerId },
          { propertyName: "hs_task_status", operator: "EQ", value: "COMPLETED" },
          { propertyName: "hs_timestamp", operator: "GTE", value: String(Date.parse(`${date}T00:00:00+03:00`)) },
          { propertyName: "hs_timestamp", operator: "LT", value: String(Date.parse(`${date}T00:00:00+03:00`) + 86_400_000) },
        ]);
        const [direct, people] = await Promise.all([readLeadOperationsAssociations("tasks", "companies", completed.map(task => task.id)), readLeadOperationsAssociations("tasks", "contacts", completed.map(task => task.id))]);
        const related = await readLeadOperationsAssociations("contacts", "companies", [...new Set([...people.ids.values()].flat())]);
        const completedCompanies = new Map<string, string>();
        for (const task of completed) {
          const ids = [...new Set([...(direct.ids.get(task.id) || []), ...(people.ids.get(task.id) || []).flatMap(id => related.ids.get(id) || [])])];
          if (ids.length !== 1 || direct.incomplete.has(task.id) || people.incomplete.has(task.id) || (people.ids.get(task.id) || []).some(id => related.incomplete.has(id))) throw new FollowupTaskError("Completed work has unresolved company links. Review it before adding companies to the daily quota.");
          completedCompanies.set(task.id, ids[0]);
        }
        const companyIds = [...new Set([...ownerCompanyIds, ...completedCompanies.values(), choice.companyId])];
        if (companyIds.length > 400) throw new FollowupTaskError("Existing daily workload exceeds the bounded write check. Work the current queue before adding tasks.");
        const freshInventory = identity ? await getAcquisitionAccount(normalizedCompanyDomain(identity.properties.domain)).catch(() => null) : null;
        const accounts = await readLeadOperationsAccounts(companyIds, freshInventory ? [freshInventory] : []);
        const rows = accounts.map(account => classifyLeadOperationsAccount(account, date));
        verifiedRow = rows.find(candidate => candidate.companyId === choice.companyId);
        if (!verifiedRow || verifiedRow.ownerId !== choice.ownerId || verifiedRow.contactId !== choice.contactId || verifiedRow.bucket !== choice.bucket || verifiedRow.existingTaskId
          || !["push_new", "push_follow_up"].includes(verifiedRow.action)) throw new FollowupTaskError("Company-wide history changed; refresh the plan before adding a task.");
        const dueCompanies = new Set(ownerCompanyIds);
        const complete = rows.filter(candidate => dueCompanies.has(candidate.companyId));
        if (complete.length !== dueCompanies.size) throw new FollowupTaskError("Existing due company workload could not be fully verified.");
        const completedItems = completed.map(task => {
          const companyId = completedCompanies.get(task.id)!;
          const account = accounts.find(candidate => candidate.companyId === companyId);
          if (!account) throw new FollowupTaskError("A completed company could not be read. No capacity was inferred.");
          const subject = clean(task.properties.hs_task_subject);
          const bucket: LeadOperationsBucket | "unknown" = /\| Follow-up$/i.test(subject) ? "follow_up" : /\| New company$/i.test(subject) ? "new" : "unknown";
          return { companyId, domain: account.domain, bucket };
        });
        if (completedItems.some(item => item.companyId === choice.companyId || item.domain === verifiedRow!.domain)) throw new FollowupTaskError("This company already has completed work scheduled for the selected day. No second company slot was added.");
        const capacity = summarizeLeadOperationsCapacity([...complete, ...completedItems]);
        const counted = choice.bucket === "new" ? capacity.newCompanies : capacity.followUps;
        const bucketCap = choice.bucket === "new" ? LEAD_OPERATIONS_POLICY.newTarget : LEAD_OPERATIONS_POLICY.followUpTarget;
        if (counted + capacity.unknownCompanies >= bucketCap || capacity.total >= 100) throw new FollowupTaskError(`Existing work consumes the selected company quota (${counted} classified in this bucket; ${capacity.unknownCompanies} companies with unresolved bucket evidence; ${capacity.total} distinct daily companies). No extra task created.`);
        const token = verifiedRow.companyName.match(/[a-zA-Z]{5,}/)?.[0];
        if (!token) throw new FollowupTaskError("Review this company alias manually before the first task push.");
        const aliases = await searchAll("companies", ["name", "domain"], [{ propertyName: "name", operator: "CONTAINS_TOKEN", value: token }]);
        if (aliases.some(company => company.id !== choice.companyId && normalizedCompanyName(company.properties.name) === normalizedCompanyName(verifiedRow!.companyName)
          && normalizedCompanyDomain(company.properties.domain) !== verifiedRow!.domain)) throw new FollowupTaskError("Company legal-name alias exists on another domain. Review CRM identity first.");
      },
      create: async () => {
        const token = process.env.HUBSPOT_PRIVATE_APP_TOKEN;
        if (!token || !verifiedRow) throw new FollowupTaskError("Validated server-side task context is unavailable.");
        const body = [
          `Company: ${verifiedRow.companyName} | ${verifiedRow.domain} | Saudi Arabia | ${verifiedRow.employeeCount} employees`,
          `Contact: ${verifiedRow.contactName} | ${verifiedRow.contactTitle}`,
          `Phone: ${verifiedRow.phone} (${verifiedRow.phoneVerified ? "CRM status records a tested number" : "Saudi mobile format only; identity and deliverability not dial-verified"})`,
          `Purpose: ${choice.bucket === "new" ? "First company outreach" : "Continue the existing contact follow-up"}`,
          verifiedRow.reason, `CRM rechecked: ${verifiedRow.checkedAt}`, `Run: lead-operations:${date}:${choice.companyId}`,
        ].join("\n");
        attempted = true;
        const response = await fetch("https://api.hubapi.com/crm/v3/objects/tasks", {
          method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ properties: { hs_task_subject: title, hs_task_body: body, hs_timestamp: dueAt, hubspot_owner_id: choice.ownerId, hs_task_type: "CALL", hs_task_status: "NOT_STARTED", hs_task_priority: "MEDIUM" },
            associations: [{ to: { id: choice.contactId }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 204 }] }, { to: { id: choice.companyId }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 192 }] }] }),
          cache: "no-store", signal: AbortSignal.timeout(25_000),
        });
        if (!response.ok) throw new FollowupTaskError(`Task request returned HTTP ${response.status}. Reconcile before retrying.`, 502);
        const task = await response.json() as { id?: string };
        if (!task.id) throw new FollowupTaskError("Task request returned no ID. Reconcile before retrying.", 502);
        createdId = String(task.id); return { id: createdId, properties: {} } as HubSpotRecord;
      }, verify,
    });
    invalidateLeadOperations();
    return { ...choice, status: result.reused ? "reused" : "created", taskId: result.task.id, dueAt: clean(result.task.properties.hs_timestamp), taskUrl: taskUrl(result.task.id) };
  } catch (error) {
    return { ...choice, status: attempted ? "uncertain" : "blocked", ...(createdId ? { taskId: createdId, taskUrl: taskUrl(createdId) } : {}), reason: error instanceof Error ? error.message : "Task eligibility could not be confirmed." };
  }
}
