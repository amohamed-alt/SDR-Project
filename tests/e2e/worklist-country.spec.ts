import { expect, test, type Page } from "@playwright/test";

const task = (id: string, company: string, firstName: string, country: string, due: string, followup = false) => ({
  id, company, firstName, country, due, owner: "daniel", contactId: "2" + id, companyId: "3" + id,
  title: "Recruiter", type: "CALL", status: "NOT_STARTED", domain: "example.invalid",
  subject: (followup ? "Follow-up · " : "[SDR · Abdullah] Call · ") + company,
  kind: followup ? "followup" : "new", assignedByAbdullah: !followup, managedNew: !followup,
  phone: "+966500000" + id, email: "sample" + id + "@example.invalid", linkedin: "",
  doNotContact: false, emailOptOut: false, whatsappOptIn: false,
});
const first = [
  task("100", "Cedar Lab", "Sam", "KSA", "2026-12-15T07:00:00.000Z"),
  task("101", "Olive Works", "Omar", "Saudi Arabia", "2026-12-15T08:30:00.000Z", true),
  task("102", "Hill Office", "Maya", "Egypt", "2026-12-15T09:00:00.000Z"),
];
const last = task("104", "Palm Studio", "Ali", "UAE", "2026-12-15T10:00:00.000Z");
const online = task("105", "Coral Foods", "Salma", "Qatar", "2026-12-16T10:00:00.000Z");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const row = (page: Page, company: string) => page.getByRole("button", { name: new RegExp(company) });
const country = (page: Page) => page.getByRole("combobox", { name: "Country", exact: true });
const progress = (page: Page) => page.getByRole("progressbar", { name: "Tasks resolved in this view" });

async function worklist(page: Page, writes: "forbid" | "confirm" | "reject" = "forbid", transient = false) {
  const reads: string[] = [], leadReads: string[] = [], unexpected: string[] = [];
  const posts: unknown[] = [];
  await page.clock.setFixedTime(new Date("2026-12-15T06:00:00Z"));
  await page.route("**/api/**", route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    const send = (json: unknown) => route.fulfill({ json });
    if (request.method() !== "GET") {
      if (writes !== "forbid" && request.method() === "POST" && pathname === "/api/workspace/tasks") {
        const body = request.postDataJSON();
        posts.push(body);
        if (body.action === "complete") return send({ completed: writes === "confirm", taskId: body.taskId });
        if (body.action === "reschedule") return send({
          rescheduled: true, taskId: writes === "confirm" ? body.taskId : "999", due: body.due,
        });
      }
      unexpected.push(request.method() + " " + pathname);
      return route.fulfill({ status: 403, json: {} });
    }
    if (pathname === "/api/workspace/session") return send({ actor: "daniel", demo: false, ai: false });
    if (pathname === "/api/workspace/requests") return send({ items: [] });
    if (pathname === "/api/dashboard") return send({ meta: {}, kpis: { calls: 0, connectedCalls: 0 }, dailyActivities: [] });
    if (pathname === "/api/dashboard/meeting-sheet") return send({ status: "unavailable" });
    const after = searchParams.get("after"), owner = searchParams.get("owner");
    if (pathname === "/api/workspace/tasks") {
      const scope = searchParams.get("scope");
      reads.push([owner, scope, searchParams.get("paging"), after ?? "first"].join("/"));
      if(transient&&after){
        transient=false;
        return route.fulfill({status:429,json:{error:"Try again"},headers:{"Retry-After":"1"}});
      }
      const tail = scope === "all" ? [last, online] : [last];
      return send({ owner, tasks: after ? tail : first, after: after ? null : "102",
        total: after ? tail.length : first.length + tail.length });
    }
    if (pathname === "/api/workspace/online-leads") {
      leadReads.push(owner + "/" + (after ?? "first"));
      const lead = { ...online, source: "ORGANIC_SEARCH", createdAt: "2026-12-14T10:00:00Z", leadStatus: "NEW" };
      return send({ owner, after: after ? null : "207", scanned: after ? 2 : 7, unverified: 0,
        items: after ? [{ ...lead, taskId: online.id }, { ...lead, firstName: "Noor", contactId: "999" }] : [] });
    }
    return route.fulfill({ status: 503, json: {} });
  });
  await page.goto("/?rep=daniel&screen=outreach&review=contact");
  await expect(button(page, "Sign out")).toBeVisible();
  await page.getByText("Find another task", { exact: true }).click();
  await expect(page.getByText("4 of 4 shown", { exact: true })).toBeVisible();
  return { reads, leadReads, posts, unexpected };
}

