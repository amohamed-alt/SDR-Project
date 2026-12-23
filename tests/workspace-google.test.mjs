import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server.js";
import { SESSION, setPinsPaused, rotateCode, workspaceActor, outreachActor, workspaceManagerName } from "../src/lib/workspace-auth.ts";
import { repScope } from "../src/lib/workspace-delegation.ts";
import { taskApi } from "../src/lib/workspace-task-api.ts";
import { googleSignInConfigured, signInCookie, guestVerifierCookie, signInRole } from "../src/lib/workspace-google.ts";
import { guestCookie, guestFromRequest } from "../src/lib/workspace-guest.ts";
import { teamSnapshot } from "../src/lib/team-presence.ts";
import { avatarCookie } from "../src/lib/workspace-avatar.ts";
import { issueCalendarGrant } from "../src/lib/calendar-access.ts";

const aliases = registerHooks({ resolve(id, context, next) {
  if (id === "@/lib/google-calendar") return {
    url: "data:text/javascript,export const links=[];export const connectGoogleCalendar=async(_,id)=>links.push(id)",
    shortCircuit: true,
  };
  if (id.startsWith("@/lib/")) return next("../src/" + id.slice(2) + ".ts", { ...context, parentURL: import.meta.url });
  return next(id === "next/server" ? "next/server.js" : id, context);
} });
const { GET: start } = await import("../src/app/api/workspace/google/route.ts");
const { GET: finish } = await import("../src/app/api/google/callback/route.ts");
const { GET: details, POST: changeSession } = await import("../src/app/api/workspace/session/route.ts");
const { POST: reportPresence } = await import("../src/app/api/workspace/team-presence/route.ts");
const { GET: startGuest } = await import("../src/app/api/workspace/guest/google/route.ts");
const { POST: endGuest } = await import("../src/app/api/workspace/guest/route.ts");
const { proxy } = await import("../src/proxy.ts");
const { links } = await import("@/lib/google-calendar");
aliases.deregister();

const origin = "https://workspace.example.invalid";
const callback = origin + "/api/google/callback";
const expected = { manager: "manager@talentera.com", marita: "marita@talentera.com", daniel: "daniel@bayt.net" };
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "current", alg: "RS256", use: "sig" };
const encode = obj => Buffer.from(JSON.stringify(obj)).toString("base64url");
const challenge = value => createHash("sha256").update(value).digest("base64url");
const request = actor => new NextRequest(origin + "/api/workspace/google?actor=" + actor);

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "workspace-login-"));
  const config = {
    DEMO_MODE: "false", SDR_WORKSPACE_DIR: dir, SDR_ADMIN_PASSWORD: randomBytes(32).toString("hex"),
    GOOGLE_CLIENT_ID: "example-client", GOOGLE_CLIENT_SECRET: "example-secret", GOOGLE_REDIRECT_URI: callback,
    MARITA_GOOGLE_EMAIL: expected.marita, DANIEL_GOOGLE_EMAIL: expected.daniel, ABDULLAH_GOOGLE_EMAIL: expected.manager,
    DANIEL_EVALUFY_EMAIL:"", DANIEL_TALENTERA_EMAIL:"",
    EVALUFY_GOOGLE_CLIENT_ID:"evalufy-client", EVALUFY_GOOGLE_CLIENT_SECRET:"evalufy-secret",
    BASSAM_GOOGLE_EMAIL: "", ZEIN_GOOGLE_EMAIL: "", URSULA_GOOGLE_EMAIL: "",
  };
  const prior = { ...process.env };
  Object.assign(process.env, config);
  links.length = 0;
  t.after(() => {
    for (const key of Object.keys(config)) {
      if (prior[key] === undefined) delete process.env[key]; else process.env[key] = prior[key];
    }
    rmSync(dir, { recursive: true, force: true });
  });
  for (const role of Object.keys(expected)) rotateCode(role);
  setPinsPaused(true);
  const exchange = { calls: [], claims: {}, headers: {}, tamper: false };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    exchange.calls.push({ url, options });
    if (url === "https://www.googleapis.com/oauth2/v3/certs") return Response.json({ keys: [jwk] });
    if (url !== "https://oauth2.googleapis.com/token") throw Error("Unexpected request");
    const now = Math.floor(Date.now() / 1000);
    const payload = {
      iss: "https://accounts.google.com", aud: config.GOOGLE_CLIENT_ID, sub: "105", email_verified: true,
      email: expected.daniel, hd: "bayt.net", exp: now + 300, iat: now, ...exchange.claims,
    };
    const header = encode({ alg: "RS256", kid: jwk.kid, ...exchange.headers });
    const signature = sign("RSA-SHA256", Buffer.from(header + "." + encode(payload)), privateKey);
    if (exchange.tamper) signature[0] ^= 1;
    return Response.json({ id_token: header + "." + encode(payload) + "." + signature.toString("base64url") });
  });
  return exchange;
}

