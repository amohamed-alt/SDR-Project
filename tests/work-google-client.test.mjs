import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { workGoogleClient } from "../src/lib/work-google-client.ts";
import { googleSignInConfigured, signInRole, startGoogleSignIn } from "../src/lib/workspace-google.ts";
import { startGmail, gmailGrant } from "../src/lib/workspace-gmail.ts";
import { startReader, readerGrant } from "../src/lib/domain-freebusy.ts";

const primary = { client: "main-client", secret: "main-secret" };
const bayt = { client: "bayt-client", secret: "bayt-secret" };
const redirect = "https://example.invalid/api/google/callback";
const daniel = "mock-daniel@bayt.net";
const marita = "mock-marita@talentera.com";

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "google-client-"));
  const prior = process.env;
  process.env = {
    ...prior, SDR_WORKSPACE_DIR: dir, DEMO_MODE: "false", SDR_ADMIN_PASSWORD: "mock-admin",
    GOOGLE_CLIENT_ID: primary.client, GOOGLE_CLIENT_SECRET: primary.secret,
    GOOGLE_REDIRECT_URI: redirect, GOOGLE_TOKEN_ENCRYPTION_KEY: "11".repeat(32),
    DANIEL_GOOGLE_EMAIL: daniel, MARITA_GOOGLE_EMAIL: marita, ABDULLAH_GOOGLE_EMAIL: "mock-manager@talentera.com",
  };
  delete process.env.BAYT_GOOGLE_CLIENT_ID;
  delete process.env.BAYT_GOOGLE_CLIENT_SECRET;
  t.after(() => {
    process.env = prior;
    rmSync(dir, { recursive: true, force: true });
  });
  writeFileSync(join(dir, "domain-readers.json"), JSON.stringify({ bayt: daniel, talentera: marita }));
  t.mock.method(globalThis, "fetch", () => assert.fail("No network request expected"));
  return join(dir, "bayt-oauth.json");
}

test("only exact Bayt domains select the second client, and partial credentials never mix", t => {
  setup(t);
  assert.deepEqual(workGoogleClient(daniel), primary);
  process.env.BAYT_GOOGLE_CLIENT_ID = bayt.client;
  assert.equal(workGoogleClient(daniel), null);
  assert.equal(startGoogleSignIn("daniel"), null);
  assert.equal(startReader("bayt"), null);
  assert.equal(startGmail("daniel", true), null);
  assert.equal(googleSignInConfigured(), false);
  assert.deepEqual(workGoogleClient(marita), primary);
  process.env.BAYT_GOOGLE_CLIENT_SECRET = bayt.secret;
  assert.equal(googleSignInConfigured(), true);
  for (const address of [daniel, "rep@bayt.com", "rep@BAYT.NET"]) assert.deepEqual(workGoogleClient(address), bayt);
  for (const address of [marita, "rep@evalufy.com"]) assert.deepEqual(workGoogleClient(address), primary);
  for (const address of ["rep@notbayt.net", "rep@bayt.net.example", "rep@sub.bayt.com", "rep@fake@bayt.net"]) {
    assert.equal(workGoogleClient(address), null);
  }
  delete process.env.BAYT_GOOGLE_CLIENT_ID;
  assert.equal(workGoogleClient(daniel), null);
});

test("a private Google Web client file cannot change the callback or override an explicit environment setting", t => {
  const file = setup(t);
  for (const invalid of ["{", '{"web":{}}', '{"installed":{"client_id":"other","client_secret":"test"}}']) {
    writeFileSync(file, invalid);
    assert.equal(workGoogleClient(daniel), null);
    assert.deepEqual(workGoogleClient(marita), primary);
  }
  writeFileSync(file, JSON.stringify({ web: {
    client_id: bayt.client, client_secret: bayt.secret, redirect_uris: ["https://elsewhere.invalid/"],
    auth_uri: "https://elsewhere.invalid/", token_uri: "https://elsewhere.invalid/token",
  } }));
  assert.deepEqual(workGoogleClient(daniel), bayt);
  const { url } = startGoogleSignIn("daniel");
  assert.equal(url.origin, "https://accounts.google.com");
  assert.equal(url.searchParams.get("redirect_uri"), redirect);
  assert.equal(url.searchParams.get("client_id"), bayt.client);
  assert.ok(!url.href.includes(bayt.secret));
  process.env.BAYT_GOOGLE_CLIENT_ID = "explicit-client";
  assert.equal(workGoogleClient(daniel), null);
  process.env.BAYT_GOOGLE_CLIENT_SECRET = "explicit-secret";
  assert.deepEqual(workGoogleClient(daniel), { client: "explicit-client", secret: "explicit-secret" });
});

test("workspace, Gmail and free/busy OAuth states are bound to the selected work client", t => {
  setup(t);
  process.env.BAYT_GOOGLE_CLIENT_ID = bayt.client;
  process.env.BAYT_GOOGLE_CLIENT_SECRET = bayt.secret;
  const flows = [];
  for (const [rep, domain, client] of [["daniel", "bayt", bayt], ["marita", "talentera", primary]]) {
    for (const [start, verify, expected] of [
      [startGoogleSignIn(rep), signInRole, rep],
      [startGmail(rep, false), gmailGrant, { owner: rep, delegate: false }],
      [startReader(domain), readerGrant, domain],
    ]) {
      const { url, verifier } = start;
      const params = url.searchParams;
      assert.equal(params.get("client_id"), client.client);
      assert.equal(params.get("redirect_uri"), redirect);
      assert.ok(!url.href.includes(client.secret));
      const check = () => verify(params.get("state"), verifier);
      assert.deepEqual(check(), expected);
      flows.push({ domain, expected, check });
    }
  }
  process.env.BAYT_GOOGLE_CLIENT_ID = "new-bayt-client";
  for (const { domain, expected, check } of flows) assert.deepEqual(check(), domain === "bayt" ? null : expected);
  process.env.GOOGLE_CLIENT_ID = "new-main-client";
  for (const { check } of flows) assert.equal(check(), null);
});
