import assert from "node:assert/strict";
import test from "node:test";
import { taskKind } from "../src/lib/workspace-task-kind.ts";
import { createWorkspaceTaskStore } from "../src/lib/workspace-task-store.ts";
import { SDR_OWNERS } from "../src/lib/sdr-owners.ts";

const assignment = "[SDR · Abdullah] Call · Sam · Example";

test("a callback, retry or reschedule takes precedence over new-account markers", () => {
  for (const subject of [
    "Follow up with Sam", "FOLLOW-UP", "Followup", "Call — F/U", "Callback", "Call back at 2",
    "ReScheduled meeting", "Second trial", "2nd attempt", "Retry",
    "[SDR · Abdullah] Follow-up", "[SDR · Abdullah] Call · Follow up · Example", assignment + " (Callback)",
    "مُتَابَعَة العميل", "متابعه", "إعادة الاتصال", "اتصل تاني", "إعادة جدولة الموعد",
  ]) assert.equal(taskKind(subject), "followup", subject);
  assert.equal(taskKind(assignment, "<p>Notes</p><p><b>Call&nbsp;back</b> tomorrow</p>"), "followup");
  assert.equal(taskKind("New lead", "Client requested a callback"), "followup");
  assert.equal(taskKind(assignment, "موعد سابق<br/>معاودة الاتصال"), "followup");
});

test("only explicit new outreach or the new-company campaign is new", () => {
  for (const subject of [
    assignment, "[NEW] Call", "New account", "Call - New Lead", "FIRST-TOUCH", "Initial contact", "Cold call",
    "حساب جديد", "شركة جديدة", "أول اتصال", "عميل جديد",
  ]) assert.equal(taskKind(subject), "new", subject);
  assert.equal(taskKind("Call", "<p>Task type: New account</p>"), "new");
  assert.equal(taskKind("🧪 EVALUFY — Call prospect",
    "Eligibility: ATS detected · mobile available · zero company communication · no deals · net-new outreach."), "new");
  const meeting = "🔥 Meeting Creator | Call Sam | Example";
  assert.equal(taskKind(meeting, "Motion: new_contact | Prior failed attempts: 0"), "new");
  assert.equal(taskKind(meeting, "Motion: reactivation | Prior failed attempts: 2"), "followup");
});

test("generic calls, routing tags and unrelated notes do not establish intent", () => {
  for (const subject of [
    "", "Call", "Call Sam", "Call · Sam · Example", "[SDR · Abdullah] Call",
    "[SDR · Abdullah] Email · Sam", "Elevatus call", "🔥 SALES SIGNAL — Sam", "تواصل",
    "Review new pricing", "Renew account", "Check callback URL", "No follow-up needed",
  ]) assert.equal(taskKind(subject), "unknown", subject);
  assert.equal(taskKind("Call", "Check the new account dashboard and the callback URL."), "unknown");
  assert.equal(taskKind("Call", '<a href="https://example.invalid/follow-up">Details</a>'), "unknown");
});

test("worklist rows use the current task text without changing the owner or assignment source", async () => {
  const make = (id, subject, body, owner = "daniel") => ({id, properties: {
    hubspot_owner_id: SDR_OWNERS[owner].ownerId, hs_task_status: "NOT_STARTED",
    hs_task_subject: subject, hs_task_body: body, hs_task_type: "CALL",
  }});
  const records = [make("1", assignment, "<p>Follow up</p>"), make("2", "Call", ""),
    make("3", "New account", ""), make("4", assignment, "", "marita")];
  const crm = {
    searchWorkspacePage: async () => ({results: records.map(({id}) => make(id, assignment, "")), total: 4}),
    batchRead: async kind => kind === "tasks" ? records : [],
    availablePropertyNames: async () => new Set(),
    readAssociations: async (_from, _to, ids) => {
      assert.deepEqual(ids, ["1", "2", "3"]);
      return new Map();
    },
  };
  const {tasks} = await createWorkspaceTaskStore(crm).list("daniel", "all");
  assert.deepEqual(tasks.map(t => [t.subject, t.owner, t.assignedByAbdullah, t.kind]), [
    [assignment, "daniel", true, "followup"],
    ["Call", "daniel", false, "unknown"],
    ["New account", "daniel", false, "new"],
  ]);
});
