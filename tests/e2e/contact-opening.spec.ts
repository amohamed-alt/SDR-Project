import { expect, test, type Page } from "@playwright/test";

async function openContact(page: Page) {
  const task = {
    id: "123", contactId:"41",companyId:"52",status:"NOT_STARTED",firstName: "Jordan", subject: "Follow up with the recruiting team", owner: "daniel",
    company: "Example Group", country: "Saudi Arabia", type: "CALL", due: "2026-12-14T09:00:00Z",
    phone: "+966500000000", email: "test@example.invalid", linkedin: "https://www.linkedin.com/in/example-test/",
    whatsappOptIn: true, assignedByAbdullah: false, kind: "followup",
  };
  const calls: unknown[] = [];
  const unexpected: string[] = [];
  await page.route("**/api/**", route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === "GET") {
      if (path === "/api/google/gmail") return route.fulfill({json:{configured:true,connected:false,email:"demo@bayt.net"}});
      if (path === "/api/workspace/session") return route.fulfill({ json: { actor: "daniel", demo: false, ai: true } });
      if (path === "/api/workspace/requests") return route.fulfill({ json: { items: [] } });
      if (path === "/api/workspace/tasks") return route.fulfill({ json: {
        owner: "daniel", total: 2, after: null,
        tasks: [task, { ...task, id: "456", company: "Second Office", firstName: "Sam" }],
      } });
      return route.fulfill({ status: 503, json: {} });
    }
    if (path === "/api/google/gmail" && req.postDataJSON()?.action==="verify")
      return route.fulfill({json:{result:"ok",checkedAt:Date.now(),expiresAt:Date.now()+60_000}});
    if (path === "/api/workspace/draft" && req.method() === "POST") {
      calls.push(req.postDataJSON());
      const body = "Hi Jordan, Daniel here from Evalufy. Would you like an example?";
      const draft = { call: body, whatsapp: body, linkedin: body, email: body, subject: "Hiring" };
      if (calls.length === 1) return route.fulfill({ json: {
        draft, local: false, localChannels: ["linkedin"], newsStatus: "found",
        source: { kind: "hiring", title: "Opening a new office", url: "https://example.invalid/news", date: "2026-12-08" },
      } });
      return route.fulfill({ json: { draft, local: calls.length === 2, source: null } });
    }
    unexpected.push(path);
    return route.fulfill({ status: 403, json: {} });
  });
  await page.goto("/?rep=daniel");
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.getByRole("button", { name: "Worklist", exact: true }).click();
  const draft = page.getByLabel("Draft", { exact: true });
  await expect(draft).toBeVisible();
  const name = page.getByLabel("Recipient first name", { exact: true });
  const opening = page.getByLabel("Personal opening", { exact: true });
  await expect(opening).toBeHidden();
  await page.getByText("Personalize", { exact: true }).click();
  const step = (name: string) => page.getByRole("list", { name: "Outreach sequence" }).getByRole("button", { name, exact: true });
  return { draft, name, opening, step, calls, unexpected };
}

test("a local detail follows the editable body across channels, without leaking to other languages or tasks", async ({ page }) => {
  const { draft, name, opening, step, calls, unexpected } = await openContact(page);
  await name.fill("Jamie");
  await opening.fill("Thanks for sharing your graduate hiring plans.");
  const sentence = "Thanks for sharing your graduate hiring plans.";
  for (const channel of ["Call", "WhatsApp", "LinkedIn", "Email"]) {
    await step(channel).click();
    const text = await draft.inputValue();
    expect(text).toMatch(/^Hi Jamie,/);
    expect(text.split(sentence)).toHaveLength(2);
    if (channel === "Email" || channel === "WhatsApp") {
      if (channel==="Email") await page.getByRole("button",{name:"Verify email",exact:true}).click();
      const link = await page.getByRole("link", { name: channel==="Email"?"Open Gmail":"Open WhatsApp" }).getAttribute("href");
      expect(new URL(link!).searchParams.get(channel === "Email" ? "body" : "text")).toBe(text);
    }
  }
  const before = await draft.inputValue();
  await draft.fill(before + "\nOne extra line.");
  await opening.fill("Thanks for walking me through your hiring plans.");
  await expect(draft).toHaveValue(before.replace(sentence, "Thanks for walking me through your hiring plans.") + "\nOne extra line.");
  if (process.env.SDR_BRIEF_IMAGE) await page.screenshot({ path: process.env.SDR_BRIEF_IMAGE + "personalize.png" });
  const languages = page.getByRole("group", { name: "Draft language" });
  await languages.getByRole("button", { name: "Arabic" }).click();
  await expect(opening).toHaveValue("");
  await name.fill("جود");
  await opening.fill("شكرًا على وقتك في اللقاء الأخير.");
  await expect(draft).toHaveValue(/جود،\s+شكرًا على وقتك في اللقاء الأخير\./);
  await expect(draft).not.toHaveValue(/Jamie|Thanks/);
  await languages.getByRole("button", { name: "English" }).click();
  await expect(draft).toHaveValue(/One extra line\.$/);
  await page.getByRole("button", { name: /Second Office/ }).click();
  await expect(draft).not.toHaveValue(/Jamie|Thanks|One extra line/);
  expect(calls).toEqual([]);
  expect(unexpected).toEqual([]);
});

test("rejects links, contacts, multiple sentences and language mismatches in personal fields", async ({ page }) => {
  const { draft, name, opening, calls } = await openContact(page);
  const original = await draft.inputValue();
  for (const text of ["See https://example.invalid", "Email me@sample.invalid", "Call 123 456 789", "Hello. Two.", "لقاء الأمس"]) {
    await opening.fill(text);
    await expect(opening).toHaveAttribute("aria-invalid", "true");
    await expect(draft).toHaveValue(original);
  }
  await name.fill("سعود");
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(draft).toHaveValue(original);
  expect(calls).toEqual([]);
});

test("generation omits local details, protects manual edits and clears stale news evidence", async ({ page }) => {
  const { draft, name, opening, step, calls, unexpected } = await openContact(page);
  await name.fill("Jamie");
  await opening.fill("Thanks for visiting our stand.");
  const edited = await draft.inputValue() + "\nKeep this sentence.";
  await draft.fill(edited);
  const research = page.getByRole("button", { name: "Find news & draft" });
  await research.click();
  await page.getByRole("button", { name: "Keep edits" }).click();
  expect(calls).toEqual([]);
  await expect(draft).toHaveValue(edited);
  await research.click();
  await page.getByRole("button", { name: "Replace drafts" }).click();
  await expect(page.getByRole("link", { name: "Opening a new office" })).toBeVisible();
  await expect(draft).toHaveValue(/Hi Jamie, Daniel here from Evalufy\. Thanks for visiting our stand\./);
  await step("LinkedIn").click();
  await expect(page.getByText("Local draft · review the details")).toBeVisible();
  await expect(page.getByRole("link", { name: "Opening a new office" })).toHaveCount(0);
  await step("Call").click();
  await expect(page.getByRole("link", { name: "Opening a new office" })).toBeVisible();
  await research.click();
  await expect(page.getByText("Local draft · review the details")).toBeVisible();
  await expect(page.getByRole("link", { name: "Opening a new office" })).toHaveCount(0);
  await page.getByRole("button", { name: "AI draft", exact: true }).click();
  await expect(page.getByText("AI draft · no news used")).toBeVisible();
  expect(calls).toEqual([true, true, false].map(research => ({ taskId: "123", lang: "en", research })));
  expect(unexpected).toEqual([]);
});
