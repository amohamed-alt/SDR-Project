import {test,expect} from "@playwright/test";

test("the default landing keeps manual contact channels independent and confirms CRM completion", async ({page})=>{
 const task={id:"123",contactId:"321",companyId:"1234",status:"NOT_STARTED",firstName:"سعود",subject:"[SDR · Abdullah] Call",owner:"daniel",company:"Practice",
  country:"Saudi Arabia",type:"CALL",due:"2026-11-23T14:00:00Z",phone:"+966500000000",email:"mock@example.invalid",
  linkedin:"https://www.linkedin.com/in/example-test/",insights:true,doNotContact:false,emailOptOut:false,whatsappOptIn:true,assignedByAbdullah:true};
 let completions=0, calls=0;
 await page.route("**/api/google/gmail?*",route=>route.fulfill({json:route.request().method()==="GET" ?
   {configured:true,connected:false,delegated:false,canSend:false,email:"demo@bayt.net"} :
   {result:"ok",checkedAt:Date.now(),expiresAt:Date.now()+60_000}}));
 await page.route("**/api/workspace/**",route=>{
  const {pathname}=new URL(route.request().url());
  if(pathname.endsWith("/session"))return route.fulfill({json:{actor:"daniel",demo:false,ai:false}});
  if(pathname.endsWith("/requests"))return route.fulfill({json:{items:[]}});
  if(pathname.endsWith("/tasks")&&route.request().method()==="POST"){
   expect(route.request().postDataJSON()).toEqual({action:"complete",confirm:true,taskId:"123"});
   completions++;return route.fulfill({json:{completed:true,taskId:"123"}});
  }
  if(pathname.endsWith("/call"))calls++;
  return route.fulfill({json:{tasks:completions?[]:[task],owner:"daniel",after:null,total:completions?0:1}});
 });
 await page.goto("/?from=2026-12-01&to=2026-12-13");
 await expect(page).toHaveURL(/\/worklist\?from=2026-12-01&to=2026-12-13$/);
 const call=page.getByRole('button',{name:'Start call',exact:true}).first();
 await expect(call).toBeVisible();
 if(process.env.WORKLIST_IMAGE){
   await page.evaluate(()=>document.fonts.ready);
   await page.screenshot({path:process.env.WORKLIST_IMAGE+"-desktop.png"});
   await page.getByRole("button",{name:"Contact tools",exact:true}).click();
   await expect(page.getByRole("button",{name:"Reschedule",exact:true})).toBeVisible();
   await page.screenshot({path:process.env.WORKLIST_IMAGE+"-contact.png"});
   await page.keyboard.press("Escape");
 }
 await call.click();
 const modal=page.getByRole('dialog',{name:/Outreach for/});
 const draft=modal.getByLabel("Draft",{exact:true});
 const language=modal.getByRole("group",{name:"Draft language"});
 const channel=(name:string)=>modal.getByRole("group",{name:"Outreach channel"}).getByRole("button",{name,exact:true});
 await language.getByRole("button",{name:"English"}).click();
 await expect(draft).toHaveAttribute("dir","ltr");
 await language.getByRole("button",{name:"العربية"}).click();
 await expect(draft).toHaveAttribute("dir","rtl");
 await expect(draft).toHaveValue(/سعود/);
 await channel("WhatsApp").click();
 await expect(modal.getByRole("button",{name:/Open WhatsApp/})).toBeEnabled();
 await channel("LinkedIn").click();
 await expect(modal.getByRole("button",{name:/open LinkedIn/i})).toBeEnabled();
 await channel("Email").click();
 await expect(modal.getByLabel("Subject",{exact:true})).toBeVisible();
 await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
 expect(calls).toBe(0);
 await modal.getByRole("button",{name:"Close outreach"}).click();
 await page.getByRole("button",{name:"Mark complete",exact:true}).first().click();
 expect(completions).toBe(0);
 await page.getByRole("button",{name:"Complete task",exact:true}).click();
 await expect(page.getByText(/Completed in HubSpot/)).toBeVisible();
 expect(completions).toBe(1);
});

test("mobile landing checks the verified session before loading any contacts",async({page})=>{
 await page.setViewportSize({width:375,height:820});
 const reads:string[]=[];
 await page.route("**/api/**",route=>{
   reads.push(new URL(route.request().url()).pathname)
   return route.fulfill({json:{actor:null,demo:false,ai:false}})
 })
 await page.goto("/");
 await expect(page.getByRole("heading",{name:"Sign in to your worklist"})).toBeVisible();
 await expect(page.getByLabel("Manager code")).toBeVisible();
 await expect(page.getByRole("button",{name:"Assign",exact:true})).toHaveCount(0);
 expect(reads.filter(path=>path.endsWith("/tasks"))).toEqual([]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});
