import {test,expect} from "@playwright/test";

test("daily brief opens real queue selections, separates goals and keeps sign-in private",async({page})=>{
 const reads:string[]=[];
 const version="2026-12-13T09:15:00.000Z";
 await page.route("**/api/**",route=>{
  const {pathname,searchParams:p}=new URL(route.request().url());
  if(route.request().method()!=="GET")return route.abort();
  if(pathname.endsWith("/session"))return route.fulfill({json:{actor:"marita",ai:false,demo:false}});
  if(pathname.endsWith("/meeting-sheet"))return route.fulfill({json:{status:"ok",performance:{inbound:5,outbound:7}}});
  if(pathname.endsWith("/records")){
    expect(p.get("version")).toBe(version);
    const selection=JSON.parse(p.get("selection")||"{}");
    reads.push(selection.scope||selection.signal);
    return route.fulfill({json:{rows:[{id:"1",subject:"Example meeting",url:"https://app.hubspot.com/example"}],total:1}});
  }
  if(pathname.endsWith("/dashboard"))return route.fulfill({json:{
    meta:{generatedAt:version},kpis:{dueToday:32,overdueTasks:358,dueTomorrow:64},
    intelligence:{meetingsWithoutFollowUp:{count:7},contactsWithConnectedCallsWithoutMeeting:{count:41},staleDeals:{count:52}},
    workspaceSummary:{untouchedOnlineLeads:11,onlineLeads:256},dailyActivities:[{date:p.get("to"),calls:23}]
  }});
  return route.fulfill({json:{items:[],tasks:[],total:0}});
 });
 await page.goto("/?from=2026-12-01&to=2026-12-13");
 await page.getByRole("button",{name:"My day",exact:true}).click();
 await expect(page.getByRole("heading",{name:/7 meetings to review today/i})).toBeVisible();
 await expect(page.getByRole("heading",{name:"Who’s next?"})).toBeVisible();
 await expect(page.getByText("12 / 40")).toBeVisible();
 await expect(page.getByText("23 / 75")).toBeVisible();
 await expect(page.getByRole("dialog",{name:"My day"})).toBeVisible();
 await expect(page.locator("[data-sdr-workspace]")).toHaveAttribute("lang","en");
 await page.evaluate(()=>document.fonts.ready);
 for(const width of [1440,1280,1024,390,320]){
  await page.setViewportSize({width,height:900});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  if(process.env.SDR_BRIEF_IMAGE)await page.screenshot({path:process.env.SDR_BRIEF_IMAGE+width+".png",fullPage:true});
 }
 expect(reads).toEqual([]);
 await page.getByRole("button",{name:"Review records"}).click();
 await expect(page.getByText("Example meeting")).toBeVisible();
 await expect(page.getByRole("link",{name:"HubSpot",exact:true})).toHaveAttribute("href","https://app.hubspot.com/example");
 await page.getByRole("button",{name:/Online leads awaiting contact/}).click();
 await page.getByRole("button",{name:"Review records"}).click();
 await expect(page.getByText("Example meeting")).toBeVisible();
 expect(reads).toEqual(["meetingsWithoutFollowUp","workspace-untouched-online"]);
});

test("the English workspace opens each report and keeps search in the toolbar",async({page})=>{
 await page.route("**/api/workspace/session",r=>r.fulfill({json:{actor:"marita",demo:false,ai:false}}));
 await page.goto("/");
 await expect(page.getByRole("button",{name:"Team",exact:true})).toHaveCount(0);
 await page.getByRole("button",{name:"Search workspace"}).click();
 await expect(page.getByRole("dialog")).toBeVisible();
 await page.keyboard.press("Escape");
 for(const [tab,heading] of [["Goals",/ goals$/i],["Performance",/Call performance/i]] as const){
  await page.setViewportSize({width:1440,height:900});
  await page.getByRole("button",{name:tab,exact:true}).click();
  await expect(page.getByRole("heading",{name:heading,level:1})).toBeVisible();
  await expect(page.locator("main h2").first()).toBeVisible();
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:900});
   if(process.env.SDR_BRIEF_IMAGE)await page.screenshot({path:process.env.SDR_BRIEF_IMAGE+tab+width+".png",fullPage:true});
   expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.keyboard.press("Escape");
 }
});
