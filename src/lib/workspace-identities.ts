import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { calendarOrganizer } from "./calendar-organizers.ts";
import { schedulerEmail } from "./workspace-scheduler.ts";

export const extraIdentities = ["bassam","zein","ursula"] as const;
export type ExtraIdentity = typeof extraIdentities[number];

// Extra identities are opt-in and pinned by the workspace operator. Never
// grant access based on a directory name or an address posted by a browser.
function workIdentities() {
  const extra: Record<string, unknown> = {};
  try {
    const path = join(process.env.SDR_WORKSPACE_DIR || "/app/data/workspace", "google-identities.json");
    const data = JSON.parse(readFileSync(/* turbopackIgnore: true */ path, "utf8"));
    for (const id of extraIdentities) extra[id] = data?.[id];
    extra.danielEvalufy = data?.danielEvalufy;
    extra.danielTalentera = data?.danielTalentera;
  } catch { /* Optional file. Environment overrides still work. */ }
  const ids = ["abdullah","marita","daniel", ...extraIdentities] as const;
  const emails = ids.map(id => {
    const config = calendarOrganizer(id);
    const value = process.env[config.emailEnvironmentVariable]?.trim() || config.email || extra[id];
    return typeof value === "string" ? value.toLowerCase().trim() : "";
  });
  return {ids,emails,extra};
}

export function pinnedGoogleEmail(role: ExtraIdentity) {
  const {ids,emails} = workIdentities();
  const email = emails[ids.indexOf(role)];
  return email && schedulerEmail(email) && emails.filter(x=>x===email).length===1 ? email : "";
}

// The two known work addresses apply only to the pinned Bayt identity.
// A custom primary must opt in to each alternate address explicitly.
function danielAlternate(account: "evalufy" | "talentera") {
  const {ids,emails,extra} = workIdentities();
  const primary = emails[ids.indexOf("daniel")];
  const confirmed = createHash("sha256").update(primary).digest("hex") ===
    "dc572c2e511d9b88ec5bd2c5ab3d68cba0c4fb7832eb49eec74322b43b95013f";
  const domain = account === "evalufy" ? "@evalufy.com" : "@talentera.com";
  const configured = account === "evalufy"
    ? process.env.DANIEL_EVALUFY_EMAIL?.trim() || extra.danielEvalufy
    : process.env.DANIEL_TALENTERA_EMAIL?.trim() || extra.danielTalentera;
  const raw = configured ?? (confirmed ? primary.replace(/@bayt\.net$/, domain) : "");
  const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return schedulerEmail(email) && email.endsWith(domain) && !emails.includes(email) ? email : "";
}

export const danielEvalufyEmail = () => danielAlternate("evalufy");
export const danielTalenteraEmail = () => danielAlternate("talentera");
