import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import ts from "typescript";
import * as organizers from "../src/lib/calendar-organizers.ts";
import * as availability from "../src/lib/calendar-availability.ts";
import * as store from "../src/lib/calendar-token-store.ts";
import * as scheduler from "../src/lib/workspace-scheduler.ts";
import * as guests from "../src/lib/meeting-guests.ts";
import { workGoogleClient } from "../src/lib/work-google-client.ts";
import * as reps from "../src/lib/sales-reps.ts";
import * as time from "../src/lib/meeting-time.ts";
import { calendarAccess } from "../src/lib/calendar-access.ts";
import { issueSession, rotateCode, SESSION, workspaceManagerName } from "../src/lib/workspace-auth.ts";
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
const bassam = "manager@talentera.com", extraGuest = "second@example.org";
const input = {
  requestId: "a1e1a86f-54a6-499c-adf7-296ac7ea5465", organizerId: "daniel", taskId: "77",
  contactIds: ["21"], salesOwnerId: "76369995", title: "Introduction", agenda: "Coffee",
  meetingType: "google-meet", date: "2098-05-15", time: "14:00", durationMinutes: 30,
  salesHostBooking: true, includeOrganizerAsAttendee: true, guestEmails: [],
  reviewed: { invitationConfirmed: true, contactEmail: guest, companyId:"42", salesEmail: sales, organizerEmail: host,
    bassamEmail: bassam, guestEmails: [], includeOrganizerAsAttendee: true },
};

