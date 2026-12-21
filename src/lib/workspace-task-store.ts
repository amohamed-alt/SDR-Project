import { activeStates, concurrentContact, concurrentQueue, contactOwnerProblem, ownershipProblem, primaryLinks } from "./ownership-rules.ts";
import { RECRUITING_FIELDS, recruitingEvidence } from "./recruiting-evidence.ts";
import {formEvidence} from "./inbound-evidence.ts";
import { createHash } from "node:crypto";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {cachedNews} from "./workspace-news.ts";
import {planCall} from "./workspace-followups.ts";
import { contactStops, restrictedPeople } from "./workspace-contact-stop.ts";
import { withChannelStops } from "./channel-preferences.ts";
import { getTrials } from "./workspace-trials.ts";
import { SDR_OWNERS, type SdrKey } from "./sdr-owners.ts";
import { CONTACT_LINKEDIN_PROPERTIES, contactLinkedInProfile } from "./linkedin-profile.ts";
import { normalizeCountry } from "./country-normalization.ts";
import { canonicalCountry } from "./workspace-country.ts";
import { ATS_FIELDS, workspaceAtsInfo } from "./workspace-ats-fields.ts";
import { maqsamPhone } from "./maqsam-phone.ts";
import {isNumberOwner,newPhones,phoneCoverage,phoneKey} from "./workspace-numbers.ts";
import { CONTACT_REVIEW_FIELDS, contactDisposition } from "./rm-review-core.ts";
import { hubspotListUrl, hubspotRecordUrl } from "./config.ts";
import { ATTEMPT_DISPOSITIONS, CONNECTED_DISPOSITIONS, WRONG_NUMBER_DISPOSITION } from "./meeting-creator-queue.ts";
import { createJournaledTask, FollowupTaskError, taskIntentExists } from "./rm-task-journal.ts";
import { taskKind } from "./workspace-task-kind.ts";
import { managedNew, SOURCE_FIELDS } from "./workspace-stock.ts";
import { onlineLeadsPage } from "./workspace-online-leads.ts";
import { nextObjectId } from "./workspace-task-page.ts";
import type { HubSpotRecord } from "./types.ts";
import type { PropertyLabels, SearchFilter } from "./hubspot.ts";
import type {
  WorkspaceAssignment, WorkspaceCandidate, WorkspaceCandidatesResponse, WorkspaceScope,
  WorkspaceTask, WorkspaceTasksResponse, WorkspaceSector,
} from "./workspace-task-types.ts";

type Crm = Pick<typeof import("./hubspot.ts"),
  "readAssociations" | "confirmEmptyHistory" | "batchRead" | "searchWorkspacePage" | "getPropertyDefinitions" |
  "listOwners" | "availablePropertyNames" | "completeTaskOnce" | "updateTaskDueDatesOnce" | "createFollowupTaskOnce">;
export const OPEN = activeStates;
const MARKER = "[SDR · Abdullah]";
const TASK_FIELDS = ["hs_task_subject", "hs_task_status", "hs_task_type", "hs_timestamp", "hubspot_owner_id",
  "hs_task_priority", "hs_task_body", ...SOURCE_FIELDS];
const COMPANY_FIELDS = ["name", "domain", "country", "gtm_country", "notes_next_activity_date"];
const INDUSTRY_FIELDS = ["gtm_industry", "industry"];
const ACCOUNT_DETAILS = [...INDUSTRY_FIELDS, "industry__tl_", "hs_employee_range", "numberofemployees", "gtm_employee_count"];
const PERSON_DETAILS = ["gtm_additional_phone_numbers", "hs_time_to_first_engagement", "in_progress_sub_status", "numemployees", "notes_last_contacted"];
const BASE_CONTACT = ["firstname", "lastname", "country", "jobtitle", "mobilephone", "phone", "email", "company",
  "company_id", "notes_next_activity_date", "hs_email_optout", "hs_lead_status"];
const OPTIONAL_CONTACT = [...CONTACT_LINKEDIN_PROPERTIES, ...CONTACT_REVIEW_FIELDS, "hs_email_bounce", "hs_analytics_source","createdate","recent_conversion_date","recent_conversion_event_name",
  "associatedcompanyid","phone_number_status", "sdr_outreach_outcome", "sdr_followup_signal", "hs_sequences_is_enrolled", "do_not_contact", "do_not_call",
  "whatsapp_opt_in", "whatsapp_opt_out", "hs_whatsapp_opt_out", "do_not_whatsapp"];
// HubSpot can return 207 for a mix of linked and unlinked tasks. Accept only
// individually accounted-for missing sources. A missing link never supplies
// contact details or proves eligibility for a company write.
const ACCOUNTED = { complete: true, allowMissingSources: true } as const;
const STRICT = { complete: true, requireEverySource: true } as const;
const unique = (ids: string[]) => [...new Set(ids.filter(Boolean))];
const idsOf = (links: Map<string, string[]>) => unique([...links.values()].flat());
const byId = (records: HubSpotRecord[]) => new Map(records.filter(r => !r.archived).map(r => [r.id, r]));
const value = (row: HubSpotRecord | undefined, key: string) => String(row?.properties[key] ?? "").trim();
const knownValue = (row: HubSpotRecord | undefined, key: string) =>
  row?.properties[key] === undefined ? undefined : value(row, key);
const companyOf = (r?: HubSpotRecord) => value(r,"associatedcompanyid") || value(r,"company_id");
const yes = (raw: string) => /^(true|yes|1)$/i.test(raw);
const single = (ids: string[] = []) => ids.length === 1 ? ids[0] : "";
const when = (ts: string) => /^\d{13}$/.test(ts) ? Number(ts) : Date.parse(ts);
const isOpen = (r: HubSpotRecord) => OPEN.includes(value(r, "hs_task_status"));
const owns = (r: HubSpotRecord, owner: SdrKey) => value(r, "hubspot_owner_id") === SDR_OWNERS[owner].ownerId;

