import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  connectReader, disconnectReader, readerCookieOptions, readerGrant, readerPrefix,
  readerStatus, readHostFreeBusy, startReader,
} from "../src/lib/domain-freebusy.ts";
import { SALES_REP_OWNER_IDS } from "../src/lib/sales-reps.ts";

const readers = { bayt: "mock-reader@bayt.net", talentera: "mock-reader@talentera.com" };
const owner = "31558980", host = "mock-host@bayt.net", other = "mock-host@talentera.com";
const scope = "https://www.googleapis.com/auth/calendar.events.freebusy";
const start = "2098-05-15T10:00:00.000Z", end = "2098-05-15T11:00:00.000Z";
const query = (id = owner, address = host, from = start, to = end) => readHostFreeBusy(id, address, from, to);

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "test-freebusy-"));
  const env = {
    SDR_WORKSPACE_DIR: directory, DEMO_MODE: "false", GOOGLE_CLIENT_ID: "mock-client",
    GOOGLE_CLIENT_SECRET: "mock-secret", GOOGLE_TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
    GOOGLE_REDIRECT_URI: "https://scheduler.example.invalid/api/google/callback", GOOGLE_CALENDAR_PAIRS: "",
  };
  const previous = { ...process.env };
  Object.assign(process.env, env);
  t.after(async () => {
    for (const key of Object.keys(env)) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    await rm(directory, { recursive: true, force: true });
  });
  const x = {
    readerFile: join(directory, "domain-readers.json"), pairsFile: join(directory, "calendar-pairs.json"),
    grant: domain => join(directory, "domain-readers", domain + ".enc"),
    requests: [], tokens: [], checks: [], scope: "openid https://www.googleapis.com/auth/userinfo.email " + scope,
    email: readers.bayt, verified: true, domain: "bayt", refresh: true,
    result: { calendars: { [host]: { busy: [] } } },
    async connect(domain = "bayt") {
      x.domain = domain;
      x.email = readers[domain];
      const { url, verifier } = startReader(domain);
      await connectReader(url.searchParams.get("state"), verifier, "mock-code");
      return verifier;
    },
  };
  // Every request is intercepted. No Google or CRM connection is used.
  t.mock.method(globalThis, "fetch", async (url, options) => {
    x.requests.push(url);
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    if (url === "https://oauth2.googleapis.com/token") {
      const fields = Object.fromEntries(options.body);
      x.tokens.push(fields);
      if (fields.grant_type === "refresh_token") {
        await x.onRefresh?.();
        return Response.json({ access_token: "mock-access-" + fields.refresh_token, scope: x.scope });
      }
      return Response.json({
        access_token: "mock-connect", scope: x.scope,
        refresh_token: x.refresh ? "mock-refresh-" + x.domain : undefined,
      });
    }
    if (url === "https://www.googleapis.com/oauth2/v2/userinfo") {
      assert.equal(options.headers.Authorization, "Bearer mock-connect");
      return Response.json({ email: x.email, verified_email: x.verified });
    }
    if (url === "https://www.googleapis.com/calendar/v3/freeBusy") {
      assert.equal(options.method, "POST");
      x.checks.push({ auth: options.headers.Authorization, body: JSON.parse(options.body) });
      if (x.fail) throw Error("Mock transport error");
      return Response.json(x.result);
    }
    throw Error("Unexpected request");
  });
  await writeFile(x.readerFile, JSON.stringify(readers));
  await writeFile(x.pairsFile, JSON.stringify({ [owner]: [other, host] }));
  return x;
}

test("PKCE and signed state are bound to the private work account, domain and short expiry", async t => {
  const x = await fixture(t);
  const { url, verifier } = startReader("bayt");
  const fields = url.searchParams, state = fields.get("state");
  assert.ok(state.startsWith(readerPrefix));
  assert.equal(readerGrant(state, verifier), "bayt");
  assert.equal(fields.get("scope"), "openid email " + scope);
  assert.equal(fields.get("include_granted_scopes"), "false");
  assert.equal(fields.get("access_type"), "offline");
  assert.equal(fields.get("login_hint"), readers.bayt);
  assert.equal(fields.get("code_challenge_method"), "S256");
  assert.equal(fields.get("code_challenge"), createHash("sha256").update(verifier).digest("base64url"));
  assert.equal(fields.get("redirect_uri"), process.env.GOOGLE_REDIRECT_URI);
  assert.equal(readerCookieOptions.path, "/api/google/callback");
  assert.ok(readerCookieOptions.httpOnly && readerCookieOptions.secure);
  assert.equal(readerGrant(state.replace("bayt", "talentera"), verifier), null);
  assert.equal(readerGrant(state, startReader("bayt").verifier), null);
  assert.equal(readerGrant(state + ".extra", verifier), null);
  const future = Date.now() + 601_000;
  const clock = t.mock.method(Date, "now", () => future);
  assert.equal(readerGrant(state, verifier), null);
  clock.mock.restore();
  await writeFile(x.readerFile, JSON.stringify({ bayt: "different@bayt.net" }));
  assert.equal(readerGrant(state, verifier), null);
  await assert.rejects(connectReader(state, verifier, "mock-code"));
  assert.equal(startReader("talentera"), null);
  await writeFile(x.readerFile, JSON.stringify({ bayt: readers.talentera }));
  assert.equal(startReader("bayt"), null);
  await rm(x.readerFile);
  assert.deepEqual(await readerStatus("bayt"), { configured: false, connected: false, email: "" });
  assert.equal(startReader("unknown"), null);
  assert.deepEqual(x.requests, []);
});

