import { expect, test } from "@playwright/test";

test("the outreach scheduler previews both calendars, waits for confirmation and resets for the next task", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
  const first = {
    owner: "marita", id: "101", contactId: "201", companyId: "301", company: "Cedar Club", firstName: "Amal",
    country: "Saudi Arabia", title: "Recruiter", type: "CALL", kind: "new", subject: "New account",
    status: "NOT_STARTED", priority: "MEDIUM", insights: true, due: "2026-12-15T08:30:00Z",
    email: "amal@example.org", phone: "+966500000000", doNotContact: false, emailOptOut: false, managedNew: true,
  };
  const second = { ...first, id: "102", contactId: "202", companyId: "302", company: "Valley Medical", firstName: "Salma",
    trials: { replied: true, attempts: 1, evidence: { value: "meeting", channel: "email", revision: 1 } },
    email: "salma@example.org", phone: "+966500000001", due: "2026-12-15T09:30:00Z" };
  const third = { ...first, id: "103", contactId: "203", companyId: "303", company: "Zenith", firstName: "Zaid",
    email: "zaid@example.org", phone: "+966500000002", due: "2026-12-15T09:45:00Z", emailOptOut: true };
  const sales = { id: "76369995", name: "Sales One", email: "sales@talentera.com", secondaryEmail: "sales@bayt.net" };
  const email = "rep@talentera.com", bassamEmail = "bassam@talentera.com";
  const bookings: unknown[] = [];
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/**", async route => {
    const req = route.request(), url = new URL(req.url());
    const send = (json: object) => route.fulfill({ json });
    switch (url.pathname) {
      case "/api/workspace/session": return send({ actor: first.owner, ai: false, demo: false });
      case "/api/workspace/tasks":
        expect(req.method()).toBe("GET");
        return send({ owner: first.owner, tasks: [first, second, third], total: 3, after: null });
      case "/api/google/status":
        expect(url.searchParams.get("organizer")).toBe(first.owner);
        return send({ configured: true, connected: true, organizerId: first.owner, expectedEmail: email, email,
          timeZone: "Asia/Riyadh", bassamEmail, salesOwners: [sales] });
      case "/api/google/availability":
        expect(req.postDataJSON()).toMatchObject({ taskId: first.id, organizerId: first.owner, salesOwnerId: sales.id,
          secondaryEmail: sales.secondaryEmail, salesHostBooking: true, includeOrganizerAsAttendee: true });
        return send({ status: "available", canHost: true, hostStatus: "available", salesStatus: "available",
          secondaryStatus: "available", salesOwner: sales, message: "All calendars are free." });
      case "/api/google/meetings":
        bookings.push(req.postDataJSON());
        await pending;
        return send({ success: true, hubspotMeetingId: "99", calendarUrl: "https://calendar.google.com/",
          hubspotContactUrl: "https://app.hubspot.com/" });
      default: return send({ items: [] });
    }
  });
  await page.goto("/worklist");
  await page.getByRole("button", { name: "View Amal", exact: true }).click();
  await page.getByRole("button", { name: "Start call", exact: true }).click();
  const outreach = page.getByRole("dialog", { name: "Outreach for Amal" });
  const trigger = outreach.getByRole("button", { name: "Schedule meeting" });
  const meeting = page.getByRole("dialog", { name: "Schedule meeting", exact: true });
  const guests = meeting.getByRole("region", { name: "Meeting guests" });
  await trigger.click();
  await expect(guests).toContainText(first.email);
  await expect(meeting.getByLabel("Meeting title")).toHaveValue("Talentera × Cedar Club");
  await page.keyboard.press("Escape");
  await expect(meeting).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await meeting.getByLabel(/Sales host/).selectOption(sales.id);
  await meeting.getByLabel("Start time").fill("15:00");
  await meeting.getByRole("button", { name: "Check availability & preview" }).click();
  await expect(meeting.getByRole("status").filter({ hasText: "Invitations to" }))
    .toContainText([first.email, bassamEmail, email].join(", "));
  expect(bookings).toHaveLength(0);
  const close = meeting.getByRole("button", { name: "Close scheduler" });
  try {
    await meeting.getByRole("button", { name: "Send invitations & log in HubSpot" }).click();
    await expect(close).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(meeting).toBeVisible();
  } finally {
    release();
  }
  await expect(meeting.getByText("Invitations sent · Logged in HubSpot")).toBeVisible();
  expect(bookings).toHaveLength(1);
  expect(bookings[0]).toMatchObject({ organizerId: first.owner, salesOwnerId: sales.id, taskId: first.id,
    contactIds: [first.contactId], salesHostBooking: true, includeOrganizerAsAttendee: true,
    reviewed: { invitationConfirmed: true, companyId: first.companyId, contactEmail: first.email,
      salesEmail: sales.email, secondaryEmail: sales.secondaryEmail, organizerEmail: email, bassamEmail } });
  await close.click();
  await outreach.getByRole("button", { name: "Next task", exact: true }).click();
  const optedOut = page.getByRole("dialog", { name: "Outreach for Zaid" });
  await expect(optedOut.getByRole("button", { name: "Schedule meeting" })).toBeDisabled();
  await optedOut.getByRole("button", { name: "Next task", exact: true }).click();
  const next = page.getByRole("dialog", { name: "Outreach for Salma" });
  await expect(next.getByText(/Meeting requested/)).toBeVisible();
  await next.getByRole("button", { name: "Schedule meeting" }).click();
  await expect(guests).toContainText(second.email);
  await expect(guests).not.toContainText(first.email);
  await expect(meeting.getByLabel("Meeting title")).toHaveValue("Talentera × Valley Medical");
  await expect(meeting.getByLabel("Start time")).toHaveValue("");
  await expect(meeting.getByRole("button", { name: "Send invitations & log in HubSpot" })).toHaveCount(0);
  await close.click();
  expect(bookings).toHaveLength(1);
});
