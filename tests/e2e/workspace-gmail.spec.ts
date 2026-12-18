import { expect, test, type Page } from "@playwright/test";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const mailLinks = 'a[href^="mailto:"], a[href*="mail.google.com"]';
const account = (owner: string) => "mock-" + owner + (owner === "daniel" ? "@bayt.net" : "@talentera.com");
const task = {
  id: "101", contactId: "202", companyId: "303", status: "NOT_STARTED", type: "EMAIL",
  firstName: "Saud", company: "Practice", email: "mock@example.invalid", phone: "", linkedin: "",
  subject: "Outreach", country: "Saudi Arabia", kind: "new", due: "2026-12-14T08:00:00Z",
  doNotContact: false, emailOptOut: false, insights: true,
};

async function openEmail(page: Page) {
  await button(page, "View Saud").click();
  await button(page, "Write email").click();
  await expect(page.getByRole("dialog", { name: "Outreach for Saud" })).toBeVisible();
}

async function backToQueue(page: Page) {
  await button(page, "Back to queue").click();
  if ((page.viewportSize()?.width ?? 1440) < 1120) await button(page, "Close details").click();
}

async function workspace(page: Page, options: {
  receipt?: "review"|"uncertain"|"retry"|"logged";
  retryFailure?: boolean;
  actor?: "manager" | "daniel";
  connected?: boolean;
  delegated?: boolean;
  logged?: boolean;
  duplicate?: boolean;
  fail?: boolean;
  verification?: string;
  evalufy?: boolean;
  own?: boolean;
  talentera?: boolean;
} = {}) {
  const actor = options.actor ?? "manager";
  let connected = options.connected ?? true;
  let own = options.own;
  let receipt = options.receipt;
  const delegated = options.delegated ?? true;
  const sends: unknown[] = [];
  const checks: unknown[] = [], repairs:unknown[]=[];
  const reads: string[] = [];
  const deletes: string[] = [];
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const send = (json: unknown) => route.fulfill({ json });
    if (path.endsWith("/session")) return send({ actor, managerName: actor === "manager" ? "Abdullah" : undefined, demo: false, ai: false });
    if (path.endsWith("/tasks")) {
      const owner = url.searchParams.get("owner") || "daniel";
      return send({ tasks: [{ ...task, owner, mailReceipt:receipt }], owner, total: 1, after: null });
    }
    if (path === "/api/google/status") {
      const id = url.searchParams.get("organizer")!;
      return send({ organizerId: id, connected: true, configured: true, expectedEmail: account(id), email: account(id),
        timeZone: "Asia/Riyadh", salesOwners: [{ id: "115", name: "Test", email: "mock@bayt.net" }] });
    }
    if (path === "/api/google/gmail") {
      const owner = url.searchParams.get("organizer")!;
      const headers = request.headers();
      const managed=actor==="manager" && owner!=="abdullah";
      expect(headers["x-workspace-mode"]).toBe(managed ? "live" : undefined);
      expect(headers["x-workspace-owner"]).toBe(managed ? owner : undefined);
      const managerMailbox={configured:true,connected:!!own,delegated:false,email:account("abdullah"),canSend:!!own};
      if (request.method() === "GET") {
        reads.push(owner);
        if(owner==="abdullah") return send(managerMailbox);
        return send({ configured: true, connected, delegated, email: account(owner), canSend: connected && (actor !== "manager" || delegated),
          ...(managed && own!==undefined && {managerMailbox}),
          ...(options.talentera && {talenteraEmail:"daniel@talentera.com",primaryEmail:account(owner)}),
          ...(options.evalufy && {evalufyEmail:"test@evalufy.com",primaryEmail:account(owner)}) });
      }
      if (request.method() === "DELETE") {
        deletes.push(owner);
        if(owner==="abdullah")own=false;
        else connected = false;
        return send({ disconnected: true });
      }
      if (request.method() === "POST") {
        if (request.postDataJSON().action === "verify") {
          checks.push(request.postDataJSON());
          return send({result:options.verification || "ok",sync:"saved",checkedAt:Date.now(),expiresAt:Date.now()+3_600_000});
        }
        if(request.postDataJSON().action==="retryLog"){
          expect(request.postDataJSON()).toEqual({action:"retryLog",taskId:task.id,contactId:task.contactId,companyId:task.companyId});
          repairs.push(request.postDataJSON());
          if(options.retryFailure&&repairs.length===1)return route.fulfill({status:409,json:{}});
          receipt = "logged";
          return send({sent:true,logged:true,reused:true});
        }
        sends.push(request.postDataJSON());
        if (options.fail) return route.abort();
        receipt = options.logged === false ? "retry" : "logged";
        return send({ sent: true, logged: options.logged ?? true, reused: options.duplicate ?? false });
      }
    }
    return send({ items: [] });
  });
  await page.goto("/worklist?signin=" + actor + "&rep=daniel");
  if (actor === "manager") await button(page, "Open live worklist").click();
  if (!options.receipt) await openEmail(page);
  return { sends, reads, deletes, checks, repairs, connectedNow:()=>{connected=true;},ownConnected:()=>{own=true;} };
}

