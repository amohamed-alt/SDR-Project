import assert from "node:assert/strict";
import test from "node:test";
import { classifyLeadOperationsAccount, planLeadOperations, leadOperationsAtsRouting, summarizeLeadOperationsCapacity, leadOperationsDomainSearchBatches } from "../src/lib/lead-operations.ts";
import { WRONG_NUMBER_DISPOSITION } from "../src/lib/meeting-creator-queue.ts";

const day = "2026-11-29";
const marita = "31644369", daniel = "37624223";
function company(id = "1", ownerId = marita) {
  return { companyId: id, companyName: `Example ${id}`, domain: `example${id}.sa`, country: "Saudi Arabia", employeeCount: 500,
    ownerId, detectedAts: "No ATS", customer: false, openDeal: false, completeHistory: true, checkedAt: "2026-11-29T08:00:00Z",
    contacts: [{ id: `person${id}`, name: "Example Person", title: "HR Director", phone: "+966551234567", mobilePhone: "", ownerId, phoneStatus: "", suppressed: false }],
    tasks: [], activities: [], priority: 50 };
}
function call(account, overrides = {}) {
  return { id: `call-${account.companyId}`, kind: "call", contactIds: [account.contacts[0].id], ownerId: account.ownerId, at: "2026-11-28T08:00:00Z", outcome: "73a0d17f-1163-4015-bdd5-ec830791da20", ...overrides };
}
function task(account, overrides = {}) {
  return { id: `task-${account.companyId}`, ownerId: account.ownerId, status: "NOT_STARTED", dueAt: "2026-11-29T08:00:00Z", title: "Call", contactIds: [account.contacts[0].id], ...overrides };
}
test("untouched company with a suitable phone is new; format-only is never claimed verified", () => {
  const row = classifyLeadOperationsAccount(company(), day);
  assert.equal(row.bucket, "new"); assert.equal(row.phoneVerified, false); assert.equal(row.phoneEvidence, "format_only"); assert.equal(row.action, "push_new");
});
test("unknown or unmatched CRM companies stay in research even with an inventory phone", () => {
  const c = company(); c.companyId = ""; c.completeHistory = false;
  assert.equal(classifyLeadOperationsAccount(c, day).bucket, "research");
  c.companyId = "1"; c.completeHistory = true; c.contacts = [];
  assert.match(classifyLeadOperationsAccount(c, day).reason, /No CRM contacts/);
});
test("missing, wrong and unsupported phone formats never enter ready quota", () => {
  for (const phone of ["", "+201001234567", "+966112345678"]) {
    const c = company(); c.contacts[0].phone = phone;
    assert.equal(classifyLeadOperationsAccount(c, day).bucket, "research");
  }
  const wrong = company(); wrong.contacts[0].phoneStatus = "Wrong Number";
  assert.equal(classifyLeadOperationsAccount(wrong, day).bucket, "research");
});
test("existing due task is reused and counts once despite two tasks at the same company", () => {
  const c = company(); c.tasks = [task(c), task(c, { id: "second-task" })];
  const row = classifyLeadOperationsAccount(c, day);
  assert.equal(row.action, "reuse_task");
  const p = planLeadOperations([row, { ...row, id: "duplicate-row" }]).owners[0];
  assert.equal(p.newCompanies.existingTasks, 1); assert.equal(p.newCompanies.total, 1); assert.equal(p.newCompanies.ready, 0);
});
test("follow-up requires a prior touch on the same selected contact", () => {
  const c = company(); c.activities = [call(c)];
  const followUp = classifyLeadOperationsAccount(c, day);
  assert.equal(followUp.bucket, "follow_up"); assert.equal(followUp.action, "push_follow_up");
  c.contacts[0].id = "untouched-alternate";
  const alternate = classifyLeadOperationsAccount(c, day);
  assert.equal(alternate.bucket, "research"); assert.match(alternate.reason, /alternate/);
});
test("same-owner connected relationship is a follow-up, not new; another caller protects it", () => {
  const c = company(); c.activities = [call(c, { outcome: "f240bbac-87c9-4f6e-bf70-924b57d47db7" })];
  assert.equal(classifyLeadOperationsAccount(c, day).bucket, "follow_up");
  c.activities[0].ownerId = daniel;
  assert.equal(classifyLeadOperationsAccount(c, day).bucket, "protected");
});
test("future open work, active deals and another-owner tasks stay protected", () => {
  const c = company(); c.tasks = [task(c, { dueAt: "2026-12-01T08:00:00Z" })];
  assert.equal(classifyLeadOperationsAccount(c, day).bucket, "protected");
  c.tasks = [task(c, { ownerId: daniel })];
  assert.equal(classifyLeadOperationsAccount(c, day).bucket, "protected");
  c.tasks = []; c.openDeal = true;
  assert.equal(classifyLeadOperationsAccount(c, day).bucket, "protected");
});
test("incomplete associations and unknown call outcomes fail closed", () => {
  const c = company(); c.completeHistory = false;
  assert.equal(classifyLeadOperationsAccount(c, day).bucket, "research");
  c.completeHistory = true; c.activities = [call(c, { outcome: "UNKNOWN" })];
  assert.equal(classifyLeadOperationsAccount(c, day).bucket, "research");
});
test("unassigned blank or not-detected ATS does not silently route to Marita", () => {
  for (const ats of ["", "Unknown", "Not detected", "No ATS detected"]) {
    const c = company(); c.ownerId = ""; c.contacts[0].ownerId = ""; c.detectedAts = ats;
    assert.equal(classifyLeadOperationsAccount(c, day).bucket, "research");
  }
});
test("75 new and 25 follow-ups are separate caps; abundant new never fills the follow-up gap", () => {
  const rows = Array.from({ length: 95 }, (_, i) => classifyLeadOperationsAccount(company(String(i + 1)), day));
  const [plan] = planLeadOperations(rows).owners;
  assert.equal(plan.newCompanies.total, 75); assert.equal(plan.followUps.total, 0); assert.equal(plan.followUps.shortfall, 25); assert.equal(plan.total, 75);
  const follows = Array.from({ length: 40 }, (_, i) => { const c = company(String(i + 101)); c.activities = [call(c)]; return classifyLeadOperationsAccount(c, day); });
  const filled = planLeadOperations([...rows, ...follows]).owners[0];
  assert.equal(filled.newCompanies.total, 75); assert.equal(filled.followUps.total, 25); assert.equal(filled.total, 100);
});
test("existing tasks consume each quota before new task candidates", () => {
  const rows = Array.from({ length: 90 }, (_, i) => { const c = company(String(i + 1)); if (i >= 70) c.tasks = [task(c)]; return classifyLeadOperationsAccount(c, day); });
  const p = planLeadOperations(rows).owners[0];
  assert.equal(p.newCompanies.existingTasks, 20); assert.equal(p.newCompanies.ready, 55); assert.equal(p.newCompanies.total, 75);
});
test("same domain under two SDR identities holds both instead of taking another SDR's account", () => {
  const a = classifyLeadOperationsAccount(company("1", marita), day);
  const b = classifyLeadOperationsAccount({ ...company("2", daniel), domain: "www.example1.sa" }, day);
  const p = planLeadOperations([a, b]);
  assert.equal(p.owners[0].total, 0); assert.equal(p.owners[1].total, 0); assert.equal(p.queues.protected.length, 2);
});
test("industry exclusions and malformed identity facts cannot become ready", () => {
  for (const industry of ["Staffing and Recruiting", "Government Administration", "GOVERNMENT_ADMINISTRATION", "STAFFING_AND_RECRUITING"]) {
    assert.equal(classifyLeadOperationsAccount({ ...company(), industry }, day).bucket, "protected");
  }
  assert.equal(classifyLeadOperationsAccount({ ...company(), domain: "not a domain" }, day).bucket, "research");
  assert.equal(classifyLeadOperationsAccount({ ...company(), employeeCount: Number.NaN }, day).bucket, "protected");
  assert.equal(classifyLeadOperationsAccount({ ...company(), domain: "example.gov.sa" }, day).bucket, "protected");
});
test("Updated phone status alone does not assert a tested or verified number", () => {
  const c = company(); c.contacts[0].phoneStatus = "Updated";
  assert.equal(classifyLeadOperationsAccount(c, day).phoneEvidence, "format_only");
  c.contacts[0].phoneStatus = "Verified";
  assert.equal(classifyLeadOperationsAccount(c, day).phoneEvidence, "crm_verified");
});
test("only fresh evidence for a recruiting vendor routes an unassigned account", () => {
  const now = Date.parse("2026-11-29T12:00:00Z");
  const ats = { status: "detected", vendor: "Greenhouse", careerUrl: "https://example.sa/careers", evidenceUrl: "https://boards.greenhouse.io/example", reason: "Observed recruiting link on the official careers page.", checkedAt: "2026-11-28T12:00:00Z" };
  assert.deepEqual(leadOperationsAtsRouting({ inventoryAts: ats }, "", "", now), { ownerId: daniel, conflict: false });
  assert.equal(leadOperationsAtsRouting({ inventoryAts: { ...ats, checkedAt: "2026-09-01T12:00:00Z" } }, "", "", now).ownerId, "");
  assert.equal(leadOperationsAtsRouting({ inventoryAts: { ...ats, evidenceUrl: "https://example.sa/about" } }, "", "", now).ownerId, "");
  assert.deepEqual(leadOperationsAtsRouting({ inventoryAts: ats }, "No ATS", "", now), { ownerId: "", conflict: true });
  assert.equal(leadOperationsAtsRouting({ inventoryAts: { ...ats, status: "unknown", vendor: "" } }, "", "", now).ownerId, "");
});
test("direct-application evidence can route to Marita, while absence of detection cannot", () => {
  const now = Date.parse("2026-11-29T12:00:00Z");
  const ats = { status: "no_ats_observed", vendor: "", careerUrl: "https://example.sa/careers", evidenceUrl: "https://example.sa/careers", reason: "Direct application form with a CV upload was observed.", checkedAt: "2026-11-28T12:00:00Z" };
  assert.equal(leadOperationsAtsRouting({ inventoryAts: ats }, "", "", now).ownerId, marita);
  assert.equal(leadOperationsAtsRouting({ inventoryAts: { ...ats, reason: "Not detected" } }, "", "", now).ownerId, "");
});
test("capacity dedupes open and completed contact tasks by company/domain", () => {
  assert.deepEqual(summarizeLeadOperationsCapacity([
    { companyId: "1", domain: "example.sa", bucket: "new" },
    { companyId: "1", domain: "www.example.sa", bucket: "new" },
    { companyId: "2", domain: "other.sa", bucket: "follow_up" },
  ]), { newCompanies: 1, followUps: 1, unknownCompanies: 0, total: 2 });
});
test("conflicting and unclassified completed company buckets remain explicitly unknown", () => {
  assert.deepEqual(summarizeLeadOperationsCapacity([
    { companyId: "1", domain: "example.sa", bucket: "new" },
    { companyId: "1", domain: "example.sa", bucket: "follow_up" },
    { companyId: "2", domain: "other.sa", bucket: "unknown" },
  ]), { newCompanies: 0, followUps: 0, unknownCompanies: 2, total: 2 });
});
test("today's explicit new allocation is not refilled after the first touch", () => {
  const c = company(); c.activities = [call(c, { at: "2026-11-29T09:00:00Z" })];
  c.tasks = [task(c, { plannedDate: day, plannedBucket: "new" })];
  const row = classifyLeadOperationsAccount(c, day);
  assert.equal(row.bucket, "new"); assert.equal(row.action, "reuse_task");
  assert.match(row.reason, /allocation already scheduled today/);
  c.tasks[0].plannedDate = "2026-11-28"; c.tasks[0].dueAt = "2026-11-28T09:00:00Z";
  assert.equal(classifyLeadOperationsAccount(c, day).bucket, "follow_up");
});
test("wrong-number call with no recorded number cannot be overridden by last-contacted rollup", () => {
  const c = company(); c.contacts[0].lastContacted = "2026-11-28T08:00:00Z";
  c.activities = [call(c, { outcome: WRONG_NUMBER_DISPOSITION, phone: "" })];
  assert.equal(classifyLeadOperationsAccount(c, day).bucket, "research");
});
test("long domain identity searches stay lowercase and below the complete CRM payload limit", () => {
  const domains = Array.from({ length: 40 }, (_, i) => `https://WWW.${"A".repeat(60)}${i}.${"B".repeat(60)}.SA/`);
  const properties = ["name", "domain", ...Array.from({ length: 20 }, (_, i) => `long_property_name_${i}`)];
  const batches = leadOperationsDomainSearchBatches(domains, properties);
  assert.ok(batches.length > 1);
  assert.equal(batches.flat().length, 400);
  for (const values of batches) {
    assert.ok(values.every(value => value === value.toLowerCase()));
    const body = { filterGroups: [{ filters: [{ propertyName: "domain", operator: "IN", values }] }], properties, sorts: [], limit: 200, after: "0".repeat(64) };
    assert.ok(Buffer.byteLength(JSON.stringify(body)) <= 2800);
  }
});
