import { test, expect } from "@playwright/test";

test("managers can rehearse a stated need for both products without a domain, AI request or CRM action",async({page})=>{
 await page.setViewportSize({width:360,height:770});
 const posts:string[]=[];
 await page.route("**/api/**",route=>{
  const req=route.request(),path=new URL(req.url()).pathname;
  const json=(data:object)=>route.fulfill({json:data});
  if(req.method()==="POST"){posts.push(path);return route.fulfill({status:400})}
  if(path.endsWith("/session"))return json({actor:"manager",managerName:"Abdullah",demo:false,ai:true});
  if(path.endsWith("/ai-check"))return json({configured:true,model:"test",draft:0,dailyLimit:100,news:0,newsLimit:15,research:true});
  return json({items:[],tasks:[],total:0,after:null});
 });
 await page.goto("/");
 await page.getByRole("button",{name:"Assign",exact:true}).click();
 const preview=page.locator("details").filter({hasText:"Preview without sending"});
 await preview.locator("summary").click();
 const news=preview.getByLabel(/Check the company website/);
 await news.uncheck();
 const rehearsal=preview.locator("details").filter({hasText:"After a buyer names a need"});
 for(const lang of ["ar","en"]){
  await preview.getByLabel("Draft language").selectOption(lang);
  await expect(rehearsal).toHaveCount(0);
  await preview.getByLabel("Country").selectOption(lang==="ar"?"SA":"EG");
  await preview.getByLabel("Work example").selectOption(lang==="ar"?"refund":"analytics");
  await preview.getByRole("button",{name:/Free preview/}).click();
  await preview.getByLabel("First name for this preview").fill(lang==="ar"?"سعود":"Saud");
  await expect(rehearsal).toHaveCount(1,{timeout:3000});
  await rehearsal.locator("summary").click();
  await expect(rehearsal).toContainText("Daniel");
  await expect(rehearsal).toContainText("Marita");
  const text=rehearsal.locator("p");
  await expect(text).toHaveCount(2);
  await expect(text.nth(0)).toContainText(lang==="ar"?"أربع":"reviewers");
  await expect(text.nth(1)).toContainText(lang==="ar"?"المقابلة":"duplicate");
  for(const p of await text.all()){
   await expect(p).toHaveAttribute("dir",lang==="ar"?"rtl":"ltr");
   expect(await p.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(lang==="ar"?17:15);
   await expect(p).not.toContainText(/Saud|سعود|example\.org|HubSpot/i);
  }
  await expect(rehearsal.locator("a,button,input")).toHaveCount(0);
  expect(await rehearsal.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
 }
 await news.check();
 await expect(rehearsal).toHaveCount(0);
 expect(posts).toEqual([]);
});

test("manager compares both reps on one announcement without any channel or CRM action", async ({page})=>{
  const posts:string[]=[];
  const headline="Graduate programme opens for applications";
  const url="https://news.example.org/releases/graduate-programme";
  await page.route("**/api/workspace/**",route=>{
    const request=route.request();
    const path=new URL(request.url()).pathname;
    if(request.method()==="POST") posts.push(path);
    if(path.endsWith("/session"))return route.fulfill({json:{actor:"manager",managerName:"Abdullah",demo:false,ai:true}});
    if(path.endsWith("/ai-check"))return route.fulfill({json:{configured:true,model:"test",draft:0,dailyLimit:100,news:0,newsLimit:15,research:true}});
    if(path.endsWith("/preview")){
      expect(request.postDataJSON()).toEqual({domain:"example.org",country:"AE",lang:"ar"});
      const draft=(subject:string)=>({draft:{subject,email:"أهلاً،\n\n"+subject,whatsapp:"هلا، "+subject},local:false});
      return route.fulfill({json:{source:{url,title:headline,date:"2026-11-23",kind:"graduates"},newsStatus:"found",
        drafts:{daniel:draft("مهارات الخريجين"),marita:draft("متابعة طلبات الخريجين")}}});
    }
    return route.fulfill({json:{items:[],tasks:[],total:0,after:null}});
  });
  await page.goto("/");

  await expect(page.getByRole("button",{name:"Sign out"})).toBeVisible();
  await page.getByRole("button",{name:"Assign",exact:true}).click();
  const preview=page.locator("details").filter({hasText:"Preview without sending"});
  await preview.locator("summary").click();
  await preview.getByLabel("Company domain").fill("example.org");
  const language=preview.getByLabel("Draft language");
  await expect(language).toHaveValue("en");
  await language.selectOption("ar");
  expect(posts).toEqual([]);
  await preview.getByRole("button",{name:"Search & preview"}).click();
  await expect(preview.getByRole("link",{name:headline})).toHaveAttribute("href",url);
  await expect(preview.locator("article")).toHaveCount(2);
  await expect(preview.getByRole("heading",{name:"Daniel · Evalufy"})).toBeVisible();
  await expect(preview.getByRole("heading",{name:"Marita · Talentera"})).toBeVisible();
  await expect(preview.locator('article p[lang="ar"][dir="rtl"]')).toHaveCount(4);
  await expect(preview.getByText("مهارات الخريجين",{exact:true})).toBeVisible();
  await expect(preview.getByText("متابعة طلبات الخريجين",{exact:true})).toBeVisible();
  await expect(preview.locator("a")).toHaveCount(1);
  await expect(preview.locator("article :is(a,button,input)")).toHaveCount(0);
  await preview.getByLabel("First name for this preview").fill("سعود");
  await expect(preview.getByText(/هلا سعود،/)).toHaveCount(2);
  await expect(preview.getByText(/أهلاً سعود،/)).toHaveCount(2);
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:900});
    expect(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
  }
  await preview.getByLabel("Company domain").fill("another.org");
  await expect(preview.locator("article")).toHaveCount(0);
  expect(posts).toEqual(["/api/workspace/preview"]);
});