test("consent requires a verified exact identity, offline access and narrowly scoped token", async t => {
  const x = await fixture(t);
  for (const overrides of [
    { email: "other@bayt.net" }, { email: readers.talentera }, { verified: false }, { refresh: false },
    { scope: "" }, { scope: scope + " https://www.googleapis.com/auth/calendar.events" },
    { scope: scope + " https://www.googleapis.com/auth/gmail.send" },
  ]) {
    Object.assign(x, { email: readers.bayt, verified: true, scope, refresh: true }, overrides);
    const { url, verifier } = startReader("bayt");
    await assert.rejects(connectReader(url.searchParams.get("state"), verifier, "mock-code"));
    assert.equal((await readerStatus("bayt")).connected, false);
  }
  assert.deepEqual(x.checks, []);
});

test("both domains keep isolated encrypted credentials and query only the selected host calendar", async t => {
  const x = await fixture(t);
  const verifier = await x.connect();
  assert.equal(x.tokens[0].code_verifier, verifier);
  assert.deepEqual(await readerStatus("bayt"), { email: readers.bayt, configured: true, connected: true });
  assert.equal((await readerStatus("talentera")).connected, false);
  await x.connect("talentera");
  const stored = await readFile(x.grant("bayt"), "utf8");
  assert.doesNotMatch(stored, /mock-refresh|mock-reader/);
  assert.equal(await query(), "available");
  x.result = { calendars: { [other]: { busy: [{ start, end }] } } };
  assert.equal(await query(owner, other), "busy");
  assert.deepEqual(x.checks, [
    { auth: "Bearer mock-access-mock-refresh-bayt", body: { timeMin: start, timeMax: end, items: [{ id: host }] } },
    { auth: "Bearer mock-access-mock-refresh-talentera", body: { timeMin: start, timeMax: end, items: [{ id: other }] } },
  ]);
  await writeFile(x.grant("talentera"), stored);
  assert.equal((await readerStatus("talentera")).connected, false);
  assert.equal(await query(owner, other), "unavailable");
  assert.equal((await readerStatus("bayt")).connected, true);
  await disconnectReader("bayt");
  assert.equal(await query(), "unavailable");
  assert.equal(x.checks.length, 2);
});

test("exact two-domain pairs, allowlisted CRM IDs and bounded valid intervals are required before refresh", async t => {
  const x = await fixture(t);
  await x.connect();
  x.requests.length = 0;
  for (const args of [
    ["999", host], ["76369995", host], [owner, "unrelated@bayt.net"], [owner, host, end, start],
    [owner, host, start, start], [owner, host, start, "2098-05-15T11:00:00.001Z"], [owner, host, "bad", end],
  ]) assert.equal(await query(...args), "unavailable");
  for (const pair of [host, null, [], [host], [host, host], [host, "mock@bayt.com"], [host, "mock@outside.org"], [host, other, host]]) {
    await writeFile(x.pairsFile, JSON.stringify({ [owner]: pair }));
    assert.equal(await query(), "unavailable");
  }
  await writeFile(x.pairsFile, "invalid");
  assert.equal(await query(), "unavailable");
  process.env.GOOGLE_CALENDAR_PAIRS = JSON.stringify({ "999": [host, other] });
  assert.equal(await query("999"), "unavailable");
  assert.deepEqual(x.requests, []);
  process.env.GOOGLE_CALENDAR_PAIRS = JSON.stringify(Object.fromEntries(SALES_REP_OWNER_IDS.map(id => [id, [host, other]])));
  for (const id of SALES_REP_OWNER_IDS) assert.equal(await query(id), "available");
  process.env.DEMO_MODE = "true";
  assert.equal(await query(), "unavailable");
  assert.equal(x.checks.length, 6);
});

test("stale, denied, malformed and missing free/busy data never returns free", async t => {
  const x = await fixture(t);
  await x.connect();
  for (const entry of [undefined, {}, { busy: [], errors: [{ reason: "notFound" }] }, { busy: [{}] }, { busy: [], errors: {} }]) {
    x.result = { calendars: { [host]: entry } };
    assert.equal(await query(), "unavailable");
  }
  x.fail = true;
  assert.equal(await query(), "unavailable");
  x.fail = false;
  x.result = { calendars: { [host]: { busy: [] } } };
  x.checks.length = 0;
  x.scope = "openid email";
  assert.equal(await query(), "unavailable");
  x.scope = scope;
  x.onRefresh = () => writeFile(x.pairsFile, "{}");
  assert.equal(await query(), "unavailable");
  await writeFile(x.pairsFile, JSON.stringify({ [owner]: [host, other] }));
  x.onRefresh = () => disconnectReader("bayt");
  assert.equal(await query(), "unavailable");
  assert.deepEqual(x.checks, []);
});
