import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  connectGmail, disconnectGmail, gmailCookieOptions, gmailGrant, gmailStatus, sendGmail, startGmail, gmailSentAt,
  deliveryStatus, retryGmailLog,
} from "../src/lib/workspace-gmail.ts";

const sender = "mock-daniel@bayt.net";
const other = "mock-marita@talentera.com";
const scope = "https://www.googleapis.com/auth/gmail.send";
const callback = "https://workspace.example.invalid/api/google/callback";
const message = {
  taskId: "101", contactId: "202", companyId: "303", confirm: true,
  from: sender, to: "prospect@example.invalid",
  subject: "هل تحتاجون مساعدة في متابعة المرشحين؟ Hiring in Riyadh 💬",
  body: "أهلًا سعود،\nهل مناسب نتكلم عن التوظيف؟\n\nدانيال",
};
const verified = {
  id: message.taskId, companyId: message.companyId, contactId: message.contactId, owner: "daniel",
  email: message.to, doNotContact: false, emailOptOut: false, status: "NOT_STARTED",
};

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "sdr-gmail-"));
  const config = {
    GOOGLE_CLIENT_ID: "mock-client", GOOGLE_CLIENT_SECRET: "mock-secret", GOOGLE_REDIRECT_URI: callback,
    DEMO_MODE: "false", SDR_WORKSPACE_DIR: directory, GOOGLE_TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
    DANIEL_GOOGLE_EMAIL: sender, MARITA_GOOGLE_EMAIL: other,
    DANIEL_EVALUFY_EMAIL: "", MILLIONVERIFIER_API_KEY:"mock-verifier",
    EVALUFY_GOOGLE_CLIENT_ID:"mock-evalufy-client", EVALUFY_GOOGLE_CLIENT_SECRET:"mock-evalufy-secret",
    ZEIN_GOOGLE_EMAIL: "mock-zein@bayt.net", URSULA_GOOGLE_EMAIL: "mock-ursula@talentera.com",
    BASSAM_GOOGLE_EMAIL: "mock-manager@bayt.net", ABDULLAH_GOOGLE_EMAIL: "mock-admin@talentera.com",
  };
  const prior = { ...process.env };
  Object.assign(process.env, config);
  t.after(async () => {
    for (const key of Object.keys(config)) {
      if (prior[key] === undefined) delete process.env[key];
      else process.env[key] = prior[key];
    }
    await rm(directory, { recursive: true, force: true });
  });
  const x = {
    dir: join(directory, "gmail"), tokens: [], raw: [], logs: [], scope, task: verified,
    identity: { verified_email: true, email: sender }, refresh: "mock-persistent-credential",
    failDelivery: false, failLog: false, revokeOnRefresh: false, checks:0, trials:new Map(),
    verification:{email:message.to,livemode:true,result:"ok",quality:"good",error:""},
  };
  // Every Google endpoint is intercepted. Any other request fails locally.
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    if (url instanceof URL && url.origin==="https://api.millionverifier.com") {
      x.checks++;
      assert.equal(url.searchParams.get("email"), message.to);
      assert.equal(url.searchParams.get("api"), "mock-verifier");
      if (x.changeDuringVerification) x.task={...x.task,...x.changeDuringVerification};
      return Response.json(x.verification);
    }
    if (url === "https://oauth2.googleapis.com/token") {
      assert.equal(options.method, "POST");
      const fields = Object.fromEntries(options.body);
      x.tokens.push(fields);
      if (fields.grant_type === "refresh_token") {
        assert.equal(fields.refresh_token, x.refresh);
        if (x.revokeOnRefresh) await disconnectGmail("daniel");
        return Response.json({ access_token: "mock-send", scope: x.scope });
      }
      return Response.json({ access_token: "mock-connect", refresh_token: x.refresh, scope: x.scope });
    }
    if (url === "https://www.googleapis.com/oauth2/v2/userinfo") {
      assert.equal(options.headers.Authorization, "Bearer mock-connect");
      return Response.json(x.identity);
    }
    if (url === "https://gmail.googleapis.com/gmail/v1/users/me/messages/send") {
      assert.equal(options.headers.Authorization, "Bearer mock-send");
      assert.equal(options.method, "POST");
      const { raw } = JSON.parse(options.body);
      x.raw.push(raw);
      if (x.failDelivery) throw Error("Response lost");
      return Response.json({ id: "mock-gmail-message-id" });
    }
    throw Error("Unexpected Google request");
  });
  x.connect = async (delegate = true) => {
    const { url, verifier } = startGmail("daniel", delegate);
    await connectGmail(url.searchParams.get("state"), verifier, "mock-code");
    return verifier;
  };
  x.send = (changes = {}, manager = true, owner = "daniel") => sendGmail(owner, manager, { ...message, ...changes }, {
    async lookup(rep, id) {
      assert.equal(rep, owner);
      assert.equal(id, message.taskId);
      return x.task;
    },
    async log(entry) {
      x.logs.push(entry);
      if (x.failLog) throw Error("CRM unavailable");
      return true;
    },
    async recordTrial(task,event) {
      x.trials.set(event.id,{id:task.id,kind:event.kind,at:event.at});
      if (x.failTrial) throw Error("Trial storage unavailable");
    },
  });
  return x;
}

