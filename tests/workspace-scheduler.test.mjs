import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { calendarAccess, issueCalendarGrant, verifyCalendarGrant } from "../src/lib/calendar-access.ts";
import { classifyMeetingAvailability } from "../src/lib/calendar-availability.ts";
import { assignedInvitee, canInvite, gmailCompose, salesCalendars } from "../src/lib/workspace-scheduler.ts";
import { issueSession, rotateCode, SESSION } from "../src/lib/workspace-auth.ts";
import { sdrAdminCookieName, sdrAdminCookieToken } from "../src/lib/sdr-admin-auth.ts";

const actor = "daniel";
const draft = { subject: "Your team\r\nBcc: no", email: "Can I help? &cc=spoof@example.org" };
const task = { owner: actor, id: "77", contactId: "21", email: "someone@example.org", status: "NOT_STARTED" };
const account = "test@bayt.net";
const sales = "owner@talentera.com";

test("Gmail handoff keeps the signed-in account, recipient and edited text separate", () => {
  const url = new URL(gmailCompose(task, draft, account));
  assert.equal(url.origin, "https://mail.google.com");
  assert.equal(url.searchParams.get("authuser"), account);
  assert.equal(url.searchParams.get("to"), task.email);
  assert.equal(url.searchParams.get("body"), draft.email);
  assert.equal(url.searchParams.has("cc"), false);
  assert.doesNotMatch(url.searchParams.get("su"), /[\r\n]/);
  assert.equal(gmailCompose(task, draft, "unknown@untrusted.invalid"), "");
});

test("scheduling and compose fail closed on suppressed, stale or unlinked contacts", () => {
  assert.equal(assignedInvitee("daniel", "37624223"), true);
  assert.equal(assignedInvitee("daniel", ""), false);
  assert.equal(assignedInvitee("daniel", "31644369"), false);
  assert.equal(assignedInvitee("ursula", "76369997"), false);
  assert.equal(canInvite(task, actor, task.contactId, task.email), true);
  assert.equal(canInvite(task, "marita", task.contactId, task.email), false);
  assert.equal(canInvite(task, actor, "999", task.email), false);
  assert.equal(canInvite(task, actor, task.contactId, "changed@example.org"), false);
  for (const patch of [{ doNotContact: true }, { emailOptOut: true }, { status: "COMPLETED" }, { contactId: "" }]) {
    assert.equal(gmailCompose({ ...task, ...patch }, draft, account), "");
    assert.equal(canInvite({ ...task, ...patch }, actor, task.contactId, task.email), false);
  }
});

test("sales addresses use approved HubSpot owners and actual work domains", () => {
  const owners = [
    { id: "76369995", name: "One", email: "one@Talentera.com" },
    { id: "76369998", name: "Two", email: "two@bayt.net" },
    { id: "76370000", name: "Three", email: "three@bayt.com" },
    { id: "76369997", name: "No", email: "four@bayt.net.example.com" },
    { id: "999", name: "Other", email: "wrong@talentera.com" },
  ];
  assert.deepEqual(salesCalendars(owners).map(row => row.email), ["one@talentera.com","two@bayt.net","three@bayt.com"]);
});

test("both calendars must return explicit, valid free intervals", () => {
  const free = { busy: [] };
  const busy = { busy: [{ start:"2027-08-21T13:00:00Z", end:"2027-08-21T13:45:00Z" }] };
  const check = (a, b) => classifyMeetingAvailability(account, sales, { calendars: { [account]: a, [sales]: b } });
  assert.equal(check(free, free).status, "available");
  assert.equal(check(free, busy).blockedBy, "sales");
  assert.equal(check(busy, free).blockedBy, "organizer");
  assert.equal(check(free, { errors: [{ reason:"notFound" }] }).status, "unavailable");
  assert.equal(check(free, {}).status, "unavailable");
  assert.equal(check({ busy: [{}] }, free).status, "unavailable");
  assert.equal(check(undefined, free).status, "unavailable");
});

test("actor sessions are isolated, including simultaneous legacy and workspace cookies", t => {
  const dir = mkdtempSync(join(tmpdir(), "test-calendar-workspace-"));
  const saved = { ...process.env };
  t.after(() => {
    for (const name of ["SDR_WORKSPACE_DIR", "SDR_ADMIN_PASSWORD", "DEMO_MODE"]) {
      if (saved[name] != null) process.env[name] = saved[name];
      else delete process.env[name];
    }
    rmSync(dir, { recursive: true, force: true });
  });
  process.env.SDR_WORKSPACE_DIR = dir;
  process.env.SDR_ADMIN_PASSWORD = "test-calendar-secret";
  process.env.DEMO_MODE = "false";
  const session = issueSession(actor, rotateCode(actor));
  const admin = sdrAdminCookieToken();
  const request = cookies => ({ cookies: { get: name => ({ value: cookies[name] }) }, headers: new Headers() });
  const rep = request({ [SESSION]: session, [sdrAdminCookieName()]: admin });
  assert.equal(calendarAccess(request({}), "marita"), null);
  assert.equal(calendarAccess(rep, "daniel"), "daniel");
  assert.equal(calendarAccess(rep, "marita"), null);
  assert.equal(calendarAccess(rep, "abdullah"), null);
  assert.equal(calendarAccess(request({ [sdrAdminCookieName()]: admin }), "daniel"), null);
  const manager = request({ [SESSION]: issueSession("manager", "test-calendar-secret") });
  assert.equal(calendarAccess(manager, "abdullah"), "manager");
  assert.equal(calendarAccess(manager, "daniel"), null);
  const state = issueCalendarGrant(actor, false);
  assert.deepEqual(verifyCalendarGrant(state, state), { organizerId: actor, legacy: false });
  assert.equal(verifyCalendarGrant(state, ""), null);
  const forged = state.replace("daniel", "abdullah");
  assert.equal(verifyCalendarGrant(forged, forged), null);
  process.env.DEMO_MODE = "true";
  assert.equal(calendarAccess(rep, "daniel"), null);
  assert.equal(verifyCalendarGrant(state, state), null);
});