async function flow(actor, exchange) {
  const res = await start(request(actor));
  const url = new URL(res.headers.get("location"));
  const params = url.searchParams;
  const cookie = res.cookies.get(signInCookie);
  exchange.claims.nonce = params.get("nonce");
  return { params, cookie, url, state: params.get("state") };
}

function respond({ state, cookie }, extra = "") {
  return finish(new NextRequest(callback + "?state=" + encodeURIComponent(state) + "&code=example" + extra, {
    headers: { cookie: signInCookie + "=" + cookie.value },
  }));
}

function guestFixture(t) {
  const exchange = setup(t);
  const previous = { ...process.env };
  const config = {
    GOOGLE_TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
    BAYT_GOOGLE_CLIENT_ID: "example-bayt", BAYT_GOOGLE_CLIENT_SECRET: "bayt-secret", DISABLE_AUTH:"true",
  };
  Object.assign(process.env, config);
  t.after(() => {
    for (const key of Object.keys(config)) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
  });
  const start = domain => startGuest(new NextRequest(origin + "/api/workspace/guest/google?domain=" + domain));
  const enter = async (domain, overrides = {}, verifier, extra = "") => {
    const init = start(domain);
    const query = new URL(init.headers.get("location")).searchParams;
    const cookie = init.cookies.get(guestVerifierCookie);
    assert.equal(query.get("scope"), "openid email");
    assert.equal(query.get("access_type"), "online");
    assert.equal(query.get("code_challenge"), challenge(cookie.value));
    assert.equal(cookie.httpOnly, true);
    assert.equal(signInRole(query.get("state"), cookie.value), null);
    const hd = domain === "bayt" ? "bayt.net" : "talentera.com";
    exchange.claims = {
      nonce:query.get("nonce"), email:"visitor@" + hd, hd,
      aud: domain === "bayt" ? config.BAYT_GOOGLE_CLIENT_ID : process.env.GOOGLE_CLIENT_ID, ...overrides,
    };
    return finish(new NextRequest(callback + "?state=" + encodeURIComponent(query.get("state")) + "&code=mock" + extra, {
      headers:{cookie:guestVerifierCookie+"="+(verifier || cookie.value)},
    }));
  };
  return {start,enter,exchange};
}

test("guest access uses a verified Google organization and an expiring simulation-only cookie",async t=>{
  const {enter,start}=guestFixture(t);
  assert.deepEqual((await details(request("manager")).json()).guestDomains,["bayt","talentera"]);
  for(const invalid of ["evalufy","bayt&domain=talentera","example.com","manager"])assert.equal(start(invalid).status,403);
  for (const [domain,email] of [["bayt","visitor@bayt.com"],["bayt","visitor@bayt.net"],["talentera","visitor@talentera.com"]]) {
    const res=await enter(domain,{email});
    assert.equal(res.headers.get("location"),origin+"/worklist");
    assert.equal(res.cookies.get(SESSION),undefined);
    assert.equal(res.cookies.get(guestVerifierCookie).maxAge,0);
    const cookie=res.cookies.get(guestCookie);
    assert.ok(cookie.secure&&cookie.httpOnly&&cookie.path==="/");
    assert.equal(cookie.maxAge,20*60);
    assert.ok(!cookie.value.includes("visitor"));
    const req=new NextRequest(origin+"/api/workspace/session",{headers:{cookie:guestCookie+"="+cookie.value}});
    assert.equal(workspaceActor(req),null);
    assert.equal(workspaceManagerName(req),null);
    const guest=guestFromRequest(req);
    assert.equal(guest.email,email);
    assert.deepEqual(await details(req).json(),{actor:null,ai:false,demo:false,guestExpiresAt:guest.expiresAt});
    assert.deepEqual(teamSnapshot().visits.find(row=>row.label===email)?.role,"Guest");
    const altered=new NextRequest(origin,{headers:{cookie:guestCookie+"=x"+cookie.value}});
    assert.equal(guestFromRequest(altered),null);
    const now=t.mock.method(Date,"now",()=>guest.expiresAt);
    assert.equal(guestFromRequest(req),null);
    now.mock.restore();
  }
  assert.equal(teamSnapshot().visits.length,3);
  const ended=endGuest();
  assert.equal(ended.cookies.get(guestCookie).maxAge,0);
  assert.equal(ended.cookies.get(SESSION),undefined);
  assert.deepEqual(links,[]);
});