test("Gmail PKCE binds the SDR, explicit delegation choice and expiry to the verifier", async t => {
  const x = await fixture(t);
  for (const owner of ["daniel", "marita", "zein", "ursula"]) {
    for (const delegate of [false, true]) {
      const { url, verifier } = startGmail(owner, delegate);
      const p = url.searchParams, state = p.get("state");
      assert.equal(url.origin, "https://accounts.google.com");
      assert.equal(p.get("redirect_uri"), callback);
      assert.equal(p.get("login_hint"), process.env[owner.toUpperCase() + "_GOOGLE_EMAIL"]);
      assert.equal(p.get("scope"), "openid email " + scope);
      assert.equal(p.get("code_challenge_method"), "S256");
      assert.equal(p.get("code_challenge"), createHash("sha256").update(verifier).digest("base64url"));
      assert.ok(!url.href.includes(verifier));
      assert.deepEqual(gmailGrant(state, verifier), { owner, delegate });
      assert.equal(gmailGrant(state, startGmail(owner, delegate).verifier), null);
      assert.equal(gmailGrant(state.replace(owner, owner === "daniel" ? "marita" : "daniel"), verifier), null);
      assert.equal(gmailGrant(state.replace(delegate ? ".1." : ".0.", delegate ? ".0." : ".1."), verifier), null);
    }
  }
  const { url, verifier } = startGmail("daniel", true);
  const state = url.searchParams.get("state");
  t.mock.method(Date, "now", () => Number(state.split(".")[3]) + 1);
  assert.equal(gmailGrant(state, verifier), null);
  await assert.rejects(connectGmail(state, verifier, "mock"), /Invalid Gmail/);
  assert.equal(x.tokens.length, 0);
  assert.equal(gmailCookieOptions.httpOnly && gmailCookieOptions.secure, true);
  assert.equal(gmailCookieOptions.path, new URL(callback).pathname);
  assert.equal(startGmail("bassam", true), null);
  process.env.DEMO_MODE = "true";
  assert.equal(startGmail("daniel", true), null);
});

test("Gmail requires explicit send scope and a verified matching work account with offline access", async t => {
  const x = await fixture(t);
  x.scope = "openid email";
  await assert.rejects(x.connect(), /consent required/);
  x.scope = scope;
  x.identity.email = other;
  await assert.rejects(x.connect(), /verification failed/);
  x.identity = { email: sender, verified_email: false };
  await assert.rejects(x.connect(), /verification failed/);
  x.identity.verified_email = true;
  x.refresh = "";
  await assert.rejects(x.connect(), /verification failed/);
  assert.equal((await gmailStatus("daniel", false)).connected, false);
  assert.equal(x.raw.length, 0);
});

test("Gmail stores an authenticated encrypted grant bound to its work mailbox and removes it on disconnect", async t => {
  const x = await fixture(t);
  const verifier = await x.connect();
  assert.equal(x.tokens[0].code_verifier, verifier);
  assert.equal(x.tokens[0].redirect_uri, callback);
  assert.equal(x.tokens[0].grant_type, "authorization_code");
  const file = join(x.dir, "daniel.enc");
  const encrypted = await readFile(file, "utf8");
  for (const value of [sender, x.refresh, "mock-connect", "mock-secret", "delegated"]) assert.ok(!encrypted.includes(value));
  assert.deepEqual(await gmailStatus("daniel", true), {
    configured: true, email: sender, connected: true, delegated: true, canSend: true,
  });
  await writeFile(join(x.dir, "marita.enc"), encrypted);
  assert.equal((await gmailStatus("marita", true)).connected, false);
  process.env.DANIEL_GOOGLE_EMAIL = "changed@bayt.net";
  assert.equal((await gmailStatus("daniel", true)).connected, false);
  process.env.DANIEL_GOOGLE_EMAIL = sender;
  await writeFile(file, (encrypted[0] === "A" ? "B" : "A") + encrypted.slice(1));
  assert.equal((await gmailStatus("daniel", false)).connected, false);
  await x.connect();
  await disconnectGmail("daniel");
  assert.equal((await gmailStatus("daniel", true)).connected, false);
  await assert.rejects(x.send(), { status: 403 });
  assert.equal(x.raw.length, 0);
});

