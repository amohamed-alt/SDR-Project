import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { checkWorkspaceAts } from "../src/lib/workspace-ats.ts";
import { lookupWorkspaceAts, reviewAtsSources } from "../src/lib/workspace-ats-research.ts";
import { ATS_FIELDS, publicAtsLink, workspaceAtsInfo } from "../src/lib/workspace-ats-fields.ts";

const domain = "example.org";
const raw = "Interested in joining our growing team? Discover our current careers and apply for open positions. ";
const page = (link = "", path = "/careers", title = "Careers at Example") => ({
  title, url: "https://www.example.org" + path, raw_content: raw + link,
});
const apply = "[Apply now](https://jobs.lever.co/example)";
const review = (source) => reviewAtsSources([source], domain).pages[0];

test("only verified public company pages and official apply links can establish a vendor", () => {
  assert.equal(review(page(apply)).vendor, "Lever");
  assert.equal(review(page("[تقديم](https://example.wd5.myworkdayjobs.com/en/jobs)")).vendor, "Workday");
  assert.equal(review(page("[Apply now](https://org.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_3)")).vendor, "Oracle Recruiting");
  for (const bad of ["[Partner](https://jobs.lever.co/example)", "[Apply](https://jobs.lever.co.evil.com/name)",
    "Workday has partnered with us", "[Jobs](https://workday.com/)", "[Apply](https://jobs.lever.co@attacker.com/example)",
    "[Apply](http://jobs.lever.co/example)", "[Apply](https://jobs.lever.co:8080/company)",
    "[Jobs](https://example.oraclecloud.com/marketing)", "[Jobs](https://jobs.lever.co/)"]) {
    assert.equal(review(page(bad)).vendor, "");
  }
  for (const url of ["https://evil.example.org/careers", "https://example.org.attacker.net/jobs",
    "https://www.example.org/blog/careers", "https://www.example.org/careers/login", "http://www.example.org/jobs"]) {
    assert.equal(review({ ...page(apply), url }), undefined);
  }
  assert.equal(review(page("[Send CV](mailto:jobs@example.org)")).kind, "direct");
  assert.equal(review(page("[Send CV](mailto:jobs@other.org)")).kind, "career");
  assert.equal(review(page(apply + " [Careers](https://boards.greenhouse.io/example)")).kind, "career");
  assert.equal(review({ ...page(), raw_content: "Access denied " + raw }), undefined);
  assert.equal(review({ ...page(), raw_content: null }), undefined);
});

test("workspace summary discards credentials, query strings, unsupported links and hidden notes", () => {
  assert.equal(publicAtsLink("https://careers.example.org/?user=secret#token"), "https://careers.example.org/");
  for (const value of ["javascript:alert(1)", "https://192.168.1.2/", "http://example.org/", "https://user:pw@example.org/",
    "https://a.internal/", "https://localhost/"]) assert.equal(publicAtsLink(value), "");
  const info = workspaceAtsInfo({ detected_ats: "Lever", ats_evidence_reason: "private", career_page_status: "not_found" }, false);
  assert.equal(info.linked, false);
  assert.equal(info.careerNotFound, true);
  assert.equal(info.vendor, "Lever");
  assert.equal(workspaceAtsInfo({ detected_ats: "Not found" }, true).vendor, "");
  assert.ok(!JSON.stringify(info).includes("private"));
});

async function providers(t, results, id = "1", { mapResponse = { base_url: "www.example.org", results: [] } } = {}) {
  const dir = await mkdtemp(join(tmpdir(),"ats-lookup-"));
  const state = join(dir,"usage.json");
  const env = { TAVILY_API_KEY: "stub", OPENAI_API_KEY: "stub", OPENAI_STATE_PATH: state, OPENAI_DAILY_LIMIT: "1", DEMO_MODE: "false" };
  const prior = Object.keys(env).map(k => [k, process.env[k]]);
  Object.assign(process.env, env);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body) });
    if (url === "https://api.tavily.com/search") return Response.json({ results });
    if (url === "https://api.tavily.com/map") {
      if (mapResponse instanceof Error) throw mapResponse;
      return Response.json(mapResponse);
    }
    assert.equal(url, "https://api.openai.com/v1/chat/completions");
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ id }) } }] });
  });
  t.after(async () => {
    for (const [name, value] of prior) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(dir, { recursive: true, force: true });
  });
  return { state, calls };
}

