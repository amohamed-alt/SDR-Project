import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { NextRequest } from "next/server.js";
import { SESSION, issueSession } from "../src/lib/workspace-auth.ts";

// Exercise signed manager delegation, server-side validation and the real
// draft route. No HubSpot, ATS, news or model credentials are needed.
const mocks = new Set(["workspace-tasks", "personalize-evidence", "workspace-copy-ai", "workspace-hooks", "task-hiring"]);
const stub = `
  export const io = {};
  export const getWorkspaceTask = (...args) => io.lookup(...args);
  export const personalizeEvidence = (...args) => io.evidence(...args);
  export const personalizeNews = (...args) => io.news(...args);
  export const draftTask = (...args) => io.draft(...args);
  export const rememberDraft = (...args) => io.remember(...args);
  export const cachedTaskHiring = async () => {throw Error("Unexpected automatic prep")};
  export const taskHiring = cachedTaskHiring;
`;
const hooks = registerHooks({resolve(id, context, next) {
  if (id.startsWith("@/lib/")) {
    if (mocks.has(id.slice(6))) return {url: "data:text/javascript," + encodeURIComponent(stub), shortCircuit: true};
    return next("../src/" + id.slice(2) + ".ts", {...context, parentURL: import.meta.url});
  }
  return next(id === "next/server" ? "next/server.js" : id, context);
}});
const { io } = await import("@/lib/workspace-tasks");
const { POST } = await import("../src/app/api/workspace/draft/route.ts");
hooks.deregister();

const input = {taskId: "123", contactId: "456", companyId: "789", lang: "en", research: true, personalize: true, angle: 0};
const task = {
  id: input.taskId, contactId: input.contactId, companyId: input.companyId, owner: "daniel", insights: true,
  company: "Example Retail", domain: "example.com", title: "Hiring Manager", country: "Egypt", firstName: "Sam",
  subject: "Call Sam", type: "CALL", kind: "new", status: "NOT_STARTED", doNotContact: false,
  email: "sam@example.invalid", phone: "+12025550123", ats: {linked: true},
};
const ats = {linked: true, vendor: "Example ATS", careerUrl: "https://example.com/careers"};
const hiring = {status: "verified", activeJobs: 1, jobs: [{title: "Store manager", url: "https://example.com/jobs/1"}]};
const evidence = {ats, jobs: hiring};
const news = {
  newsStatus: "found",
  source: {publisher: "company", url: "https://example.com/news/1", title: "Example opens two new stores", kind: "expansion", date: "2026-12-10"},
};
const draft = {call: "How are you assessing store managers?", subject: "Store manager interviews",
  email: "What would change your shortlist?", whatsapp: "Do the branches share a hiring team?", linkedin: "Who reviews the shortlist?"};

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), "personalize-draft-"));
  const previous = process.env;
  const password = randomBytes(32).toString("hex");
  process.env = {...previous, SDR_WORKSPACE_DIR: dir, SDR_ADMIN_PASSWORD: password, DEMO_MODE: "false"};
  t.after(async () => { process.env = previous; await rm(dir, {recursive: true, force: true}); });
  t.mock.method(console, "info", () => {});
  const network = t.mock.method(globalThis, "fetch", async () => { throw Error("Unexpected external request"); });
  t.after(() => assert.equal(network.mock.callCount(), 0));
  const session = issueSession("manager", password);
  assert.ok(session);
  io.lookup = t.mock.fn(async () => structuredClone(task));
  io.evidence = t.mock.fn(async () => ({ats, hiring, evidence}));
  io.news = t.mock.fn(async () => news);
  io.draft = t.mock.fn(async () => ({...news, draft}));
  io.remember = t.mock.fn(async () => {});
  return (fields = {}, signed = true) => POST(new NextRequest("https://example.invalid/api/workspace/draft", {
    method: "POST", body: JSON.stringify({...input, ...fields}),
    headers: {"content-type": "application/json", "x-workspace-owner": "daniel", "x-workspace-mode": "simulate",
      ...(signed ? {cookie: SESSION + "=" + session} : {})},
  }));
}

test("Research & Personalize builds a single sourced four-channel pack in manager preview without saving", async t => {
  const request = await setup(t);
  const response = await request();
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(result.draft, draft);
  assert.equal(result.brief.question, draft.call);
  assert.deepEqual(result.intelligence, {...evidence, news});
  assert.deepEqual(io.lookup.mock.calls.map(c => c.arguments.slice(0, 2)), [["daniel", task.id]]);
  for (const operation of [io.evidence, io.news, io.draft]) {
    assert.equal(operation.mock.callCount(), 1);
    const [contact] = operation.mock.calls[0].arguments;
    assert.equal(contact.domain, task.domain);
    assert.equal(contact.companyId, task.companyId);
  }
  const [contact, lang, research, , angle, prepare, source] = io.draft.mock.calls[0].arguments;
  assert.deepEqual([contact.ats, contact.hiring, lang, research, angle, prepare, source], [ats, hiring, "en", true, 0, true, news]);
  assert.equal(io.remember.mock.callCount(), 0);
});

test("personalization refuses untrusted inputs, changed associations and stopped tasks before any search", async t => {
  const request = await setup(t);
  assert.equal((await request({}, false)).status, 401);
  for (const fields of [{evidence}, {domain: "example.org"}, {contactId: undefined}, {research: false}, {prepare: true}]) {
    assert.equal((await request(fields)).status, 400);
  }
  assert.equal(io.lookup.mock.callCount(), 0);
  for (const patch of [
    {companyId: "790"}, {contactId: "457"}, {owner: "marita"}, {id: "124"}, {doNotContact: true},
    {workspaceStop: {key: "hold", crmBlocked: true}}, {trials: {replied: true}}, {trials: {wrong: true}},
    {ats:{linked:false}}, {ownershipConflict: true}, {status: "COMPLETED"}, {trials: {evidenceUnavailable: true}}, {trials: {exhausted: true}},
    {context: "Do not call after this request"}, {email: "internal@talentera.com"},
  ]) {
    io.lookup.mock.mockImplementation(async () => ({...task, ...patch}));
    const response = await request();
    assert.equal(response.status, 422, JSON.stringify(patch));
  }
  for (const operation of [io.evidence, io.news, io.draft, io.remember]) assert.equal(operation.mock.callCount(), 0);
});
