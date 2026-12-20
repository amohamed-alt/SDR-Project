import { expect, test, type Page, type Route } from "@playwright/test";

const at = "2026-12-20T08:30:00.000Z";
const report = {
  at, mode: "automatic",
  total: { open: 1471, affected: 12, linkGaps: 10, repaired: 1, outstanding: 11 },
  byRep: {
    marita: { open: 1011, affected: 7, linkGaps: 5, repaired: 1, outstanding: 6 },
    daniel: { open: 460, affected: 5, linkGaps: 5, repaired: 0, outstanding: 5 },
  },
  lastRepair: { at, count: 1 },
  issues: Array.from({ length: 12 }, (_, n) => ({
    id: String(n + 101), rep: n < 7 ? "marita" : "daniel",
    company: n === 1 ? "ExampleCompany".repeat(8) : "Sample " + (n + 1),
    reason: n < 2 ? "Task owner differs from company SDR" : "Multiple company associations",
    result: n === 0 ? "repaired" : n === 1 ? "failed" : n === 2 ? "pending" : "review",
    ...(n < 2 ? { target: "daniel" } : {}),
  })),
};
const snapshot = { enabled: true, running: false, report };

async function openTeam(page: Page, ownership: (route: Route) => Promise<void>) {
  const now = Date.now(), today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Riyadh" }).format(now);
  await page.route("**/api/**", route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (path === "/api/workspace/ownership") return ownership(route);
    if (path.endsWith("/session"))
      return route.fulfill({ json: { actor: "manager", managerName: "Abdullah", ai: false, demo: false, teamPulse: true } });
    if (path.endsWith("/team-presence"))
      return route.fulfill({ json: req.method() === "POST" ? { ok: true } : { now, today, daysKept: 14, visits: [] } });
    return route.fulfill({ json: { status: "unavailable", dailyActivities: [], tasks: [], items: [], results: [] } });
  });
  await page.goto("/?team=usage&signin=manager");
  return page.getByRole("region", { name: "Task ownership" });
}

for (const width of [1440, 390]) test("Task ownership groups conflicts by original rep and opens the correct queue at " + width, async ({ page }) => {
  const calls: string[] = [];
  await page.setViewportSize({ width, height: 900 });
  const panel = await openTeam(page, route => {
    calls.push(route.request().method());
    return route.fulfill({ json: snapshot });
  });
  await expect(panel.getByText("Automatic repairs every 30 min")).toBeVisible();
  await expect(panel.getByText(/Last automatic repair · 1 task ·/)).toBeVisible();
  for (const [owner, ...values] of [
    ["Marita", "1,011", "7", "2", "5", "1", "6"], ["Daniel", "460", "5", "0", "5", "0", "5"],
    ["Total", "1,471", "12", "2", "10", "1", "11"],
  ]) {
    const row = panel.locator("tr").filter({ hasText: owner });
    await expect(row.locator("td")).toHaveText(values);
  }
  await panel.getByText("View affected tasks · 12").click();
  const links = panel.getByRole("link");
  await expect(links).toHaveCount(10);
  await expect(links.first()).toHaveAttribute("href", "/worklist?rep=marita&scope=all&signin=manager&task=102");
  await panel.getByRole("button", { name: "Show more tasks" }).click();
  await expect(links).toHaveCount(12);
  await panel.getByLabel("Original task owner").selectOption("marita");
  await expect(links).toHaveCount(7);
  const reasons = panel.getByLabel("Conflict reason");
  await expect(reasons.locator("option")).toHaveText([
    "All reasons · 7", "Multiple company associations · 5", "Task owner differs from company SDR · 2",
  ]);
  await reasons.selectOption("Task owner differs from company SDR");
  await expect(links).toHaveCount(2);
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1)).toBe(true);
  await panel.getByLabel("Repair result").selectOption("repaired");
  await expect(links).toHaveCount(1);
  await expect(links).toContainText("Marita → Daniel");
  await expect(links).toHaveAttribute("href", "/worklist?rep=daniel&scope=all&signin=manager&task=101");
  expect(calls).toEqual(["GET"]);
});

test("A full scan is read-only, polls while running and distinguishes previous counts from a fresh report", async ({ page }) => {
  const calls: unknown[] = [];
  const panel = await openTeam(page, route => {
    const req = route.request(), post = req.method() === "POST";
    calls.push(post ? req.postDataJSON() : req.method());
    const json = post ? { ...snapshot, running: true } :
      calls.length === 1 ? { ...snapshot, error: "incomplete" } :
      { ...snapshot, report: { ...report, at: "2026-12-20T09:01:00.000Z", mode: "scan",
        total: { ...report.total, open: 1472 }, byRep: { ...report.byRep, marita: { ...report.byRep.marita, open: 1012 } } } };
    return route.fulfill({ json });
  });
  await expect(panel.getByRole("alert")).toContainText("latest scan was incomplete");
  await expect(panel.getByText(/Previous complete scan/)).toBeVisible();
  await panel.getByRole("button", { name: "Scan all open tasks" }).click();
  await expect(panel.getByRole("button", { name: "Scanning…" })).toBeDisabled();
  await expect(panel.getByRole("status")).toContainText("all open tasks");
  await expect(panel.getByText(/Last complete scan .* Read-only/)).toBeVisible();
  await expect(panel.getByText("1,472")).toBeVisible();
  await expect(panel.getByRole("alert")).toHaveCount(0);
  expect(calls).toEqual(["GET", { action: "scan" }, "GET"]);
});

test("A truncated or unauthorized report never renders counts", async ({ page }) => {
  let denied = false;
  const panel = await openTeam(page, route => denied ? route.fulfill({ status: 403, json: { error: "forbidden" } }) :
    route.fulfill({ json: { ...snapshot, report: { ...report, issues: report.issues.slice(0, -1) } } }));
  await expect(panel.getByRole("alert")).toContainText("unavailable");
  await expect(panel.getByRole("table")).toHaveCount(0);
  denied = true;
  await panel.getByRole("button", { name: "Reload report" }).click();
  await expect(panel.getByRole("alert")).toContainText("Manager access required");
  await expect(panel.getByRole("button")).toHaveCount(0);
  await expect(panel.getByRole("table")).toHaveCount(0);
});
