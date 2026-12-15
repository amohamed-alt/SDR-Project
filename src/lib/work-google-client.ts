import { readFileSync } from "node:fs";
import { join } from "node:path";
import { schedulerEmail } from "./workspace-scheduler.ts";
import { openWorkspace } from "./workspace-sealed.ts";

function credentials(id: unknown, value: unknown) {
  const client = typeof id === "string" ? id.trim() : "";
  const secret = typeof value === "string" ? value.trim() : "";
  return client && secret ? { client, secret } : null;
}

function domainClient(name: "bayt" | "evalufy", env: NodeJS.ProcessEnv) {
  const prefix = name.toUpperCase() + "_GOOGLE_CLIENT_";
  const id = env[prefix + "ID"], secret = env[prefix + "SECRET"];
  if (id !== undefined || secret !== undefined) return credentials(id, secret);
  try {
    const file = join(env.SDR_WORKSPACE_DIR || "/app/data/workspace", name + "-oauth.json");
    const web = JSON.parse(readFileSync(/* turbopackIgnore: true */ file, "utf8"))?.web;
    return credentials(web?.client_id, web?.client_secret);
  } catch (error) {
    // Only legacy Bayt deployments may share the default client.
    if (name === "bayt" && (error as NodeJS.ErrnoException).code === "ENOENT") {
      return credentials(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
    }
    return null;
  }
}

// Google's Internal audience is project-wide. A different client ID in
// the same project would still send Evalufy users to an org_internal error.
function isolated(client: ReturnType<typeof credentials>, env: NodeJS.ProcessEnv) {
  if (!client) return null;
  const project = (id: string) => /^(\d+)-.+\.apps\.googleusercontent\.com$/.exec(id)?.[1] ?? id;
  const internal = [env.GOOGLE_CLIENT_ID?.trim(), domainClient("bayt", env)?.client];
  return internal.some(id => id && project(id) === project(client.client)) ? null : client;
}

// The optional Web client contributes credentials only. Redirects, scopes
// and identities stay local. Never use a login-only client for Gmail.
export function workGoogleClient(email: string, env: NodeJS.ProcessEnv = process.env) {
  if (!schedulerEmail(email)) return null;
  const domain = email.toLowerCase().split("@")[1];
  if (domain === "evalufy.com") return isolated(domainClient("evalufy", env), env);
  if (domain === "bayt.net" || domain === "bayt.com") return domainClient("bayt", env);
  return credentials(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
}

export function evalufyLoginClient(email: string) {
  if (!schedulerEmail(email) || !email.endsWith("@evalufy.com")) return null;
  const env = process.env;
  const file = join(env.SDR_WORKSPACE_DIR || "/app/data/workspace", "evalufy-login.enc");
  try {
    const raw = readFileSync(/* turbopackIgnore: true */ file, "utf8");
    const login = openWorkspace("evalufy-login-v1", raw) as {client?: unknown; secret?: unknown};
    return isolated(credentials(login?.client, login?.secret), env);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? workGoogleClient(email) : null;
  }
}