// Match full industry labels and their HubSpot enum spellings. Company names,
// job titles and free-text notes are not evidence of a sector.
const industries = new Map<string,WorkspaceSector>([
  ["sports","sports"], ["spectator sports","sports"], ["sports teams clubs","sports"],
  ["airline","airline"], ["airlines","airline"], ["airlines aviation","airline"],
  ["hospitality","hospitality"], ["hotels","hospitality"], ["hotels resorts","hospitality"],
  ["retail","retail"], ["retail trade","retail"],
  ["healthcare","healthcare"], ["health care","healthcare"], ["hospital health care","healthcare"],
  ["hospitals health care","healthcare"], ["medical practice","healthcare"],
  ["education","education"], ["education management","education"], ["higher education","education"],
  ["primary secondary education","education"],
  ["banking","banking"], ["commercial banking","banking"], ["retail banking","banking"],
  ["logistics","logistics"], ["logistics supply chain","logistics"], ["warehousing","logistics"],
  ["technology","technology"], ["computer software","technology"], ["software development","technology"],
  ["information technology","technology"], ["information technology services","technology"],
  ["it services it consulting","technology"],
]);
function companySector(company:HubSpotRecord|undefined, fields:string[]):WorkspaceSector {
  const matched=new Set<WorkspaceSector>();
  for(const field of fields){
    const label=value(company,field).toLowerCase().replace(/[_/&-]+/g," ").replace(/\band\b/g," ").replace(/\s+/g," ").trim();
    const sector=industries.get(label);
    if(sector)matched.add(sector);
  }
  return matched.size===1?[...matched][0]:"unknown";
}

function worklistDetails(contact: HubSpotRecord | undefined, company: HubSpotRecord | undefined,
  personLabels: PropertyLabels, companyLabels: PropertyLabels) {
  const leadStatus = knownValue(contact, "hs_lead_status");
  const reason = value(contact, "in_progress_sub_status");
  const source = knownValue(contact, "hs_analytics_source");
  const range = value(company, "hs_employee_range");
  const employeeCount = ["numberofemployees", "gtm_employee_count"]
    .map(key => Number(value(company, key))).find(n => Number.isSafeInteger(n) && n > 0);
  // Only expose CRM labels. A free-text GTM field can contain arbitrary notes.
  const [industrySource, industry] = ([
    ["industry", companyLabels.get("industry")?.get(value(company, "industry"))],
    ["industry__tl_", companyLabels.get("industry__tl_")?.get(value(company, "industry__tl_"))],
    ["gtm_industry", companyLabels.get("industry")?.get(value(company, "gtm_industry").toUpperCase().replace(/[^A-Z0-9]+/g, "_"))],
  ] as const).find(([, label]) => label?.trim()) ?? [];
  return {
    leadStatus, companyLeadStatus: knownValue(company, "hs_lead_status"),
    inProgressReason: leadStatus === "IN_PROGRESS" && reason
      ? personLabels.get("in_progress_sub_status")?.get(reason) || reason : undefined,
    lastContacted: knownValue(contact, "notes_last_contacted"),
    onlineSource: source === undefined ? undefined :
      /^(ORGANIC_SEARCH|PAID_SEARCH|EMAIL_MARKETING|SOCIAL_MEDIA|REFERRALS|OTHER_CAMPAIGNS|DIRECT_TRAFFIC|PAID_SOCIAL|AI_REFERRALS)$/.test(source),
    industry, industrySource, employeeCount,
    companySize: range || (employeeCount ? undefined : personLabels.get("numemployees")?.get(value(contact, "numemployees"))),
  };
}

export function riyadhDay(date = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Riyadh" }).format(date);
}

// Display-only. Never change the verified number used by dial, WhatsApp or call receipts.
function profilePhones(contact: HubSpotRecord, country: string) {
  const results: NonNullable<WorkspaceTask["phoneDetails"]> = [];
  const seen = new Set<string>();
  const add = (label: typeof results[number]["label"], raw: string) => {
    const number = maqsamPhone(raw, country);
    if (!number || seen.has(number)) return;
    seen.add(number);
    results.push({ label, number });
  };
  add("Mobile", value(contact,"mobilephone"));
  add("Phone", value(contact,"phone"));
  for (const raw of value(contact,"gtm_additional_phone_numbers").split(/[\r\n,;|،؛]+/)) add("Additional", raw);
  return results;
}

export function workspaceContactFlags(country:string,contact?: HubSpotRecord) {
  const field = (key: string) => value(contact, key);
  const doNotContact = !contact || contactDisposition(contact.properties).stopped ||
    yes(field("do_not_contact")) || yes(field("do_not_call")) ||
    [field("sdr_outreach_outcome"), field("sdr_followup_signal")].some(x => /^(do[ _-]?not[ _-]?contact|not[ _-]?interested|no[ _-]?follow[ _-]?up)/i.test(x)) ||
    /^(do[ _-]?not[ _-]?contact|unsubscribed|do[ _-]?not[ _-]?call)$/i.test(field("hs_lead_status"));
  const wrong = /^(wrong[ _]?number|exhausted|invalid)$/i.test(field("phone_number_status"));
  const phone = wrong ? "" : [field("mobilephone"), field("phone")]
    .map(p => maqsamPhone(p,country)).find(Boolean) || "";
  const whatsappDeclined = ["whatsapp_opt_out","hs_whatsapp_opt_out","do_not_whatsapp"].some(k=>yes(field(k))) ||
    /^(no|false|0|declined|opted[ _-]?out|unsubscribed)$/i.test(field("whatsapp_opt_in"));
  return {
    doNotContact, phone,
    emailOptOut: doNotContact || yes(field("hs_email_optout")) || Number(field("hs_email_bounce")) > 0,
    whatsappDeclined, whatsappOptIn: !!phone && !doNotContact && !whatsappDeclined && yes(field("whatsapp_opt_in")),
  };
}

