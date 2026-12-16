import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify } from "node:crypto";
import { actorOrganizer, calendarOrganizer } from "./calendar-organizers.ts";
import { sdrAdminSecret } from "./sdr-admin-auth.ts";
import { schedulerEmail } from "./workspace-scheduler.ts";
import { danielEvalufyEmail, danielTalenteraEmail, pinnedGoogleEmail } from "./workspace-identities.ts";
import { evalufyLoginClient, workGoogleClient } from "./work-google-client.ts";

// This flow authenticates the workspace. Calendar consent and storage stay separate.
const roles = ["manager", "marita", "daniel", "zein", "ursula"] as const;
type Role = typeof roles[number];
const prefix = "workspace-login-v1";
const worklistPrefix = "worklist-login-v1";
const lifetime = 600;
export const signInCookie = "sdr_google_workspace_login";
export const signInCookieOptions = {
  httpOnly: true, secure: process.env.NODE_ENV === "production",
  sameSite: "lax", path: "/api/google/callback", maxAge: lifetime,
} as const;

function expectedEmail(role: Role) {
  if (role === "zein" || role === "ursula") return pinnedGoogleEmail(role);
  const organizer = calendarOrganizer(actorOrganizer(role)!);
  return (process.env[organizer.emailEnvironmentVariable]?.trim() || organizer.email).toLowerCase();
}

type Alternate = "talentera" | "evalufy";
function config(actor: Role, account?: Alternate) {
  if (account && actor !== "daniel") return null;
  const redirect = process.env.GOOGLE_REDIRECT_URI?.trim();
  const key = sdrAdminSecret();
  if (process.env.DEMO_MODE === "true" || !redirect || !key) return null;
  if (!URL.canParse(redirect)) return null;
  const url = new URL(redirect);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      url.pathname !== signInCookieOptions.path) return null;
  const emails = roles.slice(0,3).map(expectedEmail);
  if (!emails.every(schedulerEmail) || new Set(emails).size !== emails.length) return null;
  const email = account === "evalufy" ? danielEvalufyEmail()
    : account === "talentera" ? danielTalenteraEmail() : expectedEmail(actor);
  const oauth = account === "evalufy" ? evalufyLoginClient(email) : workGoogleClient(email);
  if (!oauth) return null;
  const stateKey = createHmac("sha256", key).update([prefix, oauth.client, redirect].join("|")).digest("base64url");
  return { ...oauth, redirect, key: stateKey, email, account };
}

export function googleSignInConfigured() {
  return roles.slice(0, 3).every(role => !!config(role));
}
export function evalufySignInConfigured() {
  return !!config("daniel", "evalufy");
}
export function talenteraSignInConfigured() {
  return !!config("daniel", "talentera");
}

const digest = (raw: string) => createHash("sha256").update(raw).digest("base64url");
const roleOf = (actor: string | null) => roles.find(role => role === actor);
const nonce = (state: string) => digest("nonce|" + state);
const alternateOf = (id: string): Alternate | undefined =>
  id === "daniel-evalufy" ? "evalufy" : id === "daniel-talentera" ? "talentera" : undefined;
function stateFor(settings: NonNullable<ReturnType<typeof config>>, actor: Role, expires: string, verifier: string, worklist: boolean) {
  // The return surface and profile scope are bound to the same signed PKCE state.
  const data = [worklist ? worklistPrefix : prefix, settings.account ? actor + "-" + settings.account : actor, expires].join(".");
  const mac = createHmac("sha256", settings.key).update([data, verifier, settings.email,actor==="manager"?pinnedGoogleEmail("bassam"):""].join("|")).digest("base64url");
  return data + "." + mac;
}

