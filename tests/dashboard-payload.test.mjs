import assert from "node:assert/strict";
import test from "node:test";
import { calculateGtmIntelligenceSignals } from "../src/lib/gtm-intelligence-signals.ts";
import { projectDashboardPayload } from "../src/lib/dashboard-payload.ts";

function contact(id, originalSource, createdAt) {
  return {
    id: String(id),
    name: `Contact ${id}`,
    email: "",
    phone: "",
    linkedinUrl: "",
    title: "",
    company: "",
    country: "",
    originalSource,
    originalSourceDetail: "",
    latestSource: "",
    latestSourceDetail: "",
    recordSource: "",
    recordSourceDetail: "",
    leadSource: "",
    contactSource: "",
    leadStatus: "",
    lifecycleStage: "",
    tier: "",
    contactPriority: "",
    persona: "",
    emailStatus: "",
    phoneStatus: "",
    createdAt,
    lastContacted: "",
    nextActivity: "",
    leadResponseTimeHours: null,
    hasConnectedCall: false,
    hasMeeting: false,
    hasDeal: false,
    hasOpenDeal: false,
    qualityIssues: [],
    priorityScore: 0,
    url: "",
  };
}

function activity(id, overrides = {}) {
  return {
    id: String(id),
    type: "Call",
    subject: "",
    status: "",
    detail: "",
    assignedTo: "",
    occurredAt: "2026-09-09T00:00:00.000Z",
    metricAt: "2026-09-09T00:00:00.000Z",
    dueAt: "",
    dueBucket: "",
    isOpen: false,
    isHighPriority: false,
    opened: false,
    clicked: false,
    replied: false,
    url: "",
    ...overrides,
  };
}

function company(id, associatedContacts = 0, ats = "") {
  return {
    id: String(id),
    name: `Company ${id}`,
    domain: "",
    country: "Saudi Arabia",
    industry: "",
    employees: "",
    tier: "",
    ats,
    atsCategory: "",
    atsConfidence: "",
    associatedContacts,
    url: "",
  };
}

function dashboard() {
  const contacts = Array.from({ length: 500 }, (_, index) => contact(
    index + 1,
    index < 250 ? "Organic Search" : "Offline Sources",
    new Date(Date.UTC(2026, 8, 1, 0, index)).toISOString(),
  ));
  const activities = Array.from({ length: 600 }, (_, index) => activity(index + 1));
  activities[450] = activity(451, { type: "Task", isOpen: true, dueBucket: "Due today", dueAt: "2026-09-09T08:00:00.000Z" });
  activities[500] = activity(501, { type: "Task", isOpen: true, isHighPriority: true, dueAt: "2026-09-09T09:00:00.000Z" });
  activities[550] = activity(551, { type: "Meeting", isOpen: true, occurredAt: "2026-09-09T10:00:00.000Z" });
  const companies = Array.from({ length: 250 }, (_, index) => company(index + 1, index, index % 7 === 0 ? "Workday" : ""));

  return {
    meta: { generatedAt: "2026-09-09T00:00:00.000Z", warnings: [] },
    kpis: { portfolioContacts: 500, calls: 600, companies: 250 },
    priorityContacts: contacts,
    recentActivities: activities,
    companies,
    deals: [{ id: "deal-1" }],
    dailyActivities: [{ date: "2026-09-09", calls: 600 }],
  };
}

test("instant dashboard keeps summaries while aggressively trimming detail arrays", () => {
  const source = dashboard();
  const projected = projectDashboardPayload(source);

  assert.equal(projected.kpis, source.kpis);
  assert.equal(projected.dailyActivities[0].calls, source.dailyActivities[0].calls);
  assert.equal(projected.deals, source.deals);
  assert.ok(projected.priorityContacts.length <= 120);
  assert.ok(projected.recentActivities.length <= 200);
  assert.ok(projected.companies.length <= 80);
});

test("instant dashboard preserves newest online leads and operationally important activities", () => {
  const source = dashboard();
  const projected = projectDashboardPayload(source);
  const contactIds = new Set(projected.priorityContacts.map((item) => item.id));
  const activityIds = new Set(projected.recentActivities.map((item) => item.id));

  assert.ok(contactIds.has("250"), "newest online contact should be retained");
  assert.ok(activityIds.has("451"), "today task should be retained outside recent window");
  assert.ok(activityIds.has("501"), "high-priority task should be retained outside recent window");
  assert.ok(activityIds.has("551"), "open meeting should be retained outside recent window");
});

test("instant dashboard keeps the highest-signal companies for ATS/account intelligence", () => {
  const source = dashboard();
  const projected = projectDashboardPayload(source);
  const companyIds = new Set(projected.companies.map((item) => item.id));

  assert.equal(projected.companies.length, 80);
  assert.ok(companyIds.has("250"), "company with the largest associated-contact count should be retained");
  assert.ok(!companyIds.has("1"), "low-signal company should be omitted from the initial browser payload");
});