function countryDetails(contact?: HubSpotRecord, company?: HubSpotRecord): Pick<WorkspaceTask,"country"|"countrySource"> {
  const [countrySource, raw] = ([
    ["contact.country", value(contact, "country")],
    ["company.country", value(company, "country")],
    ["company.gtm_country", value(company, "gtm_country")],
  ] as const).find(([, text]) => text) ?? [];
  return { country: normalizeCountry(raw || ""), countrySource };
}

function describe(contact?: HubSpotRecord, company?: HubSpotRecord, selectedCountry?:string): WorkspaceCandidate {
  const get = (key: string) => value(contact, key);
  const country=selectedCountry ?? countryDetails(contact, company).country;
  return {
    contactId: contact?.id || "", contactUrl: contact ? hubspotRecordUrl("contact", contact.id) : "",
    companyId: company?.id || "", company: value(company, "name") || get("company"), domain: value(company, "domain"),
    firstName: get("firstname"), lastName: get("lastname"), title: get("jobtitle"), email: get("email"),
    country, linkedin: contactLinkedInProfile(contact?.properties), ...workspaceContactFlags(country,contact),
  };
}

function pending(row: HubSpotRecord) {
  const signal = value(row, "sdr_followup_signal");
  return !!value(row, "notes_next_activity_date") || !!value(row, "rm_next_followup_date") ||
    /^(replied_connected|replacement_task_created)$/i.test(value(row,"sdr_outreach_outcome")) ||
    yes(value(row, "hs_sequences_is_enrolled")) || (!!signal && !/^(none|no|false|0)$/i.test(signal));
}

function eligibilityMessage(candidate: WorkspaceCandidate) {
  if (!candidate.contactId || !candidate.companyId || !candidate.company) return "Primary company or contact could not be verified.";
  if (candidate.doNotContact) return "Contact is suppressed or disqualified.";
  if (!candidate.phone) return "A usable phone is required for a call task.";
  return "";
}

