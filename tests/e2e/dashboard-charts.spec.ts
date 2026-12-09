import { expect, test } from "@playwright/test";

const reportingUrl = "/?from=2026-07-01&to=2026-07-19";
const channels = ["Meetings booked", "Meetings held", "Outgoing email", "WhatsApp logged"];
const newestDates = ["2026-07-13", "2026-07-14", "2026-07-15", "2026-07-16", "2026-07-17", "2026-07-18", "2026-07-19"];
const olderDates = ["2026-07-06", "2026-07-07", "2026-07-08", "2026-07-09", "2026-07-10", "2026-07-11", "2026-07-12"];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("sdr_v2_visitor_id", "visitor_layout_ci");
    localStorage.setItem("sdr_v2_visitor_name", "Layout review");
    sessionStorage.setItem("sdr_v2_session_id", "session_layout_ci");
  });
});

for (const [device, width] of [["desktop", 1440], ["mobile", 390]] as const) {
  test(`daily activity shows all four labeled metrics and their values on ${device}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(reportingUrl);
    const chart = page.getByRole("region", { name: "Daily activity", exact: true });
    await expect(chart).toHaveCount(1);
    for (const channel of channels) await expect(chart.getByText(channel, { exact: true })).toBeVisible();
    for (const channel of ["Meetings booked", "Meetings held", "WhatsApp logged"]) {
      const bar = chart.getByRole("button", { name: `${channel} on Jul 19, 2026`, exact: true });
      await expect(bar).toBeVisible();
      await expect(bar).toHaveText("1");
    }
    await expect(chart.getByRole("button", { name: "Outgoing email on Jul 19, 2026", exact: true })).toHaveCount(0);
    await expect(chart.getByRole("table")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Daily activity log", exact: true })).toHaveCount(0);
    expect(await chart.evaluate(region => region.scrollWidth <= region.clientWidth + 1)).toBe(true);
  });
}

test("daily activity dates progress oldest to newest in each seven-day page", async ({ page }) => {
  await page.goto(reportingUrl);
  const chart = page.getByRole("region", { name: "Daily activity", exact: true });
  const displayedDates = () => chart.locator("time[datetime]").evaluateAll(ticks => (
    Array.from(new Set(ticks.map(tick => tick.getAttribute("datetime"))))
  ));
  const older = chart.getByRole("button", { name: "Older", exact: true });
  const newer = chart.getByRole("button", { name: "Newer", exact: true });
  await expect.poll(displayedDates).toEqual(newestDates);
  await expect(newer).toBeDisabled();
  await older.click();
  await expect.poll(displayedDates).toEqual(olderDates);
  await newer.click();
  await expect.poll(displayedDates).toEqual(newestDates);
});

test("a below-fold dashboard chart reserves its space and renders near the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 1120, height: 420 });
  await page.goto(reportingUrl);
  const dailyChart = page.getByRole("region", { name: "Daily activity", exact: true });
  await expect(dailyChart.getByRole("button", { name: "Meetings booked on Jul 19, 2026", exact: true })).toBeVisible();
  await expect(dailyChart.locator(".recharts-wrapper")).toHaveCount(0);
  const section = page.locator("section.panel").filter({ has: page.getByRole("heading", { name: "Daily SDR execution", exact: true }) });
  const plot = section.locator(".recharts-wrapper");
  await expect(section).toBeAttached();
  await expect(plot).toHaveCount(0);
  const before = await section.boundingBox();
  await section.scrollIntoViewIfNeeded();
  await expect(plot).toBeVisible();
  expect((await section.boundingBox())?.height).toBeCloseTo(before!.height, 0);
});