export function startGoogleSignIn(input: string | null, account?: Alternate, worklist = false) {
  const actor = roleOf(input);
  if (!actor) return null;
  const settings = config(actor, account);
  if (!settings) return null;
  const verifier = randomBytes(32).toString("base64url");
  const expires = String(Date.now() + lifetime * 1000);
  const state = stateFor(settings, actor, expires, verifier, worklist);
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: settings.client, redirect_uri: settings.redirect, response_type: "code",
    scope: worklist ? "openid email profile" : "openid email", access_type: "online", prompt: "select_account",
    ...(actor === "daniel" ? { hd: settings.email.split("@")[1] } : {}),
    state, nonce: nonce(state), code_challenge: digest(verifier), code_challenge_method: "S256",
  }).toString();
  return { url, verifier };
}

export const worklistSignIn = (state: string) => state.startsWith(worklistPrefix + ".");
export const isSignInState = (state: string) => state.startsWith(prefix + ".") || worklistSignIn(state);

export function signInRole(state: string, verifier: string) {
  if (!isSignInState(state) || state.length > 160 || !/^[\w-]{43}$/.test(verifier)) return null;
  const [, input, expires] = state.split(".");
  const account = alternateOf(input);
  const actor = account ? "daniel" : roleOf(input);
  if (!actor || !/^\d{13}$/.test(expires) || Number(expires) <= Date.now()) return null;
  const settings = config(actor, account);
  if (!settings) return null;
  const expected = Buffer.from(stateFor(settings, actor, expires, verifier, worklistSignIn(state)));
  const received = Buffer.from(state);
  return received.length === expected.length && timingSafeEqual(received, expected) ? actor : null;
}

// Only Google's fixed keys endpoint is trusted. No token-provided URLs or keys.
async function claimsOf(token: string) {
  if (typeof token !== "string" || token.length > 16_384) return null;
  const [header, payload, signature, extra] = token.split(".");
  if (!header || !payload || !signature || extra !== undefined) return null;
  const { alg, kid } = JSON.parse(Buffer.from(header, "base64url").toString());
  if (alg !== "RS256" || typeof kid !== "string" || !kid) return null;
  const res = await fetch("https://www.googleapis.com/oauth2/v3/certs", {
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) return null;
  const { keys } = await res.json();
  if (!Array.isArray(keys)) return null;
  const jwk = keys.find(k => k.kid === kid && k.kty === "RSA" && k.use === "sig" && k.alg === alg);
  if (!jwk || !verify("RSA-SHA256", Buffer.from(header + "." + payload),
    createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(signature, "base64url"))) return null;
  return JSON.parse(Buffer.from(payload, "base64url").toString());
}

export async function verifyGoogleSignIn(state: string, verifier: string, code: string, onPicture?: (url: unknown) => void) {
  const actor = signInRole(state, verifier);
  if (!actor || !code || code.length > 4096) return null;
  const settings = config(actor, alternateOf(state.split(".")[1]));
  if (!settings) return null;
  try {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        client_id: settings.client, client_secret: settings.secret, grant_type: "authorization_code",
        code, redirect_uri: settings.redirect, code_verifier: verifier,
      }),
    });
    if (!res.ok) return null;
    const claims = await claimsOf((await res.json()).id_token);
    const now = Math.floor(Date.now() / 1000);
    if (!claims || !["https://accounts.google.com", "accounts.google.com"].includes(claims.iss) ||
        claims.aud !== settings.client || (claims.azp !== undefined && claims.azp !== settings.client) ||
        !Number.isInteger(claims.exp) || claims.exp <= now || !Number.isInteger(claims.iat) ||
        claims.iat > now + 60 || claims.iat < now - lifetime - 60 || claims.nonce !== nonce(state) ||
        typeof claims.sub !== "string" || !claims.sub || claims.email_verified !== true ||
        typeof claims.email !== "string" || !claims.email ||
        typeof claims.hd !== "string" || !schedulerEmail("user@" + claims.hd)) return null;
    if(signInRole(state,verifier)!==actor)return null;
    if(claims.email.toLowerCase()===settings.email){
      if(worklistSignIn(state))onPicture?.(claims.picture);
      return actor;
    }
    return actor==="manager" && claims.email.toLowerCase()===pinnedGoogleEmail("bassam") ? "bassam" : null;
  } catch {
    // OAuth failures, malformed replies and invalid signatures must not log any tokens.
    return null;
  }
}