export function createWorkspaceTaskStore(crm: Crm, directory = "/app/data/workspace-tasks", checkPrimary = false) {
  // Keep a fixed time for a manually rescheduled stock task across reloads.
  // Write intent before the CRM call so a timeout cannot lose the hold. It
  // only applies if the fresh owner, task ID and exact HubSpot due time match.
  const holds = (date:Date) => path.join(directory,"manual-due",riyadhDay(date));
  const holdId = (owner:SdrKey,id:string,at:number) =>
    createHash("sha256").update([owner,id,at].join("|")).digest("hex");
  async function reserveTime(owner:SdrKey,id:string,at:number) {
    const dir = holds(new Date(at));
    await mkdir(dir,{recursive:true,mode:0o700});
    try {
      await writeFile(path.join(dir,holdId(owner,id,at)),"",{flag:"wx",mode:0o600});
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code!=="EEXIST") throw error;
    }
  }
  async function contactFields(labels?: PropertyLabels) {
    const available = await crm.availablePropertyNames("contacts", labels);
    const optional = labels ? [...OPTIONAL_CONTACT, ...PERSON_DETAILS] : OPTIONAL_CONTACT;
    return unique([...BASE_CONTACT, ...optional.filter(k => available.has(k))]);
  }

  async function rows(owner: SdrKey, records: HubSpotRecord[], beforeDial = false, fresh = false): Promise<WorkspaceTask[]> {
    // Rejected owners must be removed before any associated personal data is fetched.
    const tasks = records.filter(r => owns(r, owner) && isOpen(r) && !r.archived);
    if (!tasks.length) return [];
    const ids = tasks.map(r => r.id);
    const personLabels: PropertyLabels = new Map(), companyLabels: PropertyLabels = new Map();
    const [links, companies, fields, companyFields] = await Promise.all([
      crm.readAssociations("tasks", "contacts", ids, ACCOUNTED),
      crm.readAssociations("tasks", "companies", ids, ACCOUNTED), contactFields(personLabels),
      crm.availablePropertyNames("companies", companyLabels).then(known=>[...ACCOUNT_DETAILS,...ATS_FIELDS,...RECRUITING_FIELDS].filter(key=>known.has(key))).catch((): string[]=>[]),
    ]);
    // Never choose an arbitrary person when a task is associated with multiple contacts.
    const people = byId(await crm.batchRead("contacts", unique(ids.map(id => single(links.get(id)))), unique([...fields,"sdr_owner","hubspot_owner_id"])));
    const primary = checkPrimary
      ? await crm.readAssociations("contacts","companies",[...people.keys()],primaryLinks) : undefined;
    // A legacy company_id may linger after a real association was removed.
    // Never load that record or attach work to it in the verified Worklist.
    const accountFor=(person?:HubSpotRecord) => primary
      ? (person && single(primary.get(person.id))) || value(person, "associatedcompanyid")
      : companyOf(person);
    const companyIds = unique([...ids.map(id => single(companies.get(id))), ...[...people.values()].map(accountFor)]);
    const industryFields = INDUSTRY_FIELDS.filter(key => companyFields.includes(key));
    const accounts = byId(await crm.batchRead("companies", companyIds, [...COMPANY_FIELDS,...companyFields,"sdr_owner","hs_lead_status"]));
    return Promise.all(tasks.map(async (task): Promise<WorkspaceTask> => {
      const contact = people.get(single(links.get(task.id)));
      const company = accounts.get(accountFor(contact) || single(companies.get(task.id)));
      // A task with competing account links cannot authorize an account update.
      const linkedCompanies = companies.get(task.id) ?? [];
      const actual = contact && primary?.get(contact.id);
      const linked = !!company && !!contact && linkedCompanies.length <= 1 &&
        (linkedCompanies[0] || single(actual) || value(contact, "associatedcompanyid")) === company.id &&
        (!accountFor(contact) || accountFor(contact) === company.id);
      const personIds = links.get(task.id) ?? [];
      const solo = !!primary && !!contact && personIds.length === 1 && !linkedCompanies.length &&
        !actual?.length && !value(contact,"associatedcompanyid");
      let ownershipReason = solo ? contactOwnerProblem(owner,contact)
        : ownershipProblem(owner,personIds,linkedCompanies,contact,company,actual);
      if (solo && !ownershipReason && fresh) {
        // A 207 missing source is not proof of an empty association. Confirm
        // only the missing edges on use, not for every row in a page.
        if ((!companies.has(task.id) && !await crm.confirmEmptyHistory("tasks","companies",task.id)) ||
            (!primary.has(contact.id) && !await crm.confirmEmptyHistory("contacts","companies",contact.id)))
          ownershipReason = "Task links changed. Refresh the queue";
        else ownershipReason = await concurrentContact(crm,owner,contact.id,task.id);
      }
      if (beforeDial && !ownershipReason && linked && contact && company)
        ownershipReason = await concurrentQueue(crm,owner,contact,company,task.id);
      const { country, countrySource } = countryDetails(contact, company);
      const details = describe(contact, company, country);
      const worklist = worklistDetails(contact, company, personLabels, companyLabels);
      const subject = value(task, "hs_task_subject");
      const ownershipConflict=!!(ownershipReason && (linked || solo)) || [contact,company].some(row=>value(row,"sdr_owner")&&value(row,"sdr_owner")!==SDR_OWNERS[owner].ownerId);
      const contactOnly = solo && !ownershipConflict;
      const stock = managedNew(task)&&!ownershipConflict;
      if(ownershipConflict)details.doNotContact=true;
      const body = value(task, "hs_task_body");
      const due = when(value(task, "hs_timestamp"));
      const created=when(value(contact,"createdate"));
      const engagement=value(contact,"hs_time_to_first_engagement");
      const now=Date.now();
      const form=ownershipConflict||details.doNotContact?undefined:
        formEvidence(value(contact,"recent_conversion_event_name"),value(contact,"recent_conversion_date"),now);
      const recentInbound=form?form.kind==="demo"&&Date.parse(form.at)>now-7*86400000:
        created<=now&&created>now-7*86400000&&worklist.onlineSource;
      const stops=await contactStops(details.contactId),stop=stops.all;
      const workspaceStop=stop?{key:stop,crmBlocked:details.doNotContact}:undefined;
      if(stop)details.doNotContact=true;
      const trials = details.contactId && (details.companyId || contactOnly)
        ? await getTrials({...details,id:task.id,owner,contactOnly:contactOnly || undefined}) : undefined;
      return {
        ...worklist, countrySource,
        ...(contactOnly ? {contactOnly:true as const} : {}),
        ...((linked || contactOnly) && contact && !ownershipConflict && !details.doNotContact && !stops.call && details.phone
          ? {phoneDetails:profilePhones(contact,country)} : {}),
        ...(linked&&!ownershipConflict&&company?{recruiting:recruitingEvidence(company.properties)}:{}),
        ...(Number.isFinite(created)&&created>0&&created<=now?{inboundCreatedAt:new Date(created).toISOString()}:{}),
        ...(/^\d+$/.test(engagement)&&Number.isSafeInteger(Number(engagement))?{firstEngagementMs:Number(engagement)}:{}),
        ...(form&&!stop?{form}:{}),
        ...(trials && (trials.attempts||trials.wrong||trials.connected||trials.replied||trials.email||trials.linkedin||trials.whatsapp) ? {trials}:{}),
        ...withChannelStops(details,stops),...(workspaceStop?{workspaceStop}:{}),...(linked&&!ownershipConflict?{insights:true}:{}),...(recentInbound?{recentInbound:true}:{}), ownershipConflict, ...(ownershipReason?{ownershipReason}:{}), owner, id: task.id, subject, due: Number.isFinite(due) ? new Date(due).toISOString() : "",
        ats: company ? workspaceAtsInfo(company.properties, linked) : undefined,
        type: value(task, "hs_task_type"), priority: value(task, "hs_task_priority"), status: value(task, "hs_task_status"),
        assignedByAbdullah: subject.startsWith(MARKER + " "),
        managedNew: stock, kind: stock ? "new" : taskKind(subject, body), sector: companySector(company,industryFields),
        context: body.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").slice(0, 800),
        taskUrl: details.contactUrl || (company ? hubspotRecordUrl("company", company.id) : hubspotListUrl("task")),
      };
    }));
  }

  async function list(owner: SdrKey, scope: WorkspaceScope, after?: string, now = new Date(), stable = false): Promise<WorkspaceTasksResponse> {
    const filters: SearchFilter[] = [
      { propertyName: "hubspot_owner_id", operator: "EQ", value: SDR_OWNERS[owner].ownerId },
      { propertyName: "hs_task_status", operator: "IN", values: OPEN },
    ];
    if (scope === "today") {
      const start = Date.parse(riyadhDay(now) + "T00:00:00+03:00");
      filters.push({ propertyName: "hs_timestamp", operator: "BETWEEN", value: String(start), highValue: String(start + 86_400_000 - 1) });
    }
    if (scope === "overdue") filters.push({ propertyName: "hs_timestamp", operator: "LT", value: String(now.getTime()) });
    // Mutable result sets skip rows with offset paging when a task on an earlier page is
    // completed. The Worklist keeps the initial count and sorts by due date on screen.
    // Legacy consumers, including the strict morning coverage check, keep offset totals.
    if (stable && after) filters.push({propertyName:"hs_object_id",operator:"GT",value:after});
    const page = await crm.searchWorkspacePage("tasks", ["hs_object_id"], filters,
      stable ? "hs_object_id" : "hs_timestamp", 100, stable ? undefined : after);
    // HubSpot search is eventually consistent. Re-read current ownership and status.
    const fresh = byId(await crm.batchRead("tasks", page.results.map(r => r.id), TASK_FIELDS));
    const active = page.results.flatMap(item => {
      const r = fresh.get(item.id);
      if (!r) return [];
      const ts = when(value(r, "hs_timestamp"));
      if (scope === "today" && (!Number.isFinite(ts) || riyadhDay(new Date(ts)) !== riyadhDay(now))) return [];
      if (scope === "overdue" && !(ts < now.getTime())) return [];
      return [r];
    });
    const next = stable ? nextObjectId(page,after) : page.paging?.next?.after ? String(page.paging.next.after) : null;
    const tasks = await rows(owner,active);
    if(scope==="today")for(const task of tasks){
      if(task.insights&&task.domain&&cachedNews(task.domain,task.company)?.source)task.verifiedSignal=true;
    }
    // A single local directory read for today's queue, no per-task lookups
    // or history requests when scanning all open tasks or morning inventory.
    if (stable && scope==="today" && tasks.some(t=>t.managedNew)) {
      const saved = new Set(await readdir(holds(now)).catch(error=>{
        if (error.code==="ENOENT") return [];
        throw error;
      }));
      for (const task of tasks) {
        const due = when(task.due);
        if (task.managedNew && saved.has(holdId(owner,task.id,due))) {
          if(due>now.getTime())task.manualDue=true;
          else task.repScheduled=true;
        }
      }
    }
    return { tasks, owner, total: page.total, after: next };
  }

  async function online(owner:SdrKey, after?:string,view:"forms"|"all"="all") {
    return onlineLeadsPage(crm, owner, after, await contactFields(), describe, isOpen,view);
  }

  async function owned(owner: SdrKey, taskId: string) {
    const [task] = await crm.batchRead("tasks", [taskId], TASK_FIELDS);
    return task && task.id === taskId && owns(task, owner) && !task.archived ? task : null;
  }

  async function get(owner: SdrKey, taskId: string, beforeDial = false) {
    const task = await owned(owner, taskId);
    return task && isOpen(task) ? (await rows(owner, [task], beforeDial, true))[0] || null : null;
  }

  async function verifyOptions(options: Record<string, string>) {
    const fields = await crm.getPropertyDefinitions("tasks", Object.keys(options));
    for (const [name, v] of Object.entries(options)) {
      if (!fields.find(f => f.name === name)?.options?.some(o => o.value === v && !o.hidden)) {
        throw new FollowupTaskError("HubSpot task options could not be verified.", 502);
      }
    }
  }
  // Reject overlapping clicks for this task in the current worker. CRM reads
  // before and after each change also guard against stale tabs and reassignment.
  const updating = new Set<string>();
  async function updateOne<T>(id:string, action:()=>Promise<T>) {
    if (updating.has(id)) throw new FollowupTaskError("This task is being updated. Refresh before retrying.");
    updating.add(id);
    try { return await action(); } finally { updating.delete(id); }
  }
  function complete(owner:SdrKey, taskId:string, expectedDue?:string) {
    return updateOne(taskId, async () => {
      await verifyOptions({ hs_task_status: "COMPLETED" });
      const task = await owned(owner, taskId);
      if (!task) throw new FollowupTaskError("Task not found or reassigned.", 404);
      if (value(task, "hs_task_status") === "COMPLETED") return { completed: true, taskId, reused: true };
      if (!isOpen(task)) throw new FollowupTaskError("Unknown task status. Check HubSpot before updating.");
      // The task may have been moved while the rep worked through the queue.
      const due = value(task, "hs_timestamp");
      if (expectedDue !== undefined && (due ? when(due) !== Date.parse(expectedDue) : expectedDue !== "")) {
        throw new FollowupTaskError("The due date changed in HubSpot. Refresh the queue before completing this task.");
      }
      // A timeout can happen after the write succeeds. Verify instead of retrying it.
      try { await crm.completeTaskOnce(taskId); } catch { /* Verify the CRM value below. */ }
      const result = await owned(owner, taskId);
      if (value(result || undefined, "hs_task_status") !== "COMPLETED") {
        throw new FollowupTaskError("Could not verify completion. Review HubSpot before retrying.", 502);
      }
      return { completed: true, taskId, reused: false };
    });
  }

  function reschedule(owner:SdrKey, taskId:string, expectedDue:string, due:string) {
    return updateOne(taskId, async () => {
      const target = Date.parse(due);
      if (!Number.isFinite(target) || new Date(target).toISOString() !== due || target <= Date.now()) {
        throw new FollowupTaskError("Select a future date and time.",400);
      }
      const fields = await crm.getPropertyDefinitions("tasks",["hs_timestamp"]);
      if (!fields.some(f=>f.name==="hs_timestamp" && f.type==="datetime" && !f.archived &&
        !f.calculated && !f.modificationMetadata?.readOnlyValue)) {
        throw new FollowupTaskError("Could not verify the HubSpot due date field.",502);
      }
      const task = await owned(owner,taskId);
      if (!task) throw new FollowupTaskError("Task not found or reassigned.",404);
      if (!isOpen(task)) throw new FollowupTaskError("Only open tasks can be rescheduled.");
      const kind=value(task,"hs_task_type");
      // Worklist stores WhatsApp as a TODO. Only the structured title identifies its channel.
      const channel=kind==="CALL"?"call":kind==="EMAIL"?"email":
        kind==="LINKED_IN"||kind==="LINKED_IN_MESSAGE"?"linkedin":
        kind==="TODO"&&/^Follow-up\s*·\s*WhatsApp(?:\s*·|$)/i.test(value(task,"hs_task_subject"))?"whatsapp":undefined;
      if(channel){
        const current=await get(owner,taskId);
        if(!current||current.workspaceStop||current.workspaceChannels?.[channel]||
          (channel==="linkedin"&&current.doNotContact))
          throw new FollowupTaskError(channel==="call"?"Calls are stopped for this contact. Refresh the task and review preferences.":
            "This channel is stopped for this contact. Refresh the task and review preferences.");
        if(channel==="whatsapp"&&(!current.whatsappOptIn||current.doNotContact))
          throw new FollowupTaskError("A verified WhatsApp opt-in is required to reschedule this follow-up.");
      }
      const previous = value(task,"hs_timestamp");
      if (when(previous) === target) return {rescheduled:true,taskId,due,reused:true};
      if (previous ? when(previous) !== Date.parse(expectedDue) : expectedDue !== "") {
        throw new FollowupTaskError("The due date changed in HubSpot. Refresh the task and review it again.");
      }
      if (managedNew(task)) await reserveTime(owner,taskId,target);
      try { await crm.updateTaskDueDatesOnce([{id:taskId,target:due}]); } catch { /* Verify after a timeout. */ }
      const saved = await owned(owner,taskId);
      if (!saved || !isOpen(saved) || when(value(saved,"hs_timestamp")) !== target) {
        throw new FollowupTaskError("Could not verify the new due date. Review HubSpot before retrying.",502);
      }
      return {rescheduled:true,taskId,due,reused:false};
    });
  }

  // Assignment is based on the entire company, with no reporting-date or rep filter.
  // A missing association page or an unknown call outcome is never evidence of zero calls.
  async function review(ids: string[], markets?:Set<string>, target?:SdrKey) {
    if (!ids.length) return [];
    const fields = [...await contactFields(), "sdr_owner"];
    const accountFields = [...COMPANY_FIELDS,"sdr_owner"];
    const contacts = byId(await crm.batchRead("contacts", ids, fields));
    const countries=new Map<string,string>();
    let companyIds = unique([...contacts.values()].map(companyOf));
    let companies:Map<string,HubSpotRecord>, members:Map<string,string[]>;
    if (markets?.size) {
      // Filter the prospective contact only. The full company history below
      // must include every colleague, even those outside the selected market.
      const possible=ids.filter(id=>{
        const country=canonicalCountry(value(contacts.get(id),"country"));
        return !country || markets.has(country);
      });
      const lookup=unique(possible.map(id=>companyOf(contacts.get(id))));
      if (!lookup.length) return [];
      companies=byId(await crm.batchRead("companies",lookup,accountFields));
      for(const id of possible){
        const person=contacts.get(id), company=companies.get(companyOf(person));
        const country=canonicalCountry(value(person,"country")) || canonicalCountry(value(company,"country")) ||
          canonicalCountry(value(company,"gtm_country"));
        if (markets.has(country)) countries.set(id,country);
      }
      ids=ids.filter(id=>countries.has(id));
      companyIds=unique(ids.map(id=>companyOf(contacts.get(id))));
      if (!companyIds.length) return [];
      members=await crm.readAssociations("companies","contacts",companyIds,ACCOUNTED);
    } else {
      [companies, members] = await Promise.all([
        crm.batchRead("companies", companyIds, accountFields).then(byId),
        crm.readAssociations("companies", "contacts", companyIds, ACCOUNTED),
      ]);
    }
    const memberIds = idsOf(members);
    const [allPeople, companyCalls, contactCalls, companyTasks, contactTasks] = await Promise.all([
      crm.batchRead("contacts", memberIds.filter(id => !contacts.has(id)), fields),
      crm.readAssociations("companies", "calls", companyIds, ACCOUNTED),
      crm.readAssociations("contacts", "calls", memberIds, ACCOUNTED),
      crm.readAssociations("companies", "tasks", companyIds, ACCOUNTED),
      crm.readAssociations("contacts", "tasks", memberIds, ACCOUNTED),
    ]);
    const people = byId([...contacts.values(), ...allPeople]);
    const [calls, tasks] = await Promise.all([
      crm.batchRead("calls", unique([...idsOf(companyCalls), ...idsOf(contactCalls)]), ["hs_call_disposition", "hs_call_status"]).then(byId),
      crm.batchRead("tasks", unique([...idsOf(companyTasks), ...idsOf(contactTasks)]), ["hs_task_status"]).then(byId),
    ]);

    const blocked=await restrictedPeople(ids,"call");
    const checked = ids.map(contactId => {
      const contact = contacts.get(contactId);
      const company = companies.get(companyOf(contact));
      const candidate = describe(contact, company, countries.get(contactId));
      const id = candidate.companyId, associated = members.get(id) || [];
      let reason = blocked.has(contactId)?"Workspace stop recorded.":eligibilityMessage(candidate);
      const owners = unique([value(company,"sdr_owner"),...associated.map(i=>value(people.get(i),"sdr_owner"))]);
      if (!reason && (owners.length>1 || (target && owners.some(id=>id!==SDR_OWNERS[target].ownerId)))) {
        reason = "Company or linked contact belongs to another SDR. Review the entire account first.";
      }
      if (!reason && (!company || !associated.includes(contactId) || associated.some(i => !people.has(i)))) reason = "Incomplete company history.";
      if (!reason && ((company && pending(company)) || associated.some(i => pending(people.get(i)!)))) reason = "Active follow-up or next activity.";
      if (!reason) {
        const callIds = unique([...(companyCalls.get(id) || []), ...associated.flatMap(i => contactCalls.get(i) || [])]);
        for (const callId of callIds) {
          const call = calls.get(callId), code = value(call, "hs_call_disposition");
          if (CONNECTED_DISPOSITIONS.has(code)) { reason = "A connected call or human conversation exists."; break; }
          if (!ATTEMPT_DISPOSITIONS.has(code) && !(call && !code && ["BUSY","NO_ANSWER"].includes(value(call,"hs_call_status")))) {
            reason = "Unconfirmed call outcome."; break;
          }
          if (code === WRONG_NUMBER_DISPOSITION && contactCalls.get(contactId)?.includes(callId)) {
            reason = "Wrong number recorded for this contact."; break;
          }
        }
      }
      if (!reason) {
        const taskIds = unique([...(companyTasks.get(id) || []), ...associated.flatMap(i => contactTasks.get(i) || [])]);
        if (taskIds.some(i => value(tasks.get(i), "hs_task_status") !== "COMPLETED")) reason = "Open or unverified follow-up task.";
      }
      return { contactId, candidate, reason, sourceOwner:value(contact,"sdr_owner") };
    });
    // Check only the otherwise eligible companies, once per source per
    // review. Repeat on confirmation. Unknown or nonempty history blocks
    // that candidate without preventing review of the rest of the page.
    const verified = new Map<string,Promise<boolean>>();
    function empty(from:"companies"|"contacts",to:"calls"|"tasks",id:string) {
      const key = [from,to,id].join("/");
      if (!verified.has(key)) verified.set(key,Promise.resolve()
        .then(()=>crm.confirmEmptyHistory(from,to,id)).catch(()=>false));
      return verified.get(key)!;
    }
    let next = 0;
    async function checkHistory() {
      while (next < checked.length) {
        const row = checked[next++];
        if (row.reason) continue;
        const id = row.candidate.companyId;
        if ((!companyCalls.has(id) && !await empty("companies","calls",id)) ||
            (!companyTasks.has(id) && !await empty("companies","tasks",id))) {
          row.reason = "Unconfirmed call or task history.";
          continue;
        }
        for (const person of members.get(id) || []) {
          if ((!contactCalls.has(person) && !await empty("contacts","calls",person)) ||
              (!contactTasks.has(person) && !await empty("contacts","tasks",person))) {
            row.reason = "Unconfirmed call or task history.";
            break;
          }
        }
      }
    }
    await Promise.all(Array.from({length:3},checkHistory));
    return checked;
  }

  async function candidates(owner?: SdrKey, after?: string, countries:string[]=[], target?:SdrKey): Promise<WorkspaceCandidatesResponse> {
    const markets=new Set(countries);
    // Neither an exact country filter nor a required custom company_id is
    // safe for targeted scans. A primary company alone can establish both.
    const filters: SearchFilter[] = markets.size || (owner && owner===target) ? [] : [{ propertyName: "company_id", operator: "HAS_PROPERTY" }];
    if (owner) filters.push({ propertyName: "sdr_owner", operator: "EQ", value: SDR_OWNERS[owner].ownerId });
    // Keyset paging keeps the inventory accessible beyond Search's 10,000 result offset.
    if (after || !filters.length) filters.push({ propertyName: "hs_object_id", operator: "GT", value: after || "0" });
    const page = await crm.searchWorkspacePage("contacts", ["hs_object_id"], filters, "hs_object_id", 50);
    const checked = await review(page.results.map(row => row.id),markets,target||owner);
    const seen = new Set<string>();
    const items = checked.flatMap(({ candidate, reason }) => {
      if (reason || seen.has(candidate.companyId)) return [];
      seen.add(candidate.companyId);
      // Keep eligibility unchanged on untargeted pages while exposing only
      // canonical labels to the country picker.
      return [{...candidate,country:canonicalCountry(candidate.country)}];
    });
    const reserved = owner && owner===target
      ? await Promise.all(items.map(c=>taskIntentExists(directory,"intro:"+c.companyId))) : [];
    return { items:items.filter((_,index)=>!reserved[index]), total: page.total, scanned: page.results.length, after: page.paging?.next && page.results.length ? page.results[page.results.length - 1].id : null };
  }

  async function assign(owner: SdrKey, contactIds: string[], due: string, confirm: boolean, countries?:Record<string,string>, newNumbers?:Record<string,string>, maxCallable?:number): Promise<{items: WorkspaceAssignment[]}> {
    if(maxCallable!==undefined && (!newNumbers || maxCallable!==75))throw new FollowupTaskError("Invalid number target.",400);
    if (countries && (Object.keys(countries).length!==contactIds.length || unique(contactIds).length!==contactIds.length ||
        contactIds.some(id=>!Object.hasOwn(countries,id)||!countries[id]||canonicalCountry(countries[id])!==countries[id]))) {
      throw new FollowupTaskError("Select a country for every contact.",400);
    }
    const ownerId = SDR_OWNERS[owner].ownerId;
    if (!(await crm.listOwners()).some(o => o.id === ownerId)) throw new FollowupTaskError("SDR owner not active in HubSpot.", 409);
    if (due < riyadhDay() || !Number.isFinite(Date.parse(due)) || new Date(due).toISOString().slice(0, 10) !== due) {
      throw new FollowupTaskError("Choose today or a future date in Riyadh.", 400);
    }
    await verifyOptions({ hs_task_type: "CALL", hs_task_status: "NOT_STARTED" });
    const seen = new Set<string>();
    const markets=countries ? new Set(Object.values(countries)) : undefined;
    const checked = await review(unique(contactIds),markets,owner);
    if(newNumbers){
      if(!isNumberOwner(owner)||due!==riyadhDay()||Object.keys(newNumbers).length!==contactIds.length||
        checked.length!==contactIds.length||checked.some(row=>row.reason||row.sourceOwner!==ownerId||
          phoneKey(row.candidate.phone)!==newNumbers[row.contactId])){
        throw new FollowupTaskError("The number or account changed. Check today's queue again.");
      }
      const coverage=await phoneCoverage((rep,after)=>list(rep,"today",after));
      if(maxCallable!==undefined && coverage.byOwner[owner].callable+contactIds.length>maxCallable){
        throw new FollowupTaskError("Today's callable target would be exceeded. Refresh the queue.");
      }
      if(newPhones(coverage,checked.map(row=>row.candidate)).length!==contactIds.length){
        throw new FollowupTaskError("A number or company already appears in today's queues.");
      }
    }
    // Validate the entire targeted selection before the first write. A
    // different eligible person or a different country is not a substitute.
    if (countries && (checked.length!==contactIds.length ||
        checked.some(row=>row.reason || row.candidate.country!==countries[row.contactId]) ||
        new Set(checked.map(row=>row.candidate.companyId)).size!==checked.length)) {
      throw new FollowupTaskError("The selected countries or eligibility changed. Refresh and review the full assignment.");
    }
    const items: WorkspaceAssignment[] = [];
    for (const { contactId, candidate, reason } of checked) {
      const companyId = candidate.companyId;
      if (reason || seen.has(companyId)) {
        items.push({ contactId, status:"blocked", reason: reason || "Company already selected." }); continue;
      }
      seen.add(companyId);
      if (!confirm) { items.push({contactId,status:"eligible"}); continue; }
      const payload = {
        contactId, companyId, ownerId, dealId:"", dueAt:new Date(due+"T23:59:59+03:00").toISOString(),
        title:(MARKER+" Call · "+[candidate.firstName,candidate.lastName].filter(Boolean).join(" ")+" · "+candidate.company).replace(/[<>]/g,"").slice(0,200),
        type:"CALL" as const,
      };
      try {
        const result = await createJournaledTask({
          key:"intro:"+companyId, lockKey:"company:"+companyId, directory, payload,
          check:async()=>{
            const [fresh] = await review([contactId],markets,owner);
            if (!fresh || fresh.reason || (newNumbers && (fresh.sourceOwner!==ownerId||due!==riyadhDay())) ||
                fresh.candidate.companyId !== companyId || fresh.candidate.phone !== candidate.phone ||
                (countries && fresh.candidate.country!==countries[contactId])) {
              throw new FollowupTaskError(fresh?.reason || "Contact or company changed. Review again.");
            }
          },
          create:()=>crm.createFollowupTaskOnce(payload),
          verify:async id=>{
            const [task, contacts, linkedCompanies] = await Promise.all([
              owned(owner,id), crm.readAssociations("tasks","contacts",[id],STRICT), crm.readAssociations("tasks","companies",[id],STRICT),
            ]);
            if (!task || value(task,"hs_task_status") !== "NOT_STARTED" || value(task,"hs_task_type") !== "CALL" ||
              value(task,"hs_task_subject") !== payload.title || when(value(task,"hs_timestamp")) !== Date.parse(payload.dueAt) ||
              !contacts.get(id)?.includes(contactId) || !linkedCompanies.get(id)?.includes(companyId)) {
              throw new FollowupTaskError("Creation could not be verified. Check HubSpot before retrying.",502);
            }
            return task;
          },
        });
        items.push({contactId,status:"created",taskId:result.task.id,reused:result.reused});
      } catch (err) {
        const blocked=err instanceof FollowupTaskError && err.status===409;
        if(countries && blocked) {
          if(!items.length)throw new FollowupTaskError("Assignment changed. Check HubSpot and review again.");
          // A concurrent change after a successful external write cannot
          // undo it. Preserve the journal and report every remaining row.
          for(const row of checked.slice(items.length)){
            items.push({contactId:row.contactId,status:"blocked",reason:"Assignment changed. Review again."});
          }
          break;
        }
        items.push({contactId,status:blocked?"blocked":"failed",reason:blocked?"Coverage changed, assignment reserved or already created. Review HubSpot.":"Creation unconfirmed. Check HubSpot before retrying."});
      }
    }
    return {items};
  }

  function nextCall(owner:SdrKey,input:Parameters<typeof planCall>[2]){
    return updateOne(input.taskId,async()=>{
      await verifyOptions({hs_task_status:"COMPLETED",hs_task_type:"CALL"});
      return planCall({crm,directory,get,done:async(o,id)=>value(await owned(o,id)??undefined,"hs_task_status")==="COMPLETED"},owner,input);
    });
  }
  return {list,get,complete,reschedule,nextCall,online,candidates,assign};
}