test("email setup in a task preserves the draft, requires opt-in and does not send or verify",async({page})=>{
  await page.setViewportSize({width:390,height:840});
  const {sends,checks,connectedNow}=await workspace(page,{actor:"daniel",connected:false,evalufy:true,talentera:true});
  const draft=page.getByLabel("Draft",{exact:true});
  await draft.fill("Keep my message while I connect");
  await button(page,"Set up Gmail").click();
  const setup=page.getByRole("region",{name:"Connect your Gmail"});
  const alt=setup.getByRole("link",{name:"Connect Evalufy Gmail"});
  await expect(alt).toHaveAttribute("target","_blank");
  await expect(alt).toHaveAttribute("href","/api/google/gmail/connect?organizer=daniel&account=evalufy&delegate=0");
  await expect(setup.getByRole("link",{name:"Connect Talentera Gmail"})).toHaveAttribute("href","/api/google/gmail/connect?organizer=daniel&account=talentera&delegate=0");
  await expect(setup.getByRole("link",{name:"Connect Gmail · Bayt"})).toHaveAttribute("href","/api/google/gmail/connect?organizer=daniel&delegate=0");
  const permission=setup.getByRole("checkbox",{name:/Allow Abdullah/});
  await expect(permission).not.toBeChecked();
  await permission.check();
  await expect(alt).toHaveAttribute("href","/api/google/gmail/connect?organizer=daniel&account=evalufy&delegate=1");
  expect(await setup.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  connectedNow();
  await button(page,"Check Gmail connection").click();
  await expect(button(page,"Review email")).toBeVisible();
  await expect(draft).toHaveValue("Keep my message while I connect");
  expect([sends,checks]).toEqual([[],[]]);
});

test("Abdullah can connect and review his own sender on an unconnected rep worklist",async({page})=>{
  await page.setViewportSize({width:390,height:845});
  const {ownConnected,sends,checks}=await workspace(page,{own:false,connected:false,delegated:false});
  const sender=page.getByRole("combobox",{name:"Email sender"});
  await expect(sender).toHaveValue("abdullah");
  const connect=page.getByRole("link",{name:"Connect my Gmail"});
  await expect(connect).toHaveAttribute("href","/api/google/gmail/connect?organizer=abdullah&delegate=0&worklist=daniel");
  await expect(connect).toHaveAttribute("target","_blank");
  await expect(page.getByRole("checkbox",{name:/allow Abdullah/i})).toHaveCount(0);
  await page.getByRole("group",{name:"Draft language"}).getByRole("button",{name:"English",exact:true}).click();
  const body="Hi Saud,\nWould a skills test help?\n\nDaniel\nEvalufy";
  const draft=page.getByLabel("Draft",{exact:true});
  await draft.fill(body);
  ownConnected();
  await button(page,"Check Gmail connection").click();
  await expect(button(page,"Review email")).toBeVisible();
  await expect(draft).toHaveValue(body);
  expect([sends,checks]).toEqual([[],[]]);
  await button(page,"Review email").click();
  const dialog=page.getByRole("dialog",{name:"Review email"});
  await expect(dialog).toContainText(account("abdullah"));
  await expect(dialog).toContainText(task.email);
  await expect(dialog).toContainText("Abdullah Evalufy");
  await expect(dialog).toContainText("MillionVerifier · Verified");
  expect(sends).toHaveLength(0);
  await button(page,"Send email").click();
  await expect(page.getByText(/Email sent from .*Logged in HubSpot/)).toBeVisible();
  expect(sends).toHaveLength(1);
  expect(sends[0]).toMatchObject({from:account("abdullah"),to:task.email,body:body.replace("Daniel","Abdullah")});
});

test("Abdullah chooses between his own address and a delegated rep, and disconnects only his mailbox",async({page})=>{
  const {deletes,sends}=await workspace(page,{own:true});
  const sender=page.getByRole("combobox",{name:"Email sender"});
  await expect(sender).toHaveValue("abdullah");
  await sender.selectOption("rep");
  await button(page,"Review email").click();
  const review=page.getByRole("dialog",{name:"Review email"});
  await expect(review).toContainText(account("daniel"));
  await button(page,"Back to draft").click();
  await sender.selectOption("abdullah");
  await page.getByText("Manage my Gmail",{exact:true}).click();
  page.once("dialog",async dialog=>dialog.accept());
  await button(page,"Disconnect Gmail").click();
  await expect(page.getByRole("link",{name:"Connect my Gmail"})).toBeVisible();
  expect(deletes).toEqual(["abdullah"]);
  await sender.selectOption("rep");
  await expect(button(page,"Review email")).toBeVisible();
  expect(sends).toHaveLength(0);
});

test("a manager can check both sender grants without connecting, checking an email or sending",async({page})=>{
  const {reads,sends,checks}=await workspace(page,{connected:false});
  await expect(page.getByText(/Daniel must connect Gmail/)).toBeVisible();
  await expect(button(page,"Set up Gmail")).toHaveCount(0);
  await backToQueue(page);
  await button(page,"Assign").click();
  await button(page,"Check CRM fields").click();
  const readiness=page.getByRole("region",{name:"Gmail connections"});
  await expect(readiness).toContainText("Daniel · Connect Gmail");
  await expect(readiness).toContainText("Marita · Connect Gmail");
  await expect(readiness.getByRole("link")).toHaveCount(0);
  expect(reads.includes("marita")).toBeTruthy();
  expect([sends,checks]).toEqual([[],[]]);
});

test("a live manager reviews the rep sender and final draft before one Gmail send", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 845 });
  const { sends, reads, checks } = await workspace(page);
  const review = button(page, "Review email");
  await expect(review).toBeEnabled();
  await expect(page.locator(mailLinks)).toHaveCount(0);
  await review.click();
  const dialog = page.getByRole("dialog", { name: "Review email" });
  await expect(dialog).toContainText(account("daniel"));
  await expect(dialog).toContainText(task.email);
  await expect(dialog).toContainText("MillionVerifier · Verified");
  await expect(dialog).toContainText("Saved in HubSpot");
  await button(page, "Back to draft").click();
  expect(sends).toEqual([]);
  const subject = "Review hiring";
  const body = "Hi Saud,\nDo you have a moment to discuss hiring?";
  await page.getByLabel("Subject", { exact: true }).fill(subject);
  await page.getByLabel("Draft", { exact: true }).fill(body);
  await review.click();
  await expect(dialog).toContainText(subject);
  await expect(dialog).toContainText(body);
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  expect(sends).toEqual([]);
  await button(page, "Send email").click();
  await expect(page.getByText(/Email sent from .*Logged in HubSpot/)).toBeVisible();
  await expect(review).toHaveCount(0);
  expect(reads.every(owner => owner === "daniel")).toBe(true);
  expect(checks).toEqual([{action:"verify",taskId:task.id,contactId:task.contactId,companyId:task.companyId,to:task.email}]);
  expect(sends).toEqual([{ taskId: task.id, contactId: task.contactId, companyId: task.companyId,
    from: account("daniel"), to: task.email, subject, body, confirm: true }]);
});

