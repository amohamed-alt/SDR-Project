import { readFileSync } from "node:fs";
import { join } from "node:path";
import { schedulerEmail } from "./workspace-scheduler.ts";

function credentials(id: unknown, value: unknown) {
  const client = typeof id === "string" ? id.trim() : "";
  const secret = typeof value === "string" ? value.trim() : "";
  return client && secret ? { client, secret } : null;
}

// Use only a server-verified work address. The optional downloaded Web client
// contributes credentials only. Redirects, scopes and identities stay local.
export function workGoogleClient(email: string, env: NodeJS.ProcessEnv = process.env) {
  if (!schedulerEmail(email)) return null;
  const domain = email.toLowerCase().split("@")[1];
  if (domain === "bayt.net" || domain === "bayt.com" || domain === "evalufy.com") {
    const name = domain === "evalufy.com" ? "evalufy" : "bayt";
    const prefix = name.toUpperCase() + "_GOOGLE_CLIENT_";
    const id = env[prefix + "ID"], secret = env[prefix + "SECRET"];
    if (id !== undefined || secret !== undefined) {
      return credentials(id, secret);
    }
    try {
      const file = join(env.SDR_WORKSPACE_DIR || "/app/data/workspace", name + "-oauth.json");
      const web = JSON.parse(readFileSync(/* turbopackIgnore: true */ file, "utf8"))?.web;
      return credentials(web?.client_id, web?.client_secret);
    } catch (error) {
      // An unreadable or invalid second client must never fall back to another organization.
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return null;
    }
  }
  return credentials(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
}