test("one basic domain search is reused across reps and the AI can only select a verified title", async t => {
  const { state, calls } = await providers(t, [page(apply), page(apply, "/jobs", "Open positions")]);
  const [a, b] = await Promise.all([lookupWorkspaceAts(domain), lookupWorkspaceAts("www.example.org")]);
  assert.ok(b.cached);
  assert.equal(a.ai, "ranked");
  assert.equal(a.result.careerUrl, "https://www.example.org/jobs");
  assert.equal(a.result.vendor, "Lever");
  assert.equal((await lookupWorkspaceAts(domain)).result.careerUrl, a.result.careerUrl);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].body.include_domains, [domain]);
  assert.equal(calls[0].body.search_depth, "basic");
  assert.equal(calls[1].body.store, false);
  assert.equal(calls[1].body.max_completion_tokens, 160);
  assert.ok(!JSON.stringify(calls[1]).includes("lever.co"));
  const ledger = JSON.parse(await readFile(state, "utf8"));
  assert.equal(ledger.draft, 1);
  assert.equal(ledger.news, 1);
  assert.ok(!JSON.stringify(ledger).includes(raw));
});

test("conflicting vendors and invalid AI output cannot invent an ATS, address or credential", async t => {
  await providers(t, [page(apply), page("[Apply](https://boards.greenhouse.io/example)", "/jobs")], "https://fabricated.com");
  const { result, ai } = await lookupWorkspaceAts(domain);
  assert.equal(result.kind, "career");
  assert.equal(result.vendor, "");
  assert.equal(result.careerUrl, "https://www.example.org/careers");
  assert.equal(ai, "unavailable");
});

test("empty or blocked sources do not assert the employer has no ATS", async t => {
  const { calls } = await providers(t, []);
  await assert.rejects(lookupWorkspaceAts("localhost"));
  await assert.rejects(lookupWorkspaceAts("https://linkedin.com/company/abc"));
  assert.equal(calls.length, 0);
  assert.equal((await lookupWorkspaceAts(domain)).result.kind, "inconclusive");
  assert.equal(calls.length, 1);
});

test("ordinary search pages and a failed homepage read cannot establish a negative", async t => {
  const { calls } = await providers(t, [page("", "/about", "About"), page("", "/services", "Services")]);
  const { result } = await lookupWorkspaceAts(domain, async () => { throw Error("unavailable"); });
  assert.equal(result.kind, "inconclusive");
  assert.equal(result.vendor, "");
  assert.equal(calls.length, 2);
});

const portal = "https://career2.successfactors.eu/career?company=SampleCo&site=YWJjZA%3D%3D";
const failedHome = async () => { throw Error("Homepage unavailable"); };

test("a single bounded map recovers a hosted SAP portal when the homepage is unreachable", async t => {
  const mapResponse = { base_url: "www.example.org", results: [portal + "&utm_source=campaign#fragment"] };
  const { calls, state } = await providers(t, [page("", "/", "Home")], undefined, { mapResponse });
  const first = await lookupWorkspaceAts(domain, failedHome);
  assert.equal(first.result.kind, "vendor");
  assert.equal(first.result.vendor, "SAP SuccessFactors");
  assert.equal(first.result.careerUrl, portal);
  assert.equal(first.result.evidenceUrl, "https://www.example.org/");
  const repeat = await lookupWorkspaceAts(domain, failedHome);
  assert.equal(repeat.cached, true);
  assert.deepEqual(repeat.result, first.result);
  assert.deepEqual(calls.map(c => c.url), ["https://api.tavily.com/search", "https://api.tavily.com/map"]);
  const map = calls[1].body;
  assert.equal(map.max_depth, 1);
  assert.equal(map.max_breadth, 10);
  assert.equal(map.limit, 10);
  assert.ok(Array.isArray(map.select_paths) && map.select_paths.length > 0);
  assert.match(map.select_paths.join(" "), /career|successfactors/i);
  assert.ok(!Object.hasOwn(map, "instructions"));
  const ledger = JSON.parse(await readFile(state, "utf8"));
  assert.equal(ledger.news, 2);
  assert.equal(ledger.draft, 0);
  assert.ok(!JSON.stringify(ledger).includes("utm_source"));
});

for (const [label, mapResponse] of [
  ["another employer", { base_url: "www.example.org.outside.net", results: [portal] }],
  ["an impostor portal", { base_url: "www.example.org", results: [portal.replace(".eu/", ".eu.outside.net/")] }],
  ["a missing employer selector", { base_url: "www.example.org", results: [portal.replace("company=SampleCo&", "")] }],
  ["conflicting employers", { base_url: "www.example.org", results: [portal, portal.replace("SampleCo", "OtherCo")] }],
  ["a provider outage", Error("Map unavailable")],
]) {
  test("map results for " + label + " leave HubSpot unchanged", async t => {
    const { calls } = await providers(t, [page("", "/", "Home")], undefined, { mapResponse });
    const { result } = await lookupWorkspaceAts(domain, failedHome);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url, "https://api.tavily.com/map");
    assert.equal(result.kind, "inconclusive");
    assert.equal(result.vendor, "");
    assert.equal(result.careerUrl, "");
    const f = fixture();
    await f.run(result);
    assert.deepEqual(f.writes, []);
  });
}

