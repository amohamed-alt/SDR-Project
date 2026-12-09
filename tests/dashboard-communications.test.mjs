import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
import * as config from "../src/lib/config.ts";
import * as country from "../src/lib/country-normalization.ts";
import * as dashboardValues from "../src/lib/dashboard-values.ts";
import * as intelligence from "../src/lib/gtm-intelligence-signals.ts";
import * as linkedIn from "../src/lib/linkedin-profile.ts";
import * as meetingPerformance from "../src/lib/meeting-performance.ts";
import { applyMeetingSheet } from "../src/lib/meeting-sheet-data.ts";
import * as ownerAttribution from "../src/lib/owner-attribution.ts";
import * as ownerScope from "../src/lib/reporting-owner-scope.ts";
import { projectDashboardPayload, projectDashboardSummary, projectDashboardWorkspace } from "../src/lib/dashboard-payload.ts";
import { dashboardRecordsCsv, selectDashboardRecords } from "../src/lib/dashboard-records.ts";
import { dashboardSnapshotIsTrustworthy } from "../src/lib/dashboard-source-health.ts";

const analytics = await readFile(new URL("../src/lib/analytics.ts", import.meta.url), "utf8");
const code = ts.transpileModule(analytics, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const ownerId = "31644369";
const firstDay = "2026-10-01";
const filters = { ownerId, from: firstDay, to: "2026-10-02", country: "Saudi Arabia" };

function communication(id, channel, overrides = {}) {
  return { id, properties: { hs_communication_channel_type: channel, hs_timestamp: "2026-09-30T21:40:00Z", hubspot_owner_id: ownerId, ...overrides } };
}

function fixture({ failingSource, meetingRecords = [] } = {}) {
  const searches = [];
  const meetingSearches = [];
  const associationIds = [];
  const included = communication("linkedin", "LINKEDIN_MESSAGE", { hs_communication_body: "private LinkedIn fixture" });
  const modules = {
    "./linkedin-profile.ts": linkedIn,
    "./meeting-performance.ts": meetingPerformance,
    "./dashboard-values.ts": dashboardValues,
    "@/lib/owner-attribution": ownerAttribution,
    "@/lib/reporting-owner-scope": ownerScope,
    "@/lib/config": config,
    "@/lib/country-normalization": country,
    "@/lib/gtm-intelligence-signals": intelligence,
    "@/lib/hubspot": {
      availablePropertyNames: async () => new Set(),
      batchRead: async () => [],
      getPropertyDefinitions: async () => [],
      listDealStages: async () => new Map(),
      listOwners: async () => [{ id: ownerId, name: "Sample SDR", userId: "12" }],
      searchAll: async (type, fields, searchFilters) => {
        if (type === "contacts") return [
          { id: "in-scope", properties: { country: "Saudi Arabia", gtm_linkedin_url: "https://linkedin.com/in/example" } },
          { id: "other-cohort", properties: { country: "Egypt" } },
        ];
        if (type === "meetings") {
          meetingSearches.push(searchFilters);
          if (failingSource === "meetings") throw new Error("Meetings unavailable");
          return meetingRecords;
        }
        if (type !== "communications") return [];
        searches.push(searchFilters);
        if (failingSource === "search") throw new Error("Communications unavailable");
        return [
          included, included, communication("whatsapp", "WHATS_APP", { hs_communication_body: "visible WhatsApp fixture" }), communication("other-cohort", "LINKEDIN_MESSAGE"),
          communication("sms", "SMS"), communication("other-owner", "LINKEDIN_MESSAGE", { hubspot_owner_id: "123" }),
          communication("other-day", "LINKEDIN_MESSAGE", { hs_timestamp: "2026-09-30T20:59:59Z" }),
          { ...communication("archived", "LINKEDIN_MESSAGE"), archived: true },
        ];
      },
      readAssociations: async (type, _, ids) => {
        if (type === "meetings") return new Map(ids.map(id => [id, [id === "meeting-cohort" ? "other-cohort" : "in-scope"]]));
        if (type !== "communications") return new Map();
        associationIds.push(...ids);
        if (failingSource === "associations") throw new Error("Associations unavailable");
        return new Map(ids.map(id => [id, [id === "other-cohort" ? "other-cohort" : "in-scope"]]));
      },
    },
  };
  const exports = {};
  new Function("require", "exports", code)(name => {
    if (!modules[name]) throw new Error(`Unexpected module ${name}`);
    return modules[name];
  }, exports);
  return { ...exports, searches, associationIds, meetingSearches };
}

test("the same CRM search provides scoped, deduplicated LinkedIn and WhatsApp logs and matching daily drilldowns", async () => {
  const { buildDashboard, searches, associationIds } = fixture();
  const data = await buildDashboard(filters);
  assert.deepEqual(searches, [[
    { propertyName: "hubspot_owner_id", operator: "EQ", value: ownerId },
    { propertyName: "hs_timestamp", operator: "GTE", value: `${firstDay}T00:00:00+03:00` },
    { propertyName: "hs_timestamp", operator: "LTE", value: `${filters.to}T23:59:59.999+03:00` },
    { propertyName: "hs_communication_channel_type", operator: "IN", values: ["WHATS_APP", "LINKEDIN_MESSAGE"] },
  ]]);
  assert.deepEqual(associationIds, ["linkedin", "whatsapp", "other-cohort"]);
  assert.deepEqual(data.dailyActivities.map(day => [day.linkedinMessages, day.whatsAppMessages]), [[1, 1], [0, 0]]);
  const stored = JSON.parse(JSON.stringify(applyMeetingSheet(data, {
    status: "ready", syncedAt: "2026-10-02T00:00:00Z", rows: [], url: "https://example.test", warnings: [],
  }, filters, filters.to)));
  assert.deepEqual(projectDashboardSummary(stored).dailyActivities.map(day => day.linkedinMessages), [1, 0]);
  const linkedInLogs = selectDashboardRecords(stored, { kind: "activities", day: firstDay, dailyActivity: "linkedinMessages" });
  assert.deepEqual(linkedInLogs.map(row => [row.id, row.type, row.status, row.detail]), [["linkedin", "LinkedIn", "Logged", ""]]);
  assert.doesNotMatch(dashboardRecordsCsv(linkedInLogs), /private LinkedIn fixture/);
  assert.equal(stored.recentActivities.find(row => row.id === "whatsapp").detail, "visible WhatsApp fixture");

  const legacy = {
    ...data,
    dailyActivities: data.dailyActivities.map(day => {
      const previousDay = { ...day };
      delete previousDay.linkedinMessages;
      return previousDay;
    }),
    recentActivities: data.recentActivities.filter(row => row.type !== "LinkedIn"),
  };
  assert.ok(projectDashboardSummary(legacy).dailyActivities.every(day => day.linkedinMessages === undefined));
});

test("failed communication reads keep LinkedIn unavailable and preserve the last-good snapshot policy", async () => {
  for (const failingSource of ["search", "associations"]) {
    const { buildDashboard } = fixture({ failingSource });
    const data = await buildDashboard(filters);
    assert.equal(dashboardSnapshotIsTrustworthy(data), false);
    assert.ok(projectDashboardSummary(data).dailyActivities.every(day => day.linkedinMessages === undefined));
  }
});

test("meetings created uses raw HubSpot identities and creation time, even when the meeting happened earlier", async () => {
  const firstCreated = "2026-09-30T21:30:00Z";
  const nextCreated = "2026-10-01T21:30:00Z";
  const pastStart = "2026-09-26T09:00:00Z";
  const futureStart = "2026-10-10T09:00:00Z";
  function meeting(id, overrides = {}) {
    return { id, properties: {
      hs_meeting_title: id, hs_createdate: firstCreated, hs_meeting_start_time: pastStart,
      hs_meeting_outcome: "NO_SHOW", hs_created_by_user_id: "12", hubspot_owner_id: ownerId, ...overrides,
    } };
  }
  const meetingRecords = [
    meeting("entered-late"), meeting("same-contact-same-hour", { hs_meeting_outcome: "CANCELED" }),
    meeting("scheduled-later", { hs_createdate: nextCreated, hs_meeting_start_time: futureStart, hs_meeting_outcome: "SCHEDULED" }),
    meeting("only-start-in-range", { hs_createdate: "2026-09-28T09:00:00Z", hs_meeting_start_time: "2026-10-01T09:00:00Z" }),
    meeting("missing-creation", { hs_createdate: "", hs_timestamp: firstCreated }),
    meeting("wrong-creator", { hs_created_by_user_id: "777" }), meeting("meeting-cohort"),
    { ...meeting("archived"), archived: true },
  ];
  const { buildDashboard, meetingSearches } = fixture({ meetingRecords });
  const data = await buildDashboard(filters);
  assert.deepEqual(meetingSearches.map(search => search.find(condition => condition.operator === "GTE").propertyName), ["hs_createdate", "hs_meeting_start_time"]);
  assert.ok(meetingSearches.every(([creator]) => creator.propertyName === "hs_created_by_user_id" && creator.value === "12"));
  const stored = JSON.parse(JSON.stringify(applyMeetingSheet(data, {
    status: "ready", syncedAt: "2026-10-02T00:00:00Z", rows: [], url: "https://example.test", warnings: [],
  }, filters, filters.to)));
  for (const project of [projectDashboardSummary, projectDashboardWorkspace, projectDashboardPayload]) {
    const projected = project(stored);
    assert.deepEqual(projected.dailyActivities.map(day => day.meetingsCreated), [2, 1]);
    assert.equal(projected.hubspotMeetingCreatedEvidence, undefined);
  }
  const selected = day => selectDashboardRecords(stored, { kind: "activities", day, dailyActivity: "meetingsCreated" });
  assert.deepEqual(selected(firstDay).map(row => [row.id, row.metricAt, row.occurredAt]), [
    ["entered-late", firstCreated, pastStart], ["same-contact-same-hour", firstCreated, pastStart],
  ]);
  assert.deepEqual(selected(filters.to).map(row => row.id), ["scheduled-later"]);
  const legacy = projectDashboardSummary({ ...stored, hubspotMeetingCreatedEvidence: undefined });
  assert.ok(legacy.dailyActivities.every(day => day.meetingsCreated === undefined));
});
