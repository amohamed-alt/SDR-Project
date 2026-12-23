import { expect, test, type Page } from "@playwright/test";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const session = "/api/workspace/session";

async function openPerformance(page: Page, baseURL: string) {
  const unexpected: string[] = [];
  const areas: string[] = [];
  const origin = new URL(baseURL).origin;
  // Allow only Bassam's existing session, aggregate report and presence.
  // This also blocks live call, CRM, AI, guest login/logout and popup requests.
  await page.context().route("**/*", route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin) {
      if (req.method() === "GET") {
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (url.pathname === session) return route.fulfill({ json: {
          actor: "manager", managerName: "Bassam", performanceOnly: true, ai: false,
          demo: false, pinsPaused: true, teamPulse: true,
        } });
        if (url.pathname === "/api/dashboard" && url.searchParams.get("profile") === "summary")
          return route.fulfill({ json: { meta: {}, kpis: { calls: 4, connectedCalls: 1 }, dailyActivities: [] } });
      }
      if (req.method() === "POST" && url.pathname === "/api/workspace/team-presence") {
        const body = req.postDataJSON();
        if (["Performance", "Simulation"].includes(body.area)
          && typeof body.elapsedMs === "number" && Object.keys(body).length === 2) {
          areas.push(body.area);
          return route.fulfill({ json: { ok: true } });
        }
      }
    }
    unexpected.push(req.method() + " " + url.origin + url.pathname);
    return route.fulfill({ status: 403, json: {} });
  });
  await page.goto("/worklist?signin=manager&rep=daniel&mode=live&team=usage");
  await expectPerformance(page);
  await expect.poll(() => areas).toContain("Performance");
  return { unexpected, areas };
}

async function expectPerformance(page: Page) {
  await expect(page.getByRole("heading", { name: "Call performance" })).toBeVisible();
  await expect(page.getByText("Bassam · Performance only")).toBeVisible();
  await expect(button(page, "Try SDR mode")).toBeVisible();
  await expect(button(page, "Exit simulation")).toHaveCount(0);
  await expect(button(page, "View Maya Hassan")).toHaveCount(0);
}

test("Bassam can complete a sample call across a session recheck and return to Performance", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  const { unexpected, areas } = await openPerformance(page, baseURL!);
  await button(page, "Try SDR mode").click();
  await expect(page.getByText(/Simulation · Sample data/)).toBeVisible();
  await expect.poll(() => areas).toContain("Simulation");
  for (const name of ["Enable live actions", "Open live worklist", "Switch rep", "Assign", "Team View"])
    await expect(button(page, name)).toHaveCount(0);
  await button(page, "View Maya Hassan").click();
  await button(page, "Start call").click();
  await expect(page.locator('a[href^="mailto:"],a[href^="tel:"],a[href*="wa.me"],a[href*="linkedin.com"],a[href*="hubspot.com"]')).toHaveCount(0);
  const source = page.locator('a[href^="https://example.org/"]').first();
  for (const event of ["click", "auxclick", "contextmenu", "dragstart"]) {
    expect(await source.evaluate((link, type) =>
      link.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true })), event)).toBe(false);
  }
  await button(page, "Start practice call").click();
  await expect(page.getByRole("timer")).toContainText("Simulated call");
  const recheck = page.waitForResponse(r => new URL(r.url()).pathname === session);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await (await recheck).finished();
  await button(page, "End call").click();
  await button(page, "Connected").click();
  await page.getByLabel("Call comment", { exact: true }).fill("Practice only");
  await button(page, "Complete sample task").click();
  await expect(page.getByRole("group", { name: "Practice call outcome" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await button(page, "Exit simulation").click();
  await expectPerformance(page);
  await expect.poll(() => areas.at(-1)).toBe("Performance");
  expect(unexpected).toEqual([]);
});

test("Bassam's mobile trial expires after 20 minutes without signing him out", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const start = Date.now();
  await page.clock.setFixedTime(new Date(start));
  const { unexpected } = await openPerformance(page, baseURL!);
  await expect(button(page, "Try SDR mode")).toBeInViewport();
  await button(page, "Try SDR mode").click();
  await expect(button(page, "Exit simulation")).toBeInViewport();
  await page.clock.setFixedTime(new Date(start + 19 * 60_000));
  await expect(page.getByText(/Sample data · 1 min left/)).toBeVisible();
  await page.clock.setFixedTime(new Date(start + 20 * 60_000));
  await expectPerformance(page);
  expect(unexpected).toEqual([]);
});
