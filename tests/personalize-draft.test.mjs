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
const mocks = new Set(["workspace-tasks", "personalize-evidence", "workspace-copy-ai", "workspace-hooks", "task-hiring", "work-company"]);
const stub = `
  export const io = {};
  export const getWorkspaceTask = (...args) => io.lookup(...args);
  export const personalizeEvidence = (...args) => io.evidence(...args);
  export const personalizeNews = (...args) => io.news(...args);
  export const draftTask = (...args) => io.draft(...args);
  export const rememberDraft = (...args) => io.remember(...args);
  export const resolveWorkCompany = (...args) => io.company(...args);
  export const cachedTaskHiring = (...args) => io.cached(...args);
  export const selectedTaskHiring = (...args) => io.selected(...args);
  export const taskHiring = async () => {throw Error("Unexpected queue scan")};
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
  io.company = t.mock.fn(async () => ({name:"",domain:"acme.org",state:"unverified"}));
  io.cached = t.mock.fn(async () => undefined);
  io.selected = t.mock.fn(async () => hiring);
  io.evidence = t.mock.fn(async () => ({ats, hiring, evidence}));
  io.news = t.mock.fn(async () => news);
  io.draft = t.mock.fn(async () => ({...news, draft}));
  io.remember = t.mock.fn(async () => {});
  return (fields = {}, signed = true, mode = "simulate") => POST(new NextRequest("https://example.invalid/api/workspace/draft", {
    method: "POST", body: JSON.stringify({...input, ...fields}),
    headers: {"content-type": "application/json", "x-workspace-owner": "daniel", "x-workspace-mode": mode,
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

const solo = {...task,companyId:"",company:"",domain:"",contactOnly:true,insights:undefined,ats:undefined,email:"sam@acme.org"};
test("contact-only research uses only server hints and never invents an account",async t=>{
  const request = await setup(t);
  io.lookup.mock.mockImplementation(async()=>({...solo}));
  const response = await request({companyId:""});
  assert.equal(response.status,200);
  const result=await response.json();
  assert.deepEqual(result.companyResolution,{name:"",domain:"acme.org",state:"unverified"});
  assert.deepEqual(result.draft,draft);
  assert.equal(io.company.mock.callCount(),1);
  for(const fn of [io.evidence,io.news,io.draft]){
    const [row] = fn.mock.calls[0].arguments;
    assert.equal(row.domain,"acme.org");
    assert.equal(row.companyId,"");
    assert.equal(row.contactOnly,true);
  }
  assert.equal(io.remember.mock.callCount(),0);
});

test("contact-only automatic prep can queue a public scan, and no site still allows role-based copy",async t=>{
  const request=await setup(t);
  io.lookup.mock.mockImplementation(async()=>({...solo}));
  const auto = {companyId:undefined,contactId:undefined,personalize:undefined,prepare:true};
  assert.equal((await request(auto,true,"live")).status,200);
  assert.equal(io.selected.mock.calls[0].arguments[1],0);
  assert.equal(io.draft.mock.calls[0].arguments[0].hiring.status,"verified");
  io.company.mock.mockImplementation(async()=>{throw Error("CRM unavailable")});
  const fallback = await request({companyId:""});
  assert.equal(fallback.status,200);
  const result = await fallback.json();
  assert.equal(result.intelligence.news.newsStatus,"missing_domain");
  assert.equal(io.news.mock.callCount(),0);
  assert.equal(io.draft.mock.callCount(),2);
  assert.equal((await request({...auto,prepare:undefined,research:false})).status,200);
});

test("empty company pin survives a verified link for the same person, never a conflict or missing owner check",async t=>{
  const request=await setup(t);
  const input={companyId:""};
  for(const patch of [{contactOnly:undefined},{insights:true},{ownershipReason:"Conflicting owner"},
    {contactId:"45"},{trials:{wrong:true}},{workspaceStop:{}},{ats:{linked:true}},{ownershipConflict:true}]){
    io.lookup.mock.mockImplementation(async()=>({...solo,...patch}));
    assert.equal((await request(input)).status,422,JSON.stringify(patch));
  }
  io.lookup.mock.mockImplementation(async()=>({...solo}));
  assert.equal((await request()).status,422);
  assert.equal((await request({...input,domain:"external.org"})).status,400);
  assert.equal((await request({...input,contactOnly:true})).status,400);
  io.lookup.mock.mockImplementation(async()=>({...solo,contactOnly:undefined,company:"Acme Retail"}));
  assert.equal((await request({companyId:undefined,contactId:undefined,personalize:undefined,research:false})).status,422);
  assert.equal(io.company.mock.callCount(),0);
  assert.equal(io.draft.mock.callCount(),0);
  io.lookup.mock.mockImplementation(async()=>({...task}));
  assert.equal((await request(input)).status,200);
  assert.equal(io.draft.mock.calls[0].arguments[0].companyId,task.companyId);
  assert.equal(io.company.mock.callCount(),0);
});

test("conflicting company or owner evidence cannot feed an employer-specific draft",async t=>{
  const request=await setup(t);
  io.lookup.mock.mockImplementation(async()=>({...solo}));
  io.company.mock.mockImplementation(async()=>({name:"Acme Retail",domain:"acme.org",state:"conflict"}));
  const result=await (await request({companyId:""})).json();
  assert.deepEqual(result.companyResolution,{state:"conflict",name:"",domain:""});
  assert.equal(io.news.mock.callCount(),0);
  const [row]=io.draft.mock.calls[0].arguments;
  assert.equal(row.domain,"");
  assert.equal(row.company,"");
});
