import { FollowupTaskError } from "./rm-task-journal.ts";
import { ATS_FIELDS, workspaceAtsInfo } from "./workspace-ats-fields.ts";
import { lookupWorkspaceAts, type AtsFinding } from "./workspace-ats-research.ts";
import { newsDomain } from "./workspace-news.ts";
import type { HubSpotPropertyDefinition } from "./hubspot.ts";
import type { WorkspaceTask } from "./workspace-task-types.ts";
import type { SdrKey } from "./sdr-owners.ts";

type Crm = Pick<typeof import("./hubspot.ts"), "batchRead" | "getPropertyDefinitions" | "updateWorkspaceAtsOnce">;
type FindTask = (actor: SdrKey, id: string) => Promise<WorkspaceTask | null>;
type Fields = Record<string, unknown>;
const pending = new Set<string>();
const clean = (fields: Fields, key: string) => String(fields[key] ?? "").trim();

function changesFor(result: AtsFinding, record: Fields, definitions: HubSpotPropertyDefinition[]) {
  const changes: Record<string, string> = {};
  if (result.kind === "inconclusive") return { changes, status: "insufficient" as const };
  // A missing property or an incomplete CRM read is never treated as a blank.
  if (ATS_FIELDS.some(key => !Object.hasOwn(record, key))) return { changes, status: "schema" as const };
  const current = (key: string) => clean(record, key);
  const proposed: Record<string, string> = {};
  if (result.kind === "not_found") {
    if (ATS_FIELDS.some(key => key !== "career_page_status" && current(key))) return { changes, status: "protected" as const };
    proposed.career_page_status = "not_found";
  } else {
    if (current("career_page_status")) return { changes, status: "protected" as const };
    proposed.career_page_url = result.careerUrl;
    if (result.kind === "vendor" || result.kind === "direct") {
      if (result.vendor) {
        proposed.detected_ats = result.vendor;
        proposed.ats_confidence = "high";
      } else if (current("detected_ats") || current("ats_confidence")) {
        return { changes, status: "protected" as const };
      }
      proposed.ats_status = result.vendor ? "detected" : "not_detected";
      proposed.ats_evidence_url = result.evidenceUrl;
      proposed.ats_evidence_reason = result.reason;
    }
  }
  for (const [name, value] of Object.entries(proposed)) {
    if (current(name) === value) continue;
    if (current(name)) return { changes: {}, status: "protected" as const };
    const field = definitions.find(f => f.name === name);
    const expectedEnum = ["career_page_status", "ats_confidence", "ats_status"].includes(name);
    if (!field || field.archived || field.calculated || field.modificationMetadata?.readOnlyValue ||
        (expectedEnum ? field.type !== "enumeration" || !field.options?.some(o => !o.hidden && o.value === value)
          : field.type !== "string")) return { changes: {}, status: "schema" as const };
    changes[name] = value;
  }
  return { changes, status: Object.keys(changes).length ? "ready" as const : "unchanged" as const };
}

export async function checkWorkspaceAts(
  actor: SdrKey, taskId: string, companyId: string, getTask: FindTask, crm: Crm, search = lookupWorkspaceAts,
  preview = false,
) {
  const verify = async () => {
    const task = await getTask(actor, taskId);
    if (!task || task.id !== taskId || task.owner !== actor || task.status === "COMPLETED" || task.doNotContact ||
        !task.ats?.linked || !task.contactId || task.companyId !== companyId || !newsDomain(task.domain)) {
      throw new FollowupTaskError("The active task and company could not be verified. Refresh the worklist.", 409);
    }
    return task;
  };
  const task = await verify(), domain = newsDomain(task.domain);
  if (pending.has(companyId)) throw new FollowupTaskError("This company is already being checked. Refresh shortly.");
  pending.add(companyId);
  try {
    if (task.ats?.vendor && task.ats.careerUrl) return { info: task.ats, status: "unchanged" as const };
    const read = async () => {
      const [company] = await crm.batchRead("companies", [companyId], ["domain", ...ATS_FIELDS]);
      if (!company || company.archived || company.id !== companyId || newsDomain(clean(company.properties, "domain")) !== domain) {
        throw new FollowupTaskError("Company details changed. Refresh the worklist.");
      }
      return company.properties;
    };
    const lookup = await search(domain).catch(error => {
      if (error instanceof Error && error.message === "Daily news limit reached.") {
        throw new FollowupTaskError("Daily search budget reached. Try again tomorrow.", 429);
      }
      throw new FollowupTaskError("Public search is unavailable. HubSpot was not changed.", 503);
    });
    const fields = await crm.getPropertyDefinitions("companies", ATS_FIELDS).catch(() => []);
    // Searches can take several seconds. Re-check both the authorization and
    // the latest company values immediately before constructing the PATCH.
    const [fresh, current] = await Promise.all([verify(), read()]);
    if (newsDomain(fresh.domain) !== domain || fresh.contactId !== task.contactId) {
      throw new FollowupTaskError("Task details changed. Refresh the worklist.");
    }
    const info = workspaceAtsInfo(current, true);
    const { changes, status } = changesFor(lookup.result, current, fields);
    if (status !== "ready") return { ...lookup, info, status };
    if (preview) return { ...lookup, info: workspaceAtsInfo({ ...current, ...changes }, true), status: "preview" as const };
    await crm.updateWorkspaceAtsOnce(companyId, changes).catch(() => undefined);
    // The request could have succeeded even on timeout. Never retry a write.
    const after = await read().catch(() => null);
    if (!after || !Object.entries(changes).every(([name, value]) => clean(after, name) === value)) {
      return { ...lookup, info, status: "unconfirmed" as const };
    }
    return { ...lookup, info: workspaceAtsInfo(after, true), status: "saved" as const };
  } finally { pending.delete(companyId); }
}

export type WorkspaceAtsResponse = Awaited<ReturnType<typeof checkWorkspaceAts>>;
