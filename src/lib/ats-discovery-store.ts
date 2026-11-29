import { acquisitionDataRequest, getAcquisitionAccount, listAcquisitionAccounts } from "./acquisition-data-api.ts";
import { getCommandCodeStatus } from "./commandcode-gateway.ts";
import { commandCodeDiagnosticStatus } from "./commandcode-diagnostics.ts";
import { ATS_DISCOVERY_POLICY, atsDiscoveryAccountView, atsResearchEligibility, researchAtsAccount, reusableAtsResearch, storedInventoryAts, type AtsDiscoveryResearch, type AtsDiscoveryResult } from "./ats-discovery.ts";
import type { InventoryAts } from "./saudi-ats-policy.ts";
import type { CommandCodeDiagnostic } from "./commandcode-diagnostics.ts";

export async function atsDiscoveryBudget() {
  const [research, commandcode] = await Promise.allSettled([
    acquisitionDataRequest<{ dailyLimit: number; used: number }>("/v2/inventory/ats-research/budget", {}, 8_000),
    getCommandCodeStatus(),
  ]);
  return {
    researchDailyLimit: ATS_DISCOVERY_POLICY.researchDailyLimit,
    researchedToday: research.status === "fulfilled" ? research.value.used : null,
    commandCodeDailyLimit: commandcode.status === "fulfilled" ? commandcode.value.limits.fastDaily : null,
    commandCodeRequestsToday: commandcode.status === "fulfilled" ? commandcode.value.today.fastRequests : null,
    maxBatch: ATS_DISCOVERY_POLICY.maxBatch,
  };
}

export async function listAtsDiscovery(options: { limit: number; offset: number; q: string }) {
  const [inventory, provider, budget] = await Promise.all([
    listAcquisitionAccounts({ allSources: true, country: "Saudi Arabia", includeExcluded: true, limit: options.limit, offset: options.offset, q: options.q }),
    commandCodeDiagnosticStatus(), atsDiscoveryBudget(),
  ]);
  return {
    accounts: inventory.accounts.map(account => atsDiscoveryAccountView(account)),
    pagination: inventory.pagination || { limit: options.limit, offset: options.offset, returned: inventory.accounts.length, filteredTotal: inventory.accounts.length },
    provider, budget, policy: ATS_DISCOVERY_POLICY,
  };
}

function researchKey(domain: string) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date());
  return `ats-research-v1:${day}:${domain}`;
}

export async function saveAtsDiscovery(domain: string, operationKey: string, ats: InventoryAts, research: AtsDiscoveryResearch) {
  const result = await acquisitionDataRequest<{ saved: boolean; ats: InventoryAts; research: AtsDiscoveryResearch }>("/v2/inventory/ats-research", {
    method: "PATCH", body: JSON.stringify({ domain, operationKey, ats, research }),
  }, 10_000);
  if (!result.saved || result.research.lastCheckedAt !== research.lastCheckedAt || result.research.fetchedPages !== research.fetchedPages) {
    throw new Error("Research persistence could not be verified. Reconcile before retrying.");
  }
  return result;
}

export async function runAtsDiscovery(domains: string[], useCommandCode: boolean) {
  const results: AtsDiscoveryResult[] = [];
  let provider = await commandCodeDiagnosticStatus();
  let providerBlock: CommandCodeDiagnostic | null = useCommandCode && provider.state !== "ready" && provider.state !== "not_checked" ? provider : null;
  let modelAllowed = useCommandCode && !providerBlock;
  const deadline = Date.now() + 125_000;
  for (const domain of [...new Set(domains)].slice(0, ATS_DISCOVERY_POLICY.maxBatch)) {
    let operationKey = "";
    let reserved = false;
    let account;
    try {
      account = await getAcquisitionAccount(domain);
      if (!account) {
        results.push({ domain, name: domain, outcome: "skipped", ats: { status: "unknown", vendor: "", careerUrl: "", evidenceUrl: "", reason: "The company is not present in saved inventory.", checkedAt: "" }, aiUsed: false, saved: false, reason: "The company is not present in saved inventory. Import and qualify it first." });
        continue;
      }
      const base = { domain, name: account.name, ats: storedInventoryAts(account), research: atsDiscoveryAccountView(account).research, aiUsed: false, saved: false };
      const eligibility = atsResearchEligibility(account);
      if (!eligibility.eligible) { results.push({ ...base, outcome: "skipped", reason: eligibility.reason }); continue; }
      if (reusableAtsResearch(account)) { results.push({ ...base, outcome: "cached", reason: "Reused saved ATS evidence or a recent inconclusive check. No website or model requests were made." }); continue; }
      if (Date.now() >= deadline - 38_000) { results.push({ ...base, outcome: "skipped", reason: "The bounded batch window ended before this account started. Select it in the next batch." }); continue; }
      operationKey = researchKey(domain);
      const reservation = await acquisitionDataRequest<{ reserved: boolean; state: string }>("/v2/inventory/reserve", {
        method: "POST", body: JSON.stringify({ key: operationKey, kind: "ats_research", dailyLimit: ATS_DISCOVERY_POLICY.researchDailyLimit }),
      }, 8_000);
      if (!reservation.reserved) {
        results.push({ ...base, outcome: "skipped", reason: reservation.state === "budget_exhausted" ? "The daily research limit has been reached." : "This company already has a research attempt today. Saved evidence and any interrupted attempt must be reconciled before retrying." });
        continue;
      }
      reserved = true;
      const researched = await researchAtsAccount(account, modelAllowed);
      if (researched.providerBlock) {
        provider = { ...provider, ...researched.providerBlock };
        providerBlock = provider;
        modelAllowed = false;
      }
      const saved = await saveAtsDiscovery(domain, operationKey, researched.ats, researched.research);
      const current = atsDiscoveryAccountView({ ...account, evidence: { ...account.evidence, inventoryAts: saved.ats, atsDiscovery: saved.research } });
      results.push({ ...base, outcome: researched.ats.status === "unknown" ? "unknown" : "verified", ats: current.ats, research: current.research,
        reason: researched.ats.reason, aiUsed: researched.research.aiUsed, saved: true });
    } catch {
      if (reserved) await acquisitionDataRequest("/v2/inventory/operation-result", {
        method: "POST", body: JSON.stringify({ key: operationKey, state: "review", result: { error: "ATS research could not be confirmed; inspect the saved account evidence before retrying." } }),
      }, 5_000).catch(() => undefined);
      results.push({ domain, name: account?.name || domain, outcome: "failed", ats: account ? storedInventoryAts(account) : { status: "unknown", vendor: "", careerUrl: "", evidenceUrl: "", reason: "No verified result is available.", checkedAt: "" },
        reason: "The inventory read, research reservation or evidence save could not be confirmed. No CRM records were created.", aiUsed: false, saved: false });
    }
  }
  return {
    results,
    summary: {
      requested: domains.length,
      verifiedSaved: results.filter(result => result.outcome === "verified" && result.saved).length,
      cached: results.filter(result => result.outcome === "cached").length,
      unknown: results.filter(result => result.outcome === "unknown").length,
      skipped: results.filter(result => result.outcome === "skipped").length,
      failed: results.filter(result => result.outcome === "failed").length,
    },
    providerBlock,
    provider: providerBlock || await commandCodeDiagnosticStatus(),
    budget: await atsDiscoveryBudget(),
  };
}
