import { expect, test, type Page } from "@playwright/test";

const manager = { actor: "manager", managerName: "Abdullah" };

async function workspace(page: Page, initial: Record<string, unknown>) {
  const reads: Array<{ owner: string | null; delegated?: string; mode?: string }> = [];
  const writes: string[] = [];
  let state = initial;
  await page.route("**/api/**", route => {
    const req = route.request();
    const { pathname, searchParams } = new URL(req.url());
    const send = (json: unknown) => route.fulfill({ json });
    if (pathname === "/api/workspace/session") {
      if (req.method() === "POST" && req.postDataJSON().actor === "manager") state = manager;
      return send({ ai: false, demo: false, ...state });
    }
    if (pathname === "/api/workspace/google" && searchParams.get("worklist") === "1") {
      state = manager;
      const location = new URL("/worklist?signin=manager&login=success", req.url()).href;
      return route.fulfill({ status: 302, headers: { location } });
    }
    if (req.method() !== "GET") writes.push(pathname);
    if (pathname === "/api/workspace/tasks") {
      const owner = searchParams.get("owner");
      reads.push({
        owner, delegated: req.headers()["x-workspace-owner"], mode: req.headers()["x-workspace-mode"],
      });
      return send({ owner, tasks: [], after: null, total: 0 });
    }
    if (pathname === "/api/dashboard") return send({
      meta: { ...Object.fromEntries(searchParams), generatedAt: new Date().toISOString() },
      kpis: { completedTasks: 0, calls: 0, connectedCalls: 0 }, dailyActivities: [],
    });
    return route.fulfill({ status: 403, json: {} });
  });
  return { reads, writes };
}

