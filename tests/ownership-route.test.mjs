import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { randomBytes } from "node:crypto";
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server.js";
import { issueVerifiedSession, SESSION } from "../src/lib/workspace-auth.ts";
import { prepareGuest, guestCookie } from "../src/lib/workspace-guest.ts";

const url = "data:text/javascript," + encodeURIComponent(
  'export const calls=[]; export const state={fail:false};' +
  'function action(name,args){calls.push([name,...args]);if(state.fail)throw Error("private data");return {enabled:true,running:name==="scan",report:null}}' +
  'export const ownershipStatus=async(...args)=>action("status",args);' +
  'export const requestOwnershipScan=async(...args)=>action("scan",args);'
);
const { calls, state } = await import(url);
const hooks = registerHooks({ resolve(id, ctx, next) {
  if (id === "@/lib/ownership-schedule") return { shortCircuit: true, url };
  if (id.startsWith("@/lib/")) return next("../src/" + id.slice(2) + ".ts", { ...ctx, parentURL: import.meta.url });
  return next(id, ctx);
} });
const { GET, POST } = await import("../src/app/api/workspace/ownership/route.ts");
hooks.deregister();

test("only Abdullah can read task ownership or request a read-only all-queue scan", async t => {
  const dir = mkdtempSync(join(tmpdir(), "ownership-route-"));
  const env = {
    SDR_WORKSPACE_DIR: dir, DEMO_MODE: "false", BASSAM_GOOGLE_EMAIL: "viewer@talentera.com",
    GOOGLE_TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("hex"), SDR_ADMIN_PASSWORD: randomBytes(20).toString("hex"),
  };
  const old = { ...process.env };
  Object.assign(process.env, env);
  const files = ["marita", "daniel"].map(actor => join(dir, actor + ".sha256"));
  const mode = join(dir, "team-login-mode");
  t.after(() => {
    for (const key of Object.keys(env)) {
      if (old[key] === undefined) delete process.env[key];
      else process.env[key] = old[key];
    }
    for (const file of [...files, mode]) unlinkSync(file);
    rmdirSync(dir);
  });
  for (const file of files) writeFileSync(file, randomBytes(32).toString("hex"));
  writeFileSync(mode, "google");
  const cookie = actor => {
    const token = issueVerifiedSession(actor);
    assert.ok(token);
    return SESSION + "=" + token;
  };
  const manager = cookie("manager"), guest = guestCookie + "=" + prepareGuest("guest@talentera.com").token;
  const req = (session, body, headers = {}, query = "") =>
    new NextRequest("https://example.invalid/api/workspace/ownership" + query, {
      method: body === undefined ? "GET" : "POST",
      headers: { cookie: session, "content-type": "application/json", "sec-fetch-site": "same-origin", ...headers },
      body,
    });
  const scan = JSON.stringify({ action: "scan" });
  for (const session of ["", guest, guest + "; " + manager, cookie("marita"), cookie("daniel"), cookie("bassam")]) {
    assert.equal((await GET(req(session))).status, 403);
    assert.equal((await POST(req(session, scan))).status, 403);
  }
  for (const header of [{ "x-workspace-owner": "marita" }, { "x-workspace-mode": "live" }]) {
    assert.equal((await GET(req(manager, undefined, header))).status, 403);
    assert.equal((await POST(req(manager, scan, header))).status, 403);
  }
  for (const headers of [{ "sec-fetch-site": "same-site" }, { "sec-fetch-site": "cross-site" }, { "content-type": "application/jsonp" }])
    assert.equal((await POST(req(manager, scan, headers))).status, 403);
  for (const body of ["null", "{}", "{", '{"action":"scan","rep":"daniel"}', '{"action":"repair"}'])
    assert.equal((await POST(req(manager, body))).status, 400);
  assert.equal((await POST(req(manager, scan, {}, "?repair=1"))).status, 400);
  assert.equal((await POST(req(manager, " ".repeat(200) + scan))).status, 413);
  assert.deepEqual(calls, []);

  const report = await GET(req(manager));
  assert.match(report.headers.get("cache-control"), /private, no-store/);
  assert.deepEqual(await report.json(), { enabled: true, running: false, report: null });
  const run = await POST(req(manager, scan, { "content-type": "application/json; charset=utf-8" }));
  assert.match(run.headers.get("cache-control"), /private, no-store/);
  assert.deepEqual(await run.json(), { enabled: true, running: true, report: null });
  assert.deepEqual(calls, [["status"], ["scan"]]);

  state.fail = true;
  for (const response of [await GET(req(manager)), await POST(req(manager, scan))]) {
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "unavailable" });
  }
});
