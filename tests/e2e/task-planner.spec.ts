import { expect, test, type Page } from "@playwright/test";
import type { PlanItem, PlanMove } from "../../src/lib/workspace-plan-types";

async function openPlanner(page: Page, failedBatch = false, size = 56, today = "2026-12-13") {
  const owner = "daniel";
  const examples = ["Follow up on the assessment demo", "Introduce skills testing to the HR team",
    "Check in after the pilot", "Discuss graduate hiring", "Confirm the next meeting", "Share the assessment guide"];
  const tasks: PlanItem[] = Array.from({ length: size }, (_, n) => ({
    id: String(1000 + n), subject: examples[n % examples.length] + " · Account " + (n + 1),
    due: "2026-12-06T08:00:00.000Z", updated: "2026-12-04T09:00:00.000Z",
    priority: "", overdue: true, kind: n % 2 ? "new" : "followup",
    country: n === size - 1 ? undefined : n % 4 < 2 ? "Saudi Arabia" : "United Arab Emirates",
  }));
  const pages: string[] = [];
  const offsets: number[] = [];
  const previews: { dates: string[]; ids: string[]; scope: string }[] = [];
  const unexpected: string[] = [];
  let moves: PlanMove[] = [];
  // Keep all network requests inside this mock, including writes on failure paths.
  await page.route("**/api/**", route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    if (request.method() === "GET") {
      if (pathname === "/api/workspace/session") return route.fulfill({ json: {
        actor: "manager", demo: false, ai: false, access: { manager: true, marita: true, daniel: true },
      } });
      if (pathname === "/api/workspace/requests") return route.fulfill({ json: { items: [] } });
      if (pathname === "/api/workspace/plan") {
        expect(searchParams.get("owner")).toBe(owner);
        const more = searchParams.has("after");
        pages.push(searchParams.get("scope") + "/" + (searchParams.get("after") || "first"));
        return route.fulfill({ json: {
          items: more ? tasks.slice(24) : tasks.slice(0, 24),
          owner, today, total: tasks.length, after: more ? null : "24",
        } });
      }
      return route.fulfill({ status: 503, json: {} });
    }
    if (pathname === "/api/workspace/plan" && request.method() === "POST") {
      const body = request.postDataJSON();
      expect(body.owner).toBe(owner);
      if (body.action === "preview") {
        const dates: string[] = body.dates;
        const ids: string[] = body.items.map((task: PlanItem) => task.id);
        for (const row of body.items) expect(row.country).toBe(tasks.find(task => task.id === row.id)?.country ?? "");
        previews.push({ dates, ids, scope: body.scope });
        moves = tasks.filter(task => ids.includes(task.id)).map((task, i) => {
          const day = dates[i % dates.length];
          return { ...task, day, target: day + "T20:59:59.000Z" };
        });
        const days = dates.map(day => ({
          day, existing: 2, unknown: 0,
          followup: moves.filter(move => move.day === day && move.kind === "followup").length,
          new: moves.filter(move => move.day === day && move.kind === "new").length,
        }));
        return route.fulfill({ json: { moves, days, token: "mock-preview" } });
      }
      if (body.action === "apply") {
        expect(body).toEqual({ owner, action: "apply", token: "mock-preview", offset: body.offset, confirm: true });
        offsets.push(body.offset);
        if (failedBatch && body.offset === 25) return route.fulfill({ status: 502, json: {} });
        const results = moves.slice(body.offset, body.offset + 25).map(move => ({ id: move.id, status: "updated" }));
        return route.fulfill({ json: { results } });
      }
    }
    unexpected.push(pathname);
    return route.fulfill({ status: 403, json: {} });
  });
  await page.goto("/?rep=daniel");
  await expect(page.getByRole("main").getByText("Abdullah · Manager", { exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "Workspace" }).getByRole("button", { name: "Assign", exact: true }).click();
  await page.getByRole("button", { name: "Plan open tasks" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Overdue", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("button", { name: "Select all matching" })).toBeEnabled();
  return { dialog, offsets, previews, unexpected, pages, tasks };
}

test("manager can filter across pages, adjust dates and explicitly confirm a reviewed plan", async ({ page }) => {
  if (process.env.SDR_BRIEF_IMAGE) await page.setViewportSize({ width: 1440, height: 1000 });
  const { dialog, offsets, previews, unexpected } = await openPlanner(page);
  await dialog.getByLabel("Task type").selectOption("followup");
  await dialog.getByRole("button", { name: "Select all matching" }).click();
  await expect(dialog.getByText("28 of 500 selected")).toBeVisible();
  await dialog.getByRole("button", { name: "Tue 15 Dec" }).click();
  if (process.env.SDR_BRIEF_IMAGE) await page.screenshot({ path: process.env.SDR_BRIEF_IMAGE + "plan1440.png" });
  await dialog.getByRole("button", { name: "Preview schedule" }).click();
  await expect(dialog.getByRole("table", { name: "Daily workload" })).toBeVisible();
  if (process.env.SDR_BRIEF_IMAGE) await page.screenshot({ path: process.env.SDR_BRIEF_IMAGE + "preview1440.png" });
  expect(previews[0].dates).toEqual(["2026-12-13", "2026-12-14", "2026-12-16", "2026-12-17"]);
  expect(previews[0].ids.every(id => Number(id) % 2 === 0)).toBe(true);
  const apply = dialog.getByRole("button", { name: "Update due dates" });
  await expect(apply).toBeDisabled();
  await dialog.getByRole("button", { name: "Back to plan" }).click();
  await dialog.getByRole("button", { name: "Preview schedule" }).click();
  await expect(apply).toBeDisabled();
  expect(offsets).toEqual([]);
  await dialog.getByLabel("I confirm these due date changes").check();
  await apply.click();
  await expect(dialog.getByText("28 of 28 tasks confirmed")).toBeVisible();
  expect(offsets).toEqual([0, 25]);
  expect(unexpected).toEqual([]);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();
});

test("unconfirmed write stops later batches and keeps an explicit partial summary", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { dialog, offsets, unexpected } = await openPlanner(page, true);
  await dialog.getByRole("button", { name: "All open" }).click();
  await dialog.getByRole("button", { name: "Select all matching" }).click();
  await expect(dialog.getByText("56 of 500 selected")).toBeVisible();
  if (process.env.SDR_BRIEF_IMAGE) await page.screenshot({ path: process.env.SDR_BRIEF_IMAGE + "plan390.png" });
  await dialog.getByRole("button", { name: "Preview schedule" }).click();
  await expect(dialog.getByRole("table", { name: "Daily workload" })).toBeVisible();
  if (process.env.SDR_BRIEF_IMAGE) await page.screenshot({ path: process.env.SDR_BRIEF_IMAGE + "preview390.png" });
  await dialog.getByLabel("I confirm these due date changes").check();
  await dialog.getByRole("button", { name: "Update due dates" }).click();
  await expect(dialog.getByText("25 of 56 tasks confirmed")).toBeVisible();
  await expect(dialog.getByText("Unconfirmed · 25")).toBeVisible();
  await expect(dialog.getByText("Not attempted · 6")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Update due dates" })).toHaveCount(0);
  expect(offsets).toEqual([0, 25]);
  expect(unexpected).toEqual([]);
});

test("manager can preview an individual task and cancel with no writes", async ({ page }) => {
  const { dialog, offsets, previews, unexpected } = await openPlanner(page);
  await dialog.getByLabel("Search tasks").fill("Account 23");
  await dialog.getByRole("checkbox", { name: /Account 23/ }).check();
  await dialog.getByRole("button", { name: "Clear dates" }).click();
  await expect(dialog.getByRole("button", { name: "Preview schedule" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Thu 17 Dec" }).click();
  await dialog.getByRole("button", { name: "Preview schedule" }).click();
  await expect(dialog.getByRole("heading", { name: "Review schedule" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(previews).toEqual([{ dates: ["2026-12-17"], ids: ["1022"], scope: "overdue" }]);
  expect(offsets).toEqual([]);
  expect(unexpected).toEqual([]);
});

test("Saudi only finds 75 overdue tasks across pages and schedules today without writing", async ({ page }) => {
  const { dialog, previews, offsets, pages, tasks } = await openPlanner(page, false, 166);
  await dialog.getByRole("button", { name: "Saudi only" }).click();
  await dialog.getByRole("button", { name: "Today", exact: true }).click();
  await expect(dialog.getByRole("spinbutton", { name: "Total to select" })).toHaveValue("75");
  await dialog.getByRole("button", { name: "Select by country" }).click();
  await expect(dialog.getByText("75 of 500 selected")).toBeVisible();
  await dialog.getByRole("button", { name: "Preview schedule" }).click();
  await expect(dialog.getByRole("cell", { name: "Saudi 75" })).toBeVisible();
  expect(pages).toContain("overdue/24");
  const expected = tasks.filter(task => task.country === "Saudi Arabia")
    .sort((a, b) => Number(b.kind === "followup") - Number(a.kind === "followup")).slice(0, 75).map(task => task.id);
  expect(previews[0].ids.sort()).toEqual(expected.sort());
  expect(previews[0].dates).toEqual(["2026-12-13"]);
  expect(offsets).toEqual([]);
});

test("one-day template combines 50 new and 25 follow-ups with a 60/40 country split", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1050 });
  const { dialog, previews, offsets, tasks } = await openPlanner(page, false, 166, "2026-12-14");
  await dialog.getByRole("button", { name: "Country mix" }).click();
  await dialog.getByRole("spinbutton", { name: "First country share" }).fill("60");
  await dialog.getByRole("button", { name: "Select 75 for today" }).click();
  await expect(dialog.getByText("75 of 500 selected")).toBeVisible();
  await expect(dialog.getByText("1 date selected")).toBeVisible();
  if (process.env.SDR_BRIEF_IMAGE) await page.screenshot({ path: process.env.SDR_BRIEF_IMAGE + "today1440.png" });
  await dialog.getByRole("button", { name: "Preview schedule" }).click();
  await expect(dialog.getByRole("cell", { name: "Saudi 45 · UAE 30", exact: true })).toBeVisible();
  expect(previews[0].dates).toEqual(["2026-12-14"]);
  const chosen = tasks.filter(task => previews[0].ids.includes(task.id));
  expect(chosen.filter(row => row.kind === "new")).toHaveLength(50);
  expect(chosen.filter(row => row.kind === "followup")).toHaveLength(25);
  expect(chosen.filter(row => row.country === "Saudi Arabia")).toHaveLength(45);
  expect(offsets).toEqual([]);
  if (process.env.SDR_BRIEF_IMAGE) await page.screenshot({ path: process.env.SDR_BRIEF_IMAGE + "todaypreview1440.png" });
});

test("mix selects exact country quotas from all open tasks with per-day totals", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1050 });
  const { dialog, previews, offsets, pages, tasks } = await openPlanner(page, false, 166);
  await dialog.getByRole("button", { name: "All open" }).click();
  await dialog.getByRole("button", { name: "Country mix" }).click();
  await dialog.getByRole("spinbutton", { name: "First country share" }).fill("60");
  await expect(dialog.getByRole("button", { name: "Select all matching" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Select by country" }).click();
  await expect(dialog.getByText("75 of 500 selected")).toBeVisible();
  if (process.env.SDR_BRIEF_IMAGE) await page.screenshot({ path: process.env.SDR_BRIEF_IMAGE + "mix1440.png" });
  await dialog.getByRole("button", { name: "Preview schedule" }).click();
  await expect(dialog.getByText("Saudi 45 · UAE 30", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("table", { name: "Daily workload" }).getByRole("row")).toHaveCount(6);
  if (process.env.SDR_BRIEF_IMAGE) await page.screenshot({ path: process.env.SDR_BRIEF_IMAGE + "mixpreview1440.png" });
  expect(pages).toContain("all/24");
  expect(previews[0].scope).toBe("all");
  const chosen = tasks.filter(task => previews[0].ids.includes(task.id));
  expect(chosen.filter(task => task.country === "Saudi Arabia")).toHaveLength(45);
  expect(chosen.filter(task => task.country === "United Arab Emirates")).toHaveLength(30);
  const rows = dialog.getByRole("table", { name: "Daily workload" }).getByRole("row");
  for (let index = 0; index < previews[0].dates.length; index++) {
    const assigned = chosen.filter((_, i) => i % previews[0].dates.length === index);
    const saudi = assigned.filter(task => task.country === "Saudi Arabia").length;
    const countries = rows.nth(index + 1).getByRole("cell").first();
    await expect(countries).toContainText("Saudi " + saudi);
    await expect(countries).toContainText("UAE " + (assigned.length - saudi));
  }
  expect(offsets).toEqual([]);
});

test("manual choices and country shortfalls need a decision before preview", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { dialog, previews, offsets, tasks } = await openPlanner(page);
  await dialog.getByRole("checkbox", { name: /Account 1\b/ }).check();
  await dialog.getByRole("button", { name: "UAE only" }).click();
  await expect(dialog.getByRole("button", { name: "Preview schedule" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Clear and switch" }).click();
  await dialog.getByRole("button", { name: "Select by country" }).click();
  await expect(dialog.getByText("UAE short by 48")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Preview schedule" })).toBeDisabled();
  if (process.env.SDR_BRIEF_IMAGE) await page.screenshot({ path: process.env.SDR_BRIEF_IMAGE + "shortfall390.png" });
  await dialog.getByRole("button", { name: "Use available tasks" }).click();
  await dialog.getByRole("button", { name: "Preview schedule" }).click();
  await expect(dialog.getByRole("table", { name: "Daily workload" })).toBeVisible();
  expect(previews[0].ids).toEqual(tasks.filter(task => task.country === "United Arab Emirates").map(task => task.id));
  expect(offsets).toEqual([]);
});
