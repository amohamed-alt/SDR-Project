import { expect, test } from "@playwright/test";

const reportingUrl = "/?from=2026-07-01&to=2026-07-19";
const series = [
  "Calls", "Connected calls", "Completed tasks", "Meetings booked", "Meetings held",
  "Outgoing email", "WhatsApp logged", "LinkedIn logged",
];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("sdr_v2_visitor_id", "visitor_layout_ci");
    localStorage.setItem("sdr_v2_visitor_name", "Layout review");
    sessionStorage.setItem("sdr_v2_session_id", "session_layout_ci");
  });
});

for (const [device, width] of [["desktop", 1440], ["mobile", 390]] as const) {
  test(`Daily SDR execution shows the activity legend and visible point values on ${device}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(reportingUrl);
    const chart = page.getByRole("region", { name: "Daily SDR execution", exact: true });
    await expect(chart).toHaveCount(1);
    await expect(chart.getByRole("heading", { name: "Daily SDR execution", exact: true })).toBeVisible();
    const legend = chart.getByRole("group", { name: "Activity series", exact: true });
    for (const label of series) await expect(legend.getByText(label, { exact: true })).toBeVisible();
    for (const [label, value] of [["Calls", "39"], ["Meetings booked", "1"], ["Meetings held", "1"], ["Outgoing email", "1"], ["WhatsApp logged", "1"], ["LinkedIn logged", "1"]]) {
      const point = chart.getByRole("button", { name: `${label} on Jul 19, 2026`, exact: true });
      await point.scrollIntoViewIfNeeded();
      await expect(point).toBeInViewport();
      await expect(point).toHaveText(value);
    }
    await expect(chart.getByRole("table")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /^(Daily activity|Daily activity log)$/ })).toHaveCount(0);
    expect(await chart.evaluate(region => region.scrollWidth <= region.clientWidth + 1)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });
}

test("the separate portfolio coverage chart still reserves room and renders on scroll", async ({ page }) => {
  await page.setViewportSize({ width: 1120, height: 420 });
  await page.goto(reportingUrl);
  const section = page.locator("section.panel").filter({ has: page.getByRole("heading", { name: "Portfolio & activity coverage", exact: true }) });
  const category = section.getByText("Portfolio", { exact: true });
  await expect(section).toBeAttached();
  await expect(category).toHaveCount(0);
  const before = await section.boundingBox();
  await section.scrollIntoViewIfNeeded();
  await expect(category).toBeVisible();
  expect((await section.boundingBox())?.height).toBeCloseTo(before!.height, 0);
});
