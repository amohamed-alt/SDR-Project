import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as availability from "../src/lib/calendar-availability.ts";
import * as organizers from "../src/lib/calendar-organizers.ts";
import * as store from "../src/lib/calendar-token-store.ts";
import * as scheduler from "../src/lib/workspace-scheduler.ts";
import { workGoogleClient } from "../src/lib/work-google-client.ts";

const require = createRequire(import.meta.url);
const source = ts.transpileModule(readFileSync("src/lib/google-calendar.ts", "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const sdr = "mock-sdr@bayt.net";
const sales = "mock+sales@talentera.com";
const secondary = "mock-sales@bayt.net";
const path = "/calendar/v3/calendars/mock%2Bsales%40talentera.com/events";
const slot = {
  calendarId: sales, ownerId: "76369995", secondaryCalendarId: secondary,
  timeMin: "2098-05-14T10:00:00Z", timeMax: "2098-05-14T10:30:00Z", timeZone: "Asia/Riyadh",
};
const meeting = {
  requestId: randomUUID(), title: "Intro", description: "", createGoogleMeet: true,
  hubspotContactId: "10", hubspotOwnerId: slot.ownerId, timeZone: slot.timeZone,
  startDateTime: slot.timeMin, endDateTime: slot.timeMax,
};

// Every HTTP request and credential is isolated from the real deployment.
async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "sales-calendar-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = {
    GOOGLE_CLIENT_ID: "mock-client", GOOGLE_CLIENT_SECRET: "mock-secret", DANIEL_GOOGLE_EMAIL: sdr,
    GOOGLE_REDIRECT_URI: "https://example.invalid/api/google/callback", GOOGLE_TOKEN_ENCRYPTION_KEY: "1".repeat(64),
    GOOGLE_TOKEN_STORE_PATH: join(dir, "test.json"), SDR_WORKSPACE_DIR: dir,
  };
  const modules = {
    "server-only": {}, "@/lib/calendar-organizers": organizers, "@/lib/calendar-token-store": store,
    "@/lib/calendar-availability": availability, "@/lib/workspace-scheduler": scheduler,
    "@/lib/work-google-client": { workGoogleClient: email => workGoogleClient(email, env) },
    "@/lib/hubspot": {}, "@/lib/domain-freebusy": { readHostFreeBusy: async () => "unavailable" },
  };
  const api = {};
  const state = { api, requests: [], role: "reader", organizer: sales, busy: "", poll: false };
  const fetch = async (raw, init) => {
    if (raw === "https://oauth2.googleapis.com/token") {
      return Response.json({ access_token: "mock-sdr", refresh_token: "mock-credential" });
    }
    if (raw === "https://www.googleapis.com/oauth2/v2/userinfo") return Response.json({ email: sdr, verified_email: true });
    const url = new URL(raw);
    assert.equal(url.origin, "https://www.googleapis.com");
    assert.equal(init.headers.Authorization, "Bearer mock-sdr");
    const method = init.method || "GET";
    const body = init.body && JSON.parse(init.body);
    state.requests.push({ path: url.pathname, query: url.search, method, body });
    if (url.pathname.endsWith("/freeBusy")) {
      const calendars = Object.fromEntries(body.items.map(({ id }) => [
        id, { busy: id === state.busy ? [{ start: slot.timeMin, end: slot.timeMax }] : [] },
      ]));
      return Response.json({ calendars });
    }
    if (url.searchParams.has("fields")) {
      if (state.role === "error") return new Response(null, { status: 403 });
      return Response.json({ accessRole: state.role });
    }
    if (method === "DELETE") return new Response(null, { status: 204 });
    if (method === "GET" && state.failPoll) throw Error("Failed to poll");
    return Response.json({
      id: "event", organizer: { email: state.organizer },
      hangoutLink: state.poll && method === "POST" ? undefined : "https://example.invalid/mock",
    });
  };
  vm.runInNewContext(source, {
    exports: api, require: id => modules[id] ?? require(id), fetch, Buffer, URLSearchParams,
    process: { env, pid: process.pid }, setTimeout: fn => fn(),
  });
  await api.connectGoogleCalendar("mock-code", "daniel");
  return state;
}

