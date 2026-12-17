import { expect, test } from "@playwright/test";

const salesOwner = {
  id: "76369995", name: "Sample host", email: "sales@talentera.com", secondaryEmail: "sales@bayt.net",
};
const message = "Both host calendars are free.";

for (const [rep, expectedEmail] of [
  ["daniel", "test-daniel@bayt.net"],
  ["marita", "test-marita@talentera.com"],
] as const) {
  test("Abdullah checks both host calendars in " + rep + "’s live contact review without a connected rep calendar", async ({ page }) => {
    const posts: string[] = [];
    await page.route("**/api/**", route => {
      const request = route.request();
      const url = new URL(request.url());
      const reply = (json: unknown) => route.fulfill({ json });
      if (request.method() !== "GET") posts.push(request.method() + " " + url.pathname);
      if (url.pathname === "/api/workspace/session") return reply({
        actor: "manager", managerName: "Abdullah", demo: false, ai: false, pinsPaused: true,
        access: { daniel: true, marita: true },
      });
      if (url.pathname === "/api/workspace/tasks") return reply({ owner: rep, tasks: [], total: 0, after: null });
      if (url.pathname === "/api/google/status") {
        expect(url.searchParams.get("organizer")).toBe(rep);
        return reply({
          organizerId: rep, configured: true, connected: false, expectedEmail, timeZone: "Asia/Riyadh",
          salesOwners: [salesOwner], bassamEmail: "bassam@talentera.com",
        });
      }
      if (url.pathname === "/api/google/availability") {
        expect(request.headers()).toMatchObject({ "x-workspace-owner": rep, "x-workspace-mode": "live" });
        expect(request.postDataJSON()).toMatchObject({
          hostOnly: true, organizerId: rep, salesOwnerId: salesOwner.id, time: "15:00",
          secondaryEmail: salesOwner.secondaryEmail,
        });
        return reply({
          status: "available", hostOnly: true, hostStatus: "skipped", salesStatus: "available",
          secondaryStatus: "available", salesOwner, canHost: false, message,
        });
      }
      if (request.method() !== "GET") return route.abort();
      return reply({ items: [], dailyActivities: [], status: "unavailable", enabled: false });
    });
    await page.goto("/?signin=manager&rep=" + rep + "&screen=outreach&review=contact");
    await expect(page.getByRole("region", { name: "Manager controls" })).toContainText("Live");
    await page.getByRole("button", { name: "Scheduler", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Scheduler settings" });
    await expect(dialog).toContainText(expectedEmail);
    await expect(dialog.getByRole("link", { name: /Connect Google/ })).toHaveCount(0);
    await dialog.getByLabel(/Sales host/).selectOption(salesOwner.id);
    await dialog.getByLabel("Start time").fill("15:00");
    const check = dialog.getByRole("button", { name: "Check availability", exact: true });
    for (const invitation of [false, true]) {
      if (invitation) {
        await dialog.getByRole("button", { name: "New invitation" }).click();
        await expect(dialog.getByLabel("Guest emails")).toHaveValue("");
        await expect(dialog.getByText(message)).toHaveCount(0);
      }
      await expect(check).toBeEnabled();
      await check.click();
      await expect(dialog.getByText(message)).toBeVisible();
      await expect(dialog.getByRole("button", { name: /^Send invitations/ })).toHaveCount(0);
    }
    expect(posts).toEqual(["POST /api/google/availability", "POST /api/google/availability"]);
  });
}
