import { test, expect, type Page } from "@playwright/test";

const endpoint = "/api/google/readers";
const bayt = { email: "reader-b@bayt.net", configured: true, connected: false };
const talentera = { email: "reader-t@talentera.com", configured: true, connected: true };
const panel = (page: Page) => page.getByRole("region", { name: "Team availability" });
const scheduler = (page: Page) => page.getByRole("dialog", { name: "Scheduler settings" });
const open = (page: Page) => page.getByRole("button", { name: "Scheduler", exact: true }).click();

async function mock(page: Page, options: {
  manager?: "Abdullah" | "Bassam";
  rep?: boolean;
  bayt?: typeof bayt;
  talentera?: typeof talentera;
  failDelete?: boolean;
} = {}) {
  const requests: string[] = [];
  await page.route("**/api/**", route => {
    const request = route.request();
    const url = new URL(request.url());
    const reply = (json: unknown) => route.fulfill({ json });
    if (url.pathname === "/api/workspace/session") return reply({
      actor: options.rep ? "daniel" : "manager", managerName: options.rep ? undefined : options.manager || "Abdullah",
      ai: false, demo: false, pinsPaused: true,
    });
    if (url.pathname === "/api/google/status") {
      const organizerId = url.searchParams.get("organizer");
      return reply({ organizerId, connected: true, configured: true, expectedEmail: "mock@talentera.com", email: "mock@talentera.com",
        bassamEmail: "bassam@talentera.com", timeZone: "Asia/Riyadh", salesOwners: [{ id: "123", name: "Test", email: "host@bayt.net" }] });
    }
    if (url.pathname.startsWith(endpoint)) {
      requests.push(request.method() + " " + url.pathname + url.search);
      if (request.method() === "GET" && url.pathname === endpoint) return reply({
        bayt: options.bayt ?? bayt, talentera: options.talentera ?? talentera,
      });
      if (request.method() === "DELETE" && !options.failDelete) return reply({ connected: false });
      return route.fulfill({ status: 403, json: { error: "No change" } });
    }
    if (url.pathname.endsWith("/tasks")) return reply({ tasks: [], total: 0, after: null, owner: "daniel" });
    if (url.pathname.endsWith("/morning")) return reply({ enabled: false });
    return reply({ items: [], dailyActivities: [], status: "unavailable" });
  });
  return requests;
}

test("Abdullah grants free/busy sharing separately for each domain and can cancel or confirm revocation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const requests = await mock(page);
  await page.goto("/?signin=manager");
  await open(page);
  const settings = panel(page);
  await expect(settings).toContainText("six approved sales hosts");
  await expect(settings).toContainText("no booking rights");
  const b = settings.getByRole("group", { name: "Bayt availability" });
  const t = settings.getByRole("group", { name: "Talentera availability" });
  await expect(b).toContainText(bayt.email);
  await expect(t).toContainText(talentera.email);
  await expect(settings.getByRole("link")).toHaveCount(0);
  await expect(b.getByRole("checkbox")).not.toBeChecked();
  await b.getByRole("checkbox").check();
  await expect(b.getByRole("link", { name: "Connect Bayt" })).toHaveAttribute("href", endpoint + "/connect?domain=bayt&share=1");
  await b.getByRole("checkbox").uncheck();
  await expect(settings.getByRole("link")).toHaveCount(0);
  const stop = t.getByRole("button", { name: /Stop sharing Talentera/ });
  page.once("dialog", async dialog => { expect(dialog.message()).toContain(talentera.email); await dialog.dismiss(); });
  await stop.click();
  await expect(stop).toBeVisible();
  expect(requests).toEqual(["GET " + endpoint]);
  page.once("dialog", async dialog => dialog.accept());
  await stop.click();
  await expect(t.getByRole("checkbox")).not.toBeChecked();
  await t.getByRole("checkbox").check();
  await expect(t.getByRole("link", { name: "Connect Talentera" })).toHaveAttribute("href", endpoint + "/connect?domain=talentera&share=1");
  await expect(b.getByRole("link")).toHaveCount(0);
  expect(requests).toEqual(["GET " + endpoint, "DELETE " + endpoint + "?domain=talentera"]);
  expect(await scheduler(page).evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});

test("reader settings hide unconfigured accounts and keep sharing visible after a failed disconnect", async ({ page }) => {
  const requests = await mock(page, { bayt: { ...bayt, connected: true }, talentera: { ...talentera, configured: false }, failDelete: true });
  await page.goto("/?signin=manager");
  await open(page);
  const settings = panel(page);
  await expect(settings.getByRole("group")).toHaveCount(1);
  await expect(settings).not.toContainText(talentera.email);
  page.once("dialog", async dialog => dialog.accept());
  const stop = settings.getByRole("button", { name: /Stop sharing Bayt/ });
  await stop.click();
  await expect(settings.getByRole("alert")).toContainText("Could not confirm");
  await expect(stop).toBeEnabled();
  await expect(settings.getByRole("checkbox")).toHaveCount(0);
  expect(requests).toEqual(["GET " + endpoint, "DELETE " + endpoint + "?domain=bayt"]);
});

test("neither reader configured leaves the rest of Scheduler available", async ({ page }) => {
  await mock(page, { bayt: { ...bayt, configured: false }, talentera: { ...talentera, configured: false } });
  await page.goto("/?signin=manager");
  const response = page.waitForResponse(res => new URL(res.url()).pathname === endpoint);
  await open(page);
  await response;
  await expect(scheduler(page).getByText(/Abdullah · Booking account/)).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
});

for (const [result, message] of [
  ["connected", "Check the updated sharing status"],
  ["error", "Could not connect the account"],
  ["denied", "Google access was declined"],
] as const) {
  test("reader callback " + result + " reopens the right settings and checks actual account status", async ({ page }) => {
    const requests = await mock(page);
    await page.goto("/?signin=manager&reader=" + result);
    await expect(scheduler(page)).toBeVisible();
    await expect(panel(page)).toContainText(message);
    await expect(scheduler(page)).not.toContainText("Google connection was not completed");
    await expect(panel(page).getByRole("group", { name: "Bayt availability" }).getByRole("checkbox")).not.toBeChecked();
    await expect(panel(page).getByRole("group", { name: "Talentera availability" })).toContainText("Sharing availability");
    await expect(panel(page).getByRole("link")).toHaveCount(0);
    expect(new URL(page.url()).searchParams.has("reader")).toBe(false);
    expect(requests).toEqual(["GET " + endpoint]);
  });
}

for (const context of ["delegated", "Bassam", "SDR"] as const) {
  test(context + " Scheduler cannot access team reader settings", async ({ page }) => {
    const requests = await mock(page, { manager: context === "Bassam" ? "Bassam" : "Abdullah", rep: context === "SDR" });
    await page.goto(context === "delegated" ? "/worklist?signin=manager&rep=daniel" : "/");
    if(context==="delegated")await page.getByRole("button",{name:"Open live worklist"}).click();
    if(context==="Bassam"){
      await expect(page.getByText("Bassam · Performance only")).toBeVisible();
      await expect(page.getByRole("button",{name:"Scheduler"})).toHaveCount(0);
      return;
    }
    await open(page);
    await expect(scheduler(page).getByText(/· Booking account/)).toContainText("Daniel");
    await expect(panel(page)).toHaveCount(0);
    expect(requests).toEqual([]);
  });
}
