import dns from "node:dns";
import https from "node:https";
import { BlockList, isIPv4 } from "node:net";
import { newsDomain } from "./workspace-news.ts";

const limit = 500_000;
const special = new BlockList();
for (const [network, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 3], ["168.63.129.16", 32],
] as const) special.addSubnet(network, bits);

// Only the root of a search-attested employer host. Never follow its redirects
// or fetch URLs found in the markup. The caller extracts links and discards HTML.
export async function readEmployerHome(domain: string, host: string): Promise<string> {
  if (!domain || newsDomain(domain) !== domain || (host !== domain && host !== "www." + domain)) {
    throw Error("Invalid employer host");
  }
  const signal = AbortSignal.timeout(5_000);
  return new Promise<string>((resolve, reject) => {
    const req = https.get({
      hostname: host, port: 443, path: "/", agent: false, family: 4, signal,
      servername: host, rejectUnauthorized: true, maxHeaderSize: 32_768,
      headers: { Accept: "text/html", "Accept-Encoding": "identity" },
      // Resolve once inside the connection and pin a public address. Keep TLS
      // certificate checks and SNI bound to the original employer hostname.
      lookup(name, _, done) {
        dns.resolve4(name + ".", (error, addresses) => {
          if (error || signal.aborted || !addresses?.length ||
              addresses.some(ip => !isIPv4(ip) || special.check(ip))) {
            return done(Error("Employer address unavailable"), "");
          }
          done(null, addresses[0], 4);
        });
      },
    }, response => {
      const fail = () => {
        response.destroy();
        reject(Error("Employer homepage unavailable"));
      };
      response.on("error", fail);
      response.once("aborted", fail);
      const headers = response.headers;
      if (response.statusCode !== 200 || !/^text\/html(?:\s*;|$)/i.test(headers["content-type"] || "") ||
          (headers["content-encoding"] || "identity") !== "identity" || Number(headers["content-length"]) > limit) {
        return fail();
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      response.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > limit) return fail();
        chunks.push(chunk);
      });
      response.once("end", () => {
        if (!response.complete || !bytes || bytes > limit) return fail();
        resolve(Buffer.concat(chunks).toString("utf8"));
      });
    });
    req.on("error", reject);
  });
}
