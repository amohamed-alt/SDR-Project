import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { acceptedDialTime, dialWorkspaceTask } from "../src/lib/maqsam-dial.ts";
import { maqsamPhone } from "../src/lib/maqsam-phone.ts";
import { maqsamAuthorization } from "../src/lib/maqsam-agent.mjs";

const input = { owner: "marita", taskId: "42", phone: "+12025550123" };
const task = { owner: input.owner, id: input.taskId, type: "CALL", status: "NOT_STARTED", contactId: "678",
  country: "US", phone: "+1 (202) 555-0123", doNotContact: false };
const ok = () => Response.json({ message: "success", call: { referenceId: "synthetic-reference" } });

function mock(t, respond = ok) {
  const requests = [];
  const dir = mkdtempSync(path.join(import.meta.dirname, ".mock-maqsam-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = {
    SDR_WORKSPACE_DIR: dir, MAQSAM_ACCESS_KEY: "test", MAQSAM_ACCESS_SECRET: "example",
    MAQSAM_TARGET_AGENT_EMAIL: "first@example.test", MAQSAM_DANIEL_AGENT_EMAIL: "second@example.test",
  };
  const deps = {
    actor: () => input.owner,
    lookup: async (owner, id) => {
      assert.equal(owner, task.owner);
      assert.equal(id, task.id);
      return task;
    },
    fetchImpl: async (...args) => {
      requests.push(args);
      return respond();
    },
    env,
  };
  return { deps, env, requests };
}

test("Phone preview accepts unambiguous formats and rejects extensions or ambiguous local numbers", () => {
  assert.equal(maqsamPhone("050 123 4567", "SA"), "+966501234567");
  assert.equal(maqsamPhone("٠٥٠ ١٢٣ ٤٥٦٧", "UAE"), "+971501234567");
  assert.equal(maqsamPhone("٠٥٠ ١٢٣ ٤٥٦٧", "السعودية"), "+966501234567");
  assert.equal(maqsamPhone("00971501234567"), "+971501234567");
  assert.equal(maqsamPhone("01012345678", "Egypt"), "+201012345678");
  assert.equal(maqsamPhone("966501234567"), "+966501234567");
  assert.equal(maqsamPhone(task.phone), input.phone);
  for (const number of ["0501234567", "5551234", "+966(0)501234567", "+966111", "+1 2025550123 / +12025550122",
    "+1 2025550123 ext 9", "+1 2025550123#9", "+00 12025550123", "tel:+12025550123"]) {
    assert.equal(maqsamPhone(number), "");
  }
});

test("Maqsam receives only the authenticated SDR email and CRM destination on a single valid request", async t => {
  const { deps, env, requests } = mock(t);
  const responses = await Promise.all([dialWorkspaceTask(input, deps), dialWorkspaceTask(input, deps)]);
  assert.deepEqual(responses, ["accepted", "recent"]);
  assert.equal(await dialWorkspaceTask(input, deps), "recent");
  assert.equal(requests.length, 1);
  const [[url, opts]] = requests;
  assert.equal(url, "https://api.mq.maqsam.com/v3/calls");
  assert.equal(opts.method, "POST");
  assert.equal(opts.redirect, "error");
  assert.equal(opts.cache, "no-store");
  assert.equal(opts.headers["Content-Type"], "application/x-www-form-urlencoded");
  assert.equal(opts.headers.Authorization, "Basic " + Buffer.from("test:example").toString("base64"));
  assert.deepEqual([...new URLSearchParams(opts.body)], [["email", "first@example.test"], ["phone", "12025550123"]]);
  const record = readFileSync(path.join(env.SDR_WORKSPACE_DIR, "marita.dial"), "utf8");
  assert.doesNotMatch(record, /12025550123|example|synthetic-reference|@|Basic/);
});

test("Only an accepted dial for the same task, owner, contact and destination can be reconciled", async t => {
  const {deps,env}=mock(t);
  assert.equal(acceptedDialTime(task,env),null);
  assert.equal(await dialWorkspaceTask(input,deps),"accepted");
  const at=acceptedDialTime(task,env);
  assert.ok(Number.isSafeInteger(at));
  assert.equal(acceptedDialTime(task,env,at+30*60_000+1),null);
  for(const patch of [{id:"45"},{owner:"daniel"},{contactId:"111"},{phone:"+12025550124"}]) {
    assert.equal(acceptedDialTime({...task,...patch},env),null);
  }
  const unsure=mock(t,()=>new Response("bad"));
  assert.equal(await dialWorkspaceTask(input,unsure.deps),"uncertain");
  assert.equal(acceptedDialTime(task,unsure.env),null);
});

test("Each other SDR uses their own configured identity, never the sync target", async t => {
  const { deps, env, requests } = mock(t);
  env.MAQSAM_BASIC_AUTH = "Basic synthetic";
  env.MAQSAM_URSULA_AGENT_EMAIL = "third@example.test";
  env.MAQSAM_ZEIN_AGENT_EMAIL = "fourth@example.test";
  for (const [owner, name] of [["daniel", "second"], ["ursula", "third"], ["zein", "fourth"]]) {
    const result = await dialWorkspaceTask({ ...input, owner }, {
      ...deps, actor: () => owner, lookup: async () => ({ ...task, owner }),
    });
    assert.equal(result, "accepted");
    assert.equal(new URLSearchParams(requests.at(-1)[1].body).get("email"), name + "@example.test");
    assert.equal(requests.at(-1)[1].headers.Authorization, "Basic synthetic");
  }
  assert.equal(maqsamAuthorization("synthetic"), "Basic synthetic");
});

test("Refuse impersonation, expired sessions, demo and missing or duplicate account mappings", async t => {
  const { deps, env, requests } = mock(t);
  for (const actor of [null, "manager", "daniel", "unknown"]) {
    assert.equal(await dialWorkspaceTask(input, { ...deps, actor: () => actor }), "forbidden");
  }
  let actor = input.owner;
  assert.equal(await dialWorkspaceTask(input, { ...deps, actor: () => actor, lookup: async () => {
    actor = null;
    return task;
  } }), "forbidden");
  assert.equal(await dialWorkspaceTask(input, { ...deps, env: { ...env, DEMO_MODE: "true" } }), "demo");
  assert.equal(await dialWorkspaceTask({ ...input, owner: "ursula" }, { ...deps, actor: () => "ursula" }), "configuration");
  for (const override of [{ MAQSAM_DANIEL_AGENT_EMAIL: "FIRST@example.test" }, { MAQSAM_TARGET_AGENT_EMAIL: "wrong" },
    { MAQSAM_ACCESS_SECRET: "" }]) {
    assert.equal(await dialWorkspaceTask(input, { ...deps, env: { ...env, ...override } }), "configuration");
  }
  assert.equal(requests.length, 0);
});

test("Refuse closed, reassigned, missing, restricted, non-call tasks or a changed CRM number", async t => {
  const { deps, requests } = mock(t);
  for (const change of [null, { id: "43" }, { owner: "daniel" }, { status: "COMPLETED" }, { status: "UNKNOWN" },
    { type: "EMAIL" }, { contactId: "" }, { doNotContact: true }, { doNotContact: undefined }]) {
    assert.equal(await dialWorkspaceTask(input, { ...deps, lookup: async () => change && { ...task, ...change } }), "task");
  }
  assert.equal(await dialWorkspaceTask({ ...input, taskId: "abc" }, deps), "task");
  assert.equal(await dialWorkspaceTask({ ...input, phone: "+12025550125" }, deps), "phone");
  assert.equal(await dialWorkspaceTask(input, { ...deps, lookup: async () => ({ ...task, phone: "" }) }), "phone");
  assert.equal(requests.length, 0);
});

test("Known provider rejections use bounded local codes and permit a fresh manual request", async t => {
  for (const [status, message, code] of [
    [400, "Agent is not online", "offline"], [400, "Agent is in ACW", "busy"],
    [400, "Do Not Call Registry (DNCR)", "restricted"], [400, "Phone number is invalid", "phone"],
    [401, "private provider details", "configuration"], [429, null, "throttled"], [400, "private provider details", "rejected"],
  ]) {
    const { requests, deps } = mock(t, () => requests.length === 1 ? Response.json({ error: true, message }, { status }) : ok());
    assert.equal(await dialWorkspaceTask(input, deps), code);
    assert.equal(requests.length, 1);
    assert.equal(await dialWorkspaceTask(input, deps), "accepted");
  }
});

test("Connection loss or ambiguous responses never retry, leak upstream text or claim success", async t => {
  for (const respond of [() => { throw Error("private details"); }, () => new Response("bad"),
    () => Response.json({ message: "success", call: {} }), () => new Response(null, { status: 502 })]) {
    const { deps, requests } = mock(t, respond);
    assert.equal(await dialWorkspaceTask(input, deps), "uncertain");
    assert.equal(await dialWorkspaceTask(input, deps), "recent");
    assert.equal(requests.length, 1);
  }
});