test("guest OAuth rejects forged or unverified identities, wrong state and audit failures",async t=>{
  const {enter,exchange}=guestFixture(t);
  const denied = async result => {
    const res=await result;
    assert.equal(res.headers.get("location"),origin+"/worklist?guest=error");
    assert.equal(res.cookies.get(guestCookie),undefined);
    assert.equal(res.cookies.get(SESSION),undefined);
  };
  await denied(enter("bayt",{},"x".repeat(43)));
  await denied(enter("bayt",{},null,"&error=access_denied"));
  await denied(enter("talentera",{},null,"&state=duplicate"));
  assert.equal(exchange.calls.length,0);
  for(const claims of [
    {hd:""}, {hd:"example.com"}, {hd:"talentera.com"}, {hd:"bayt.net.example.org"},
    {email:"other@evalufy.com"}, {email:"viewer@gmail.com"}, {email:"fake@bayt.net.example.org"},
    {email:"visitor@talentera.com",hd:"talentera.com"}, {email_verified:false}, {nonce:"other"}, {aud:"other"}
  ])await denied(enter("bayt",claims));
  exchange.tamper=true;
  await denied(enter("talentera"));
  exchange.tamper=false;
  assert.deepEqual(teamSnapshot().visits,[]);
  const block=join(process.env.SDR_WORKSPACE_DIR,"team-view");
  const {writeFileSync}=await import("node:fs");
  writeFileSync(block,"occupied");
  await denied(enter("talentera"));
});

test("guest isolation takes precedence over other cookies and delegated worklist headers",async t=>{
  const {enter}=guestFixture(t);
  const guest=(await enter("talentera",{email:expected.manager})).cookies.get(guestCookie);
  const {issueVerifiedSession}=await import("../src/lib/workspace-auth.ts");
  const manager=issueVerifiedSession("manager");
  assert.ok(manager);
  const make=(path,method="GET",site="same-origin")=>new NextRequest(origin+path,{
    method,headers:{cookie:guestCookie+"="+guest.value+"; "+SESSION+"="+manager,origin,host:new URL(origin).host,
      "content-type":"application/json","sec-fetch-site":site,"x-workspace-owner":"daniel","x-workspace-mode":"live"},
  });
  assert.equal((await details(make("/api/workspace/session")).json()).actor,null);
  for(const path of ["/api/workspace/team-presence","/api/workspace/tasks","/api/google/status","/api/dashboard","/api/workspace/guest/google?domain=bayt"]){
    assert.equal(proxy(make(path)).status,403);
  }
  for(const path of ["/api/workspace/session","/api/workspace/activity","/api/google/gmail","/api/workspace/ai-check","/api/maqsam/calls"]){
    assert.equal(proxy(make(path,"POST")).status,403);
  }
  assert.equal(proxy(make("/api/workspace/session")).status,200);
  assert.equal(proxy(make("/api/workspace/team-presence","POST")).status,200);
  assert.equal(proxy(make("/api/workspace/guest","POST")).status,200);
  assert.equal(proxy(make("/api/workspace/guest","POST","cross-site")).status,403);
  assert.equal(proxy(make("/worklist")).status,200);
  assert.equal(proxy(make("/?acq=daniel")).headers.get("location"),origin+"/worklist");
});