test("switching reps in contact review never reuses another sender or sends without delegation", async ({ page }) => {
  const { reads, sends } = await workspace(page, { delegated: false });
  await expect(page.getByText(/Daniel must allow manager sending/)).toBeVisible();
  await backToQueue(page);
  await button(page, "Daniel Beaini").click();
  await page.getByRole("button", { name: /Marita/ }).click();
  await button(page, "Open live worklist").click();
  await openEmail(page);
  await expect(page.getByText(/Marita must allow manager sending/)).toBeVisible();
  await expect(page.locator(mailLinks)).toHaveCount(0);
  await expect(button(page, "Review email")).toHaveCount(0);
  await backToQueue(page);
  await button(page, "Scheduler").click();
  await expect(page.getByRole("dialog", {name:"Scheduler settings"})).toContainText(/Managing Marita/);
  await expect(page.getByRole("region", { name: "Gmail sending" })).toHaveCount(0);
  await button(page, "Close scheduler").click();
  const before = reads.length;
  await button(page, "Marita Chedid").click();
  await button(page, "Preview without writes").click();
  await openEmail(page);
  await expect(page.getByRole("dialog", { name: "Outreach for Saud" })).toContainText("Calls, messages and HubSpot updates are disabled");
  expect(reads).toHaveLength(before);
  expect(sends).toEqual([]);
});