test("thousands of old high-priority tasks cannot displace today's task and meeting previews", () => {
  const source = dashboard();
  source.meta.timezone = "Asia/Riyadh";
  source.recentActivities = [
    ...Array.from({ length: 3000 }, (_, i) => activity(`old-${i}`, { type: "Task", isOpen: true, isHighPriority: true, dueAt: "2026-01-01T10:00:00Z" })),
    activity("today-task", { type: "Task", isOpen: true, dueBucket: "Due today", dueAt: "2026-09-09T08:00:00Z" }),
    activity("today-meeting", { type: "Meeting", isOpen: true, occurredAt: "2026-09-09T09:00:00Z" }),
    activity("future-meeting", { type: "Meeting", isOpen: true, occurredAt: "2026-09-10T09:00:00Z" }),
  ];
  const projected = projectDashboardPayload(source);
  assert.ok(projected.recentActivities.length <= 200);
  for (const id of ["today-task", "today-meeting", "future-meeting"]) assert.ok(projected.recentActivities.some(row => row.id === id), id);
  assert.equal(projected.workspaceSummary.onlineLeads, 250);
  assert.equal(projected.workspaceSummary.untouchedOnlineLeads, 250);
  assert.equal(projected.workspaceSummary.meetingsToday, 1);
  assert.equal(projected.workspaceSummary.upcomingMeetings, 2);
  assert.equal(source.recentActivities.length, 3003);
});

test("workspace scopes query full snapshot records beyond the browser preview", async () => {
  const { selectDashboardRecords } = await import("../src/lib/dashboard-records.ts");
  const source = dashboard();
  source.priorityContacts[2].leadStatus = "Unqualified";
  source.priorityContacts[3].lastContacted = "2026-09-01T10:00:00Z";
  const projected = projectDashboardPayload(source);
  assert.equal(selectDashboardRecords(source, { kind: "contacts", scope: "workspace-online" }).length, 250);
  assert.equal(selectDashboardRecords(source, { kind: "contacts", scope: "workspace-untouched-online" }).length, 248);
  assert.equal(projected.workspaceSummary.untouchedOnlineLeads, 248);
  assert.ok(projected.priorityContacts.length < projected.workspaceSummary.onlineLeads);
});

test("workspace view ships only visible previews and retains full-queue counts and snapshot version", async () => {
  const { projectDashboardWorkspace } = await import("../src/lib/dashboard-payload.ts");
  const source = dashboard();
  source.meta.timezone = "Asia/Riyadh";
  source.priorityContacts[0].leadStatus = "Unqualified";
  source.intelligence = calculateGtmIntelligenceSignals({ contacts: [], deals: [], meetings: [], activities: [], from: "2026-09-01", to: "2026-09-09" });
  const meetingRows = Array.from({ length: 12 }, (_, index) => activity(`meeting-${index}`, {
    type: "Meeting", isOpen: true, occurredAt: new Date(Date.UTC(2026, 8, 9, 11 - index)).toISOString(),
  }));
  const taskRows = Array.from({ length: 10 }, (_, index) => activity(`task-${index}`, {
    type: "Task", isOpen: true, dueBucket: "Due today", dueAt: "2026-09-09T08:00:00.000Z",
  }));
  source.recentActivities.push(...meetingRows, ...taskRows);
  source.meetingSheet = { status: "ready", rows: [{ id: "evidence" }], warnings: [] };
  const result = projectDashboardWorkspace(source);

  assert.equal(result.meta, source.meta);
  assert.equal(result.kpis, source.kpis);
  assert.deepEqual(result.priorityContacts.map(row => row.id), ["250", "249", "248", "247", "246", "245", "244", "243"]);
  assert.deepEqual(result.recentActivities.filter(row => row.type === "Task").map(row => row.id), ["451", "task-0", "task-1", "task-2", "task-3", "task-4", "task-5"]);
  assert.deepEqual(result.recentActivities.filter(row => row.type === "Meeting").map(row => row.id), ["meeting-11", "meeting-10", "meeting-9", "meeting-8", "meeting-7", "meeting-6", "meeting-5"]);
  assert.deepEqual(result.workspaceSummary, { onlineLeads: 250, untouchedOnlineLeads: 249, meetingsToday: 13, upcomingMeetings: 13 });
  assert.deepEqual(result.meetingSheet.rows, []);
  assert.deepEqual(result.companies, []);
  assert.deepEqual(result.deals, []);
  assert.equal(source.meetingSheet.rows.length, 1);
  assert.ok(JSON.stringify(result).length < JSON.stringify(projectDashboardPayload(source)).length / 4);
});