test("Evalufy is a pinned second sign-in for Daniel only and never a domain wildcard",async t=>{
  const exchange=setup(t);
  const actor="daniel&account=evalufy";
  const address="test-daniel@evalufy.com";
  assert.equal((await start(request(actor))).status,403);
  process.env.DANIEL_EVALUFY_EMAIL=address;
  for(const invalid of ["manager&account=evalufy","marita&account=evalufy","daniel&account=fake",actor+"&account=evalufy"]){
    assert.equal((await start(request(invalid))).status,403);
  }
  exchange.claims={email:"other@evalufy.com",hd:"evalufy.com",aud:"evalufy-client"};
  assert.equal((await respond(await flow(actor,exchange))).cookies.get(SESSION),undefined);
  exchange.claims.email=address;
  assert.equal((await respond(await flow("daniel",exchange))).cookies.get(SESSION),undefined);
  const login=await flow(actor,exchange);
  assert.equal((await respond({...login,state:login.state.replace("daniel-evalufy","daniel")})).cookies.get(SESSION),undefined);
  const result=await respond(login);
  assert.equal(workspaceActor({cookies:result.cookies}),"daniel");
  assert.deepEqual(links,[]);
  process.env.BASSAM_GOOGLE_EMAIL=address;
  assert.equal((await start(request(actor))).status,403);
  process.env.BASSAM_GOOGLE_EMAIL="";
  process.env.DANIEL_EVALUFY_EMAIL="new@evalufy.com";
  assert.equal((await respond(login)).cookies.get(SESSION),undefined);
});

test("Talentera selects only Daniel's exact account and leaves his primary and other roles alone", async t => {
  const exchange = setup(t);
  const actor = "daniel&account=talentera";
  assert.equal((await start(request(actor))).status,403);
  const email = "test-daniel@talentera.com";
  process.env.DANIEL_TALENTERA_EMAIL = email;
  for (const invalid of ["manager&account=talentera", "marita&account=talentera", "zein&account=talentera",
    actor + "&account=evalufy", actor + "&actor=manager", "daniel&account="]) {
    assert.equal((await start(request(invalid))).status,403);
  }
  const primary = await flow("daniel", exchange);
  assert.equal(primary.params.get("hd"),"bayt.net");
  const login = await flow(actor,exchange);
  assert.equal(login.params.get("hd"),"talentera.com");
  assert.equal(login.params.get("scope"),"openid email");
  assert.equal(login.params.get("client_id"),"example-client");
  assert.ok(!login.params.has("login_hint"));
  for (const wrong of [expected.manager, expected.marita, expected.daniel, "other@talentera.com"]) {
    exchange.claims = {nonce:login.params.get("nonce"),email:wrong,hd:"talentera.com"};
    assert.equal((await respond(login)).cookies.get(SESSION),undefined);
  }
  exchange.claims.email = email;
  assert.equal((await respond({...login,state:login.state.replace("daniel-talentera","daniel")})).cookies.get(SESSION),undefined);
  const result = await respond(login);
  assert.equal(workspaceActor({cookies:result.cookies}),"daniel");
  assert.deepEqual(links,[]);
  process.env.DANIEL_TALENTERA_EMAIL = "changed@talentera.com";
  assert.equal((await respond(login)).cookies.get(SESSION),undefined);
  for (const invalid of [expected.manager,expected.marita,"other@evalufy.com"]) {
    process.env.DANIEL_TALENTERA_EMAIL = invalid;
    assert.equal((await start(request(actor))).status,403);
  }
});

test("PIN mode, demo, invalid roles, duplicate identities and misconfigured callbacks fail closed", async t => {
  const exchange = setup(t);
  assert.equal(googleSignInConfigured(), true);
  for (const actor of ["ursula", "zein", "abdullah", "manager&actor=daniel", ""]) {
    assert.equal((await start(request(actor))).status, 403);
  }
  for (const [key, value] of Object.entries({
    DEMO_MODE: "true", MARITA_GOOGLE_EMAIL: expected.manager.toUpperCase(), DANIEL_GOOGLE_EMAIL: "test@external.example",
    GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", GOOGLE_REDIRECT_URI: "http://workspace.example.invalid/api/google/callback",
  })) {
    const original = process.env[key];
    process.env[key] = value;
    assert.equal(googleSignInConfigured(), false);
    assert.equal((await start(request("manager"))).status, 403);
    process.env[key] = original;
  }
  setPinsPaused(false);
  assert.equal((await start(request("manager"))).status, 403);
  assert.equal(exchange.calls.length, 0);
});

