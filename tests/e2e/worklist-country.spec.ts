import { expect, test } from "@playwright/test";

test("worklist country filter only uses this page and keeps paging available on empty matches", async ({ page }) => {
  const requests: string[] = [];
  const unexpected: string[] = [];
  const task = (id: string, company: string, country: string) => ({
    id, firstName: "Sam", subject: "Follow up", owner: "daniel", company, country, kind: "followup",
    type: "CALL", due: "2026-12-14T08:00:00Z", phone: "+966500000000", email: "test@example.invalid",
  });
  await page.route("**/api/**", route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    if (request.method() !== "GET") {
      unexpected.push(pathname);
      return route.fulfill({ status: 403, json: {} });
    }
    if (pathname === "/api/workspace/session") return route.fulfill({ json: { actor: "daniel", demo: false, ai: false } });
    if (pathname === "/api/workspace/requests") return route.fulfill({ json: { items: [] } });
    if (pathname === "/api/workspace/tasks") {
      const after = searchParams.get("after");
      requests.push(after ?? "first");
      const tasks = after ? [task("104", "Palm Studio", "UAE")] :
        [task("100", "Cedar Lab", "KSA"), task("101", "Olive Works", "Saudi Arabia"), task("102", "Hill Office", "Egypt")];
      return route.fulfill({ json: { tasks, owner: "daniel", after: after ? null : "3", total: 4 } });
    }
    return route.fulfill({ status: 503, json: {} });
  });
  await page.goto("/?rep=daniel");
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.getByRole("button", { name: "Worklist", exact: true }).click();
  const country = page.getByRole("combobox", { name: "Country on this page" });
  await expect(page.getByText("3 of 3 shown")).toBeVisible();
  await country.selectOption({ label: "Saudi Arabia" });
  await expect(page.getByText("2 of 3 shown")).toBeVisible();
  await expect(page.getByRole("button", { name: /Cedar Lab/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Olive Works/ })).toBeVisible();
  if (process.env.SDR_BRIEF_IMAGE) await page.screenshot({ path: process.env.SDR_BRIEF_IMAGE + "worklist-country.png" });
  await country.selectOption({ label: "Egypt" });
  await expect(page.getByText("1 of 3 shown")).toBeVisible();
  await country.selectOption({ label: "UAE" });
  await expect(page.getByText("No matching tasks on this page.", { exact: false })).toBeVisible();
  expect(requests).toEqual(["first"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("button", { name: /Palm Studio/ })).toBeVisible();
  await expect(country).toHaveValue("United Arab Emirates");
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  await page.getByRole("button", { name: "Clear country filter" }).click();
  await expect(country).toHaveValue("");
  await expect(page.getByText("3 of 3 shown")).toBeVisible();
  expect(requests).toEqual(["first", "3", "first"]);
  expect(unexpected).toEqual([]);
});
