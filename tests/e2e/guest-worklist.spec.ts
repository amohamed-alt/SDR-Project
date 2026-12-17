import { expect, test } from "@playwright/test";

test("a verified visitor can practice on samples without reaching a live API or contacting anyone", async ({page})=>{
  const unexpected:string[]=[];
  let guest=false;
  await page.setViewportSize({width:1440,height:940});
  await page.route("**/api/**",route=>{
    const req=route.request(),url=new URL(req.url());
    if (url.pathname==="/api/workspace/session" && req.method()==="GET") {
      const fields=guest?{guestExpiresAt:Date.now()+20*60_000}:{guestDomains:["bayt","talentera"]};
      return route.fulfill({json:{actor:null,demo:false,ai:false,pinsPaused:true,...fields}});
    }
    if (url.pathname==="/api/workspace/guest/google" && url.search==="?domain=bayt") {
      guest=true;
      return route.fulfill({status:302,headers:{location:url.origin+"/worklist"}});
    }
    if (url.pathname==="/api/workspace/guest" && req.method()==="POST") {
      guest=false;
      return route.fulfill({json:{exited:true}});
    }
    if (url.pathname==="/api/workspace/team-presence" && req.method()==="POST")
      return route.fulfill({json:{ok:true}});
    unexpected.push(req.method()+" "+url.pathname);
    return route.fulfill({status:403,json:{}});
  });
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await page.goto("/worklist?rep=daniel&mode=live&guest=1");
  await page.getByText("Try a 20-minute simulation").click();
  await expect(page.getByText(/Guest access, active time and last visit/)).toBeVisible();
  await expect(page.getByRole("link",{name:"Talentera",exact:true})).toHaveAttribute("href","/api/workspace/guest/google?domain=talentera");
  await page.getByRole("link",{name:"Bayt",exact:true}).click();
  await expect(page.getByText("Simulation · Sample data · 20 min left")).toBeVisible();
  await expect(page.locator('a[href="/"],a[href^="mailto:"],a[href^="tel:"],a[href*="wa.me"]')).toHaveCount(0);
  await button("View Maya Hassan").click();
  await button("Start call").click();
  await button("Start practice call").click();
  await expect(page.getByRole("timer")).toContainText("Simulated call");
  await page.keyboard.press("Escape");
  await button("Exit simulation").click();
  await expect(page.getByRole("heading",{name:"Sign in to your worklist"})).toBeVisible();
  expect(guest).toBe(false);
  expect(unexpected).toEqual([]);
});