test("a rate limit resumes only the current worklist page and never repeats a mutation",async({page})=>{
  const {reads,posts,unexpected}=await worklist(page,"forbid",true);
  expect(reads).toEqual(["daniel/today/stable/first","daniel/today/stable/102","daniel/today/stable/102"]);
  expect([...posts,...unexpected]).toEqual([]);
  await expect(row(page,"Palm Studio")).toHaveCount(1);
});

test("country and search filters cover all HubSpot pages without manual paging", async ({ page }) => {
  const { reads, unexpected } = await worklist(page);
  await country(page).selectOption({ label: "Saudi Arabia" });
  await expect(page.getByText("2 of 4 shown")).toBeVisible();
  await expect(row(page, "Cedar Lab")).toBeVisible();
  await expect(row(page, "Olive Works")).toBeVisible();
  if (process.env.SDR_BRIEF_IMAGE) await page.screenshot({ path: process.env.SDR_BRIEF_IMAGE + "worklist-country.png" });
  await country(page).selectOption({ label: "Egypt" });
  await expect(row(page, "Hill Office")).toHaveAttribute("aria-pressed", "true");
  await page.setViewportSize({ width: 390, height: 844 });
  await country(page).selectOption({ label: "UAE" });
  await expect(page.getByText("1 of 4 shown")).toBeVisible();
  await expect(row(page, "Palm Studio")).toHaveAttribute("aria-pressed", "true");
  await expect(country(page)).toHaveValue("United Arab Emirates");
  const search = page.getByRole("searchbox", { name: "Search tasks" });
  await search.fill("Cedar");
  await button(page, "Clear country filter").click();
  await expect(country(page)).toHaveValue("");
  await expect(row(page, "Cedar Lab")).toHaveAttribute("aria-pressed", "true");
  await search.fill("palm");
  await expect(row(page, "Palm Studio")).toHaveAttribute("aria-pressed", "true");
  await search.clear();
  await expect(page.getByText("4 of 4 shown")).toBeVisible();
  expect(reads).toEqual(["daniel/today/stable/first", "daniel/today/stable/102"]);
  expect(unexpected).toEqual([]);
});

