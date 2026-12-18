import { expect, test, type Page } from "@playwright/test";

const saudiDraft = {
  call:"هلا جوردن، معك دانيال من إيفاليوفاي. كيف تقارنون المرشحين قبل المقابلة؟",
  subject:"موقف قصير لمرشحي خدمة العملاء",
  email:"هلا جوردن،\n\nإذا وصل طلبين في نفس الوقت، كيف يختار مرشح خدمة العملاء الأولوية؟\n\nدانيال\nإيفاليوفاي",
  whatsapp:"السلام عليكم جوردن، معك دانيال من إيفاليوفاي. يناسبك أرسل لك مثال على تقييم الأولويات قبل المقابلة؟",
  linkedin:"هلا جوردن، عندي مثال قصير لتقييم أولويات مرشحي خدمة العملاء. ودّك تشوفه؟",
};

async function openContact(page: Page, language: "en" | "default" = "en") {
  const task = {
    id: "123", contactId:"41",companyId:"52",status:"NOT_STARTED",firstName: "Jordan", subject: "Follow up with the recruiting team", owner: "daniel",
    company: "Example Group", country: "Saudi Arabia", type: "CALL", due: new Date(Date.now()-3600000).toISOString(), domain:"example.org", doNotContact:false,
    phone: "+966500000000", email: "test@example.invalid", linkedin: "https://www.linkedin.com/in/example-test/",
    whatsappOptIn: true, assignedByAbdullah: false, kind: "followup",
  };
  const calls: unknown[] = [];
  const unexpected: string[] = [];
  await page.context().route(/^https:\/\/wa\.me\//,r=>r.fulfill({body:"Mock chat"}));
  await page.route("**/api/**", route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === "GET") {
      if (path === "/api/google/gmail") return route.fulfill({json:{configured:true,connected:false,email:"demo@bayt.net"}});
      if (path === "/api/workspace/session") return route.fulfill({ json: { actor: "daniel", demo: false, ai: true } });
      if (path === "/api/workspace/requests") return route.fulfill({ json: { items: [] } });
      if (path === "/api/workspace/tasks") return route.fulfill({ json: {
        owner: "daniel", total: 2, after: null,
        tasks: [task, { ...task, id: "456", contactId:"42", company: "Second Office", firstName: "Sam" }],
      } });
      return route.fulfill({ status: 503, json: {} });
    }
    if (path === "/api/workspace/handoff" && req.postDataJSON()?.channel==="whatsapp")
      return route.fulfill({json:{handoff:"mock-open",expiresAt:Date.now()+300000}});
    if (path === "/api/google/gmail" && req.postDataJSON()?.action==="verify")
      return route.fulfill({json:{result:"ok",checkedAt:Date.now(),expiresAt:Date.now()+60_000}});
    if (path === "/api/workspace/draft" && req.method() === "POST") {
      calls.push(req.postDataJSON());
      if(language==="default")return route.fulfill({json:{draft:saudiDraft,local:false,source:null}});
      const body = "Hi Jordan, Daniel here from Evalufy. Would you like an example?";
      const draft = { call: body, whatsapp: body, linkedin: body, email: body, subject: "Hiring" };
      if (calls.length === 1) return route.fulfill({ json: {
        draft, local: false, localChannels: ["linkedin"], newsStatus: "found",
        source: { kind: "hiring", title: "Opening a new office", url: "https://example.org/news", date: "2026-12-08" },
      } });
      return route.fulfill({ json: { draft, local: calls.length === 2, source: null } });
    }
    unexpected.push(path);
    return route.fulfill({ status: 403, json: {} });
  });
  await page.setViewportSize({width:1440,height:900});
  await page.goto("/worklist?rep=daniel");
  await page.getByRole("button",{name:"View Jordan",exact:true}).click();
  await page.getByRole("button",{name:"Start call",exact:true}).click();
  const draft = page.getByLabel("Draft", { exact: true });
  await expect(draft).toBeVisible();
  if(language==="default") await page.getByRole("group", {name:"Draft language"}).getByRole("button",{name:"العربية"}).click();
  const name = page.getByLabel("Recipient first name", { exact: true });
  const opening = page.getByLabel("Personal opening", { exact: true });
  await expect(opening).toBeHidden();
  await page.getByText("Personalize", { exact: true }).click();
  const step = (name: string) => page.getByRole("group", { name: "Outreach channel" }).getByRole("button", { name, exact: true });
  return { draft, name, opening, step, calls, unexpected };
}

