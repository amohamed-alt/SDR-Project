import test from "node:test";
import { registerHooks } from "node:module";
import { NextRequest } from "next/server.js";
import { SESSION, issueVerifiedSession, rotateCode, setPinsPaused } from "../src/lib/workspace-auth.ts";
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
    DANIEL_EVALUFY_EMAIL: "", DANIEL_TALENTERA_EMAIL:"", MILLIONVERIFIER_API_KEY:"mock-verifier",
    SDR_ADMIN_PASSWORD:randomBytes(32).toString("hex"),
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
        if (x.revokeOnRefresh) await disconnectGmail(x.revokeOwner||"daniel");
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
  for (const change of [{ subject: "Hello\r\nBcc: injected@example.invalid" }, { body: "" }, { companyId: "" },
    {body:"Private sales brief · Talentera"}, {subject:"Rep label · Accepted (email)"}]) {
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

test("contact-only Gmail requires explicit verified task evidence, including after verification",async t=>{
  const x=await fixture(t);
  await x.connect();
  const solo={...verified,companyId:"",contactOnly:true};
  for(const patch of [{contactOnly:false},{insights:true},{ownershipReason:"Owner changed"},{workspaceStop:{key:"all"}},
    {workspaceChannels:{email:{key:"stop"}}},{emailOptOut:true},{trials:{replied:true}},{trials:{exhausted:true}},
    {trials:{wrong:true}},{owner:"marita"},{contactId:"303"},{email:"changed@example.invalid"}]){
    x.task={...solo,...patch};
    await assert.rejects(x.send({companyId:""}));
  }
  x.task=solo;
  for(const companyId of [null,undefined,"0"," ",message.companyId])await assert.rejects(x.send({companyId}));
  assert.equal(x.checks,0);
  x.changeDuringVerification={ownershipConflict:true};
  await assert.rejects(x.send({companyId:""}));
  assert.equal(x.checks,1);
  assert.equal(x.raw.length,0);
  assert.equal(x.logs.length,0);
});

test("a contact-only receipt survives company assignment and retries the original sealed log only",async t=>{
  const x=await fixture(t);
  await x.connect();
  x.failLog=true;
  x.task={...verified,companyId:"",contactOnly:true};
  const {withMailReceipts,inspectGmailReceipt}=await import("../src/lib/workspace-gmail.ts");
  const {readQualityReceipts}=await import("../src/lib/quality-receipts.ts");
  const page=async()=> (await withMailReceipts({owner:"daniel",tasks:[x.task]})).tasks[0].mailReceipt;
  assert.deepEqual(await x.send({companyId:""}),{sent:true,logged:false,reused:false});
  assert.equal(await page(),"retry");
  assert.equal(x.logs[0].companyId,"");
  const [report]=await readQualityReceipts(Date.now()-60000,Date.now()+1000,x.dir,x.dir);
  assert.equal(await inspectGmailReceipt(report.gaps[0].check,async entry=>{
    assert.equal(entry.companyId,"");
    return "pending";
  }),"pending");
  x.task={...verified,insights:true};
  assert.equal(await page(),"retry");
  assert.equal(await gmailSentAt("daniel","101","202","303"),x.logs[0].sentAt);
  assert.equal(await deliveryStatus("daniel",{...message,contactId:"999"}),null);
  await assert.rejects(x.send({subject:"Another message"}));
  const repaired=await retryGmailLog("daniel",message,async entry=>{
    assert.equal(entry.companyId,"");
    assert.equal(entry.to,message.to);
    return true;
  });
  assert.equal(repaired.logged,true);
  assert.equal(await page(),"logged");
  assert.deepEqual(await x.send(),{sent:true,logged:true,reused:true});
  assert.equal(x.raw.length,1);
  assert.equal(x.checks,1);
  assert.equal(x.trials.size,1);
});

test("a contact-only composition can finish after a verified link with the same recipient",async t=>{
  const x=await fixture(t);
  await x.connect();
  x.task={...verified,companyId:"",contactOnly:true};
  x.changeDuringVerification={contactOnly:undefined,companyId:verified.companyId,insights:true};
  assert.equal((await x.send({companyId:""})).sent,true);
  assert.equal(x.logs[0].companyId,"");
  assert.equal(x.raw.length,1);
});

test("an uncertain contact-only send remains blocked when a company appears",async t=>{
  const x=await fixture(t);
  await x.connect();
  x.task={...verified,companyId:"",contactOnly:true};
  x.failDelivery=true;
  await assert.rejects(x.send({companyId:""}));
  x.task={...verified,insights:true};
  x.failDelivery=false;
  assert.equal(await deliveryStatus("daniel",message),"uncertain");
  await assert.rejects(x.send());
  assert.equal(x.raw.length,1);
  assert.equal(x.logs.length,0);
});

test("Gmail aborts before delivery if access is revoked during a refresh", async t => {
  const x = await fixture(t);
  await x.connect();
  x.revokeOnRefresh = true;
  await assert.rejects(x.send(), /authorization changed/);
  assert.deepEqual(x.raw, []);
  assert.deepEqual(x.logs, []);
});

test("a manager grant is private, bound to Abdullah and tied to the signed return worklist",async t=>{
  const x=await fixture(t);
  const admin=process.env.ABDULLAH_GOOGLE_EMAIL;
  assert.equal(startGmail("abdullah",true),null);
  assert.equal(startGmail("abdullah",false,true),null);
  assert.equal(startGmail("abdullah",false,false,"unknown"),null);
  assert.equal(startGmail("daniel",false,false,"marita"),null);
  const {url,verifier}=startGmail("abdullah",false,false,"daniel");
  const state=url.searchParams.get("state");
  assert.equal(url.searchParams.get("login_hint"),admin);
  assert.equal(url.searchParams.get("scope"),"openid email "+scope);
  assert.deepEqual(gmailGrant(state,verifier),{owner:"abdullah",delegate:false,worklist:"daniel"});
  assert.equal(gmailGrant(state.replace("daniel","marita"),verifier),null);
  assert.equal(gmailGrant(state.replace("abdullah-daniel","daniel"),verifier),null);
  assert.equal(gmailGrant(state.replace(".0.",".1."),verifier),null);
  await assert.rejects(connectGmail(state,verifier,"mock"),/verification failed/);
  x.identity.email=admin;
  await connectGmail(state,verifier,"mock");
  assert.deepEqual(await gmailStatus("abdullah",false),{
    configured:true,connected:true,email:admin,canSend:true,delegated:false,
  });
  assert.equal((await gmailStatus("daniel",false)).connected,false);
  assert.equal((await gmailStatus("marita",false)).connected,false);
  const file=await readFile(join(x.dir,"abdullah.enc"),"utf8");
  assert.ok(!file.includes(admin)&&!file.includes(x.refresh));
  assert.equal(x.checks,0);
  assert.deepEqual(x.raw,[]);
});

for(const owner of ["daniel","marita"]){
  test("Abdullah can send from his own Gmail on "+owner+" tasks without rep access, with one shared receipt",async t=>{
    const x=await fixture(t);
    const from=process.env.ABDULLAH_GOOGLE_EMAIL;
    const m={from,body:"Hello,\nAbdullah"};
    x.identity.email=from;
    x.task={...x.task,owner};
    const {url,verifier}=startGmail("abdullah",false,false,owner);
    await connectGmail(url.searchParams.get("state"),verifier,"mock");
    await assert.rejects(x.send(m,false,owner),{status:403});
    await assert.rejects(x.send({from:sender},true,owner),{status:403});
    await assert.rejects(x.send({from:other},true,owner),{status:403});
    await assert.rejects(x.send(m,true,"zein"),{status:403});
    await assert.rejects(x.send(m,true,"abdullah"),{status:403});
    assert.equal(x.checks,0);
    x.failLog=true;
    assert.deepEqual(await x.send(m,true,owner),{sent:true,logged:false,reused:false});
    assert.equal(x.raw.length,1);
    assert.ok(Buffer.from(x.raw[0],"base64url").toString().startsWith("From: "+from+"\r\n"));
    assert.equal(x.logs[0].owner,owner);
    assert.equal(x.logs[0].from,from);
    assert.equal(x.logs[0].body,m.body);
    const target={taskId:message.taskId,contactId:message.contactId,companyId:message.companyId};
    assert.equal(await deliveryStatus(owner,target),"retry");
    assert.equal(await gmailSentAt(owner,target.taskId,target.contactId,target.companyId),x.logs[0].sentAt);
    assert.equal((await retryGmailLog(owner,target,async row=>{
      assert.equal(row.owner,owner);assert.equal(row.from,from);return true;
    })).logged,true);
    assert.equal((await x.send(m,true,owner)).reused,true);
    x.identity.email=owner==="daniel"?sender:other;
    const rep=startGmail(owner,false);
    await connectGmail(rep.url.searchParams.get("state"),rep.verifier,"mock");
    await assert.rejects(x.send({from:x.identity.email},false,owner),{status:409});
    await disconnectGmail("abdullah");
    assert.equal((await gmailStatus(owner,false)).connected,true);
    assert.equal((await gmailStatus("abdullah",false)).connected,false);
    assert.equal(x.raw.length,1);
    assert.equal(x.checks,1);
    assert.equal(x.trials.size,1);
  });
}

test("Abdullah's own Gmail still requires safe verification, task ownership and active consent",async t=>{
  const x=await fixture(t);
  const from=x.identity.email=process.env.ABDULLAH_GOOGLE_EMAIL;
  const {url,verifier}=startGmail("abdullah",false);
  await connectGmail(url.searchParams.get("state"),verifier,"mock");
  x.task={...verified,owner:"marita"};
  await assert.rejects(x.send({from}),/task or recipient/);
  x.task={...verified,emailOptOut:true};
  await assert.rejects(x.send({from}),/task or recipient/);
  x.task=verified;
  x.verification.result="catch_all";
  await assert.rejects(x.send({from}),/catch all/);
  const afterExpiry=Date.now()+3*3600_000;
  t.mock.method(Date,"now",()=>afterExpiry);
  x.verification.result="ok";
  x.revokeOnRefresh=true;
  x.revokeOwner="abdullah";
  await assert.rejects(x.send({from}),/authorization changed/);
  assert.deepEqual(x.raw,[]);
  assert.deepEqual(x.logs,[]);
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

test("Daniel may switch to his pinned Talentera Gmail without sharing the other mailboxes",async t=>{
  const x=await fixture(t);
  const alt="mock-daniel@talentera.com";
  assert.equal(startGmail("daniel",false,"talentera"),null);
  process.env.DANIEL_TALENTERA_EMAIL=alt;
  assert.equal(startGmail("marita",false,"talentera"),null);
  assert.equal(startGmail("abdullah",false,"talentera"),null);
  const {url,verifier}=startGmail("daniel",false,"talentera");
  assert.equal(url.searchParams.get("login_hint"),alt);
  const state=url.searchParams.get("state");
  assert.deepEqual(gmailGrant(state,verifier),{owner:"daniel",delegate:false,talentera:true});
  assert.equal(gmailGrant(state.replace("daniel-talentera","daniel"),verifier),null);
  await x.connect();
  await assert.rejects(connectGmail(state,verifier,"mock"),/verification failed/);
  x.identity.email=alt;
  await connectGmail(state,verifier,"mock");
  assert.equal((await gmailStatus("daniel",false)).talenteraEmail,alt);
  assert.equal((await gmailStatus("daniel",false)).email,alt);
  await assert.rejects(x.send({from:alt},true),{status:403});
  await assert.rejects(x.send({},false),{status:403});
  assert.equal((await x.send({from:alt},false)).sent,true);
  assert.equal(x.logs[0].from,alt);
});

test("Gmail routes expose manager controls only to Abdullah and return to the authorized worklist without sending",async t=>{
  const x=await fixture(t);
  const tasks=[verified,{...verified,id:"102",companyId:"",contactOnly:true}];
  rotateCode("daniel");rotateCode("marita");setPinsPaused(true);
  const hooks=registerHooks({resolve(id,context,next){
    if(id==="@/lib/hubspot")return {url:"data:text/javascript,export default {}",shortCircuit:true};
    if(id==="@/lib/google-calendar")return {url:"data:text/javascript,export function connectGoogleCalendar(){throw Error()}",shortCircuit:true};
    if(id==="@/lib/workspace-tasks")return {url:"data:text/javascript,export const getWorkspaceTask=async(_,id)=>("+encodeURIComponent(JSON.stringify(tasks))+").find(t=>t.id===id)",shortCircuit:true};
    if(id.startsWith("@/lib/"))return next("../src/"+id.slice(2)+".ts",{...context,parentURL:import.meta.url});
    return next(id==="next/server"?"next/server.js":id,context);
  }});
  t.after(()=>hooks.deregister());
  const {GET,DELETE,POST}=await import("../src/app/api/google/gmail/route.ts");
  const {GET:start}=await import("../src/app/api/google/gmail/connect/route.ts");
  const {GET:finish}=await import("../src/app/api/google/callback/route.ts");
  const origin=new URL(callback).origin;
  const live={"x-workspace-owner":"daniel","x-workspace-mode":"live"};
  const grant="abdullah&delegate=0&worklist=daniel";
  const request=(actor,organizer,headers={},method="GET",body)=>{
    const path=organizer.includes("&delegate")?"/api/google/gmail/connect":"/api/google/gmail";
    return new NextRequest(origin+path+"?organizer="+organizer,{
      method,headers:{origin,cookie:SESSION+"="+issueVerifiedSession(actor),"sec-fetch-site":"same-origin",...headers},
      body:body?JSON.stringify(body):undefined,
    });
  };
  for(const actor of ["daniel","marita","bassam"]){
    assert.ok((await GET(request(actor,"abdullah"))).status>=400);
    assert.equal((await start(request(actor,grant))).status,403);
    assert.ok((await DELETE(request(actor,"abdullah",{},"DELETE"))).status>=400);
  }
  assert.equal((await GET(request("manager","abdullah",live))).status,403);
  assert.equal((await GET(request("manager","daniel",{...live,"x-workspace-mode":"simulate"}))).status,403);
  assert.equal((await GET(request("manager","daniel"))).status,403);
  assert.equal((await GET(request("bassam","daniel",live))).status,401);
  assert.equal((await start(request("manager",grant,live))).status,403);
  for(const query of ["abdullah&delegate=1",grant+"&worklist=marita",grant+"&account=talentera","daniel&delegate=0","abdullah&delegate=0&worklist=manager"]){
    assert.equal((await start(request("manager",query))).status,403);
  }
  const admin=process.env.ABDULLAH_GOOGLE_EMAIL;
  const flow=await start(request("manager",grant));
  const url=new URL(flow.headers.get("location"));
  assert.equal(url.searchParams.get("login_hint"),admin);
  x.identity.email=admin;
  const result=await finish(new NextRequest(callback+"?code=mock&state="+encodeURIComponent(url.searchParams.get("state")),{
    headers:{cookie:"sdr_gmail_grant="+flow.cookies.get("sdr_gmail_grant").value},
  }));
  const dest=new URL(result.headers.get("location"));
  assert.deepEqual(Object.fromEntries(dest.searchParams),{
    signin:"manager",rep:"daniel",screen:"worklist",gmail:"connected",
  });
  assert.equal(result.cookies.get(SESSION),undefined);
  assert.equal((await (await GET(request("manager","abdullah"))).json()).email,admin);
  assert.equal((await (await GET(request("daniel","daniel"))).json()).managerMailbox,undefined);
  const status=await (await GET(request("manager","daniel",live))).json();
  assert.equal(status.managerMailbox.email,admin);
  assert.equal(status.managerMailbox.canSend,true);
  assert.equal(status.connected,false);
  assert.equal(x.raw.length,0);
  const body={...message,from:admin};
  assert.equal((await POST(request("daniel","daniel",{},"POST",body))).status,403);
  assert.equal((await POST(request("bassam","daniel",live,"POST",body))).status,401);
  assert.equal((await POST(request("manager","daniel",{...live,origin:"https://elsewhere.invalid"},"POST",body))).status,403);
  assert.equal((await POST(request("manager","daniel",{...live,"x-workspace-mode":"simulate"},"POST",body))).status,403);
  assert.equal(x.checks,0);
  assert.equal(x.raw.length,0);
  const sent=await POST(request("manager","daniel",live,"POST",body));
  assert.equal(sent.status,200);
  assert.equal((await sent.json()).sent,true);
  assert.equal(x.raw.length,1);
  const solo={...body,taskId:"102",companyId:""};
  const post=async input=>POST(request("manager","daniel",live,"POST",input));
  for(const input of [{...solo,contactOnly:true},{...solo,companyId:undefined},{...solo,companyId:null},
    {...solo,companyId:"0"},{...solo,confirm:false}])assert.equal((await post(input)).status,400);
  const target={taskId:solo.taskId,contactId:solo.contactId,companyId:""};
  assert.equal((await (await post({...target,to:solo.to,action:"verify"})).json()).result,"ok");
  assert.equal(x.raw.length,1);
  assert.equal((await (await post(solo)).json()).sent,true);
  const query=new URLSearchParams(target);
  assert.equal((await (await GET(request("manager","daniel&"+query,live))).json()).delivery,"retry");
  assert.equal((await (await post({...target,action:"retryLog"})).json()).reused,true);
  assert.equal(x.raw.length,2);
  assert.equal(x.checks,1);
  assert.equal((await DELETE(request("manager","daniel",live,"DELETE"))).status,403);
  assert.equal((await DELETE(request("manager","abdullah",{},"DELETE"))).status,200);
  assert.equal((await gmailStatus("abdullah",false)).connected,false);
});

test("list pending mail receipts only on the matching live portfolio without disclosing the message or calling a provider",async t=>{
 const x=await fixture(t);
 const {withMailReceipts}=await import("../src/lib/workspace-gmail.ts");
 const task={...verified,insights:true};
 const page={owner:"daniel",tasks:[task],total:1,after:null};
 const read=async(changes={},owner="daniel")=>(await withMailReceipts({...page,owner,tasks:[{...task,...changes}]})).tasks[0];
 assert.equal((await read()).mailReceipt,undefined);
 await x.connect();x.failLog=true;
 await x.send();
 const target={taskId:message.taskId,contactId:message.contactId,companyId:message.companyId};
 const before=[x.raw.length,x.checks,x.logs.length,x.tokens.length];
 const result=await withMailReceipts(page);
 assert.deepEqual(result.tasks,[{...task,mailReceipt:"retry"}]);
 assert.deepEqual(page.tasks,[task]);
 for(const changed of [{owner:"marita"},{insights:false},{status:"COMPLETED"},{contactId:"511"},{companyId:"51"},
  {id:"988"},{doNotContact:true},{ownershipConflict:true},{emailOptOut:true},{workspaceStop:{key:"stopped"}},
  {workspaceChannels:{email:{key:"stopped"}}}]){
   assert.equal((await read(changed)).mailReceipt,undefined);
 }
 assert.equal((await read({owner:"marita"},"marita")).mailReceipt,undefined);
 assert.deepEqual([x.raw.length,x.checks,x.logs.length,x.tokens.length],before);
 const file=join(x.dir,(await readdir(x.dir)).find(name=>name.endsWith(".json")));
 const raw=await readFile(file,"utf8");
 const receipt=JSON.parse(raw);
 for(const [row,hint] of [
   [{...receipt,owner:"marita"},undefined],
   [{...receipt,messageId:undefined},"uncertain"],
   [{...receipt,sentAt:"invalid"},"uncertain"],
   [{...receipt,pendingLog:undefined},"review"],
   [{...receipt,logged:"false"},"review"],
   [{...receipt,pendingLog:"bad"},"review"],
   [{...receipt,logged:true,pendingLog:undefined},"logged"]
 ]){
   await writeFile(file,JSON.stringify(row));
   assert.equal((await read()).mailReceipt,hint);
 }
 await writeFile(file,"{");
 assert.equal((await read()).mailReceipt,"uncertain");
 await writeFile(file,raw);
 assert.equal((await retryGmailLog("daniel",target,async()=>true)).logged,true);
 assert.equal((await read()).mailReceipt,"logged");
 assert.equal(x.raw.length,1);
 assert.equal(x.checks,1);
});

test("a task page includes Gmail receipt status for the rep and live manager only",async t=>{
 const x=await fixture(t);
 rotateCode("daniel");rotateCode("marita");setPinsPaused(true);
 await x.connect();x.failLog=true;await x.send();
 const task={...verified,insights:true};
 const hooks=registerHooks({resolve(id,context,next){
  if(id==="@/lib/workspace-tasks")return {url:"data:text/javascript,export const workspaceTasks="+encodeURIComponent("{list:async owner=>({owner,total:1,after:null,tasks:["+JSON.stringify(task)+"]})}"),shortCircuit:true};
  if(id.startsWith("@/lib/"))return next("../src/"+id.slice(2)+".ts",{...context,parentURL:import.meta.url});
  return next(id==="next/server"?"next/server.js":id,context);
 }});
 t.after(()=>hooks.deregister());
 const {GET}=await import("../src/app/api/workspace/tasks/route.ts");
 const read=(actor,headers={})=>GET(new NextRequest(new URL(callback).origin+"/api/workspace/tasks?owner=daniel&paging=stable",{
   headers:{cookie:SESSION+"="+issueVerifiedSession(actor),...headers}
 }));
 const live={"x-workspace-owner":"daniel","x-workspace-mode":"live"};
 for(const [actor,headers,result] of [
  ["daniel",{},"retry"],["manager",live,"retry"],
  ["manager",{...live,"x-workspace-mode":"simulate"},undefined],["manager",{},undefined]
 ]){
  const response=await read(actor,headers);
  assert.equal(response.status,200);
  assert.equal(response.headers.get("cache-control"),"private, no-store");
  const data=await response.json();
  assert.deepEqual(data.tasks,[{...task,...(result&&{mailReceipt:result})}]);
 }
 for(const [actor,headers] of [["marita",{}],["marita",live],["daniel",live],["bassam",live],
   ["manager",{...live,"x-workspace-owner":"marita"}]]){
   assert.ok((await read(actor,headers)).status>=400);
 }
 assert.equal(x.raw.length,1);
 assert.equal(x.checks,1);
});

test("the manager gets a short-lived check for a sealed log, never a copy, sender, task or Gmail ID",async t=>{
 const x=await fixture(t);await x.connect();x.failLog=true;await x.send();
 const {readQualityReceipts}=await import("../src/lib/quality-receipts.ts");
 const {inspectGmailReceipt}=await import("../src/lib/workspace-gmail.ts");
 const file=(await readdir(x.dir)).find(f=>f.endsWith(".json"));
 const path=join(x.dir,file),raw=await readFile(path,"utf8"),row=JSON.parse(raw);
 const report=async()=> (await readQualityReceipts(Date.now()-60000,Date.now()+1000,x.dir,x.dir))[0];
 const current=await report(),[gap]=current.gaps;
 assert.equal(current.unconfirmed,1);
 assert.equal(gap.owner,"daniel");
 assert.ok(gap.check);
 assert.ok(row.reviewPointer);
 const checks=JSON.stringify(current);
 for(const part of [message.to,message.subject,message.body,"mock-gmail-message-id",sender,file,row.reviewPointer,row.pendingLog,row.fingerprint,
    '"taskId"','"companyId"','"contactId"'])assert.ok(!checks.includes(part));
 let reads=0;
 const inspect=async email=>{
   reads++;assert.equal(email.taskId,"101");assert.equal(email.to,message.to);assert.equal(email.owner,"daniel");
   assert.equal(email.messageId,"mock-gmail-message-id");assert.equal(email.body,message.body);
   return "verified";
 };
 for(const token of [gap.check+"A","x",gap.check.slice(2)]){
   await assert.rejects(inspectGmailReceipt(token,inspect));
 }
 await assert.rejects(inspectGmailReceipt(gap.check,inspect,Date.now()+16*60_000));
 for(const patch of [{reviewPointer:undefined},{reviewPointer:"tampered"},{pendingLog:undefined},{pendingLog:"tampered"},
   {messageId:"changed"},{sentAt:new Date(Date.now()+60000).toISOString()},{owner:"marita"},{fingerprint:"changed"},{contact:"changed"}]){
   await writeFile(path,JSON.stringify({...row,...patch}));
   await assert.rejects(inspectGmailReceipt(gap.check,inspect));
 }
 assert.equal(reads,0);
 await writeFile(path,raw);
 for(const outcome of ["changed","missing","pending","review"]){
   assert.equal(await inspectGmailReceipt(gap.check,async()=>outcome),outcome);
   assert.equal(await readFile(path,"utf8"),raw);
 }
 assert.equal(await inspectGmailReceipt(gap.check,inspect),"verified");
 const closed=JSON.parse(await readFile(path,"utf8"));
 assert.equal(closed.logged,true);
 assert.equal(closed.pendingLog,undefined);
 assert.equal(closed.reviewPointer,undefined);
 assert.equal((await report()).gaps.length,0);
 await assert.rejects(inspectGmailReceipt(gap.check,inspect));
 assert.equal(reads,1);assert.equal(x.raw.length,1);assert.equal(x.checks,1);assert.equal(x.logs.length,1);
});
test("an unknown Gmail send, legacy or malformed receipt never exposes a check button",async t=>{
 const x=await fixture(t);await x.connect();x.failDelivery=true;await assert.rejects(x.send());
 const {readQualityReceipts}=await import("../src/lib/quality-receipts.ts");
 const report=async()=> (await readQualityReceipts(Date.now()-60000,Date.now()+1000,x.dir,x.dir))[0];
 const [{state,check}]=(await report()).gaps;
 assert.equal(state,"uncertain");assert.equal(check,undefined);
 const file=(await readdir(x.dir)).find(f=>f.endsWith(".json"));
 const path=join(x.dir,file),row=JSON.parse(await readFile(path,"utf8"));
 const accepted={...row,messageId:"old-receipt",sentAt:new Date().toISOString()};
 for(const patch of [{},{pendingLog:"bad"},{reviewPointer:"bad",pendingLog:"also-bad"},{messageId:"  "},{sentAt:""}]){
   await writeFile(path,JSON.stringify({...accepted,...patch}));
   const item=await report();
   assert.equal(item.gaps[0]?.check,undefined);
   if(patch.messageId||patch.sentAt==="")assert.equal(item.uncertain,1);
 }
});
test("the receipt check only accepts a manager session and an opaque reference without delegated headers",async t=>{
 const x=await fixture(t);rotateCode("daniel");rotateCode("marita");setPinsPaused(true);
 const hooks=registerHooks({resolve(id,context,next){
   if(id==="@/lib/hubspot")return {url:"data:text/javascript,export default {}",shortCircuit:true};
   if(id.startsWith("@/lib/"))return next("../src/"+id.slice(2)+".ts",{...context,parentURL:import.meta.url});
   return next(id==="next/server"?"next/server.js":id,context);
 }});
 t.after(()=>hooks.deregister());
 const {POST}=await import("../src/app/api/workspace/quality/receipt/route.ts");
 const origin=new URL(callback).origin;
 const request=(actor,body,extra={})=>POST(new NextRequest(origin+"/api/workspace/quality/receipt",{
   method:"POST",headers:{origin,"content-type":"application/json","sec-fetch-site":"same-origin",
     cookie:SESSION+"="+issueVerifiedSession(actor),...extra},body:JSON.stringify(body)
 }));
 const token={check:"x".repeat(150)};
 for(const actor of ["marita","daniel","bassam"])assert.ok([401,403].includes((await request(actor,token)).status));
 assert.equal((await request("manager",token,{"x-workspace-mode":"live","x-workspace-owner":"daniel"})).status,403);
 assert.equal((await request("manager",token,{"sec-fetch-site":"cross-site"})).status,403);
 for(const body of [{...token,taskId:"101"},{...token,action:"send"},message,{check:"a".repeat(2100)}]){
   assert.ok((await request("manager",body)).status>=400);
 }
 await x.connect();x.failLog=true;await x.send();
 const {readQualityReceipts}=await import("../src/lib/quality-receipts.ts");
 const [mail]=await readQualityReceipts(Date.now()-60000,Date.now()+1000,x.dir,x.dir);
 const result=await request("manager",{check:mail.gaps[0].check});
 assert.equal(result.headers.get("cache-control"),"private, no-store");
 assert.deepEqual(await result.json(),{result:"review"});
 assert.equal(x.raw.length,1);assert.equal(x.checks,1);
});