test("My day and Worklist open one desk and return to the same rep", async ({ page }) => {
  const { writes } = await workspace(page, manager);
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto("/?rep=daniel");
  await expect(page.getByRole("main").getByText("Abdullah · Manager", { exact: true })).toBeVisible();
  await page.getByRole("button",{name:"My day",exact:true}).click();
  await page.getByRole("button", { name: /Due today/ }).click();
  await page.getByRole("button", { name: "Preview without writes" }).click();
  await expect(page.getByRole("heading", {name: "My worklist"})).toBeVisible();
  await expect(page.getByRole("button", {name: "Clear filters"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Command Center"})).toHaveCount(0);
  await page.getByRole("button",{name:"Team View",exact:true}).click();
  await expect(page.getByLabel("SDR", {exact:true})).toHaveValue("daniel");
  await page.getByRole("button", {name: "Worklist", exact:true}).click();
  await expect(page.getByRole("button",{name:/Daniel/})).toHaveAttribute("aria-pressed","true");
  await expect(page).toHaveURL(/\/worklist\?rep=daniel$/);
  expect(writes).toEqual([]);
});

test("the mobile Overdue shortcut opens the new desk with the signed-in rep", async ({ page }) => {
  const { reads, writes } = await workspace(page, { actor: "marita" });
  await page.setViewportSize({width: 390, height: 844});
  await page.goto("/");
  await expect(page).toHaveURL(/\/worklist$/);
  await page.getByRole("button",{name:"Toggle menu"}).click();
  await page.getByRole("navigation",{name:"Smart views"}).getByRole("button",{name:"Overdue",exact:true}).click();
  await expect(page.getByRole("heading", {name: "Overdue"})).toBeVisible();
  await expect.poll(() => reads.some(r => r.owner === "marita")).toBe(true);
  expect(writes).toEqual([]);
});

test("Google restores the selected queue once, without granting a manager live mode", async ({ page }) => {
  const { reads, writes } = await workspace(page, { actor: null, pinsPaused: true });
  await page.goto("/worklist?signin=manager&rep=daniel&scope=all&mode=live");
  await page.getByRole("link", { name: "Continue with Google" }).click();
  await expect(page.getByRole("button", { name: /Daniel/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/\/worklist\?rep=daniel&scope=all$/);
  expect(reads).toEqual([]);
  await page.getByRole("button", { name: "Preview without writes" }).click();
  await expect(page.getByRole("button", { name: "Date scope" })).toHaveText("All open");
  await expect.poll(() => reads.length).toBeGreaterThan(0);
  expect(reads).toEqual([{ owner: "daniel", delegated: "daniel", mode: "simulate" }]);
  expect(writes).toEqual([]);
  await page.goto("/worklist?signin=manager&login=success");
  await expect(page.getByRole("button", { name: "Open live worklist" })).toBeDisabled();
});

test("Google restores the manager's flagged task only for the chosen rep", async ({ page }) => {
  const { reads, writes } = await workspace(page, { actor: null, pinsPaused: true });
  await page.goto("/worklist?signin=manager&rep=daniel&scope=today&task=12345&mode=live");
  await page.getByRole("link", { name: "Continue with Google" }).click();
  await expect(page.getByRole("button", { name: /Daniel/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/\/worklist\?rep=daniel&scope=today&task=12345$/);
  expect(reads).toEqual([]);
  await page.getByRole("button", { name: "Preview without writes" }).click();
  await expect(page.getByRole("button", { name: "Show full worklist" })).toBeVisible();
  await expect.poll(() => reads.length).toBeGreaterThan(0);
  expect(reads).toEqual([{ owner: "daniel", delegated: "daniel", mode: "simulate" }]);
  await page.getByRole("button", { name: "Show full worklist" }).click();
  await expect(page).toHaveURL(/\/worklist\?rep=daniel&scope=today$/);
  expect(writes).toEqual([]);
});

test("Google restores Team View once, without entering a rep queue", async ({ page }) => {
  const { reads, writes } = await workspace(page, { actor: null, pinsPaused: true });
  await page.goto("/?team=usage&signin=manager");
  await page.getByRole("link", { name: "Continue with Google" }).click();
  await expect(page.getByRole("heading", { name: "Team View", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/worklist\?team=usage$/);
  await page.goto("/worklist?signin=manager&login=success");
  await expect(page.getByRole("button", { name: "Open live worklist" })).toBeDisabled();
  await expect(page).toHaveURL(/\/worklist$/);
  expect(reads).toEqual([]);
  expect(writes).toEqual([]);
});

test("Google rejects duplicate management hints and expired return data", async ({ page }) => {
  const { reads, writes } = await workspace(page, { actor: null, pinsPaused: true });
  await page.goto("/worklist?signin=manager&rep=daniel&task=12&task=13&team=usage&team=usage");
  await page.getByRole("link", { name: "Continue with Google" }).click();
  await expect(page.getByRole("button", { name: /Daniel/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/\/worklist\?rep=daniel$/);
  await page.evaluate(() => sessionStorage.setItem("talentera/worklist/google-return",
    "signin=manager&rep=marita&task=123&team=usage&expires=" + (Date.now() - 1000)));
  await page.goto("/worklist?signin=manager&login=success");
  await expect(page.getByRole("button", { name: "Open live worklist" })).toBeDisabled();
  await expect(page).toHaveURL(/\/worklist$/);
  expect(reads).toEqual([]);
  expect(writes).toEqual([]);
});

test("code login preserves a rep hint but a different worklist starts with its own scope", async ({ page }) => {
  const { reads, writes } = await workspace(page, { actor: null });
  await page.goto("/worklist?signin=manager&rep=daniel&scope=overdue&mode=live");
  await page.getByLabel("Manager code").fill("mock-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("button", { name: /Daniel/ })).toHaveAttribute("aria-pressed", "true");
  expect(reads).toEqual([]);
  await page.getByRole("button", { name: /Marita/ }).click();
  await page.getByRole("button", { name: "Open live worklist" }).click();
  await expect(page.getByRole("heading", { name: "My worklist" })).toBeVisible();
  await expect.poll(() => reads.length).toBeGreaterThan(0);
  expect(reads).toEqual([{ owner: "marita", delegated: "marita", mode: "live" }]);
  expect(writes).toEqual([]);
});

test("a rep cannot be switched by the link, and Gmail feedback does not trigger a send", async ({ page }) => {
  const { reads, writes } = await workspace(page, { actor: "daniel" });
  await page.goto("/worklist?rep=marita&signin=manager&scope=all&mode=live");
  await expect(page.getByRole("button", { name: "Date scope" })).toHaveText("Due by today");
  await expect.poll(() => reads.length).toBeGreaterThan(0);
  expect(reads).toEqual([{ owner: "daniel", delegated: undefined, mode: undefined }]);
  await page.goto("/worklist?rep=daniel&scope=overdue&signin=daniel&gmail=connected");
  await expect(page.getByRole("status").filter({ hasText: "Gmail connected" })).toBeVisible();
  await expect(page).toHaveURL(/\/worklist\?rep=daniel&scope=overdue$/);
  await page.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Overdue", exact: true })).toBeVisible();
  expect(writes).toEqual([]);
});

test("invalid rep links cannot preselect an owner and Gmail denial is visible", async ({ page }) => {
  const { reads } = await workspace(page, manager);
  await page.goto("/worklist?signin=manager&rep=daniel&rep=marita&scope=all&gmail=denied");
  await expect(page.getByRole("alert").filter({hasText:"Gmail was not connected"})).toBeVisible();
  await expect(page.getByRole("button", { name: "Open live worklist" })).toBeDisabled();
  await expect(page).toHaveURL(/\/worklist$/);
  expect(reads).toEqual([]);
});

test("performance viewers go back to reports without reading the queue", async ({ page }) => {
  const { reads } = await workspace(page, { actor: "manager", managerName: "Bassam", performanceOnly: true });
  await page.goto("/worklist?signin=manager&rep=marita&mode=live&login=success&team=usage&task=123");
  await expect(page.getByRole("heading",{name:"Call performance"})).toBeVisible();
  await expect(page).toHaveURL(/\/worklist\?rep=marita$/);
  await expect(page.getByRole("button",{name:"Open live worklist"})).toHaveCount(0);
  expect(reads).toEqual([]);
});

for(const path of ["/?screen=worklist", "/?screen=outreach&review=contact", "/?workspace=1"]) {
  test("A saved link selects only the rep and scope on the same desk "+path,async({page})=>{
    const {reads,writes}=await workspace(page,manager);
    await page.goto(path+"&rep=daniel&scope=all&mode=live&managerName=Abdullah&code=reject");
    await expect(page).toHaveURL(/\/worklist\?rep=daniel&scope=all$/);
    await expect(page.getByRole("button",{name:/Daniel/})).toHaveAttribute("aria-pressed","true");
    await expect(page.getByRole("button",{name:"Open live worklist"})).toBeEnabled();
    expect(reads).toEqual([]);
    expect(writes).toEqual([]);
  });
}