test("permission check requests only accessRole on the named sales calendar and fails closed", async t => {
  const x = await fixture(t);
  for (const target of ["primary", "", "outsider@example.org"]) {
    assert.equal(await x.api.canWriteSalesCalendar("daniel", target), false);
  }
  assert.equal(await x.api.canWriteSalesCalendar("marita", sales), false);
  assert.equal(x.requests.length, 0);
  const allowed = ["writer", "writerWithoutPrivateAccess", "owner"];
  for (const role of [...allowed, "reader", "freeBusyReader", "none", undefined, "error"]) {
    x.role = role;
    assert.equal(await x.api.canWriteSalesCalendar("daniel", sales), allowed.includes(role));
    assert.deepEqual(x.requests.shift(), { method: "GET", path, query: "?fields=accessRole&maxResults=1", body: undefined });
  }
});

test("when the SDR declines a guest seat only the paired sales calendars determine availability", async t => {
  const x = await fixture(t);
  x.busy = sdr;
  assert.equal((await x.api.checkCalendarAvailability(slot, "daniel")).blockedBy, "organizer");
  for (const [busy, blocked] of [[sdr, null], [sales, "sales"], [secondary, "secondary"]]) {
    x.busy = busy;
    const check = await x.api.checkCalendarAvailability({ ...slot, skipOrganizer: true }, "daniel");
    assert.equal(check.blockedBy, blocked);
    assert.equal(check.hostStatus, "skipped");
    assert.equal(check.status, blocked ? "busy" : "available");
    assert.deepEqual(x.requests.at(-1).body.items, [{ id: sales }, { id: secondary }]);
  }
});

test("draft, conference retrieval, invitations and rollback stay on the same sales calendar", async t => {
  const x = await fixture(t);
  x.poll = true;
  const { event, accessToken } = await x.api.createCalendarDraft(meeting, "daniel", sales);
  await x.api.sendCalendarInvitations(event.id, [sales, sdr, sdr.toUpperCase(), "guest@example.org"], accessToken, sales);
  await x.api.deleteCalendarEvent(event.id, accessToken, "daniel", sales);
  assert.deepEqual(x.requests.map(r => [r.method, r.path]), [
    ["POST", path], ["GET", path + "/event"], ["PATCH", path + "/event"], ["DELETE", path + "/event"],
  ]);
  assert.match(x.requests[0].query, /sendUpdates=none/);
  assert.equal(x.requests[0].body.attendees, undefined);
  assert.match(x.requests[2].query, /sendUpdates=all/);
  assert.deepEqual(x.requests[2].body.attendees, [{ email: sdr }, { email: "guest@example.org" }]);
});

test("draft rollback handles wrong organizers and failed conference polling without invitations", async t => {
  const x = await fixture(t);
  x.organizer = sdr;
  await assert.rejects(x.api.createCalendarDraft(meeting, "daniel", sales), /sales host/);
  x.organizer = sales;
  x.poll = x.failPoll = true;
  await assert.rejects(x.api.createCalendarDraft(meeting, "daniel", sales), /Failed to poll/);
  assert.deepEqual(x.requests.map(r => r.method), ["POST", "DELETE", "POST", "GET", "DELETE"]);
  assert.ok(x.requests.every(r => r.path === path || r.path === path + "/event"));
});

test("legacy callers without a target retain the primary calendar", async t => {
  const x = await fixture(t);
  x.organizer = sdr;
  const draft = await x.api.createCalendarDraft(meeting, "daniel");
  await x.api.sendCalendarInvitations(draft.event.id, [sales], draft.accessToken);
  await x.api.deleteCalendarEvent(draft.event.id, draft.accessToken);
  assert.ok(x.requests.every(r => r.path.startsWith("/calendar/v3/calendars/primary/events")));
});