for (const actor of Object.keys(expected)) {
  test("Google proves only " + actor + " with PKCE and no calendar grants", async t => {
    const exchange = setup(t);
    const login = await flow(actor, exchange);
    const { params, cookie, url } = login;
    assert.equal(url.origin, "https://accounts.google.com");
    assert.equal(params.get("scope"), "openid email");
    assert.equal(params.get("prompt"), "select_account");
    assert.equal(params.get("access_type"), "online");
    assert.equal(params.get("redirect_uri"), callback);
    assert.equal(params.get("code_challenge_method"), "S256");
    assert.equal(params.get("code_challenge"), challenge(cookie.value));
    assert.ok(cookie.httpOnly && cookie.sameSite === "lax" && cookie.maxAge === 600);
    assert.ok(!url.href.includes(cookie.value) && !params.has("login_hint") && !params.has("client_secret"));
    exchange.claims.email = expected[actor].toUpperCase();
    const result = await respond(login);
    const session = result.cookies.get(SESSION);
    assert.ok(session.httpOnly && session.secure && session.sameSite === "strict" && session.maxAge === 28_800);
    assert.equal(result.cookies.get(signInCookie).maxAge, 0);
    assert.equal(result.headers.get("location"), origin + "/?signin=" + actor + "&login=success");
    assert.equal(result.headers.get("referrer-policy"), "no-referrer");
    assert.match(result.headers.get("cache-control"), /no-store/);
    assert.equal(workspaceActor({ cookies: result.cookies }), actor);
    assert.deepEqual(links, []);
    assert.equal(exchange.calls.length, 2);
    const post = exchange.calls[0].options;
    assert.equal(post.body.get("code_verifier"), cookie.value);
    assert.equal(post.body.get("redirect_uri"), callback);
    assert.equal(post.redirect, "error");
  });
}

test("Bassam keeps reporting-only permissions while trying the sample worklist", async t => {
  const exchange=setup(t);
  const previousKey=process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  process.env.GOOGLE_TOKEN_ENCRYPTION_KEY=randomBytes(32).toString("hex");
  t.after(()=>{
    if(previousKey===undefined)delete process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
    else process.env.GOOGLE_TOKEN_ENCRYPTION_KEY=previousKey;
  });
  const address="second-manager@talentera.com";
  const anonymous = () => details(new NextRequest(origin + "/api/workspace/session")).json();
  assert.equal((await anonymous()).googleViewer,false);
  process.env.BASSAM_GOOGLE_EMAIL=address;
  const info=await anonymous();
  assert.equal(info.googleViewer,true);
  assert.ok(!JSON.stringify(info).includes(address));
  exchange.claims={email:address.toUpperCase(),hd:"talentera.com"};
  assert.equal((await start(request("bassam"))).status,403);
  assert.equal((await respond(await flow("daniel",exchange))).cookies.get(SESSION),undefined);
  const login=await flow("manager",exchange);
  assert.ok(!login.url.href.includes(address));
  const result=await respond(login);
  assert.equal(result.headers.get("location"),origin+"/?signin=manager&login=success");
  const session=result.cookies.get(SESSION);
  assert.ok(session && !session.value.includes(address));
  const req=new NextRequest(origin,{headers:{cookie:SESSION+"="+session.value,
    "x-workspace-owner":"daniel","x-workspace-mode":"live","x-workspace-confirm":"dial"}});
  assert.equal(workspaceActor(req),null);
  assert.equal(outreachActor(req),null);
  assert.equal(workspaceManagerName(req),"Bassam");
  assert.equal((await details(req).json()).performanceOnly,true);
  const presencePath="/api/workspace/team-presence";
  for (const [area,expectedArea] of [["Simulation","Simulation"],["Assign","Performance"]]) {
    const pulse=new NextRequest(origin+presencePath,{
      method:"POST",headers:{cookie:SESSION+"="+session.value,origin,host:new URL(origin).host,"content-type":"application/json","sec-fetch-site":"same-origin"},
      body:JSON.stringify({area,elapsedMs:0}),
    });
    assert.equal(proxy(pulse).status,200);
    assert.equal((await reportPresence(pulse)).status,200);
    assert.deepEqual(teamSnapshot().visits.map(v=>[v.label,v.role,v.area]),[["Bassam","Viewer",expectedArea]]);
  }
  const visit=path=>proxy(new NextRequest(origin+path,{headers:req.headers}));
  assert.equal(visit(presencePath).status,403);
  for(const endpoint of ["google/gmail","workspace/call","workspace/tasks","workspace/draft"])
    assert.equal(proxy(new NextRequest(origin+"/api/"+endpoint,{method:"POST",headers:req.headers})).status,403);
  assert.equal(visit("/worklist?signin=manager&login=success").status,200);
  assert.equal(visit("/api/dashboard?profile=summary").status,200);
  assert.equal(visit("/api/workspace/tasks").status,403);
  assert.equal(visit("/api/dashboard/records").status,403);
  const redirect=visit("/worklist?team=usage&rep=daniel");
  assert.equal(redirect.headers.get("location"),origin+"/worklist?signin=manager");
  assert.equal(visit("/worklist?signin=manager").status,200);
  assert.equal(repScope(req,outreachActor(req),"dial"),null);
  assert.equal((await taskApi(req,"manager",async()=>Response.json({}))).status,401);
  assert.equal((await taskApi(req,"either",async()=>Response.json({}))).status,401);
  process.env.BASSAM_GOOGLE_EMAIL="replacement@talentera.com";
  assert.equal(outreachActor(req),null);
  process.env.BASSAM_GOOGLE_EMAIL=address;
  setPinsPaused(false);
  assert.equal(outreachActor(req),null);
  rotateCode("manager");
  setPinsPaused(true);
  assert.equal(outreachActor(req),null);
  assert.deepEqual(links,[]);
});

