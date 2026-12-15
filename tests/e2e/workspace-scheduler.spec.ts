import { expect, test } from "@playwright/test";

const bassamEmail = "bassam@talentera.com";

test("scheduler checks both calendars, previews the exact guest and books only after explicit review", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const task = {
    id: "77", owner: "daniel", contactId: "21", companyId: "42", email: "prospect@example.org", status: "NOT_STARTED",
    firstName: "Amir", company: "Practice", subject: "Follow up", country: "UAE", type: "EMAIL",
    due: "2026-12-12T08:00:00Z", phone: "", linkedin: "", kind: "followup",
  };
  const sales = { id: "76369995", name: "Sales One", email: "sales@talentera.com", secondaryEmail: "sales@bayt.net" };
  const email = "test@bayt.net";
  let busy = true, canHost = false, bookings = 0, existing=false;
  const guestEmails = ["hr@example.org", "ceo@example.org"];
  await page.route("**/api/**", route => route.fulfill({ json: { items: [] } }));
  await page.route("**/api/workspace/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/session")) return route.fulfill({ json: { actor: "daniel", ai: false, demo: false } });
    if (path.endsWith("/tasks")) return route.fulfill({ json: { tasks: [task], total: 1, after: null, owner: "daniel" } });
    return route.fulfill({ json: { items: [] } });
  });
  await page.route("**/api/google/**", route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/gmail")) {
      if (route.request().method()==="POST" && route.request().postDataJSON()?.action==="verify")
        return route.fulfill({json:{result:"ok",checkedAt:Date.now(),expiresAt:Date.now()+60_000}});
      return route.fulfill({ json: { configured: true, connected: false, delegated: false, canSend: false, email } });
    }
    if (url.pathname.endsWith("/status")) {
      expect(url.searchParams.get("organizer")).toBe("daniel");
      return route.fulfill({ json: {
        organizerId: "daniel", configured: true, connected: true, expectedEmail: email, email,
        timeZone: "Asia/Riyadh", bassamEmail, salesOwners: [sales],
      } });
    }
    if (url.pathname.endsWith("/availability")) {
      const body = route.request().postDataJSON();
      expect(body).toMatchObject({ taskId:task.id, organizerId: "daniel", salesOwnerId: sales.id, durationMinutes: 45,
        secondaryEmail: sales.secondaryEmail, salesHostBooking: true, includeOrganizerAsAttendee: expect.any(Boolean) });
      return route.fulfill({ json: {
        previousInvitation:existing?{key:"a".repeat(64),at:Date.parse("2026-12-15T11:00Z"),end:Date.parse("2026-12-18T10:30Z"),operator:"manager"}:undefined,
        canHost, hostStatus: body.includeOrganizerAsAttendee ? "available" : "skipped",
        salesStatus: "available", secondaryStatus: busy ? "busy" : "available", salesOwner: sales,
        status: busy ? "busy" : "available", message: busy ? "Bayt calendar is busy." : "All calendars are free.",
      } });
    }
    if (url.pathname.endsWith("/meetings")) {
      expect(route.request().postDataJSON()).toMatchObject({
        organizerId: "daniel", salesOwnerId: sales.id, durationMinutes: 45, taskId: task.id, contactIds: [task.contactId],
        salesHostBooking: true, includeOrganizerAsAttendee: false, guestEmails,
        reviewed: { previousInvitation:"a".repeat(64), invitationConfirmed: true, contactEmail: task.email, organizerEmail: email, salesEmail: sales.email,
          secondaryEmail: sales.secondaryEmail, bassamEmail, guestEmails, includeOrganizerAsAttendee: false },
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
  await page.getByRole("button",{name:"Verify email",exact:true}).click();
  await expect(gmail).toHaveAttribute("href", /^https:\/\/mail\.google\.com/);
  const href = new URL((await gmail.getAttribute("href"))!);
  expect(href.searchParams.get("to")).toBe(task.email);
  expect(href.searchParams.get("authuser")).toBe(email);
  await page.getByRole("button", { name: "Schedule meeting", exact: true }).click();
  await expect(dialog.getByLabel(/Sales host/)).toHaveValue(sales.id);
  const guests = dialog.getByRole("region", { name: "Meeting guests" });
  await expect(guests).toContainText("Always included · " + bassamEmail);
  await expect(guests.getByRole("button", { name: "Remove " + bassamEmail })).toHaveCount(0);
  const include = guests.getByRole("checkbox", { name: "Include me as a guest" });
  await expect(include).toBeChecked();
  await dialog.getByLabel("Start time").fill("15:00");
  const check = dialog.getByRole("button", { name: "Check availability & preview" });
  const send = dialog.getByRole("button", { name: "Send invitations & log in HubSpot" });
  await check.click();
  await expect(dialog.getByText("Bayt calendar is busy.")).toBeVisible();
  await expect(dialog.getByText(/Second calendar · sales@bayt.net/)).toBeVisible();
  await expect(send).toHaveCount(0);
  busy = false;
  await check.click();
  await expect(dialog.getByRole("alert")).toContainText("Make changes to events");
  await expect(send).toHaveCount(0);
  canHost = true;
  await check.click();
  await expect(send).toBeVisible();
  const review = dialog.getByRole("status").filter({ hasText: "Invitations to" });
  await expect(review).toContainText([task.email, bassamEmail, email].join(", "));
  await include.uncheck();
  await expect(send).toHaveCount(0);
  await check.click();
  await expect(review).not.toContainText(email);
  await expect(send).toBeVisible();
  const input = guests.getByLabel("Guest emails");
  await input.fill("wrong, hr@example.org");
  await expect(send).toHaveCount(0);
  await input.press("Enter");
  await expect(guests.getByRole("alert")).toContainText("Check this email address");
  await expect(guests.getByRole("listitem")).toHaveCount(0);
  await expect(check).toBeDisabled();
  await input.fill(["HR@example.org", "hr@example.org", task.email, bassamEmail, sales.email, sales.secondaryEmail, email, "ceo@example.org"].join(", "));
  await guests.getByRole("button", { name: "Add guests" }).click();
  await expect(guests.getByRole("alert")).toContainText("Skipped addresses");
  await expect(guests.getByRole("listitem")).toHaveCount(2);
  await check.click();
  await expect(review).toContainText([task.email, bassamEmail, ...guestEmails].join(", "));
  await expect(review).not.toContainText(email);
  await expect(send).toBeVisible();
  existing=true;
  await dialog.getByLabel("Meeting title").fill("New subject");
  await expect(send).toHaveCount(0);
  await check.click();
  await expect(send).toHaveCount(0);
  await expect(dialog.getByRole("alert").filter({hasText:"An invitation was already"})).toContainText(/already sent.*15 Dec.*manager.*18 Dec/);
  const another=dialog.getByRole("button",{name:"Send another invitation & log in HubSpot"});
  await expect(another).toBeVisible();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(bookings).toBe(0);
  await another.click();
  await expect(dialog.getByText(/Invitations sent/)).toBeVisible();
  expect(bookings).toBe(1);
});

test("New invitation needs a manual guest and keeps Bassam as host without a duplicate invite", async ({ page }) => {
  const sales = { id: "75863674", name: "Bassam Hamed", email: bassamEmail, secondaryEmail: "bassam@bayt.net" };
  const email = "test@talentera.com", guest = "guest@example.org";
  let bookings = 0;
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    const reply = (json: unknown) => route.fulfill({ json });
    if (path.endsWith("/session")) return reply({ actor: "marita", ai: false, demo: false });
    if (path.endsWith("/status")) return reply({ organizerId: "marita", configured: true, connected: true, email,
      expectedEmail: email, bassamEmail, timeZone: "Asia/Riyadh", salesOwners: [sales] });
    if (path.endsWith("/availability")) {
      expect(route.request().postDataJSON()).toMatchObject({ salesHostBooking: true, salesOwnerId: sales.id, includeOrganizerAsAttendee: true });
      return reply({ status: "available", canHost: true, message: "All calendars are free.", hostStatus: "available",
        salesStatus: "available", secondaryStatus: "available", salesOwner: sales });
    }
    if (path.endsWith("/meetings")) {
      const data = route.request().postDataJSON();
      expect(data).toMatchObject({ organizerId: "marita", salesOwnerId: sales.id, salesHostBooking: true,
        guestEmails: [guest], includeOrganizerAsAttendee: true,
        reviewed: { guestEmails: [guest], bassamEmail, salesEmail: bassamEmail, invitationConfirmed: true } });
      expect(data).not.toHaveProperty("taskId");
      expect(data).not.toHaveProperty("contactIds");
      expect(data.reviewed).not.toHaveProperty("contactEmail");
      bookings++;
      return reply({ success: true, hubspotMeetingId: "101", calendarUrl: "https://calendar.google.com/", hubspotContactUrl: "https://app.hubspot.com/" });
    }
    if (path.endsWith("/tasks")) return reply({ tasks: [], total: 0, after: null, owner: "marita" });
    return reply({ items: [], dailyActivities: [], status: "unavailable" });
  });
  await page.goto("/?signin=marita");
  await page.getByRole("button", { name: "Scheduler", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Scheduler settings" });
  await dialog.getByRole("button", { name: "New invitation" }).click();
  await dialog.getByLabel(/Sales host/).selectOption(sales.id);
  await dialog.getByLabel("Start time").fill("15:00");
  await expect(dialog.getByRole("region", { name: "Meeting guests" })).toContainText("Hosting · " + bassamEmail);
  const check = dialog.getByRole("button", { name: "Check availability & preview" });
  const send = dialog.getByRole("button", { name: "Send invitations & log in HubSpot" });
  const input = dialog.getByLabel("Guest emails");
  await expect(check).toBeDisabled();
  await input.fill(guest);
  await expect(check).toBeDisabled();
  await input.press("Enter");
  await check.click();
  await expect(send).toBeVisible();
  await dialog.getByRole("button", { name: "Remove " + guest }).click();
  await expect(send).toHaveCount(0);
  await expect(check).toBeDisabled();
  await input.fill(guest);
  await input.press("Enter");
  await check.click();
  const recipients = dialog.getByRole("status").locator("p").filter({ hasText: "Invitations to" });
  await expect(recipients).toHaveText("Invitations to · " + email + ", " + guest);
  expect(bookings).toBe(0);
  await send.click();
  await expect(dialog.getByText(/Invitations sent/)).toBeVisible();
  expect(bookings).toBe(1);
});