test("the rep can send privately and must explicitly opt in to manager access", async ({ page }) => {
  const { sends, deletes } = await workspace(page, { actor: "daniel", delegated: false, logged: false, duplicate: true });
  await button(page, "Review email").click();
  await button(page, "Send email").click();
  await expect(page.getByText(/Already sent.*HubSpot logging unconfirmed. Do not resend/)).toBeVisible();
  // Switching channels must not offer another send, even if the mailbox
  // status request does not contain the newly issued delivery receipt yet.
  await button(page, "Call").click();
  await button(page, "Email").click();
  await expect(button(page, "Review email")).toHaveCount(0);
  await button(page,"Retry HubSpot log only").click();
  await expect(page.getByText("Email sent · Logged in HubSpot.")).toBeVisible();
  expect(sends).toHaveLength(1);
  await backToQueue(page);
  await button(page, "Scheduler").click();
  const settings = page.getByRole("region", { name: "Gmail sending" });
  const consent = settings.getByRole("checkbox", { name: /Allow Abdullah to send/ });
  const reconnect = settings.getByRole("link", { name: "Reconnect Gmail" });
  await expect(consent).not.toBeChecked();
  await expect(reconnect).toHaveAttribute("href", "/api/google/gmail/connect?organizer=daniel&delegate=0");
  await consent.check();
  await expect(reconnect).toHaveAttribute("href", "/api/google/gmail/connect?organizer=daniel&delegate=1");
  page.once("dialog", async dialog => dialog.dismiss());
  await button(page, "Disconnect Gmail").click();
  expect(deletes).toEqual([]);
  page.once("dialog", async dialog => dialog.accept());
  await button(page, "Disconnect Gmail").click();
  await expect(settings.getByRole("link", { name: "Connect Gmail", exact: true })).toHaveAttribute("href", "/api/google/gmail/connect?organizer=daniel&delegate=0");
  expect(deletes).toEqual(["daniel"]);
  expect(sends).toHaveLength(1);
});

test("unknown email delivery requires verification and is never retried automatically", async ({ page }) => {
  const { sends } = await workspace(page, { fail: true });
  await button(page, "Review email").click();
  await button(page, "Send email").click();
  await expect(page.getByText(/Delivery unconfirmed/)).toBeVisible();
  await expect(page.locator(mailLinks)).toHaveCount(0);
  await button(page, "Call").click();
  await button(page, "Email").click();
  await expect(page.getByText(/Delivery unconfirmed/)).toBeVisible();
  await expect(button(page,"Review email")).toHaveCount(0);
  await expect(button(page,"Retry HubSpot log only")).toHaveCount(0);
  await backToQueue(page);
  await expect(button(page,"Check sends · 1")).toBeVisible();
  expect(sends).toHaveLength(1);
});

test("restoring an existing Gmail log never counts a second activity in this session", async ({ page }) => {
  const { sends } = await workspace(page, { actor: "daniel", duplicate: true });
  await button(page, "Review email").click();
  await button(page, "Send email").click();
  await expect(page.getByText(/Already sent from .*Logged in HubSpot/)).toBeVisible();
  await backToQueue(page);
  await page.getByRole("navigation", { name: "Workspace" }).getByRole("button", { name: "Activity" }).click();
  await expect(page.getByRole("heading", { name: "Activity", exact: true }).first()).toBeVisible();
  await expect(page.getByText("Email · Logged in HubSpot")).toHaveCount(0);
  expect(sends).toHaveLength(1);
});

test("risky addresses cannot open a compose link or pass final send confirmation",async({page})=>{
  const {sends,checks}=await workspace(page,{verification:"catch_all"});
  await button(page,"Review email").click();
  await expect(page.getByRole("dialog",{name:"Review email"})).toContainText("MillionVerifier · Catch-all");
  await expect(button(page,"Send email")).toBeDisabled();
  await button(page,"Back to draft").click();
  await expect(page.locator(mailLinks)).toHaveCount(0);
  expect(sends).toHaveLength(0);
  expect(checks).toHaveLength(1);
});

