import { expect, test, type Page } from "@playwright/test";

const task = (id: string, company: string, firstName: string, country: string, due: string, followup = false) => ({
  id, company, firstName, country, due, owner: "daniel", contactId: "2" + id, companyId: "3" + id,
  title: "Recruiter", type: "CALL", priority: "MEDIUM", insights: true, status: "NOT_STARTED", domain: "example.invalid",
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
const online = { ...task("105", "Coral Foods", "Salma", "Qatar", "2026-12-16T10:00:00.000Z"),
  onlineSource:true, form:{kind:"demo",product:"Evalufy",at:"2026-12-15T05:40:00Z"} };

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const view = (page: Page, firstName: string) => button(page, "View " + firstName);
const onlineButton = (page:Page) => page.locator(".desk-utilities").getByRole("button",{name:"Online leads"});

async function worklist(page: Page, mode: "normal"|"retry"|"partial" = "normal") {
  const reads:string[]=[], leadReads:string[]=[], unexpected:string[]=[], posts:unknown[]=[];
  let limited = mode === "retry";
  await page.clock.setFixedTime(new Date("2026-12-15T06:00:00Z"));
  await page.route("**/api/**",route=>{
    const req=route.request();
    const {pathname,searchParams}=new URL(req.url());
    const send=(json:unknown)=>route.fulfill({json});
    if(req.method()!=="GET"){
      posts.push(req.postDataJSON());
      unexpected.push(req.method()+" "+pathname);
      return route.fulfill({status:403,json:{}});
    }
    if(pathname.endsWith("/session"))return send({actor:"daniel",demo:false,ai:false});
    if(pathname.endsWith("/context"))return send({contact:"none",company:"none",count:0,notesChecked:true});
    if(pathname.endsWith("/requests"))return send({items:[]});
    const owner=searchParams.get("owner"), after=searchParams.get("after");
    if(pathname==="/api/workspace/tasks"){
      reads.push([owner,searchParams.get("scope"),searchParams.get("paging"),after??"first"].join("/"));
      if(limited&&after){
        limited=false;
        return route.fulfill({status:429,json:{},headers:{"Retry-After":"1"}});
      }
      if(mode==="partial"&&after)return route.fulfill({status:409,json:{}});
      return send({owner,tasks:after?[last,online]:first,after:after?null:"102",total:5});
    }
    if(pathname.endsWith("/online-leads")){
      leadReads.push(owner+"/"+(after??"first"));
      const lead={...online,source:"ORGANIC_SEARCH",createdAt:"2026-12-14T10:00:00Z",leadStatus:"NEW"};
      return send({owner,after:after?null:"207",scanned:after?2:7,unverified:0,
        items:after?[{...lead,taskId:online.id},{...lead,form:undefined,firstName:"Noor",contactId:"999"}]:[]});
    }
    return route.fulfill({status:503,json:{}});
  });
  await page.goto("/worklist?rep=daniel");
  await expect(view(page,mode==="partial"?"Maya":"Ali")).toBeVisible();
  return {reads,leadReads,unexpected,posts};
}

async function filterByCountry(page: Page, alias: string, label: string, count: number) {
  await button(page,"Filter tasks").click();
  const dialog=page.getByRole("dialog",{name:"Filter tasks"});
  await dialog.getByRole("button",{name:"Country",exact:true}).click();
  await dialog.getByLabel("Search filter options").fill(alias);
  await dialog.getByRole("button",{name:label,exact:true}).click();
  await dialog.getByRole("button",{name:"Show "+count+(count===1?" task":" tasks"),exact:true}).click();
}

// One tab and one storage area across role changes. The fake CRM returns a
// fresh queue after every write so navigation assertions cover the reload.
async function callbackQueue(page: Page, baseURL: string) {
  const origin = new URL(baseURL).origin;
  const writes: Record<string, unknown>[] = [];
  const future = "2026-12-16T10:00:00.000Z";
  let owner = "daniel";
  let rows = [
    task("100", "Cedar Lab", "Sam", "KSA", "2026-12-15T07:00:00.000Z", true),
    first[1],
    task("102", "Hill Office", "Maya", "Egypt", "2026-12-15T09:00:00.000Z", true),
    task("103", "Palm Studio", "Nora", "Saudi Arabia", future),
    task("104", "Olive Lab", "Ali", "Egypt", future),
  ];
  await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
  await page.setViewportSize({width: 1440, height: 940});
  await page.context().route("**/*", route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    const path = url.pathname;
    if (!path.startsWith("/api/")) return route.continue();
    const reply = (json: object) => route.fulfill({json});
    if (req.method() === "GET") {
      if (path.endsWith("/session")) return reply({actor: owner, demo: false, ai: false});
      if (path.endsWith("/tasks")) return reply({
        owner, tasks: rows.map(row => ({...row, owner})), after: null, total: rows.length,
      });
      if (path.endsWith("/context")) return reply({contact:"none",company:"none",count:0,notesChecked:true});
      if (path.endsWith("/requests")) return reply({items: []});
    } else {
      const body = req.postDataJSON();
      writes.push({path, ...body});
      const source = rows.find(row => row.id === body.taskId);
      if (source && path === "/api/workspace/worklist") {
        rows.push({...source, id: "109", due: body.due});
        return reply({created: true, taskId: "109"});
      }
      if (source && path === "/api/workspace/tasks" && body.action === "reschedule") {
        rows = rows.map(row => row === source ? {...row, due: body.due} : row);
        return reply({rescheduled: true, taskId: source.id, due: body.due});
      }
    }
    return route.fulfill({status: 503, json: {}});
  });
  await page.goto("/worklist");
  await expect(view(page, "Maya")).toBeVisible();
  await filterByCountry(page, "KSA", "Saudi Arabia", 2);
  await expect(view(page, "Sam")).toBeVisible();
  await expect(view(page, "Maya")).toHaveCount(0);
  return {writes, switchTo: async (rep: string) => { owner = rep; await page.reload(); }};
}

test("Country follows the rep through queue views and reloads until explicitly cleared", async ({page, baseURL}) => {
  const {writes, switchTo} = await callbackQueue(page, baseURL!);
  await button(page, "Follow-ups").click();
  await expect(view(page, "Omar")).toBeVisible();
  await expect(view(page, "Maya")).toHaveCount(0);
  await button(page, "Upcoming").click();
  await expect(view(page, "Nora")).toBeVisible();
  await expect(view(page, "Ali")).toHaveCount(0);
  await button(page, "Worklist").click();
  await page.reload();
  await expect(view(page, "Sam")).toBeVisible();
  await expect(view(page, "Maya")).toHaveCount(0);
  await switchTo("marita");
  await expect(view(page, "Maya")).toBeVisible();
  await expect(button(page, "Remove Country")).toHaveCount(0);
  await switchTo("daniel");
  await expect(button(page, "Remove Country")).toBeVisible();
  await expect(view(page, "Maya")).toHaveCount(0);
  await button(page, "Clear filters").click();
  await expect(view(page, "Maya")).toBeVisible();
  await page.reload();
  await expect(view(page, "Maya")).toBeVisible();
  await expect(button(page, "Remove Country")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("creating a future follow-up keeps the original row selected on the filtered Follow-ups view", async ({page, baseURL}) => {
  const {writes} = await callbackQueue(page, baseURL!);
  await button(page, "Follow-ups").click();
  await view(page, "Omar").click();
  await button(page, "Schedule follow-up").click();
  const editor = page.getByRole("dialog", {name: "New follow-up"});
  await editor.getByRole("button", {name: "Tomorrow", exact:true}).click();
  await editor.getByRole("button", {name: "Create in HubSpot"}).click();
  await expect(editor).toHaveCount(0);
  await expect(page.locator("#tw-109")).toBeVisible();
  await expect(page.getByRole("heading", {name: "Follow-ups", exact: true})).toBeVisible();
  await expect(page.locator("#tw-101")).toHaveClass(/\bactive\b/);
  await expect(button(page, "Remove Country")).toBeVisible();
  await expect(view(page, "Maya")).toHaveCount(0);
  await expect(view(page, "Omar")).toHaveCount(2);
  await button(page, "Upcoming").click();
  await expect(page.getByRole("heading", {name: "Upcoming", exact: true})).toBeVisible();
  await expect(page.locator("#tw-101")).toHaveCount(0);
  await expect(page.locator("#tw-109").getByRole("button", {name: "View Omar"})).toBeVisible();
  await expect(view(page, "Ali")).toHaveCount(0);
  expect(writes).toMatchObject([{path: "/api/workspace/worklist", taskId: "101", confirm: true}]);
});

test("moving the current task to tomorrow selects the next matching row and keeps Country", async ({page, baseURL}) => {
  const {writes} = await callbackQueue(page, baseURL!);
  await view(page, "Sam").click();
  await button(page, "Options for Sam").click();
  await button(page, "Reschedule").click();
  const editor = page.getByRole("dialog", {name: "Reschedule task"});
  await editor.getByRole("button", {name: "Tomorrow", exact:true}).click();
  await editor.getByRole("button", {name: "Reschedule in HubSpot"}).click();
  await expect(editor).toHaveCount(0);
  await expect(view(page, "Sam")).toHaveCount(0);
  await expect(page.getByRole("heading", {name: "My worklist", exact:true})).toBeVisible();
  await expect(page.locator("#tw-101")).toHaveClass(/\bactive\b/);
  await expect(button(page, "Remove Country")).toBeVisible();
  await expect(view(page, "Maya")).toHaveCount(0);
  await button(page, "Upcoming").click();
  await expect(view(page, "Sam")).toBeVisible();
  await expect(view(page, "Ali")).toHaveCount(0);
  expect(writes).toMatchObject([{path: "/api/workspace/tasks", action: "reschedule", taskId: "100", confirm: true}]);
});

test("a rate-limited page retries its own stable cursor only",async({page})=>{
  const {reads,posts,unexpected}=await worklist(page,"retry");
  expect(reads).toEqual(["daniel/all/stable/first","daniel/all/stable/102","daniel/all/stable/102"]);
  await expect(view(page,"Ali")).toHaveCount(1);
  expect([...posts,...unexpected]).toEqual([]);
});

test("a changed snapshot leaves the verified rows visible and marked partial",async({page})=>{
  const {reads,posts}=await worklist(page,"partial");
  await expect(page.getByText(/Partial results · 3 verified so far/)).toBeVisible();
  await expect(page.getByText(/Could not verify the full HubSpot queue/)).toBeVisible();
  await expect(view(page,"Ali")).toHaveCount(0);
  expect(reads).toHaveLength(2);
  expect(posts).toHaveLength(0);
});

test("country aliases, account search and date scope cover all HubSpot pages without writes",async({page})=>{
  const {reads,unexpected}=await worklist(page);
  await filterByCountry(page,"KSA","Saudi Arabia",2);
  await expect(view(page,"Sam")).toBeVisible();
  await expect(view(page,"Omar")).toBeVisible();
  await expect(view(page,"Maya")).toHaveCount(0);
  await button(page,"Filter tasks").click();
  const dialog=page.getByRole("dialog",{name:"Filter tasks"});
  await dialog.getByRole("button",{name:"Account",exact:true}).click();
  await dialog.getByLabel("Search filter options").fill("olive");
  await dialog.getByRole("button",{name:"Olive Works",exact:true}).click();
  await dialog.getByRole("button",{name:"Show 1 task",exact:true}).click();
  await expect(view(page,"Omar")).toBeVisible();
  await expect(view(page,"Sam")).toHaveCount(0);
  await button(page,"Clear filters").click();
  await page.setViewportSize({width:390,height:844});
  await filterByCountry(page,"UAE","United Arab Emirates",1);
  await expect(view(page,"Ali")).toBeVisible();
  await expect(view(page,"Sam")).toHaveCount(0);
  await button(page,"Remove Country").click();
  await expect(view(page,"Sam")).toBeVisible();
  await expect(view(page,"Salma")).toHaveCount(0);
  await button(page,"Date scope").click();
  await button(page,"All open").click();
  await expect(view(page,"Salma")).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
  expect(reads).toEqual(["daniel/all/stable/first","daniel/all/stable/102"]);
  expect(unexpected).toEqual([]);
});

for(const lang of ["English","Arabic"]) test("a linked form opens the later task in Contact tools with an editable "+lang+" reply",async({page})=>{
  const {reads,leadReads,unexpected}=await worklist(page);
  await filterByCountry(page,"Egypt","Egypt",1);
  await onlineButton(page).click();
  const onlineDialog=page.getByRole("dialog",{name:"Online leads"});
  await expect(onlineDialog.getByText("9 contacts checked")).toBeVisible();
  await expect(onlineDialog.getByText("No eligible linked task")).toBeVisible();
  await onlineDialog.getByRole("button",{name:"Open task"}).click();
  const tools=page.getByRole("dialog",{name:"Contact tools"});
  await tools.getByRole("group",{name:"Guide language"}).getByRole("button",{name:lang}).click();
  const note=tools.getByRole("note",{name:"Online request"});
  await expect(note).toContainText("Evalufy");
  await expect(note.getByText(/WhatsApp reply/)).toHaveCount(0);
  await note.getByRole("button",{name:"Draft email reply"}).click();
  const outreach=page.getByRole("dialog",{name:/Outreach for Salma/});
  await expect(outreach.getByLabel("Subject",{exact:true})).toHaveValue(lang==="English"?/Evalufy/:/إيفاليوفاي/);
  const draft=outreach.getByLabel("Draft",{exact:true});
  await expect(draft).toHaveValue(lang==="English"?/refund/:/استرجاع/);
  await expect(draft).toHaveValue(lang==="English"?/Daniel\nEvalufy$/:/دانيال\nإيفاليوفاي$/);
  await draft.fill("Save these edits");
  page.once("dialog",d=>d.dismiss());
  await outreach.getByRole("button",{name:"Back to queue"}).click();
  await expect(draft).toHaveValue("Save these edits");
  expect(leadReads).toEqual(["daniel/first","daniel/207"]);
  expect(reads).toHaveLength(2);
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
 await onlineButton(page).click();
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
