import { expect, test } from "@playwright/test";

const newRow = {
  id: "ops-new", companyId: "101", companyName: "Example New Logistics", domain: "new-logistics.example", employeeCount: 900,
  contactId: "201", contactName: "Example HR Director", contactTitle: "HR Director", phone: "+966550000001", phoneVerified: false, phoneEvidence: "format_only",
  ownerId: "31644369", ownerName: "Marita", bucket: "new", reason: "Company-wide history is clear.", existingTaskId: "", taskUrl: "", companyUrl: "https://app.hubspot.com/contacts/145742477/company/101", contactUrl: "",
  action: "push_new", dueAt: "", priority: 80, checkedAt: "2026-11-29T09:00:00Z", source: "Fixture only",
};
const followUp = { ...newRow, id: "ops-follow-up", companyId: "102", companyName: "Example Existing Retail", domain: "existing-retail.example", ownerId: "37624223", ownerName: "Daniel", bucket: "follow_up", action: "reuse_task", existingTaskId: "301", taskUrl: "https://app.hubspot.com/contacts/145742477/record/0-27/301", reason: "Previously contacted person; reuse the existing due task." };
const research = { ...newRow, id: "ops-research", companyId: "103", companyName: "Example Needs Contact", domain: "needs-contact.example", bucket: "research", action: "review", contactId: "", contactName: "", phone: "", reason: "No CRM contacts. Research a current HR decision maker and suitable phone." };
const quota = (target: number, existingTasks = 0, ready = 0) => ({ target, existingTasks, ready, total: existingTasks + ready, shortfall: target - existingTasks - ready });
const dailyPlan = {
  generatedAt: "2026-11-29T09:00:00Z", date: "2026-11-29", timezone: "Asia/Riyadh", readOnly: true,
  policy: { newTarget: 75, followUpTarget: 25, minEmployees: 250 },
  source: { status: "partial", complete: false, warnings: ["This is a reviewed subset."], scannedCompanies: 3, nextOffset: null },
  owners: [
    { ownerId: "31644369", name: "Marita", newCompanies: quota(75, 0, 1), followUps: quota(25), total: 1, rows: [newRow] },
    { ownerId: "37624223", name: "Daniel", newCompanies: quota(75), followUps: quota(25, 1), total: 1, rows: [followUp] },
  ], queues: { research: [research], protected: [], unselected: [] },
};
const provider = { configured: true, credentialSource: "COMMANDCODE_API", model: "example/model", state: "not_checked", category: null, httpStatus: null, message: "Configured; no successful test yet.", checkedAt: null };
const rejectedProvider = { ...provider, state: "blocked", category: "invalid_credential", httpStatus: 401, message: "CommandCode rejected the API key.", checkedAt: "2026-11-29T09:05:00Z" };
const budget = { researchDailyLimit: 100, researchedToday: 0, commandCodeDailyLimit: 150, commandCodeRequestsToday: 0, maxBatch: 3 };
const unknownAts = { status: "unknown", vendor: "", careerUrl: "", evidenceUrl: "", reason: "Awaiting research.", checkedAt: "" };
const account = (index: number) => ({ domain: `sample-${index}.example`, name: `Example Research ${index}`, country: "Saudi Arabia", employeeCount: 500, eligible: true, eligibilityReason: "In scope", ats: unknownAts, research: { state: "not_checked", lastCheckedAt: null, reusable: false, description: "Not researched" }, hubspotCompanyId: "" });

test.beforeEach(async ({ page }) => {
  await page.route("**/api/sdr-admin", route => route.fulfill({ json: { unlocked: true } }));
  await page.route("**/api/lead-operations?**", route => route.fulfill({ json: dailyPlan }));
  await page.addInitScript(() => {
    localStorage.setItem("sdr_v2_visitor_id", "visitor_ops_ci");
    localStorage.setItem("sdr_v2_visitor_name", "Operations CI");
    sessionStorage.setItem("sdr_v2_session_id", "session_ops_ci");
  });
});

