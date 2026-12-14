import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { classifyFreeBusyResponse, type CalendarAvailabilityStatus } from "./calendar-availability.ts";
import { SALES_REP_OWNER_ID_SET } from "./sales-reps.ts";
import { validCalendarPair } from "./workspace-scheduler.ts";
import { workGoogleClient } from "./work-google-client.ts";

export type ReaderDomain = "bayt" | "talentera";
export const readerCookie = "sdr_domain_reader_grant";
export const readerCookieOptions = {
  sameSite: "lax", secure: true, httpOnly: true, path: "/api/google/callback", maxAge: 600,
} as const;
export const readerPrefix = "sdr-reader-v1.";
const scope = "https://www.googleapis.com/auth/calendar.events.freebusy";
const allowedScopes = new Set([scope, "openid", "email", "https://www.googleapis.com/auth/userinfo.email"]);
const root = () => process.env.SDR_WORKSPACE_DIR || "/app/data/workspace";
const directory = () => join(root(), "domain-readers");
const file = (domain: ReaderDomain) => join(directory(), domain + ".enc");
const digest = (value: string) => createHash("sha256").update(value).digest("base64url");
const timestamp = z.iso.datetime({ offset: true });
const isDomain = (value: string): value is ReaderDomain => value === "bayt" || value === "talentera";

function domainOf(email: string): ReaderDomain | null {
  if (!z.email().max(254).safeParse(email).success) return null;
  const domain = email.split("@")[1];
  if (domain === "bayt.net" || domain === "bayt.com") return "bayt";
  return domain === "talentera.com" ? "talentera" : null;
}

function config(domain: ReaderDomain) {
  if (!isDomain(domain) || process.env.DEMO_MODE === "true") return null;
  let email: string;
  try {
    const path = join(root(), "domain-readers.json");
    const entry = JSON.parse(readFileSync(/* turbopackIgnore: true */ path, "utf8"))?.[domain];
    if (typeof entry !== "string") return null;
    email = entry.trim().toLowerCase();
  } catch { return null; }
  const oauth = workGoogleClient(email);
  if (!oauth) return null;
  const { client, secret } = oauth;
  const redirect = process.env.GOOGLE_REDIRECT_URI?.trim();
  const raw = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY?.trim() || "";
  const master = Buffer.from(raw, /^[a-f0-9]{64}$/i.test(raw) ? "hex" : "base64");
  if (domainOf(email) !== domain || !redirect || !URL.canParse(redirect) || master.length !== 32) return null;
  const url = new URL(redirect);
  if (url.protocol !== "https:" || url.pathname !== readerCookieOptions.path || url.search || url.hash || url.username || url.password) return null;
  const context = [readerPrefix, domain, email, client, redirect, scope].join("|");
  const key = createHmac("sha256", master).update(context).digest();
  return { domain, email, client, secret, redirect, key };
}

type Settings = NonNullable<ReturnType<typeof config>>;
function signedState(c: Settings, verifier: string, expires: string) {
  const data = readerPrefix + c.domain + "." + expires;
  return data + "." + createHmac("sha256", c.key).update(data + "|" + verifier).digest("base64url");
}

export function startReader(domain: ReaderDomain) {
  const c = config(domain);
  if (!c) return null;
  const verifier = randomBytes(32).toString("base64url");
  const state = signedState(c, verifier, String(Date.now() + readerCookieOptions.maxAge * 1000));
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: c.client, redirect_uri: c.redirect, response_type: "code", state, scope: "openid email " + scope,
    login_hint: c.email, access_type: "offline", prompt: "consent select_account", include_granted_scopes: "false",
    code_challenge: digest(verifier), code_challenge_method: "S256",
  }).toString();
  return { url, verifier };
}

export function readerGrant(state: string, verifier: string): ReaderDomain | null {
  if (!state || state.length > 150 || !state.startsWith(readerPrefix) || !/^[\w-]{43}$/.test(verifier)) return null;
  const [, domain, expires] = state.split(".");
  if (!isDomain(domain) || !/^\d{13}$/.test(expires) || Number(expires) <= Date.now()) return null;
  const c = config(domain);
  if (!c) return null;
  const expected = Buffer.from(signedState(c, verifier, expires)), given = Buffer.from(state);
  return given.length === expected.length && timingSafeEqual(given, expected) ? domain : null;
}

async function google(url: string, init: RequestInit) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(8000), cache: "no-store", redirect: "error" });
  if (!response.ok) throw Error("Google request failed");
  return await response.json() as Record<string, unknown>;
}

async function token(c: Settings, fields: Record<string, string>) {
  const result = await google("https://oauth2.googleapis.com/token", {
    method: "POST", body: new URLSearchParams({ client_id: c.client, client_secret: c.secret, ...fields }),
  });
  const granted = typeof result.scope === "string" ? result.scope.trim().split(/\s+/) : [];
  if (typeof result.access_token !== "string" || !result.access_token || !granted.includes(scope)
    || granted.some(permission => !allowedScopes.has(permission))) throw Error("Free/busy consent required");
  return { access: result.access_token, refresh: result.refresh_token };
}