test("Zein requires an explicit unique work identity and receives only rep permissions",async t=>{
  const exchange=setup(t);
  const address="extra-rep@bayt.net";
  for(const invalid of ["",expected.daniel.toUpperCase(),"rep@external.example"]){
    process.env.ZEIN_GOOGLE_EMAIL=invalid;
    assert.equal((await start(request("zein"))).status,403);
  }
  process.env.ZEIN_GOOGLE_EMAIL=address;
  process.env.BASSAM_GOOGLE_EMAIL=address.toUpperCase();
  assert.equal((await start(request("zein"))).status,403);
  exchange.claims={email:address,hd:"bayt.net"};
  assert.equal((await respond(await flow("manager",exchange))).cookies.get(SESSION),undefined);
  process.env.BASSAM_GOOGLE_EMAIL="";
  const result=await respond(await flow("zein",exchange));
  assert.equal(result.headers.get("location"),origin+"/?signin=zein&login=success");
  const session=result.cookies.get(SESSION);
  assert.ok(session && !session.value.includes(address));
  const req=new NextRequest(origin,{headers:{cookie:SESSION+"="+session.value}});
  assert.equal(workspaceActor(req),"zein");
  assert.equal(outreachActor(req),"zein");
  assert.equal(workspaceManagerName(req),null);
  assert.deepEqual(repScope(req,outreachActor(req),"mail"),{owner:"zein",preview:false});
  req.headers.set("x-workspace-owner","daniel");
  assert.equal(repScope(req,outreachActor(req),"mail"),null);
  process.env.ZEIN_GOOGLE_EMAIL="";
  assert.equal(outreachActor(req),null);
  assert.deepEqual(links,[]);
});

test("mismatched, denied, expired or cancelled flows cannot exchange a code", async t => {
  const exchange = setup(t);
  const a = await flow("daniel", exchange), b = await flow("manager", exchange);
  for (const res of [
    await respond({ ...a, cookie: b.cookie }),
    await respond({ ...a, state: a.state.replace("daniel", "manager") }),
    await respond(a, "&state=second"), await respond(a, "&code=second"), await respond(a, "&error=cancelled"),
  ]) {
    assert.equal(res.cookies.get(SESSION), undefined);
    assert.match(res.headers.get("location"), /login=error/);
  }
  setPinsPaused(false);
  assert.equal((await respond(a)).cookies.get(SESSION), undefined);
  setPinsPaused(true);
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 601_000);
  assert.equal((await respond(a)).cookies.get(SESSION), undefined);
  assert.equal(exchange.calls.length, 0);
  assert.deepEqual(links, []);
});