test("daily plan keeps research out of quotas and only prepares explicitly reviewed new tasks", async ({ page }) => {
  const writes: Array<{ date: string; choices: Array<{ companyId: string; bucket: string }> }> = [];
  await page.route("**/api/lead-operations/push", route => {
    writes.push(route.request().postDataJSON());
    return route.fulfill({ json: { results: [{ companyId: "101", status: "created", taskId: "401", reason: "Readback verified" }] } });
  });
  await page.goto("/lead-operations");
  await expect(page.getByRole("heading", { name: "Lead Operations", exact: true })).toBeVisible();
  await expect(page.getByText("74 missing", { exact: true })).toBeVisible();
  await expect(page.getByText("24 missing", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open existing task" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Select Example Existing Retail for a task" })).toBeDisabled();
  await expect(page.getByText("Example Needs Contact", { exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Select up to 25 ready", exact: true }).click();
  await page.getByRole("button", { name: "Review 1 tasks", exact: true }).click();
  expect(writes).toHaveLength(0);
  await expect(page.getByRole("region", { name: "Confirm task preparation" })).toContainText("1 new · 0 follow-ups");
  await page.getByRole("button", { name: "Prepare in HubSpot" }).click();
  await expect(page.getByText("1 created · 0 reused · 0 need attention", { exact: true })).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0].choices).toEqual([{ companyId: "101", contactId: "201", ownerId: "31644369", bucket: "new" }]);
  await page.getByRole("button", { name: "Research & exceptions", exact: true }).click();
  await expect(page.getByText("Example Needs Contact", { exact: true })).toBeVisible();
  await expect(page.getByText("Suitable phone needed", { exact: true })).toBeVisible();
});

test("ATS runs only on request, reuses cached rows and stops AI calls after rejected credentials", async ({ page }) => {
  const requests: Array<{ domains: string[]; useCommandCode: boolean }> = [];
  let diagnosticRequests = 0;
  await page.route("**/api/ats-discovery/provider", route => { diagnosticRequests += 1; return route.fulfill({ json: { provider: rejectedProvider, budget } }); });
  await page.route("**/api/ats-discovery?**", route => route.fulfill({ json: {
    accounts: [account(1), account(2), account(3), account(4), { ...account(5), research: { state: "unknown", lastCheckedAt: "2026-11-29T08:00:00Z", reusable: true, description: "Unknown cached today" } }],
    pagination: { limit: 50, offset: 0, returned: 5, filteredTotal: 5 }, provider, budget, policy: { country: "Saudi Arabia", minimumEmployees: 250, cacheDays: 30, unknownRetryHours: 24 },
  } }));
  await page.route("**/api/ats-discovery", route => {
    const body = route.request().postDataJSON(); requests.push(body);
    return route.fulfill({ json: { provider: rejectedProvider, budget, providerBlock: requests.length === 1 ? rejectedProvider : null, results: body.domains.map((domain: string) => ({ domain, name: domain, outcome: "unknown", ats: { ...unknownAts, careerUrl: `https://${domain}/careers`, evidenceUrl: `https://${domain}/careers`, checkedAt: "2026-11-29T09:05:00Z", reason: "Career page verified; ATS remains unknown." }, reason: "Career page verified; ATS remains unknown.", saved: true, aiUsed: false })) } });
  });
  await page.goto("/lead-operations");
  await page.getByRole("button", { name: "Career pages & ATS", exact: true }).click();
  await expect(page.getByText("Configured · needs a live check", { exact: true })).toBeVisible();
  expect(requests).toHaveLength(0); expect(diagnosticRequests).toBe(0);
  await page.getByRole("button", { name: "Select unresearched", exact: true }).click();
  await expect(page.getByRole("button", { name: "Research 4 companies", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Research 4 companies", exact: true }).click();
  await expect(page.getByText("0 verified & saved · 0 reused · 4 unknown · 0 need attention", { exact: true })).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0]).toEqual({ domains: ["sample-1.example", "sample-2.example", "sample-3.example"], useCommandCode: true });
  expect(requests[1]).toEqual({ domains: ["sample-4.example"], useCommandCode: false });
  await expect(page.getByText("API key rejected", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open career page", exact: true })).toHaveCount(4);
  expect(diagnosticRequests).toBe(0);
});

test("executive allocation and table remain usable on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/lead-operations");
  await expect(page.getByRole("heading", { name: "Marita", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Daniel", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Career pages & ATS", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Review selected tasks", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/lead-operations-mobile.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.screenshot({ path: "test-results/lead-operations-desktop.png", fullPage: true });
});