async function verifyWhatsAppTarget(page:Page){
  const popup=page.waitForEvent("popup");
  await page.getByRole("button",{name:"Open WhatsApp",exact:true}).click();
  const tab=await popup;
  await tab.waitForURL(/^https:\/\/wa\.me\//);
  const target=new URL(tab.url());
  await tab.close();
  await page.getByRole("button",{name:"Not sent",exact:true}).click();
  return target;
}

test("a Saudi task uses one Arabic draft set across written channels and keeps the destination fixed",async({page})=>{
  const {draft,step,calls,unexpected}=await openContact(page,"default");
  expect(calls).toEqual([]);
  await step("Email").click();
  await expect(draft).toHaveAttribute("lang","ar");
  await page.getByRole("button",{name:"AI draft",exact:true}).click();
  await expect(draft).toHaveValue(saudiDraft.email);
  await expect(page.getByLabel("Subject",{exact:true})).toHaveValue(saudiDraft.subject);
  await expect(page.getByRole("link",{name:"Open Gmail"})).toHaveCount(0);
  await page.getByRole("button",{name:"Verify email",exact:true}).click();
  const compose=page.getByRole("link",{name:"Open Gmail"});
  await expect(compose).toBeVisible();
  const url=new URL((await compose.getAttribute("href"))!);
  expect(url.origin).toBe("https://mail.google.com");
  expect(url.searchParams.get("to")).toBe("test@example.invalid");
  expect(url.searchParams.get("authuser")).toBe("demo@bayt.net");
  expect(url.searchParams.get("su")).toBe(saudiDraft.subject);
  expect(url.searchParams.get("body")).toBe(saudiDraft.email);
  await step("WhatsApp").click();
  await expect(draft).toHaveValue(saudiDraft.whatsapp);
  const target=await verifyWhatsAppTarget(page);
  expect(target.origin+target.pathname).toBe("https://wa.me/966500000000");
  expect(target.searchParams.get("text")).toBe(saudiDraft.whatsapp);
  await step("LinkedIn").click();
  await expect(draft).toHaveValue(saudiDraft.linkedin);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({taskId:"123",lang:"ar"});
  expect(unexpected).toEqual([]);
});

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
      const target=channel==="Email"
        ? new URL((await page.getByRole("link",{name:"Open Gmail"}).getAttribute("href"))!)
        : await verifyWhatsAppTarget(page);
      expect(target.searchParams.get(channel === "Email" ? "body" : "text")).toBe(text);
      expect(channel==="Email"?target.searchParams.get("to"):target.pathname).toBe(channel==="Email"?"test@example.invalid":"/966500000000");
    }
  }
  const before = await draft.inputValue();
  await draft.fill(before + "\nOne extra line.");
  // Closing the WhatsApp confirmation remounts the editor with its details folded.
  await page.locator("summary").filter({hasText:/^Personalize/}).click();
  await expect(opening).toHaveValue(sentence);
  await opening.fill("Thanks for walking me through your hiring plans.");
  await expect(draft).toHaveValue(before.replace(sentence, "Thanks for walking me through your hiring plans.") + "\nOne extra line.");
  if (process.env.SDR_BRIEF_IMAGE) await page.screenshot({ path: process.env.SDR_BRIEF_IMAGE + "personalize.png" });
  const languages = page.getByRole("group", { name: "Draft language" });
  // Set up the Arabic opening before entering a written channel, just as for English.
  await step("Call").click();
  await languages.getByRole("button", { name: "العربية" }).click();
  await expect(opening).toHaveValue("");
  await name.fill("جود");
  await opening.fill("شكرًا على وقتك في اللقاء الأخير.");
  await step("Email").click();
  await expect(draft).toHaveValue(/جود،\s+شكرًا على وقتك في اللقاء الأخير\./);
  await expect(draft).not.toHaveValue(/Jamie|Thanks/);
  await languages.getByRole("button", { name: "English" }).click();
  await expect(draft).toHaveValue(/One extra line\.$/);
  const close = page.getByRole("button",{name:"Close outreach"});
  page.once("dialog",async dialog=>{expect(dialog.message()).toContain("unsaved draft edits");await dialog.dismiss()});
  await close.click();
  await expect(draft).toHaveValue(/One extra line\.$/);
  page.once("dialog",async dialog=>dialog.accept());
  await close.click();
  await page.getByRole("button",{name:"View Sam",exact:true}).click();
  await page.getByRole("button",{name:"Start call",exact:true}).click();
  await expect(page.getByRole("dialog",{name:"Outreach for Sam"})).toBeVisible();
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
  await expect(page.getByText("Local draft",{exact:true})).toBeVisible();
  await expect(page.getByRole("link", { name: "Opening a new office" })).toHaveCount(0);
  await step("Call").click();
  await expect(page.getByRole("link", { name: "Opening a new office" })).toBeVisible();
  await research.click();
  await expect(page.getByText("Local draft",{exact:true})).toBeVisible();
  await expect(page.getByRole("link", { name: "Opening a new office" })).toHaveCount(0);
  await page.getByRole("button", { name: "New angle", exact: true }).click();
  await expect(page.getByText("AI draft",{exact:true})).toBeVisible();
  expect(calls).toEqual([
    { taskId:"123", lang:"en", research:true, angle:0 },
    { taskId:"123", lang:"en", research:true, angle:0 },
    { taskId:"123", lang:"en", research:false, alternate:true },
  ]);
  expect(unexpected).toEqual([]);
});
