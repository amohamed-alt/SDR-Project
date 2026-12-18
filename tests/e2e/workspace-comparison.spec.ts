import {test,expect} from "@playwright/test";

for(const width of [1440,390])test("Team inventory loads on demand, changes quotas locally and previews only at "+width+"px",async({page})=>{
  await page.setViewportSize({width,height:960});
  const scans:string[]=[], posts:unknown[]=[];
  await page.route("**/api/**",async r=>{
    const req=r.request(),url=new URL(req.url());
    const owner=url.searchParams.get("owner")||"";
    const marita=owner==="marita";
    if(req.method()==="POST")posts.push(req.postDataJSON());
    if(url.pathname.endsWith("/session"))return r.fulfill({json:{actor:"manager",managerName:"Abdullah",demo:false,ai:false}});
    if(url.pathname.endsWith("/plan")){
      scans.push(owner);
      const items=(marita?[1,2,3]:[4]).map(id=>({id:String(id),companyId:String(id+100),kind:"new",due:"2026-12-10T12:00:00Z",country:"Saudi Arabia"}));
      return r.fulfill({json:{owner,items,total:100,protectedCount:100-items.length,after:null,today:"2026-12-14"}});
    }
    if(url.pathname.endsWith("/tasks"))return r.fulfill({json:{owner,total:marita?73:70,tasks:[],after:null}});
    if(url.pathname.endsWith("/transfer"))return r.fulfill({json:{from:"marita",to:"daniel",accounts:[],blocked:[{id:"3",reason:"Active follow-up."}]}});
    return r.fulfill({json:{items:[],tasks:[],dailyActivities:[]}});
  });
  await page.goto("/");
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await expect(button("Sign out")).toBeVisible();
  await button("Assign").click();
  const open=page.getByText("Compare team inventory",{exact:true});
  await expect(open).toBeVisible();
  expect(scans).toEqual([]);
  await open.click();
  const slider=page.getByRole("slider",{name:"Saudi share of additional tasks"});
  await expect(page.getByText("Saudi · 2 candidates from Marita")).toBeVisible();
  await slider.press("Home");
  await expect(button("Preview move to Daniel")).toHaveCount(0);
  await slider.press("End");
  await expect(page.getByText("Saudi · 1 candidate from Marita")).toBeVisible();
  await expect(button("Preview move to Daniel")).toBeVisible();
  expect(scans).toEqual(["marita","daniel"]);
  expect(posts).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  await button("Preview move to Daniel").click();
  await expect(page.getByText(/Task #3 · Active follow-up/)).toBeVisible();
  await expect(button("Move companies")).toBeDisabled();
  await button("Back to plan").click();
  expect(posts).toEqual([{from:"marita",to:"daniel",seeds:["3"],action:"preview"}]);
});
