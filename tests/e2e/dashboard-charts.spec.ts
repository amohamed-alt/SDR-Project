import { expect, test } from "@playwright/test";

test("a below-fold dashboard chart reserves its space and renders near the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 1120, height: 420 });
  await page.addInitScript(() => {
    localStorage.setItem("sdr_v2_visitor_id", "visitor_layout_ci");
    localStorage.setItem("sdr_v2_visitor_name", "Layout review");
    sessionStorage.setItem("sdr_v2_session_id", "session_layout_ci");
  });
  await page.goto("/?from=2026-07-01&to=2026-07-19");
  const section = page.locator("section.panel").filter({ has: page.getByRole("heading", { name: "Daily SDR execution", exact: true }) });
  const plot = section.locator(".recharts-wrapper");
  await expect(section).toBeAttached();
  await expect(plot).toHaveCount(0);
  const before = await section.boundingBox();
  await section.scrollIntoViewIfNeeded();
  await expect(plot).toBeVisible();
  expect((await section.boundingBox())?.height).toBeCloseTo(before!.height, 0);
});