test("an invalid ID token or mismatched work account cannot establish a workspace session", async t => {
  const exchange = setup(t);
  const a = await flow("daniel", exchange);
  const nonce = a.params.get("nonce");
  for (const claims of [
    { iss: "other" }, { aud: "other-client" }, { azp: "other" }, { email_verified: false }, { email: expected.manager },
    { hd: "external.example" }, { hd: null }, { exp: 1 }, { iat: 1 }, { sub: "" }, { nonce: "different" },
  ]) {
    exchange.claims = { nonce, ...claims };
    const res = await respond(a);
    assert.equal(res.cookies.get(SESSION), undefined);
    assert.equal(res.headers.get("location"), origin + "/?signin=daniel&login=error");
  }
  exchange.claims = { nonce };
  exchange.tamper = true;
  assert.equal((await respond(a)).cookies.get(SESSION), undefined);
  exchange.tamper = false;
  exchange.headers = { alg: "none" };
  assert.equal((await respond(a)).cookies.get(SESSION), undefined);
  assert.deepEqual(links, []);
});

test("calendar callback remains separate even with an active sign-in cookie", async t => {
  const exchange = setup(t);
  const a = await flow("manager", exchange);
  const state = issueCalendarGrant("marita", false);
  const res = await finish(new NextRequest(callback + "?state=" + state + "&code=calendar", {
    headers: { cookie: "sdr_google_oauth_state=" + state + "; " + signInCookie + "=" + a.cookie.value },
  }));
  assert.deepEqual(links, ["marita"]);
  assert.equal(res.cookies.get(SESSION), undefined);
  assert.equal(res.headers.get("location"), origin + "/?signin=marita&calendar=connected");
  assert.equal(exchange.calls.length, 0);
});

test("worklist picture is optional, signed, bound to one valid session and removed on logout", async t => {
  const exchange = setup(t);
  const url = "https://lh3.googleusercontent.com/a/AAtest_-9=s96-c";
  exchange.claims.picture = url;
  const startWorklist = () => flow("daniel&worklist=1",exchange);
  const login = await startWorklist();
  assert.equal(login.params.get("scope"), "openid email profile");
  assert.equal((await start(request("daniel&worklist=1&worklist=1"))).status, 403);
  const wrong = login.state.replace("worklist-login-v1", "workspace-login-v1");
  assert.equal((await respond({...login,state:wrong})).cookies.get(SESSION),undefined);
  assert.equal(exchange.calls.length,0);
  const result = await respond(login);
  assert.equal(result.headers.get("location"),origin+"/worklist?signin=daniel&login=success");
  const session = result.cookies.get(SESSION).value;
  const avatar = result.cookies.get(avatarCookie);
  assert.ok(avatar.httpOnly && avatar.secure && avatar.sameSite==="strict");
  assert.equal(avatar.path,"/api/workspace/session");
  const requestInfo = (who,pic)=>new NextRequest(origin+"/api/workspace/session",{
    headers:{cookie:SESSION+"="+who+"; "+avatarCookie+"="+pic}
  });
  const info = async (who,pic)=>(await details(requestInfo(who,pic)).json()).picture;
  assert.equal(await info(session,avatar.value),url);
  assert.equal(await info(session,avatar.value+"z"),undefined);
  assert.equal(await info("invalid",avatar.value),undefined);
  exchange.claims.email=expected.manager;
  const mgr = await respond(await flow("manager",exchange));
  assert.equal(mgr.cookies.get(avatarCookie).maxAge,0);
  assert.equal(await info(mgr.cookies.get(SESSION).value,avatar.value),undefined);
  const logout=await changeSession(new NextRequest(origin+"/api/workspace/session",{
    method:"POST",body:JSON.stringify({action:"logout"})
  }));
  assert.equal(logout.cookies.get(avatarCookie).maxAge,0);
  assert.equal(logout.cookies.get(avatarCookie).path,avatar.path);
  for(const picture of [null,"https://lh3.googleusercontent.com.evil.example/a/b","http://lh3.googleusercontent.com/a/b","data:text/html,x"]){
    exchange.claims={picture};
    const res=await respond(await startWorklist());
    assert.equal(workspaceActor({cookies:res.cookies}),"daniel");
    assert.equal(res.cookies.get(avatarCookie).maxAge,0);
  }
});
