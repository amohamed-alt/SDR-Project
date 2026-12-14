import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import ts from "typescript";
import * as organizers from "../src/lib/calendar-organizers.ts";
import * as availability from "../src/lib/calendar-availability.ts";
import * as store from "../src/lib/calendar-token-store.ts";
import * as scheduler from "../src/lib/workspace-scheduler.ts";
import * as reps from "../src/lib/sales-reps.ts";
import * as time from "../src/lib/meeting-time.ts";
import { calendarAccess } from "../src/lib/calendar-access.ts";
import { issueSession, rotateCode, SESSION } from "../src/lib/workspace-auth.ts";
import { sdrAdminCookieName, sdrAdminCookieToken } from "../src/lib/sdr-admin-auth.ts";

const require = createRequire(import.meta.url);
const { NextRequest } = require("next/server");
const compile = file => ts.transpileModule(readFileSync(file, "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const google = compile("src/lib/google-calendar.ts");
const booking = compile("src/app/api/google/meetings/route.ts");
const origin = "https://example.invalid";
const host = "test@bayt.net", guest = "lead@example.org", sales = "sales@talentera.com";
const input = {
  requestId: "a1e1a86f-54a6-499c-adf7-296ac7ea5465", organizerId: "daniel", taskId: "77",
  contactIds: ["21"], salesOwnerId: "76369995", title: "Introduction", agenda: "Coffee",
  meetingType: "google-meet", date: "2098-05-15", time: "14:00", durationMinutes: 30,
  reviewed: { invitationConfirmed: true, contactEmail: guest, salesEmail: sales, organizerEmail: host },
};

test("Google and HubSpot booking flow verifies the contact, both calendars and the CRM readback before inviting", async t => {
  const dir = mkdtempSync(join(tmpdir(), "scheduler-api-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = {
    GOOGLE_CLIENT_ID: "test-client", GOOGLE_CLIENT_SECRET: "test-secret", DANIEL_GOOGLE_EMAIL: host,
    GOOGLE_REDIRECT_URI: origin + "/api/google/callback", GOOGLE_TOKEN_ENCRYPTION_KEY: "1".repeat(64),
    GOOGLE_TOKEN_STORE_PATH: join(dir, "test.json"),
  };
  const operations = [];
  const meetingNotes = [];
  let expired = false;
  let identity = "other@bayt.net", actor = "daniel", assigned = "", blocked = host, verified = false;
  const free = { busy: [] }, conflict = { busy: [{ start: "2098-05-15T11:00:00Z", end: "2098-05-15T11:30:00Z" }] };
  async function fetch(url, request) {
    if (url.endsWith("/token")) return expired ? Response.json({ error:"invalid_grant" },{status:400}) :
      Response.json({ access_token:"token", refresh_token:"fake-credential" });
    if (url.endsWith("/userinfo")) return Response.json({ email:identity, verified_email:true });
    if (url.endsWith("/freeBusy")) {
      assert.deepEqual(JSON.parse(request.body).items, [{ id:host }, { id:sales }]);
      operations.push("freebusy");
      return Response.json({ calendars: { [host]: blocked === host ? conflict : free, [sales]: blocked === sales ? conflict : free } });
    }
    if (request.method === "POST" && url.includes("sendUpdates=none")) {
      assert.doesNotMatch(JSON.parse(request.body).description, /HubSpot ID/);
      operations.push("draft"); return Response.json({ id:"event", htmlLink:"https://example.invalid/event", hangoutLink:"https://meet.example.invalid" });
    }
    if (request.method === "PATCH" && url.includes("sendUpdates=all")) {
      assert.deepEqual(JSON.parse(request.body).attendees, [{ email:sales }, { email:guest }]);
      operations.push("invite"); return Response.json({ id:"event" });
    }
    if (request.method === "DELETE") { operations.push("remove draft"); return new Response(null, { status:204 }); }
    throw Error("Unexpected external request");
  }
  const modules = {
    "server-only": {}, "next/cache": { revalidateTag() {} }, "@/lib/calendar-organizers": organizers,
    "@/lib/calendar-token-store": store, "@/lib/calendar-availability": availability, "@/lib/workspace-scheduler": scheduler,
    "@/lib/meeting-time": time, "@/lib/sales-reps": reps, "@/lib/calendar-access": { calendarAccess: () => actor },
    "@/lib/config": { HUBSPOT_TIMEZONE: "Asia/Riyadh", hubspotRecordUrl: () => "https://example.invalid/contact" },
    "@/lib/workspace-tasks": { getWorkspaceTask: async () => ({
      owner:"daniel", id:"77", contactId:"21", status:"NOT_STARTED", email:guest,
    }) },
    "@/lib/hubspot": {
      HubSpotApiError: class extends Error {},
      batchRead: async () => [{ id:"21", properties: { email:guest, sdr_owner:assigned } }],
      listOwners: async () => [{ id:"76369995", email:sales, name:"Sales" }],
      createMeeting: async details => { meetingNotes.push(details.internalNotes); operations.push("create"); return { id:"101" }; },
      readActivity: async () => {
        operations.push("verify");
        return { id:"101", properties: { hubspot_owner_id:verified ? "76369995" : "wrong", hs_meeting_start_time:"2098-05-15T11:00:00Z" },
          associations: { contacts: { results:[{ id:"21" }] } } };
      },
      archiveMeeting: async () => { operations.push("archive"); },
    },
  };
  function run(source) {
    const exports = {};
    vm.runInNewContext(source, {
      exports, require: id => modules[id] ?? require(id), fetch, Buffer, URL, URLSearchParams,
      process: { env, pid: process.pid }, console: { error() {} },
    });
    return exports;
  }
  const api = modules["@/lib/google-calendar"] = run(google);
  await assert.rejects(api.connectGoogleCalendar("code", "daniel"), /configured Daniel account/);
  identity = host;
  await api.connectGoogleCalendar("code", "daniel");
  assert.doesNotMatch(readFileSync(env.GOOGLE_TOKEN_STORE_PATH, "utf8"), /fake-credential/);
  assert.equal((await api.calendarConnectionStatus("marita")).connected, false);
  const { POST } = run(booking);
  const post = async extra => POST(new NextRequest(origin + "/api/google/meetings", {
    method:"POST", headers: { Origin:origin, "Content-Type":"application/json" }, body:JSON.stringify({ ...input, ...extra }),
  }));
  assert.equal((await post({ reviewed:undefined })).status, 403);
  assert.equal((await post({ contactEmails:["extra@example.org"], contactIds:[] })).status, 403);
  assert.equal((await post()).status, 403);
  assigned = "37624223"; actor = null;
  assert.equal((await post()).status, 403);
  actor = "daniel";
  assert.equal((await post({ contactIds:["22"] })).status, 409);
  assert.deepEqual(operations, []);
  assert.equal((await post()).status, 409);
  blocked = sales;
  assert.equal((await post()).status, 409);
  assert.deepEqual(operations.splice(0), ["freebusy", "freebusy"]);
  blocked = "";
  assert.equal((await post()).status, 500);
  assert.deepEqual(operations.splice(0), ["freebusy", "draft", "create", "verify", "remove draft", "archive"]);
  verified = true;
  assert.equal((await post()).status, 200);
  assert.deepEqual(operations, ["freebusy", "draft", "create", "verify", "invite"]);

  // Use the real authorization path and a temporary signed manager session.
  // The Google and HubSpot adapters above remain fully isolated.
  const previous = process.env;
  t.after(()=>{process.env=previous;});
  process.env = { ...previous, DEMO_MODE:"false", SDR_WORKSPACE_DIR:dir, SDR_ADMIN_PASSWORD:"test-only" };
  modules["@/lib/calendar-access"] = { calendarAccess };
  const bookingApi = run(booking);
  const calendarApi = run(compile("src/app/api/google/availability/route.ts"));
  const statusApi = run(compile("src/app/api/google/status/route.ts"));
  const connectApi = run(compile("src/app/api/google/connect/route.ts"));
  const manager = SESSION + "=" + issueSession("manager","test-only");
  const rep = SESSION + "=" + issueSession("daniel", rotateCode("daniel"));
  const legacy = sdrAdminCookieName()+"="+sdrAdminCookieToken();
  const request = (mode, extra={}, owner="daniel", cookie=manager, method="POST", organizer="daniel") =>
    new NextRequest(origin+"/api/google/?organizer="+organizer, {
      method, headers:{Origin:origin,Cookie:cookie,"Content-Type":"application/json",
        "x-workspace-owner":owner,"x-workspace-mode":mode},
      ...(method==="POST" ? {body:JSON.stringify({...input,...extra})} : {}),
    });
  operations.length=0;
  for(const args of [["simulate"],["live",{},"marita"],["live",{},"daniel",rep],["live",{},"daniel",legacy],
    ["live",{},"daniel",""],["live",{organizerId:undefined},"marita"],["live",{reviewed:undefined}],
    ["invalid"],["live",{organizerId:"abdullah"},"abdullah"]]){
    assert.equal((await bookingApi.POST(request(...args))).status,403);
  }
  assert.equal((await bookingApi.POST(request("live",{taskId:"78"}))).status,409);
  assert.equal((await bookingApi.POST(request("live",{reviewed:{...input.reviewed,organizerEmail:sales}}))).status,409);
  assert.deepEqual(operations,[]);
  const get = request("simulate",{},"daniel",manager,"GET");
  const info = await (await statusApi.GET(get)).json();
  assert.equal(info.connected,true);
  assert.equal(info.organizerId,"daniel");
  assert.equal((await statusApi.GET(request("live",{},"marita",manager,"GET","unexpected"))).status,403);
  assert.equal((await connectApi.GET(get)).status,403);
  assert.equal((await statusApi.DELETE(request("live",{},"daniel",manager,"DELETE"))).status,403);
  assert.equal((await calendarApi.POST(request("simulate",{},"marita"))).status,403);
  const result = await (await calendarApi.POST(request("simulate"))).json();
  assert.equal(result.status,"available");
  assert.ok(!("busy" in result));
  assert.deepEqual(operations.splice(0),["freebusy"]);
  expired=true;
  assert.equal((await (await calendarApi.POST(request("simulate"))).json()).status,"unavailable");
  assert.equal((await api.calendarConnectionStatus("daniel")).connected,true);
  expired=false;
  blocked=host;
  assert.equal((await bookingApi.POST(request("live"))).status,409);
  assert.deepEqual(operations.splice(0),["freebusy"]);
  blocked="";
  assert.equal((await bookingApi.POST(request("live"))).status,200);
  assert.deepEqual(operations,["freebusy","draft","create","verify","invite"]);
  assert.match(meetingNotes.at(-1),/Abdullah \(manager\) for Daniel/);
});