test("anonymous preview and malformed administrator inputs are denied before research",async ({request,baseURL})=>{
  const url="/api/workspace/preview";
  const data={domain:"example.org",country:"AE",lang:"ar"};
  const headers={origin:baseURL!};
  expect((await request.post(url,{headers,data})).status()).toBe(403);
  const admin={...headers,"x-acquisition-owner-token":"playwright-tools-only-password"};
  expect((await request.post(url,{headers:admin,data:{...data,email:"no@example.org"}})).status()).toBe(400);
  expect((await request.post(url,{headers:admin,data:{...data,domain:"linkedin.com"}})).status()).toBe(400);
  expect((await request.post(url,{headers:admin,data})).status()).toBe(503); // Demo stays offline.
});

test("a manager rehearses all four channels with one example and changes the ask locally",async({page})=>{
 const posts:unknown[]=[];
 await page.route("**/api/workspace/**",route=>{
   const req=route.request(),path=new URL(req.url()).pathname;
   const json=(body:object)=>route.fulfill({json:body});
   if(req.method()==="POST")posts.push(req.postDataJSON());
   if(path.endsWith("/session"))return json({actor:"manager",managerName:"Abdullah",demo:false,ai:true});
   if(path.endsWith("/ai-check"))return json({configured:true,model:"test",draft:0,dailyLimit:100,news:0,newsLimit:15,research:true});
   if(path.endsWith("/preview")){
    const draft={email:"Hi,\n\nAn example.\n\nMeet for 10 minutes?",subject:"Test",call:"Hi, a call opener",whatsapp:"Hi, one case",linkedin:"Hi, a peer note"};
    const pack={draft,reply:{...draft,email:"Hi,\n\nAn example.\n\nShall I send it?"},local:false};
    return json({source:null,newsStatus:"skipped",drafts:{marita:{...pack,localChannels:["linkedin","call"],checks:{call:"quality",linkedin:"format"},cached:true},daniel:{...pack,checks:{email:"setting"},cached:false}}});
   }
   return json({items:[],tasks:[],total:0,after:null});
 });
 await page.goto("/");
 await page.getByRole("button",{name:"Assign",exact:true}).click();
 const p=page.locator("details").filter({hasText:"Preview without sending"});
 await p.locator("summary").click();
 await p.getByLabel("Company domain").fill("example.org");
 await p.getByLabel(/Check the company website/).uncheck();
 await p.getByLabel("Work example").selectOption("retail");
 await p.getByRole("button",{name:/Free preview/}).click();
 await expect(p.getByText(/local examples.*no credits/i)).toBeVisible();
 await expect(p.locator("article")).toHaveCount(2);
 await expect(p.getByText(/In Talentera/)).toBeVisible();
 await expect(p.getByText(/In Evalufy/)).toBeVisible();
 expect(posts).toHaveLength(0);
 await p.getByRole("button",{name:"Preview without news"}).click();
 await expect(p.getByText(/6 AI-generated · 2 local/)).toBeVisible();
 await p.getByText("Draft checks",{exact:true}).click();
 await expect(p.getByText(/Daniel · Email.*reviewed opening/)).toBeVisible();
 await expect(p.getByText(/Marita · LinkedIn.*format/)).toBeVisible();
 await expect(p.getByText(/Marita · Reused from cache/)).toBeVisible();
 await expect(p.getByText(/Shall I send it/)).toHaveCount(2);
 await p.getByLabel("First name for this preview").fill("Laila");
 await expect(p.getByText(/Hi Laila, a call opener/)).toHaveCount(2);
 await expect(p.getByText(/Hi Laila, a peer note/)).toHaveCount(2);
 await p.getByLabel("Closing question").selectOption("meeting");
 await expect(p.getByText(/Meet for 10 minutes/)).toHaveCount(2);
 await expect(p.locator("article :is(a,input,button)")).toHaveCount(0);
 expect(posts).toEqual([{domain:"example.org",country:"AE",lang:"en",caseId:"retail",research:false}]);
});
