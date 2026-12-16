import dns from "node:dns";
import https from "node:https";
import { BlockList, isIPv4 } from "node:net";
import { newsDomain } from "./workspace-news.ts";
import { createGunzip, createBrotliDecompress } from "node:zlib";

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
  return readPublicCareerResource(new URL("https://" + host), "text/html", 500_000);
}

// The caller verifies ownership of the page or board tenant. No redirects,
// cookies, CRM data or third-party search credits go into these reads.
export async function readPublicCareerResource(url: URL, accept: "text/html" | "application/json", limit = 1_000_000, taskPage=false, hops=0) {
  const host = url.hostname;
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/.test(host) || /\.(?:internal|test|local|localhost|invalid|example|onion|arpa)$/.test(host)) {
    throw Error("Invalid employer host");
  }
  const signal = AbortSignal.timeout(5_000);
  return new Promise<string>((resolve, reject) => {
    const req = https.get({
      hostname: host, port: 443, path: url.pathname + url.search, agent: false, family: 4, signal,
      servername: host, rejectUnauthorized: true, maxHeaderSize: 32_768,
      headers: { Accept: accept, "Accept-Encoding": "identity", ...(taskPage?{"User-Agent":"Talentera-Public-Careers/1.0"}:{}) },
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
      if(taskPage && accept==='text/html' && hops<2 && [301,302,303,307,308].includes(response.statusCode||0)){
        const next=careerRedirect(url,headers.location)
        if(!next)return fail()
        response.resume()
        resolve(readPublicCareerResource(next,accept,limit,true,hops+1))
        return
      }
      const mime = (headers["content-type"] || "").split(";")[0].trim().toLowerCase()
      const encoding=headers["content-encoding"] || "identity"
      if (response.statusCode !== 200 || (mime!==accept && !(taskPage && accept==='application/json' && mime==='application/vnd.oracle.adf.resourcecollection+json')) ||
          !(taskPage?['identity','gzip','br']:['identity']).includes(encoding) || Number(headers["content-length"]) > limit) {
        return fail();
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      const stream=encoding==='identity'?response:response.pipe(encoding==='gzip'?createGunzip():createBrotliDecompress())
      if(stream!==response)stream.on('error',fail)
      stream.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > limit) {stream.destroy();return fail()}
        chunks.push(chunk);
      });
      stream.once("end", () => {
        if (!response.complete || !bytes || bytes > limit) return fail();
        resolve(Buffer.concat(chunks).toString("utf8"));
      });
    });
    req.on("error", reject);
  });
}

// Allow canonical HTTPS and language redirects for the same public page only.
// Every hop repeats address checks. No session, query, or arbitrary redirect target.
export function careerRedirect(from:URL, location?:string) {
  if(!location || location.length>600 || /[%\\@\s]/.test(location))return
  try{
    const u=new URL(location,from)
    if(u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hash||u.href===from.href)return
    if(u.hostname.replace(/^www\./,'')!==from.hostname.replace(/^www\./,''))return
    const normalize=(s:string)=>s.toLowerCase().replace(/^\/[a-z]{2}(?:[-_][a-z]{2})?(?=\/|$)/,'').replace(/\/+$/,'')
    if(normalize(u.pathname)!==normalize(from.pathname)||/login|logout|admin|unsubscribe|submit|delete|cancel|remove|withdraw|reset|auth/i.test(u.pathname))return
    return u
  }catch{return}
}