test("Google and HubSpot booking flow verifies the contact, both calendars and the CRM readback before inviting", async t => {
  const dir = mkdtempSync(join(tmpdir(), "scheduler-api-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = {
    GOOGLE_CLIENT_ID: "test-client", GOOGLE_CLIENT_SECRET: "test-secret", DANIEL_GOOGLE_EMAIL: host,
    GOOGLE_REDIRECT_URI: origin + "/api/google/callback", GOOGLE_TOKEN_ENCRYPTION_KEY: "1".repeat(64),
    GOOGLE_TOKEN_STORE_PATH: join(dir, "test.json"), SDR_WORKSPACE_DIR: dir,
  };
  const operations = [];
  const secondary = "sales@bayt.net";
  const canonical = "canonical@talentera.com";
  let hostCalendar = sales;
  let writer = true, skipSDR = false, suppressed = false, bassamHosts = false;
  let expectedGuests = [guest, host, bassam];
  let paired = false, consentCheck = false, revoked = false;
  const meetingNotes = [], intervals = [];
  let expired = false;
  let identity = "other@bayt.net", actor = "daniel", assigned = "", blocked = host, verified = false;
  const free = { busy: [] }, conflict = { busy: [{ start: "2098-05-15T11:00:00Z", end: "2098-05-15T11:30:00Z" }] };
  async function fetch(url, request) {
    if (url.endsWith("/token")) return expired ? Response.json({ error:"invalid_grant" },{status:400}) :
      Response.json({ access_token:"token", refresh_token:"fake-credential" });
    if (url.endsWith("/userinfo")) return Response.json({ email:identity, verified_email:true });
    if (url.endsWith("/freeBusy")) {
      const items = JSON.parse(request.body).items;
      if (consentCheck && items.length === 1) {
        assert.deepEqual(items, [{ id:hostCalendar }]);
        operations.push("selfcheck");
        return Response.json({ calendars:{ [hostCalendar]:revoked ? { errors:[{ reason:"notFound" }] } : free } });
      }
      assert.deepEqual(items, [...(skipSDR ? [] : [{ id:host }]), { id:hostCalendar }, ...(paired ? [{ id:secondary }] : [])]);
      operations.push("freebusy");
      return Response.json({ calendars: { [host]: blocked === host ? conflict : free,
        [hostCalendar]: consentCheck ? { errors:[{ reason:"notFound" }] } : blocked === hostCalendar ? conflict : free,
        ...(paired ? { [secondary]: blocked === secondary ? conflict : free } : {}) } });
    }
    assert.ok(url.includes("/calendars/" + encodeURIComponent(hostCalendar) + "/events"));
    if (url.includes("fields=accessRole")) return Response.json({ accessRole: writer ? "writer" : "reader" });
    if (request.method === "POST" && url.includes("sendUpdates=none")) {
      assert.doesNotMatch(JSON.parse(request.body).description, /HubSpot ID/);
      operations.push("draft"); return Response.json({ id:"event", organizer:{email:hostCalendar}, htmlLink:"https://example.invalid/event", hangoutLink:"https://meet.example.invalid" });
    }
    if (request.method === "PATCH" && url.includes("sendUpdates=all")) {
      assert.deepEqual(JSON.parse(request.body).attendees, expectedGuests.map(email=>({email})));
      operations.push("invite"); return Response.json({ id:"event" });
    }
    if (request.method === "DELETE") { operations.push("remove draft"); return new Response(null, { status:204 }); }
    throw Error("Unexpected external request");
  }
  const readerCalls = [];
  let domainStatus = "unavailable";
  let recent,bookingReceipt,replyKind,held=false,stopAfterAvailability=false;
  const modules = {
    "@/lib/work-google-client": { workGoogleClient: email => workGoogleClient(email, env) },
    "@/lib/domain-freebusy": { readHostFreeBusy: async (...args) => {
      readerCalls.push(args);
      return domainStatus;
    } },
    "server-only": {}, "next/cache": { revalidateTag() {} }, "@/lib/calendar-organizers": organizers,
    "@/lib/calendar-token-store": store, "@/lib/calendar-availability": availability, "@/lib/workspace-scheduler": scheduler,
    "@/lib/workspace-contact-stop": {workspaceDisallows:async (id,channel)=>stopAfterAvailability&&id==="21"&&channel==="email"},
    "@/lib/workspace-auth": { workspaceManagerName }, "@/lib/meeting-guests": guests,
    "@/lib/meeting-time": time, "@/lib/sales-reps": reps, "@/lib/calendar-access": { calendarAccess: () => actor },
    "@/lib/config": { HUBSPOT_TIMEZONE: "Asia/Riyadh", hubspotRecordUrl: () => "https://example.invalid/contact", hubspotListUrl: () => "https://example.invalid/meetings" },
    "@/lib/workspace-hooks": {trackOutcome:async(...args)=>{bookingReceipt=args.at(-1);return true}},
    "@/lib/meeting-feedback": {
      recentInvite:async(owner,cid)=>{assert.equal(owner,"daniel");assert.equal(cid,"21");return recent},
      holdInvitation:()=>held?null:()=>{}
    },
    "@/lib/workspace-tasks": { getWorkspaceTask: async () => ({
      owner:"daniel", id:"77", contactId:"21", companyId:"42", status:"NOT_STARTED", email:guest,
      trials:replyKind?{replied:true,evidence:{value:replyKind,channel:"email",revision:1}}:undefined,
    }) },
    "@/lib/hubspot": {
      HubSpotApiError: class extends Error {},
      batchRead: async () => [{ id:"21", properties: { email:guest, sdr_owner:assigned } }],
      listOwners: async () => [{ id:consentCheck ? "31558980" : "76369995", email:sales, name:"Sales" },
        { id:reps.BASSAM_OWNER_ID, email:bassam, name:"Bassam" }],
      searchAll: async () => suppressed ? [{ id:"25", properties:{email:extraGuest,hs_email_optout:"true"} }] : [],
      createMeeting: async details => { meetingNotes.push(details.internalNotes); intervals.push([details.startAt,details.endAt]); operations.push("create"); return { id:"101" }; },
      readActivity: async () => {
        operations.push("verify");
        return { id:"101", properties: { hubspot_owner_id:verified ? (bassamHosts ? reps.BASSAM_OWNER_ID : "76369995") : "wrong", hs_meeting_start_time:"2098-05-15T11:00:00Z" },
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
  env.BAYT_GOOGLE_CLIENT_ID = "mock-bayt";
  env.BAYT_GOOGLE_CLIENT_SECRET = "mock-bayt-secret";
  assert.equal((await api.calendarConnectionStatus("daniel")).connected, false);
  await assert.rejects(api.checkCalendarAvailability({}, "daniel"), /not connected/);
  const auth = id => api.googleAuthorizationUrl("opaque", id).then(raw => new URL(raw).searchParams);
  assert.equal((await auth("daniel")).get("client_id"), "mock-bayt");
  assert.equal((await auth("marita")).get("client_id"), "test-client");
  assert.equal((await auth("daniel")).get("redirect_uri"), env.GOOGLE_REDIRECT_URI);
  await api.connectGoogleCalendar("code", "daniel");
  assert.equal((await api.calendarConnectionStatus("daniel")).connected, true);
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
  for (const leaked of [
    {agenda:"Private sales brief · Evalufy\nHost · Example"},
    {agenda:"Discuss screening.\nInterest, fit and attendance are unconfirmed."},
    {title:"Rep label · Asked to meet (email)."},
    {title:"Private\u200b  SALES  BRIEF"}
  ]) assert.equal((await post(leaked)).status, 400);
  for (const companyId of ["43",undefined]) {
    assert.equal((await post({ reviewed:{...input.reviewed,companyId} })).status,409);
    assert.deepEqual(operations,[]);
  }
  for (replyKind of ["declined","example"]) {
    assert.equal((await post()).status,409);
    assert.deepEqual(operations,[]);
  }
  replyKind=undefined;
  assert.equal((await post({ contactIds:["22"] })).status, 409);
  assert.equal((await post({ salesHostBooking:false })).status, 403);
  assert.equal((await post({ reviewed:{...input.reviewed,bassamEmail:extraGuest} })).status, 409);
  assert.equal((await post({ includeOrganizerAsAttendee:false })).status, 409);
  assert.equal((await post({ guestEmails:[extraGuest] })).status, 409);
  for (const duplicate of [host,guest,bassam,sales,extraGuest.toUpperCase()]) {
    const guestEmails = [extraGuest,duplicate];
    assert.equal((await post({guestEmails,reviewed:{...input.reviewed,guestEmails}})).status,400);
  }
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
  operations.length = 0;
  writer = false;
  assert.equal((await post()).status, 409);
  assert.deepEqual(operations.splice(0), ["freebusy"]);
  writer = true;
  const extras = {guestEmails:[extraGuest],reviewed:{...input.reviewed,guestEmails:[extraGuest]}};
  suppressed = true;
  assert.equal((await post(extras)).status,409);
  assert.deepEqual(operations.splice(0), ["freebusy"]);
  suppressed = false;
  expectedGuests = [guest,extraGuest,host,bassam];
  assert.equal((await post(extras)).status,200);
  skipSDR = true;
  expectedGuests = [extraGuest,bassam];
  assert.equal((await post({...extras, taskId:undefined,contactIds:[],includeOrganizerAsAttendee:false,
    reviewed:{...extras.reviewed,contactEmail:undefined,companyId:undefined,includeOrganizerAsAttendee:false}})).status,200);
  skipSDR = false;
  hostCalendar = bassam;
  bassamHosts = true;
  expectedGuests = [guest,host];
  assert.equal((await post({salesOwnerId:reps.BASSAM_OWNER_ID,reviewed:{...input.reviewed,salesEmail:bassam}})).status,200);
  bassamHosts = false;
  hostCalendar = sales;
  expectedGuests = [guest,host,bassam];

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
  assert.equal((await calendarApi.POST(request("simulate",{durationMinutes:9}))).status,400);
  assert.equal((await bookingApi.POST(request("live",{durationMinutes:9}))).status,400);
  const quickCheck = await calendarApi.POST(request("simulate",{durationMinutes:10}));
  assert.equal(quickCheck.status,200);
  assert.equal((await quickCheck.json()).status,"available");
  assert.deepEqual(operations.splice(0),["freebusy"]);
  assert.equal((await bookingApi.POST(request("live",{durationMinutes:10}))).status,200);
  assert.deepEqual(operations.splice(0),["freebusy","draft","create","verify","invite"]);
  assert.deepEqual(intervals.at(-1),["2098-05-15T11:00:00.000Z","2098-05-15T11:10:00.000Z"]);
  assert.equal(bookingReceipt.operator,"manager");
  assert.equal(bookingReceipt.companyId,"42");
  assert.equal(bookingReceipt.scheduledEnd,Date.parse("2098-05-15T11:10:00.000Z"));
  recent={at:Date.now()-30000,end:Date.now()+3600000,key:"8".repeat(64),operator:"rep"};
  const warning=await (await calendarApi.POST(request("live"))).json();
  assert.deepEqual(warning.previousInvitation,recent);
  assert.deepEqual(operations.splice(0),["freebusy"]);
  const stale=await bookingApi.POST(request("live"));
  assert.equal(stale.status,409);
  assert.match((await stale.json()).error,/invitation/i);
  assert.deepEqual(operations,[]);
  const acknowledged={reviewed:{...input.reviewed,previousInvitation:recent.key}};
  held=true;
  assert.equal((await bookingApi.POST(request("live",acknowledged))).status,409);
  assert.deepEqual(operations,[]);
  held=false;
  assert.equal((await bookingApi.POST(request("live",acknowledged))).status,200);
  assert.deepEqual(operations.splice(0),["freebusy","draft","create","verify","invite"]);
  const result = await (await calendarApi.POST(request("simulate"))).json();
  assert.equal(result.previousInvitation,undefined);
  recent=undefined;
  assert.equal(result.status,"available");
  assert.match(result.message, /One calendar checked/);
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

  operations.length = 0;
  writeFileSync(join(dir, "calendar-pairs.json"), JSON.stringify({ "76369995":null }));
  assert.equal((await calendarApi.POST(request("live"))).status, 400);
  assert.equal((await bookingApi.POST(request("live"))).status, 409);
  assert.deepEqual(operations, []);
  paired = true;
  writeFileSync(join(dir, "calendar-pairs.json"), JSON.stringify({ "76369995":secondary }));
  const checked = await (await calendarApi.POST(request("live"))).json();
  assert.equal(checked.secondaryStatus, "available");
  assert.equal(checked.salesOwner.secondaryEmail, secondary);
  assert.deepEqual(operations.splice(0), ["freebusy"]);
  assert.equal((await bookingApi.POST(request("live"))).status, 409);
  assert.equal((await calendarApi.POST(request("live", { secondaryEmail:"rogue@bayt.net" }))).status, 400);
  assert.deepEqual(operations, []);
  const review = { secondaryEmail:secondary, reviewed:{ ...input.reviewed, secondaryEmail:secondary } };
  blocked = secondary;
  assert.equal((await bookingApi.POST(request("live", review))).status, 409);
  assert.deepEqual(operations.splice(0), ["freebusy"]);
  blocked = "";
  stopAfterAvailability=true;
  assert.equal((await bookingApi.POST(request("live", review))).status, 409);
  assert.deepEqual(operations.splice(0), ["freebusy"]);
  stopAfterAvailability=false;
  assert.equal((await bookingApi.POST(request("live", review))).status, 200);
  assert.deepEqual(operations.splice(0), ["freebusy","draft","create","verify","invite"]);
  // A CRM alias never receives a duplicate invitation. Google uses the pinned
  // primary calendar for the draft, final event and any necessary rollback.
  hostCalendar = canonical;
  writeFileSync(join(dir, "calendar-pairs.json"), JSON.stringify({
    "76369995":[canonical, secondary], "31558980":[secondary, canonical],
  }));
  assert.equal((await bookingApi.POST(request("live", review))).status, 409);
  assert.equal((await bookingApi.POST(request("live", { ...review, reviewed: {
    ...review.reviewed, calendarEmail:canonical,
  } }))).status, 200);
  assert.deepEqual(operations.splice(0), ["freebusy","draft","create","verify","invite"]);
  consentCheck = true;
  assert.equal(await api.expectedGoogleEmail("zein"), sales);
  writeFileSync(join(dir, "google-identities.json"), JSON.stringify({ zein:canonical, bassam:"manager@talentera.com" }));
  assert.equal(await api.expectedGoogleEmail("bassam"), "manager@talentera.com");
  identity = canonical;
  await api.connectGoogleCalendar("code", "zein");
  const availabilityForZein = async () => (await calendarApi.POST(request("live",{ salesOwnerId:"31558980" }))).json();
  assert.equal((await availabilityForZein()).status, "unavailable");
  assert.deepEqual(operations.splice(0), ["freebusy"]);
  assert.equal((await statusApi.PATCH(request("live",{},"zein",manager,"PATCH","zein"))).status,403);
  await assert.rejects(api.setAvailabilitySharing("zein", host, true));
  await api.setAvailabilitySharing("zein", canonical, true);
  const fallback = await availabilityForZein();
  assert.equal(fallback.status, "available");
  assert.equal(fallback.salesOwner.email, sales);
  assert.equal(fallback.salesOwner.calendarEmail, canonical);
  assert.equal(fallback.secondaryStatus, "available");
  assert.ok(!("busy" in fallback));
  assert.deepEqual(operations.splice(0), ["freebusy","selfcheck"]);
  revoked = true;
  assert.equal((await availabilityForZein()).status, "unavailable");
  assert.deepEqual(operations.splice(0), ["freebusy","selfcheck"]);
  await api.setAvailabilitySharing("zein", canonical, false);
  assert.equal((await availabilityForZein()).status, "unavailable");
  assert.deepEqual(operations.splice(0), ["freebusy"]);
  readerCalls.length = 0;
  domainStatus = "busy";
  assert.equal((await availabilityForZein()).status, "busy");
  domainStatus = "available";
  const recovered = await availabilityForZein();
  assert.equal(recovered.status, "available");
  assert.equal(recovered.secondaryStatus, "available");
  assert.ok(!("busy" in recovered));
  assert.deepEqual(readerCalls.map(row => row.slice(0,2)), [["31558980",canonical],["31558980",canonical]]);
  assert.deepEqual(operations.splice(0), ["freebusy","freebusy"]);

  // The disconnected rep has no calendar token. An authenticated manager
  // can still ask about the configured host pair, never a third address.
  await api.disconnectGoogleCalendar("daniel");
  readerCalls.length = 0;
  const checkHost = {salesOwnerId:"31558980",hostOnly:true,salesHostBooking:undefined};
  for (const owner of ["daniel","marita"]) {
    const response = await calendarApi.POST(request("live",{...checkHost,organizerId:owner},owner));
    assert.equal(response.status,200);
    const result = await response.json();
    assert.equal(result.status,"available");
    assert.equal(result.hostStatus,"skipped");
    assert.equal(result.hostOnly,true);
    assert.equal(result.canHost,false);
    assert.equal(result.salesStatus,"available");
    assert.equal(result.secondaryStatus,"available");
    assert.ok(!("busy" in result));
  }
  assert.deepEqual(readerCalls.map(r=>r[1]).sort(),[canonical,secondary,canonical,secondary].sort());
  readerCalls.length=0;
  assert.equal((await calendarApi.POST(request("live",{...checkHost,secondaryEmail:"stranger@bayt.net"}))).status,400);
  assert.equal((await calendarApi.POST(request("live",{...checkHost,salesHostBooking:true}))).status,400);
  assert.equal((await calendarApi.POST(request("live",checkHost,"marita"))).status,403);
  assert.equal((await calendarApi.POST(request("live",checkHost,"daniel",""))).status,403);
  assert.equal((await calendarApi.POST(request("live",{...checkHost,salesOwnerId:"123"}))).status,400);
  assert.equal((await bookingApi.POST(request("live",checkHost))).status,403);
  assert.deepEqual(readerCalls,[]);
  domainStatus="busy";
  assert.equal((await (await calendarApi.POST(request("live",checkHost))).json()).status,"busy");
  domainStatus="unavailable";
  assert.equal((await (await calendarApi.POST(request("live",checkHost))).json()).status,"unavailable");
  assert.deepEqual(operations,[]);
});