test("Daniel can switch to his own Evalufy mailbox without sharing it or opening unverified Gmail",async({page})=>{
  const {sends,checks}=await workspace(page,{actor:"daniel",connected:false,verification:"invalid",evalufy:true});
  await expect(button(page,"Verify email")).toBeVisible();
  expect(checks).toHaveLength(0);
  await button(page,"Verify email").click();
  await expect(page.getByText(/MillionVerifier · Invalid/)).toBeVisible();
  await expect(page.locator(mailLinks)).toHaveCount(0);
  await backToQueue(page);
  await button(page,"Scheduler").click();
  const settings=page.getByRole("region",{name:"Gmail sending"});
  await expect(settings.getByRole("link",{name:"Connect Evalufy Gmail"})).toHaveAttribute("href","/api/google/gmail/connect?organizer=daniel&account=evalufy&delegate=0");
  expect(sends).toHaveLength(0);
});

test("a confirmed Gmail receipt can repair the log directly from Check sends without reopening the draft",async({page})=>{
 await page.setViewportSize({width:360,height:770});
 const {sends,checks,repairs}=await workspace(page,{actor:"daniel",receipt:"retry",retryFailure:true});
 const check=button(page,"Check sends · 1");
 await check.click();
 const dialog=page.getByRole("dialog",{name:"Check sends"});
 await expect(dialog).toContainText("Gmail");
 await expect(dialog).toContainText("Saud");
 await expect(dialog).not.toContainText(/mock@|mock-daniel|Send email/);
 const repair=dialog.getByRole("button",{name:"Retry HubSpot log only"});
 await repair.click();
 await expect(dialog.getByRole("alert")).toContainText("Check the HubSpot timeline");
 await expect(repair).toBeVisible();
 await repair.click();
 await expect(dialog).toContainText("Logged in HubSpot");
 await expect(repair).toHaveCount(0);
 await dialog.getByRole("button",{name:"Close"}).click();
 await expect(check).toHaveCount(0);
 await openEmail(page);
 await expect(button(page,"Review email")).toHaveCount(0);
 await expect(page.getByText(/Already sent · Logged in HubSpot/)).toBeVisible();
 expect(sends.length+checks.length).toBe(0);
 expect(repairs).toHaveLength(2);
});

for(const receipt of ["uncertain","review","retry"] as const)test("live manager sees "+receipt+" Gmail status without a request to send, verify or log",async({page})=>{
 const {sends,checks,repairs}=await workspace(page,{actor:"manager",receipt});
 await button(page,"Check sends · 1").click();
 const dialog=page.getByRole("dialog",{name:"Check sends"});
 await expect(dialog).toContainText(receipt==="uncertain"?"Delivery unconfirmed":"Already sent");
 await expect(dialog.getByRole("button",{name:"Retry HubSpot log only"})).toHaveCount(receipt==="retry"?1:0);
 await expect(dialog).not.toContainText(/mock@|mock-daniel|Send email/);
 await dialog.getByRole("button",{name:"Close"}).click();
 await openEmail(page);
 await expect(page.getByRole("dialog",{name:/Outreach for/})).toContainText(receipt==="uncertain"?"Delivery unconfirmed":"Already sent");
 await expect(button(page,"Review email")).toHaveCount(0);
 await expect(button(page,"Send email")).toHaveCount(0);
 await expect(page.locator(mailLinks)).toHaveCount(0);
 await backToQueue(page);
 await button(page,"Mark complete").click();
 await expect(page.getByText(/This closes only this task/)).toBeVisible();
 await button(page,"Cancel").click();
 expect(checks.length+sends.length+repairs.length).toBe(0);
});

test("sending updates the open check list immediately and log repair clears both views",async({page})=>{
 const {sends,checks,repairs}=await workspace(page,{actor:"daniel",logged:false});
 await button(page,"Review email").click();
 await button(page,"Send email").click();
 await expect(button(page,"Retry HubSpot log only")).toBeVisible();
 await backToQueue(page);
 const badge=button(page,"Check sends · 1");
 await expect(badge).toBeVisible();
 await openEmail(page);
 await button(page,"Retry HubSpot log only").click();
 await expect(page.getByText("Email sent · Logged in HubSpot.")).toBeVisible();
 await backToQueue(page);
 await expect(badge).toHaveCount(0);
 expect(sends).toHaveLength(1);
 expect(checks).toHaveLength(1);
 expect(repairs).toHaveLength(1);
});