test("Next skips without writing and only confirmed moves and completions advance progress", async ({ page }) => {
  const { posts, unexpected } = await worklist(page, "confirm");
  await expect(progress(page)).toHaveAttribute("max", "4");
  await expect(row(page, "Cedar Lab")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Next task").click();
  await expect(row(page, "Olive Works")).toHaveAttribute("aria-pressed", "true");
  await expect(progress(page)).toHaveAttribute("value", "0");
  await button(page, "Reschedule").click();
  const dialog = page.getByRole("dialog", { name: "Reschedule task" });
  await dialog.getByRole("button", { name: "In a week" }).click();
  await expect(dialog.getByLabel("Due date")).toHaveValue("2026-12-22");
  await expect(dialog.getByLabel("Time in Riyadh")).toHaveValue("11:30");
  expect(posts).toEqual([]);
  await dialog.getByRole("button", { name: "Confirm reschedule in HubSpot" }).click();
  await expect(page.getByText(/HubSpot confirmed reschedule · 2026-12-22 at 11:30 Riyadh/)).toBeVisible();
  await expect(row(page, "Olive Works")).toHaveCount(0);
  await expect(row(page, "Hill Office")).toHaveAttribute("aria-pressed", "true");
  await expect(progress(page)).toHaveAttribute("value", "1");
  await expect(page.getByText("3 open", { exact: true })).toBeVisible();
  const move = { action: "reschedule", taskId: "101", expectedDue: first[1].due, due: "2026-12-22T08:30:00.000Z", confirm: true };
  await button(page, "Mark done in HubSpot").click();
  await expect(button(page, "Confirm completion")).toBeVisible();
  expect(posts).toEqual([move]);
  await button(page, "Confirm completion").click();
  await expect(page.getByText(/HubSpot confirmed completion · Hill Office/)).toBeVisible();
  await expect(row(page, "Hill Office")).toHaveCount(0);
  await expect(row(page, "Palm Studio")).toHaveAttribute("aria-pressed", "true");
  await expect(row(page, "Cedar Lab")).toBeVisible();
  await expect(page.getByText("2 open", { exact: true })).toBeVisible();
  await expect(page.getByText("1 done · 1 moved in this view")).toBeVisible();
  await expect(progress(page)).toHaveAttribute("max", "4");
  await expect(progress(page)).toHaveAttribute("value", "2");
  expect(posts).toEqual([move, { action: "complete", taskId: "102", confirm: true }]);
  expect(unexpected).toEqual([]);
});

test("unconfirmed HubSpot updates keep the same task selected and progress unchanged", async ({ page }) => {
  const { posts, unexpected } = await worklist(page, "reject");
  await button(page, "Reschedule").click();
  const dialog = page.getByRole("dialog", { name: "Reschedule task" });
  await dialog.getByRole("button", { name: "Confirm reschedule in HubSpot" }).click();
  await expect(dialog.getByRole("alert")).toContainText("HubSpot did not confirm");
  await button(page, "Close reschedule").click();
  await button(page, "Mark done in HubSpot").click();
  await button(page, "Confirm completion").click();
  await expect(page.getByText(/HubSpot did not confirm completion/)).toBeVisible();
  await expect(row(page, "Cedar Lab")).toHaveAttribute("aria-pressed", "true");
  await expect(progress(page)).toHaveAttribute("value", "0");
  await expect(page.getByText("4 open", { exact: true })).toBeVisible();
  expect(posts).toHaveLength(2);
  expect(unexpected).toEqual([]);
});

test("online leads find the linked task on a later All open page and clear stale filters", async ({ page }) => {
  const { reads, leadReads, unexpected } = await worklist(page);
  await country(page).selectOption({ label: "Egypt" });
  await page.getByRole("searchbox", { name: "Search tasks" }).fill("Hill");
  await button(page, "Online leads").click();
  const dialog = page.getByRole("dialog", { name: "Online leads" });
  await expect(dialog.getByText("Daniel · Online leads")).toBeVisible();
  await expect(dialog.getByText("9 contacts checked")).toBeVisible();
  await expect(dialog.getByText("No eligible linked task")).toBeVisible();
  await dialog.getByRole("button", { name: "Open task" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(row(page, "Coral Foods")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "Salma", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "All open 5" })).toHaveAttribute("aria-pressed", "true");
  await expect(country(page)).toHaveValue("");
  await expect(page.getByRole("searchbox", { name: "Search tasks" })).toHaveValue("");
  expect(leadReads).toEqual(["daniel/first", "daniel/207"]);
  expect(reads.slice(2)).toEqual(["daniel/all/stable/first", "daniel/all/stable/102"]);
  expect(unexpected).toEqual([]);
});

test("online forms separate product checks, repeat submissions and existing work across pages",async({page})=>{
 const {posts,unexpected}=await worklist(page);
 const views:string[]=[];
 await page.route("**/api/workspace/online-leads?**",async route=>{
   const url=new URL(route.request().url()),view=url.searchParams.get("view"),after=url.searchParams.get("after");
   views.push(view||"");
   if(after==="600"||after==="700")return route.fulfill({json:{owner:"daniel",items:[],after:after==="600"?"700":"800",scanned:50,unverified:0}});
   const lead={...online,contactId:"501",companyId:"88",lastName:"Khalil",createdAt:"2021-01-01T00:00:00Z",
     source:"Organic Search",leadStatus:"NEW",form:{kind:"demo",product:"Talentera",at:"2026-12-14T10:10:00Z"}};
   const items=view==="all"?[{...lead,firstName:"Nabil",form:undefined}]:after?
     [{...lead,contactId:"502",form:{...lead.form,at:"2026-12-14T10:10:55Z"}},
      {...lead,contactId:"601",companyId:"98",firstName:"Rana",form:{...lead.form,product:"Evalufy"},attention:["incoming","followup"]}]:
     [lead,{...lead,contactId:"503",firstName:"Samer",form:{...lead.form,kind:"event",product:undefined}}];
   return route.fulfill({json:{owner:"daniel",items,after:!after&&view==="forms"?"600":null,scanned:5,unverified:0}});
 });
 await page.setViewportSize({width:390,height:840});
 await button(page,"Online leads").click();
 const d=page.getByRole("dialog",{name:"Online leads"});
 await expect(d.getByRole("button",{name:"Forms · 90 days"})).toHaveAttribute("aria-pressed","true");
 await expect(d.getByText("Check product",{exact:true})).toHaveCount(1);
 await expect(d.getByText("Possible repeat",{exact:true})).toHaveCount(0);
 await d.getByRole("button",{name:"Check more contacts"}).click();
 await expect(d.getByText("Possible repeat",{exact:true})).toHaveCount(2);
 await expect(d.getByText("Inbound email on record",{exact:true})).toBeVisible();
 await expect(d.getByText("Existing follow-up",{exact:true})).toBeVisible();
 await d.getByRole("combobox",{name:"Show loaded leads"}).selectOption("product");
 await expect(d.getByRole("article")).toHaveCount(2);
 await expect(d.getByText("Rana Khalil")).toHaveCount(0);
 await d.getByRole("combobox",{name:"Show loaded leads"}).selectOption("repeats");
 await expect(d.getByRole("article")).toHaveCount(2);
 expect(await d.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
 await d.getByRole("button",{name:"All online"}).click();
 await expect(d.getByText("Nabil Khalil")).toBeVisible();
 await expect(d.getByText("Possible repeat",{exact:true})).toHaveCount(0);
 expect(views).toEqual(["forms","forms","forms","forms","all"]);
 expect(posts).toHaveLength(0);expect(unexpected).toEqual([]);
});

test("a checked product request can seed a local email in the linked task without sending or granting WhatsApp",async({page})=>{
 const {unexpected,posts}=await worklist(page);
 const lead={...online,form:{kind:"demo",product:"Evalufy",at:"2026-12-15T05:40:00Z"},taskId:online.id,leadStatus:"NEW",source:"Organic Search"};
 await page.route("**/api/workspace/online-leads?**",route=>route.fulfill({json:{items:[lead],owner:"daniel",after:null,scanned:1,unverified:0}}));
 await page.route("**/api/workspace/tasks?**",route=>route.fulfill({json:{tasks:[lead],owner:"daniel",total:1,after:null}}));
 await page.setViewportSize({width:390,height:840});
 await button(page,"Online leads").click();
 const dialog=page.getByRole("dialog",{name:"Online leads"});
 await dialog.getByRole("button",{name:"Open task"}).click();
 const note=page.getByRole("note",{name:"Online request"});
 await expect(note).toContainText("Evalufy");
 await expect(note.getByText(/WhatsApp reply/)).toHaveCount(0);
 await note.getByRole("button",{name:"Draft email reply"}).click();
 await expect(page.getByLabel("Subject",{exact:true})).toHaveValue(/Evalufy/);
 const draft=page.getByLabel("Draft",{exact:true});
 await expect(draft).toHaveValue(/refund/);
 await expect(draft).toHaveValue(/Daniel\nEvalufy$/);
 await expect(page.getByRole("status").filter({hasText:"Nothing sent"})).toBeVisible();
 await draft.fill("Save these edits");
 page.once("dialog",d=>d.dismiss());
 await note.getByRole("button",{name:"Draft email reply"}).click();
 await expect(draft).toHaveValue("Save these edits");
 await page.getByRole("group",{name:"Draft language"}).getByRole("button",{name:"Arabic"}).click();
 await note.getByRole("button",{name:"Draft email reply"}).click();
 await expect(draft).toHaveValue(/سلمى/);
 await expect(draft).toHaveValue(/دانيال\nإيفاليوفاي$/);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 expect(posts).toHaveLength(0);
 expect(unexpected).toEqual([]);
});

test("an earlier task arriving mid-scan stays discoverable under country and type filters without losing an edited draft",async({page})=>{
 const {posts,unexpected}=await worklist(page);
 let release!:()=>void;
 const pending=new Promise<void>(resolve=>{release=resolve});
 const pages:string[]=[];
 await page.route("**/api/workspace/tasks?**",async route=>{
  const req=route.request(),u=new URL(req.url());
  if(req.method()!=="GET"||u.searchParams.get("scope")!=="all")return route.fallback();
  const after=u.searchParams.get("after");
  pages.push(after||"first");
  if(after)await pending;
  const tail=[
    task("103","Grove Place","Zain","Egypt","2026-12-15T05:00:00.000Z",true),
    task("104","Old Town","Noor","KSA","2026-12-15T06:30:00.000Z",true),
    task("105","River Lane","Adam","Saudi Arabia","2026-12-15T06:30:00.000Z",true),
    task("106","Green Field","May","KSA","2026-12-15T06:40:00.000Z")
  ];
  return route.fulfill({json:{owner:"daniel",tasks:after?tail:first,total:after?4:7,after:after?null:"102"}});
 });
 try{
  await button(page,"All open").click();
  await expect(page.getByText("3 of 3 shown",{exact:true})).toBeVisible();
  await country(page).selectOption({label:"Saudi Arabia"});
  await page.getByRole("group",{name:"Task types"}).getByRole("button",{name:/Follow-up/}).click();
  await expect(row(page,"Olive Works")).toHaveAttribute("aria-pressed","true");
  const pos=page.getByLabel("Worklist position");
  await expect(pos).toContainText("1 of 1 loaded");
  await expect(button(page,"Next task")).toBeDisabled();
  await expect(button(page,"Back to first")).toHaveCount(0);
  const compose=page.getByLabel("Draft",{exact:true});
  await compose.fill("Edited line waiting for review");
  release();
  await expect(page.getByText("3 of 7 shown",{exact:true})).toBeVisible();
  await expect(pos).toContainText("3 of 3");
  await expect(pos).toContainText("2 unopened above");
  await expect(row(page,"Olive Works")).toHaveAttribute("aria-pressed","true");
  await expect(compose).toHaveValue("Edited line waiting for review");
  page.once("dialog",async d=>{expect(d.message()).toMatch(/Unsaved edits/);await d.dismiss()});
  await button(page,"Open earlier task").click();
  await expect(compose).toHaveValue("Edited line waiting for review");
  page.once("dialog",d=>d.accept());
  await button(page,"Open earlier task").click();
  await expect(row(page,"Old Town")).toHaveAttribute("aria-pressed","true");
  await expect(pos).toContainText("1 of 3");
  await expect(pos).toContainText("1 unopened");
  await button(page,"Next task").click();
  await expect(row(page,"River Lane")).toHaveAttribute("aria-pressed","true");
  await button(page,"Next task").click();
  await expect(pos).toContainText("3 of 3");
  await expect(pos).toContainText("All opened");
  await button(page,"Back to first").click();
  await expect(row(page,"Old Town")).toHaveAttribute("aria-pressed","true");
  await expect(progress(page)).toHaveAttribute("value","0");
  expect(pages).toEqual(["first","102"]);
  expect([...posts,...unexpected]).toEqual([]);
 }finally{release()}
});

test("changing filters never claims a completion or counts a card outside the visible slice",async({page})=>{
 const {reads,unexpected,posts}=await worklist(page);
 const pos=page.getByLabel("Worklist position");
 await expect(pos).toContainText("1 of 4");
 await expect(pos).toContainText("3 unopened");
 await page.setViewportSize({width:390,height:844});
 await row(page,"Palm Studio").click();
 await expect(pos).toContainText("2 unopened above");
 await country(page).selectOption({label:"UAE"});
 await expect(pos).toContainText("1 of 1");
 await expect(button(page,"Next task")).toBeDisabled();
 await country(page).selectOption({label:"All countries"});
 await expect(pos).toContainText("2 unopened above");
 await button(page,"Open earlier task").click();
 await expect(row(page,"Olive Works")).toHaveAttribute("aria-pressed","true");
 await expect(pos).toContainText("2 of 4");
 await expect(progress(page)).toHaveAttribute("value","0");
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2)).toBe(true);
 await button(page,"Refresh").click();
 await expect(page.getByText("4 of 4 shown",{exact:true})).toBeVisible();
 await expect(pos).toContainText("3 unopened");
 expect(reads.length).toBe(4);
 expect([...posts,...unexpected]).toEqual([]);
});

test("a failed page never turns the end of the loaded rows into a finished list",async({page})=>{
 const {posts,unexpected}=await worklist(page);
 await page.route("**/api/workspace/tasks?**",async route=>{
  const req=route.request(),u=new URL(req.url());
  if(req.method()!=="GET"||u.searchParams.get("scope")!=="overdue")return route.fallback();
  if(u.searchParams.has("after"))return route.fulfill({status:403,json:{}});
  return route.fulfill({json:{owner:"daniel",tasks:first,total:7,after:"102"}});
 });
 await button(page,"Overdue").click();
 await expect(page.getByText(/Only part of the list loaded/)).toBeVisible();
 await button(page,"Next task").click();
 await button(page,"Next task").click();
 await expect(page.getByLabel("Worklist position")).toContainText("3 of 3 loaded");
 await expect(button(page,"Next task")).toBeDisabled();
 await expect(button(page,"Back to first")).toHaveCount(0);
 await expect(page.getByLabel("Worklist position")).not.toContainText("All opened");
 expect([...posts,...unexpected]).toEqual([]);
});