test("reconnecting privately revokes manager access but preserves the SDR's own sending", async t => {
  const x = await fixture(t);
  await x.connect(true);
  await x.connect(false);
  assert.deepEqual(await gmailStatus("daniel", true), {
    configured: true, email: sender, delegated: false, connected: true, canSend: false,
  });
  assert.equal((await gmailStatus("daniel", false)).canSend, true);
  await assert.rejects(x.send(), { status: 403 });
  await assert.rejects(x.send({}, false, "marita"), { status: 403 });
  assert.equal(x.raw.length, 0);
  assert.equal((await x.send({}, false)).sent, true);
  assert.equal(x.raw.length, 1);
});

test("sender confirmation, ownership, CRM associations and opt-outs are rechecked before sending", async t => {
  const x = await fixture(t);
  await x.connect();
  for (const change of [{ from: other }, { confirm: false }]) await assert.rejects(x.send(change), { status: 403 });
  for (const change of [{ subject: "Hello\r\nBcc: injected@example.invalid" }, { body: "" }, { companyId: "" }]) {
    await assert.rejects(x.send(change), { status: 400 });
  }
  for (const change of [
    { owner: "marita" }, { ownershipConflict: true }, { emailOptOut: true }, { doNotContact: true },
    { id: "7" }, { contactId: "9" }, { companyId: "8" }, { email: "changed@example.invalid" }, { status: "COMPLETED" },
  ]) {
    x.task = { ...verified, ...change };
    await assert.rejects(x.send(), /task or recipient/);
  }
  assert.equal(x.tokens.length, 1);
  assert.equal(x.checks,0);
  assert.deepEqual(x.raw, []);
  assert.deepEqual(x.logs, []);
});

test("Gmail aborts before delivery if access is revoked during a refresh", async t => {
  const x = await fixture(t);
  await x.connect();
  x.revokeOnRefresh = true;
  await assert.rejects(x.send(), /authorization changed/);
  assert.deepEqual(x.raw, []);
  assert.deepEqual(x.logs, []);
});

test("an encrypted receipt can repair only the original HubSpot log after a reload", async t => {
  const x=await fixture(t);
  await x.connect();x.failLog=true;
  const target={taskId:message.taskId,contactId:message.contactId,companyId:message.companyId};
  const log=async row=>{assert.equal(row.to,message.to);assert.equal(row.subject,message.subject);
    assert.equal(row.body,message.body);assert.equal(row.messageId,x.logs[0].messageId);return true;};
  assert.equal(await deliveryStatus("daniel",target),null);
  await assert.rejects(retryGmailLog("daniel",target,log));
  await x.send();
  assert.equal(await deliveryStatus("daniel",target),"retry");
  const path=join(x.dir,(await readdir(x.dir)).find(item=>item.endsWith(".json")));
  const receipt=await readFile(path,"utf8");
  assert.ok(JSON.parse(receipt).pendingLog);
  for(const field of [message.body,message.subject,message.to,sender])assert.ok(!receipt.includes(field));
  await assert.rejects(retryGmailLog("marita",target,log));
  await assert.rejects(retryGmailLog("daniel",{...target,contactId:"99"},log));
  assert.equal((await retryGmailLog("daniel",target,log)).logged,true);
  assert.equal(await deliveryStatus("daniel",target),"logged");
  assert.equal(JSON.parse(await readFile(path,"utf8")).pendingLog,undefined);
  let calls=0;
  await retryGmailLog("daniel",target,async()=>{calls++;return true;});
  assert.equal(calls,0);
  assert.equal(x.raw.length,1);assert.equal(x.checks,1);
});

