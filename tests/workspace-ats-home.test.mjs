import test from "node:test";
import assert from "node:assert/strict";
import dns from "node:dns";
import https from "node:https";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { readEmployerHome } from "../src/lib/workspace-ats-home.ts";

const domain = "example.org", host = "www.example.org", ip = "93.184.216.34";
const read = () => readEmployerHome(domain, host);
const html = '<a href="https://career2.successfactors.eu/career?company=EXAMPLE">Careers</a>';
function transport(t) {
  const fixture = { addresses: [ip], status: 200, headers: {}, body: [Buffer.from(html)], connections: [] };
  t.mock.method(dns, "resolve4", (name, cb) => {
    assert.equal(name, host + ".");
    cb(null, fixture.addresses);
  });
  t.mock.method(https, "get", (opts, receive) => {
    const request = new EventEmitter();
    queueMicrotask(() => opts.lookup(opts.hostname, {}, (error, target, family) => {
      if (error) return request.emit("error", error);
      fixture.connections.push({ target, family });
      const response = Readable.from(fixture.body);
      response.statusCode = fixture.status;
      response.headers = { "content-type": "text/html; charset=UTF-8", ...fixture.headers };
      response.complete = true;
      receive(response);
    }));
    return request;
  });
  return fixture;
}

test("only employer root or www is eligible, with no arbitrary URLs or third-party sites", async t => {
  transport(t);
  for (const [d, h] of [["", ""], ["linkedin.com", "linkedin.com"], ["example.internal", "example.internal"],
    ["127.0.0.1", "127.0.0.1"], [domain, "jobs.example.org"], [domain, "example.org.evil.net"],
    [domain, "example.org:8443"], [domain, host + "/apply"], ["https://example.org", domain]]) {
    await assert.rejects(readEmployerHome(d, h), /Invalid employer/);
  }
  assert.equal(https.get.mock.callCount(), 0);
});

test("one pinned public address, verified TLS and a bounded anonymous root GET", async t => {
  const site = transport(t);
  assert.equal(await read(), html);
  assert.deepEqual(site.connections, [{ target: ip, family: 4 }]);
  assert.equal(dns.resolve4.mock.callCount(), 1);
  const [opts] = https.get.mock.calls[0].arguments;
  assert.equal(opts.hostname, host);
  assert.equal(opts.servername, host);
  assert.equal(opts.rejectUnauthorized, true);
  assert.equal(opts.family, 4);
  assert.equal(opts.agent, false);
  assert.equal(opts.port, 443);
  assert.equal(opts.path, "/");
  assert.ok(opts.signal instanceof AbortSignal);
  assert.deepEqual(opts.headers, { Accept: "text/html", "Accept-Encoding": "identity" });
});

test("non-public or mixed DNS answers are rejected before a connection", async t => {
  const site = transport(t);
  for (const invalid of ["127.0.0.1", "0.0.0.0", "169.254.169.254", "100.64.0.5", "172.25.1.1",
    "192.168.1.1", "10.1.1.1", "192.0.2.1", "198.18.1.2", "255.255.255.255", "::1", "malformed"]) {
    site.addresses = [ip, invalid];
    await assert.rejects(read(), /address unavailable/);
  }
  site.addresses = [];
  await assert.rejects(read(), /address unavailable/);
  assert.deepEqual(site.connections, []);
});

test("reject redirects, non-HTML, compression and oversized or empty bodies", async t => {
  const site = transport(t);
  site.status = 302;
  site.headers = { location: "https://elsewhere.org" };
  await assert.rejects(read(), /homepage unavailable/);
  assert.equal(https.get.mock.callCount(), 1);
  site.status = 200;
  for (const headers of [{ "content-type": "text/plain" }, { "content-encoding": "gzip" },
    { "content-length": "500001" }]) {
    site.headers = headers;
    await assert.rejects(read(), /homepage unavailable/);
  }
  site.headers = {};
  site.body = [Buffer.alloc(499_999), Buffer.alloc(2)];
  await assert.rejects(read(), /homepage unavailable/);
  site.body = [];
  await assert.rejects(read(), /homepage unavailable/);
});
