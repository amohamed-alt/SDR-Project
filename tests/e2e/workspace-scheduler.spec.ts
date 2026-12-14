import { expect, test } from "@playwright/test";

test("scheduler checks both calendars, previews the exact guest and books only after explicit review", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const task = {
    id: "77", owner: "daniel", contactId: "21", email: "prospect@example.org", status: "NOT_STARTED",
    firstName: "Amir", company: "Practice", subject: "Follow up", country: "UAE", type: "EMAIL",
    due: "2026-12-12T08:00:00Z", phone: "", linkedin: "", kind: "followup",
  };
  const sales = { id: "76369995", name: "Sales One", email: "sales@talentera.com", secondaryEmail: "sales@bayt.net" };
  const email = "test@bayt.net";
  let busy = true, bookings = 0;
  await page.route("**/api/workspace/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/session")) return route.fulfill({ json: { actor: "daniel", ai: false, demo: false } });
    if (path.endsWith("/tasks")) return route.fulfill({ json: { tasks: [task], total: 1, after: null, owner: "daniel" } });
    return route.fulfill({ json: { items: [] } });
  });
  await page.route("**/api/google/**", route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/gmail")) {
      return route.fulfill({ json: { configured: true, connected: false, delegated: false, canSend: false, email } });
    }
    if (url.pathname.endsWith("/status")) {
      expect(url.searchParams.get("organizer")).toBe("daniel");
      return route.fulfill({ json: {
        organizerId: "daniel", configured: true, connected: true, expectedEmail: email, email,
        timeZone: "Asia/Riyadh", salesOwners: [sales],
      } });
    }
    if (url.pathname.endsWith("/availability")) {
      expect(route.request().postDataJSON()).toMatchObject({ organizerId: "daniel", salesOwnerId: sales.id, durationMinutes: 45, secondaryEmail: sales.secondaryEmail });
      return route.fulfill({ json: {
        hostStatus: "available", salesStatus: "available", secondaryStatus: busy ? "busy" : "available", salesOwner: sales,
        status: busy ? "busy" : "available", message: busy ? "Bayt calendar is busy." : "All calendars are free.",
      } });
    }
    if (url.pathname.endsWith("/meetings")) {
      expect(route.request().postDataJSON()).toMatchObject({
        organizerId: "daniel", salesOwnerId: sales.id, durationMinutes: 45, taskId: task.id, contactIds: [task.contactId],
        reviewed: { invitationConfirmed: true, contactEmail: task.email, organizerEmail: email, salesEmail: sales.email, secondaryEmail: sales.secondaryEmail },
      });
      bookings++;
      return route.fulfill({ json: {
        success: true, hubspotMeetingId: "99", calendarUrl: "https://calendar.google.com/", hubspotContactUrl: "https://app.hubspot.com/",
      } });
    }
    return route.abort();
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Scheduler", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/Sales host/).selectOption(sales.id);
  await dialog.getByLabel("Duration").selectOption("45");
  await dialog.getByRole("button", { name: "Save host & duration" }).click();
  await expect(dialog.getByText("Saved in this browser.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close scheduler" }).click();
  await page.getByRole("button", { name: "Worklist", exact: true }).click();
  const gmail = page.getByRole("link", { name: "Open Gmail" });
  await expect(gmail).toHaveAttribute("href", /^https:\/\/mail\.google\.com/);
  const href = new URL((await gmail.getAttribute("href"))!);
  expect(href.searchParams.get("to")).toBe(task.email);
  expect(href.searchParams.get("authuser")).toBe(email);
  await page.getByRole("button", { name: "Schedule meeting", exact: true }).click();
  await expect(dialog.getByLabel(/Sales host/)).toHaveValue(sales.id);
  await dialog.getByLabel("Start time").fill("15:00");
  const check = dialog.getByRole("button", { name: "Check availability & preview" });
  const send = dialog.getByRole("button", { name: "Send invitations & log in HubSpot" });
  await check.click();
  await expect(dialog.getByText("Bayt calendar is busy.")).toBeVisible();
  await expect(dialog.getByText(/Second calendar · sales@bayt.net/)).toBeVisible();
  await expect(send).toHaveCount(0);
  busy = false;
  await check.click();
  await expect(send).toBeVisible();
  await dialog.getByLabel("Meeting title").fill("New subject");
  await expect(send).toHaveCount(0);
  await check.click();
  await expect(send).toBeVisible();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(bookings).toBe(0);
  await send.click();
  await expect(dialog.getByText(/Invitations sent/)).toBeVisible();
  expect(bookings).toBe(1);
});