test("reviewed Unicode email is sent once as UTF-8 MIME and only failed HubSpot logging can be retried", async t => {
  const x = await fixture(t);
  await x.connect();
  x.failLog = true;
  x.failTrial = true;
  assert.deepEqual(await x.send(), { sent: true, logged: false, reused: false });
  const [raw] = x.raw;
  assert.match(raw, /^[\w-]+$/);
  const [headers, body] = Buffer.from(raw, "base64url").toString("utf8").split("\r\n\r\n");
  assert.ok(headers.startsWith("From: " + sender + "\r\nTo: " + message.to + "\r\n"));
  assert.match(headers, /Content-Type: text\/plain; charset="UTF-8"/);
  assert.match(headers, /Content-Transfer-Encoding: base64/);
  const words = [...headers.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)];
  assert.ok(words.length > 1 && words.every(([word]) => word.length <= 75));
  assert.equal(words.map(([, text]) => Buffer.from(text, "base64").toString()).join(""), message.subject);
  assert.ok(body.split("\r\n").every(line => line.length <= 76));
  assert.equal(Buffer.from(body, "base64").toString(), message.body.replaceAll("\n", "\r\n"));
  const { confirm, ...sent } = message;
  assert.equal(confirm, true);
  assert.ok(Number.isFinite(Date.parse(x.logs[0].sentAt)));
  assert.deepEqual(x.logs[0], { ...sent, owner: "daniel", messageId: "mock-gmail-message-id", sentAt: x.logs[0].sentAt });
  x.failLog = false;
  assert.deepEqual(await x.send(), { sent: true, logged: true, reused: true });
  assert.deepEqual(await x.send(), { sent: true, logged: true, reused: true });
  await assert.rejects(x.send({ subject: "A different message" }), { status: 409 });
  assert.equal(x.raw.length, 1);
  assert.equal(x.tokens.length, 2);
  assert.equal(x.logs.length, 2);
  assert.equal(x.checks,1);
  assert.equal(x.trials.size,1);
  assert.deepEqual(x.trials.get("gmail:mock-gmail-message-id"),{id:message.taskId,kind:"email",at:Date.parse(x.logs[0].sentAt)});
  assert.equal(await gmailSentAt("daniel","101","202","303"),x.logs[0].sentAt);
  assert.equal(await gmailSentAt("daniel","101","201","303"),null);
  assert.equal(await gmailSentAt("marita","101","202","303"),null);
  assert.deepEqual(x.logs[1], x.logs[0]);
  const logFile = (await readdir(x.dir)).find(file => file.endsWith(".json"));
  const stored = await readFile(join(x.dir, logFile), "utf8");
  for (const value of [sender, message.to, message.body, message.subject, x.refresh]) assert.ok(!stored.includes(value));
});

test("an ambiguous delivery leaves a durable intent and no second Gmail request or false CRM log", async t => {
  const x = await fixture(t);
  await x.connect();
  x.failDelivery = true;
  await assert.rejects(x.send(), { status: 409 });
  x.failDelivery = false;
  await assert.rejects(x.send(), { status: 409 });
  await assert.rejects(x.send({ body: "An edited draft" }), { status: 409 });
  assert.equal(x.raw.length, 1);
  assert.equal(x.tokens.length, 2);
  assert.deepEqual(x.logs, []);
  assert.equal(x.trials.size,0);
});

test("simultaneous confirmations for the same task produce one delivery", async t => {
  const x = await fixture(t);
  await x.connect();
  const results = await Promise.allSettled([x.send(), x.send()]);
  assert.ok(results.some(r => r.status === "fulfilled" && r.value.sent));
  assert.equal(x.raw.length, 1);
  assert.equal(x.checks,1);
});

test("Gmail never sends on an unconfirmed, stale or changed recipient",async t=>{
  const x=await fixture(t);
  await x.connect();
  process.env.MILLIONVERIFIER_API_KEY="";
  await assert.rejects(x.send(),/MillionVerifier unavailable/);
  assert.equal(x.checks,0);
  process.env.MILLIONVERIFIER_API_KEY="mock-verifier";
  x.verification.result="catch_all";
  await assert.rejects(x.send(),/catch all/);
  await assert.rejects(x.send(),/catch all/);
  assert.equal(x.checks,1);
  const afterExpiry=Date.now()+3*3600_000;
  t.mock.method(Date,"now",()=>afterExpiry);
  x.verification.result="ok";
  x.changeDuringVerification={emailOptOut:true};
  await assert.rejects(x.send(),/task or recipient/);
  assert.equal(x.checks,2);
  assert.deepEqual(x.raw,[]);
  assert.deepEqual(x.logs,[]);
  assert.equal(await gmailSentAt("daniel","101","202","303"),null);
});

test("only Daniel can switch to an exact pinned Evalufy grant and the old identity no longer sends",async t=>{
  const x=await fixture(t);
  const alt="alternate@evalufy.com";
  assert.equal(startGmail("daniel",true,true),null);
  process.env.DANIEL_EVALUFY_EMAIL=alt;
  assert.equal(startGmail("marita",true,true),null);
  await x.connect();
  const {url,verifier}=startGmail("daniel",true,true);
  assert.equal(url.searchParams.get("login_hint"),alt);
  const state=url.searchParams.get("state");
  assert.deepEqual(gmailGrant(state,verifier),{owner:"daniel",delegate:true,evalufy:true});
  assert.equal(gmailGrant(state.replace("daniel-evalufy","daniel"),verifier),null);
  await assert.rejects(connectGmail(state,verifier,"mock"),/verification failed/);
  x.identity.email=alt;
  await connectGmail(state,verifier,"mock");
  assert.equal((await gmailStatus("daniel",true)).email,alt);
  await assert.rejects(x.send(),{status:403});
  assert.equal((await x.send({from:alt})).sent,true);
  process.env.DANIEL_EVALUFY_EMAIL="replacement@evalufy.com";
  assert.equal((await gmailStatus("daniel",true)).connected,false);
  assert.equal(gmailGrant(state,verifier),null);
  await assert.rejects(x.send({from:alt}),{status:403});
});
