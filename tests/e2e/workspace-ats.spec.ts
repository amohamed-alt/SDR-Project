import { test, expect } from "@playwright/test";

test("the rep sees the linked company, requests one ATS lookup and gets a verified update without a Save step", async ({ page }) => {
  const ats = { vendor: "", status: "", careerUrl: "", evidenceUrl: "", linked: true };
  const task = { id: "17", companyId: "8", owner: "daniel", company: "Example", firstName: "Sam", subject: "Call",
    domain: "example.org", country: "Saudi Arabia", type: "CALL", phone: "+966500000001", due: "2026-12-01T12:00:00Z", ats };
  let lookups = 0;
  await page.route("**/api/workspace/**", route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (path.endsWith("/session")) return route.fulfill({ json: { actor: task.owner, ai: true } });
    if (path.endsWith("/tasks")) return route.fulfill({ json: { tasks: [task], owner: task.owner, total: 1 } });
    if (path.endsWith("/ats")) {
      lookups++;
      expect(req.method()).toBe("POST");
      expect(req.postDataJSON()).toEqual({ taskId: task.id, companyId: task.companyId, action: "search" });
      return route.fulfill({ json: {
        status: "saved", result: { reason: "Official careers page links to Lever." },
        info: { ...ats, vendor: "Lever", careerUrl: "https://example.org/careers", evidenceUrl: "https://jobs.lever.co/example" },
      } });
    }
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.getByRole("button", { name: "Worklist", exact: true }).click();
  const panel = page.getByRole("region", { name: "Company hiring tools" });
  await expect(panel).toContainText("auto-save");
  expect(lookups).toBe(0);
  await panel.getByRole("button", { name: "Search ATS" }).click();
  await expect(panel).toContainText("Saved and verified in HubSpot.");
  await expect(panel.getByRole("link", { name: "Careers" })).toHaveAttribute("href", "https://example.org/careers");
  await expect(panel.getByRole("link", { name: "Evidence" })).toHaveAttribute("href", "https://jobs.lever.co/example");
  await expect(panel.getByRole("button")).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 810 });
  await expect(panel.getByRole("link", { name: "Careers" })).toBeVisible();
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(lookups).toBe(1);
});
