import { test, expect } from "@playwright/test";

test("manager compares both reps on one announcement without any channel or CRM action", async ({page})=>{
  const posts:string[]=[];
  const headline="Graduate programme opens for applications";
  const url="https://news.example.org/releases/graduate-programme";
  await page.route("**/api/workspace/**",route=>{
    const request=route.request();
    const path=new URL(request.url()).pathname;
    if(request.method()==="POST") posts.push(path);
    if(path.endsWith("/session"))return route.fulfill({json:{actor:"manager",demo:false,ai:true}});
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
  await expect(page.getByText(/1,650/).first()).toBeVisible();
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