export async function connectReader(state: string, verifier: string, code: string) {
  const domain = readerGrant(state, verifier);
  const c = domain && config(domain);
  if (!c || !code || code.length > 4096) throw Error("Invalid domain reader authorization");
  const { access, refresh } = await token(c, {
    grant_type: "authorization_code", code, redirect_uri: c.redirect, code_verifier: verifier,
  });
  const user = await google("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: "Bearer " + access },
  });
  if (user.verified_email !== true || typeof user.email !== "string" || user.email.toLowerCase() !== c.email
    || typeof refresh !== "string" || !refresh || readerGrant(state, verifier) !== domain) {
    throw Error("Domain reader account verification failed");
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", c.key, iv);
  const encrypted = Buffer.concat([cipher.update(refresh, "utf8"), cipher.final()]);
  const value = [iv, cipher.getAuthTag(), encrypted].map(b => b.toString("base64url")).join(".");
  await mkdir(/* turbopackIgnore: true */ directory(), { recursive: true, mode: 0o700 });
  const target = file(c.domain);
  const tmp = target + "." + randomBytes(12).toString("hex");
  await writeFile(/* turbopackIgnore: true */ tmp, value, { flag: "wx", mode: 0o600 });
  try {
    await rename(/* turbopackIgnore: true */ tmp, /* turbopackIgnore: true */ target);
  } finally {
    await rm(/* turbopackIgnore: true */ tmp, { force: true }).catch(() => undefined);
  }
}

async function readGrant(c: Settings) {
  try {
    const raw = await readFile(/* turbopackIgnore: true */ file(c.domain), "utf8");
    const [iv, tag, data, extra] = raw.split(".").map(value => Buffer.from(value, "base64url"));
    if (extra || iv.length !== 12 || tag.length !== 16 || !data.length) return null;
    const cipher = createDecipheriv("aes-256-gcm", c.key, iv);
    cipher.setAuthTag(tag);
    const refresh = Buffer.concat([cipher.update(data), cipher.final()]).toString("utf8");
    return refresh ? { refresh, version: digest(raw) } : null;
  } catch { return null; }
}

export async function readerStatus(domain: ReaderDomain) {
  const c = config(domain);
  const grant = c && await readGrant(c);
  return { email: c?.email || "", configured: !!c, connected: !!grant };
}

export async function disconnectReader(domain: ReaderDomain) {
  // Remove only this local grant. Revoking the shared OAuth client at Google
  // could invalidate independent Calendar and Gmail connections.
  if (isDomain(domain)) await rm(/* turbopackIgnore: true */ file(domain), { force: true });
}

async function authorizedHost(ownerId: string, calendarId: string) {
  if (!SALES_REP_OWNER_ID_SET.has(ownerId)) return false;
  const path = join(root(), "calendar-pairs.json");
  const raw = process.env.GOOGLE_CALENDAR_PAIRS?.trim() || await readFile(/* turbopackIgnore: true */ path, "utf8");
  const pair = JSON.parse(raw)?.[ownerId];
  if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(value => typeof value === "string")) return false;
  const addresses = pair.map(value => value.trim().toLowerCase());
  return addresses.includes(calendarId) && addresses.every(address => !!domainOf(address))
    && validCalendarPair(addresses[0], addresses[1]);
}

// This is the only calendar operation available to a domain reader. A
// disconnect or directory change during refresh invalidates the lookup.
export async function readHostFreeBusy(
  ownerId: string, calendarId: string, timeMin: string, timeMax: string,
): Promise<CalendarAvailabilityStatus> {
  try {
    const domain = domainOf(calendarId);
    if (!domain || !timestamp.safeParse(timeMin).success || !timestamp.safeParse(timeMax).success) return "unavailable";
    const duration = Date.parse(timeMax) - Date.parse(timeMin);
    if (!(duration > 0 && duration <= 60 * 60_000) || !await authorizedHost(ownerId, calendarId)) return "unavailable";
    const c = config(domain);
    const grant = c && await readGrant(c);
    if (!c || !grant) return "unavailable";
    const { access } = await token(c, { grant_type: "refresh_token", refresh_token: grant.refresh });
    const current = config(domain);
    if (!current || (await readGrant(current))?.version !== grant.version || !await authorizedHost(ownerId, calendarId)) {
      return "unavailable";
    }
    const result = await google("https://www.googleapis.com/calendar/v3/freeBusy", {
      method: "POST", headers: { Authorization: "Bearer " + access, "Content-Type": "application/json" },
      body: JSON.stringify({ timeMin, timeMax, items: [{ id: calendarId }] }),
    });
    if (result.error || !result.calendars || typeof result.calendars !== "object") return "unavailable";
    const entry = (result.calendars as Record<string, { errors?: unknown }>)[calendarId];
    if (!entry || (entry.errors !== undefined && !Array.isArray(entry.errors))) return "unavailable";
    return classifyFreeBusyResponse(calendarId, result).status;
  } catch { return "unavailable"; }
}