test("a Careers link to a shared SAP portal works in homepage navigation and footer", () => {
  for (const nav of [
    "[Careers](" + portal + ")",
    '<a href="' + portal.replace("&", "&amp;") + '" target="_blank"><div>Careers</div></a>',
    '<a href="' + portal.replace("&", "&#38;") + '">الوظائف</a>',
  ]) {
    const employer = page(nav, "/", "Example homepage");
    const verified = review(employer);
    assert.equal(verified.kind, "vendor");
    assert.equal(verified.vendor, "SAP SuccessFactors");
    assert.equal(verified.careerUrl, portal);
    assert.equal(verified.evidenceUrl, employer.url);
    assert.equal(workspaceAtsInfo({career_page_url: portal}, true).careerUrl, portal);
  }
  assert.equal(review(page("[Careers](/en/careers)", "/", "Home")).careerUrl, "https://www.example.org/en/careers");
  for (const bad of [
    "[Our partners](" + portal + ")", "[Apply](" + portal + ")",
    "[Careers](https://career2.successfactors.eu.evil.net/career?company=abc)",
    "[Careers](https://career2.successfactors.eu/career)",
    "[Careers](https://career2.successfactors.eu/)",
    "<!-- <a href='" + portal + "'>Careers</a> -->", "<script>'<a href='" + portal + "'>Careers</a>'</script>",
    "[Careers](https://outside.org/careers)", "[Careers](/blog/careers)",
  ]) assert.equal(review(page(bad, "/", "Home")), undefined);
});

test("only public company and site selectors survive on a shared SAP careers URL", () => {
  assert.equal(publicAtsLink(portal + "&token=private&source=campaign#session"), portal);
  assert.equal(publicAtsLink(portal + "&company=other"), "");
  assert.equal(publicAtsLink(portal.replace("SampleCo","a%26redirect%3Dcompany")), "");
  assert.equal(publicAtsLink(portal.replace("career2.", "www.")), "https://www.successfactors.eu/career");
  assert.equal(publicAtsLink(portal.replace(".eu/", ".eu.outside.org/")), "https://career2.successfactors.eu.outside.org/career");
  assert.equal(publicAtsLink(portal.replace("/career?", "/product?")), "https://career2.successfactors.eu/product");
});

test("missing menus trigger one homepage read per domain and no additional paid calls", async t => {
  const { calls, state } = await providers(t, [page("", "/", "Home"), page("", "/contact", "Contact")]);
  const seen = [];
  const home = async (input,host) => {
    seen.push([input,host]);
    return "<html>" + "x".repeat(215000) + '<footer><a href="' + portal + '">Careers</a></footer></html>';
  };
  const [a,b] = await Promise.all([lookupWorkspaceAts(domain,home),lookupWorkspaceAts(domain,home)]);
  assert.deepEqual(seen, [[domain, "www.example.org"]]);
  assert.equal(a.result.careerUrl, portal);
  assert.equal(a.result.vendor, "SAP SuccessFactors");
  assert.equal(a.result.evidenceUrl, "https://www.example.org/");
  assert.equal(b.cached, true);
  assert.equal(calls.length, 1);
  assert.ok((await readFile(state, "utf8")).length < 4000);
});

test("no secondary request is needed when search already contains a hosted Careers link", async t => {
  const { calls } = await providers(t, [page("[Careers](" + portal + ")", "/", "Home")]);
  let attempts = 0;
  const {result} = await lookupWorkspaceAts(domain, async () => { attempts++; return ""; });
  assert.equal(attempts, 0);
  assert.equal(result.careerUrl, portal);
  assert.equal(calls.length, 1);
});

test("only a search-confirmed employer host can provide missing navigation", async t => {
  await providers(t, [
    {url:"https://outside.org/", raw_content:null},
    {url:"https://example.org/other/path", raw_content:null},
  ]);
  const seen = [];
  const {result} = await lookupWorkspaceAts(domain, async (...args) => {
    seen.push(args);
    return '<a href="' + portal + '">Careers</a>';
  });
  assert.deepEqual(seen, [[domain, domain]]);
  assert.equal(result.careerUrl, portal);
});

test("third-party search results never trigger a homepage request", async t => {
  await providers(t, [{url:"https://outside.org/"}]);
  let attempts = 0;
  const {result} = await lookupWorkspaceAts(domain, async () => { attempts++; return ""; });
  assert.equal(attempts, 0);
  assert.equal(result.kind, "inconclusive");
});

