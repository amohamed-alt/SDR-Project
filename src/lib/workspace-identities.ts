import { readFileSync } from "node:fs";
import { join } from "node:path";
import { calendarOrganizer } from "./calendar-organizers.ts";
import { schedulerEmail } from "./workspace-scheduler.ts";

export const extraIdentities = ["bassam","zein","ursula"] as const;
export type ExtraIdentity = typeof extraIdentities[number];

// Extra identities are opt-in and pinned by the workspace operator. Never
// grant access based on a directory name or an address posted by a browser.
export function pinnedGoogleEmail(role: ExtraIdentity) {
  const extra: Record<string, unknown> = {};
  try {
    const path = join(process.env.SDR_WORKSPACE_DIR || "/app/data/workspace", "google-identities.json");
    const data = JSON.parse(readFileSync(/* turbopackIgnore: true */ path, "utf8"));
    for (const id of extraIdentities) extra[id] = data?.[id];
  } catch { /* Optional file. Environment overrides still work. */ }
  const ids = ["abdullah","marita","daniel", ...extraIdentities] as const;
  const emails = ids.map(id => {
    const config = calendarOrganizer(id);
    const value = process.env[config.emailEnvironmentVariable]?.trim() || config.email || extra[id];
    return typeof value === "string" ? value.toLowerCase().trim() : "";
  });
  const email = emails[ids.indexOf(role)];
  return email && schedulerEmail(email) && emails.filter(x=>x===email).length===1 ? email : "";
}
