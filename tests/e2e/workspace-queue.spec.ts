import {test,expect} from "@playwright/test";
for (const width of [1440,390])test("Queue protected timing, confirmed logging and skip at "+width+"px",async({page})=>{
  await page.setViewportSize({width,height:960});
  const today=new Date(Date.now()-60_000).toISOString();
  const task={id:"101",contactId:"201",companyId:"301",owner:"marita",company:"Cedar Football Club",sector:"sports",
    firstName:"Saud",country:"Saudi Arabia",title:"Talent Acquisition Lead",type:"CALL",kind:"new",subject:"New account",due:today,
    phone:"+966500000000",email:"test@example.invalid",doNotContact:false,whatsappOptIn:true,linkedin:"https://www.linkedin.com/in/test/",
    ats:{linked:true,vendor:"Talentera",careerUrl:"https://example.com/jobs"},managedNew:true};
  const all=[task,{...task,id:"102",companyId:"302",contactId:"202",company:"Valley Medical",firstName:"Salma",country:"United Arab Emirates",sector:"healthcare"},
    {...task,id:"103",companyId:"303",contactId:"203",company:"Harbor Logistics",firstName:"Hani",kind:"followup",subject:"Follow-up",managedNew:false,due:new Date(Date.now()+3600000).toISOString()}];
  const drafted:Record<string,string>[]=[];
  const writes:Record<string,string>[]=[];
  await page.route("**/api/workspace/**",async r=>{
    const req=r.request(),url=new URL(req.url());
    if(url.pathname.endsWith("/handoff"))return r.fulfill({json:{handoff:"mock-receipt",expiresAt:Date.now()+300000}});
    if(url.pathname.endsWith("/draft")){
      drafted.push(req.postDataJSON());
      return r.fulfill({json:{draft:{subject:"مقابلات المدربين",email:"هلا سعود، كيف ترتبون مقابلات المدربين قبل الموسم؟",whatsapp:"هلا سعود، كيف تختارون مدربين الموسم الجديد؟",linkedin:"هلا سعود",call:"هلا سعود"},cached:false}});
    }
    if(req.method()==="POST")writes.push(req.postDataJSON());
    if(url.pathname.endsWith("/session"))return r.fulfill({json:{actor:"marita",ai:true,demo:false}});
    if(url.pathname.endsWith("/requests"))return r.fulfill({json:{items:[]}});
    if(url.pathname.endsWith("/activity"))return r.fulfill({json:{logged:true,activityId:"700"}});
    if(req.method()==="POST")return r.fulfill({json:{completed:true}});
    const second=url.searchParams.has("after");
    return r.fulfill({json:{owner:"marita",tasks:second?all.slice(1):all.slice(0,1),after:second?null:"1",total:3}});
  });
  await page.context().route(/^https:\/\/(wa\.me|www\.linkedin\.com)\//,r=>r.fulfill({body:"Mock chat"}));
  await page.goto("/");
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await expect(button("Sign out")).toBeVisible();
  await button("Outreach").click();
  await expect(button("Ready · 2")).toBeVisible();
  await expect(page.getByRole("heading",{name:"Scheduled · 1"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Saud"})).toBeVisible();
  await button("Next task").click();
  await expect(page.getByRole("heading",{name:"Salma"})).toBeVisible();
  await button("Return to skipped · 1").click();
  await page.getByRole("list",{name:"Outreach sequence"}).getByRole("button",{name:"WhatsApp",exact:true}).click();
  await expect(button("Arabic")).toHaveAttribute("aria-pressed","true");
  const draft=page.getByLabel("Draft",{exact:true});
  await expect(draft).toHaveValue("هلا سعود، كيف تختارون مدربين الموسم الجديد؟");
  await button("Email").click();
  await expect(draft).toHaveValue(/مقابلات المدربين/);
  await expect(page.getByLabel("Subject",{exact:true})).toHaveValue("مقابلات المدربين");
  if(process.env.SDR_WALKTHROUGH_DIR)await page.screenshot({path:process.env.SDR_WALKTHROUGH_DIR+"/queue-email-"+width+".png",fullPage:true});
  if(width>960)expect(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+1)).toBe(true);
  await button("WhatsApp").click();
  expect(drafted).toEqual([{taskId:"101",lang:"ar",research:false}]);
  await page.getByText(/Industry hook · Ittihad/).click();
  await button("Use for WhatsApp").click();
  await expect(page.getByLabel("Draft",{exact:true})).toHaveValue(/هلا سعود.*نادي الاتحاد/);
  const edited=(await draft.inputValue())+"\nموعد الأربعاء ٣؟ & الخميس";
  await draft.fill(edited);
  await expect(page.getByRole("link",{name:"Open WhatsApp"})).toHaveAttribute("href",/^https:\/\/wa\.me\//);
  expect(writes).toHaveLength(0);
  await expect(button("I sent it · Log in HubSpot")).toHaveCount(0);
  const open=async()=>{
    const pending=page.waitForEvent("popup");
    await page.getByRole("link",{name:"Open WhatsApp"}).click();
    const tab=await pending;
    await tab.waitForURL(/^https:\/\/wa\.me\//);
    expect(new URL(tab.url()).searchParams.get("text")).toBe(edited);
    await tab.close();
  };
  await open();
  await button("Not sent").click();
  await expect(button("I sent it · Log in HubSpot")).toHaveCount(0);
  expect(writes).toHaveLength(0);
  await open();
  await page.getByText("Review or edit the sent text").click();
  await page.getByLabel("Sent text",{exact:true}).fill("Final sent message");
  await button("I sent it · Log in HubSpot").click();
  await expect(page.getByText("WhatsApp logged in HubSpot")).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({channel:"whatsapp",taskId:"101",confirm:true,handoff:"mock-receipt",body:"Final sent message"});
  await page.getByRole("list",{name:"Outreach sequence"}).getByRole("button",{name:"Call",exact:true}).click();
  await expect(button("Log call in HubSpot")).toBeDisabled();
  await page.getByLabel("Call outcome").selectOption("no_answer");
  await button("Log call in HubSpot").click();
  await expect(page.getByText("Call logged in HubSpot")).toBeVisible();
  expect(writes[1]).toMatchObject({channel:"call",outcome:"no_answer"});
  await button("Mark done in HubSpot").click();
  await button("Confirm completion").click();
  await expect(page.getByRole("heading",{name:"Salma"})).toBeVisible();
  await expect(button("Ready · 1")).toBeVisible();
  expect(writes[2]).toMatchObject({action:"complete",taskId:"101"});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  await button("Next task").click();
  await expect(button("Resume 1 skipped")).toBeVisible();
  await button("Resume 1 skipped").click();
  await expect(page.getByRole("heading",{name:"Salma"})).toBeVisible();
  expect(writes).toHaveLength(3);
});