function fixture() {
  const task = { id: "1", companyId: "2", domain, contactId: "7", status: "NOT_STARTED", owner: "daniel", ats: { linked: true } };
  const fields = { ...Object.fromEntries(ATS_FIELDS.map(key => [key, null])), domain };
  const options = { ats_status: ["detected", "not_detected"], career_page_status: ["not_found"], ats_confidence: ["high"] };
  const schema = ATS_FIELDS.map(name => ({
    name, type: options[name] ? "enumeration" : "string", options: options[name]?.map(value => ({ value })),
  }));
  const writes = [], searches = [];
  const crm = {
    batchRead: async () => [{ id: "2", properties: { ...fields } }],
    getPropertyDefinitions: async () => schema,
    updateWorkspaceAtsOnce: async (id, patch) => { writes.push({ id, patch }); Object.assign(fields, patch); },
  };
  const run = (result = review(page(apply)), onSearch) => checkWorkspaceAts("daniel", "1", "2", async () => ({ ...task }), crm,
    async host => { searches.push(host); await onSearch?.(); return { result }; });
  return { task, fields, writes, searches, crm, schema, run };
}

test("ATS simulation shows the proposed evidence without modifying an empty company record", async () => {
  const {task,crm,fields,writes}=fixture();
  const result=await checkWorkspaceAts("daniel","1","2",async()=>task,crm,
    async()=>({result:review(page(apply))}),true);
  assert.equal(result.status,"preview");
  assert.equal(result.info.vendor,"Lever");
  assert.equal(result.info.careerUrl,"https://www.example.org/careers");
  assert.equal(writes.length,0);
  assert.equal(fields.detected_ats,null);
});

test("one search fills only empty verified company fields, reads them back and never recreates them", async () => {
  const { run, writes, searches, fields } = fixture();
  const first = await run();
  assert.equal(first.status, "saved");
  assert.equal(first.info.vendor, "Lever");
  assert.deepEqual(searches, [domain]);
  assert.equal(writes[0].id, "2");
  assert.equal(fields.ats_evidence_url, "https://jobs.lever.co/example");
  assert.equal(fields.ats_status, "detected");
  assert.equal(fields.career_page_url, "https://www.example.org/careers");
  assert.equal((await run()).status, "unchanged");
  assert.equal(writes.length, 1);
});

test("inconclusive results, unavailable fields, read-only properties and existing evidence do not write", async () => {
  for (const edit of [
    ({ fields }) => delete fields.ats_evidence_url,
    ({ fields }) => { fields.detected_ats = "Workday"; },
    ({ fields }) => { fields.career_page_status = "not_found"; },
    ({ fields }) => { fields.ats_evidence_reason = "User-entered context"; },
    ({ schema }) => { schema.find(p => p.name === "ats_status").options[0].hidden = true; },
    ({ schema }) => { schema[0].modificationMetadata = { readOnlyValue: true }; },
    ({ schema }) => { schema[0].type = "number"; },
  ]) {
    const f = fixture();
    edit(f);
    assert.match((await f.run()).status, /protected|schema/);
    assert.equal(f.writes.length, 0);
  }
  const f = fixture();
  assert.equal((await f.run({ kind: "inconclusive" })).status, "insufficient");
  assert.equal(f.writes.length, 0);
  assert.equal((await f.run({ kind: "not_found" })).status, "saved");
  assert.deepEqual(f.writes, [{ id: "2", patch: { career_page_status: "not_found" } }]);
});

test("no cross-company, completed, suppressed, changed or unowned task can cause an ATS write", async () => {
  for (const patch of [{ companyId: "99" }, { owner: "marita" }, { status: "COMPLETED" }, { contactId: "" },
    { domain: "127.0.0.1" }, { doNotContact: true }, { ats: { linked: false } }]) {
    const f = fixture();
    Object.assign(f.task, patch);
    await assert.rejects(f.run(), /could not be verified/);
    assert.equal(f.writes.length + f.searches.length, 0);
  }
  const f = fixture();
  await assert.rejects(f.run(undefined, () => { f.task.owner = "marita"; }), /could not be verified/);
  assert.equal(f.writes.length, 0);
});

test("a timeout is reconciled by a read and cannot silently retry", async () => {
  const f = fixture();
  f.crm.updateWorkspaceAtsOnce = async (id, patch) => { f.writes.push(patch); throw Error("timeout"); };
  assert.equal((await f.run()).status, "unconfirmed");
  assert.equal(f.writes.length, 1);
  const g = fixture();
  g.crm.updateWorkspaceAtsOnce = async (id, patch) => { Object.assign(g.fields, patch); throw Error("timeout"); };
  assert.equal((await g.run()).status, "saved");
});
