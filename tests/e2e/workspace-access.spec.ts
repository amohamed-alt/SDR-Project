import {randomUUID} from "node:crypto";
import {expect, test, type Page} from "@playwright/test";

async function mockWorkspace(page:Page) {
  const loginCode=randomUUID(), issuedCode=randomUUID();
  const access={manager:true,daniel:true,marita:true,ursula:false,zein:false};
  const writes:unknown[]=[];
  let signedIn=false;
  const session=()=>signedIn
    ? {actor:"manager",managerName:"Abdullah",demo:false,ai:true,access}
    : {actor:null,demo:false,ai:true};

  await page.route("**/api/**",route=>{
    const req=route.request();
    const path=new URL(req.url()).pathname;
    if(req.method()==="GET"){
      switch(path){
        case "/api/workspace/session": return route.fulfill({json:session()});
        case "/api/workspace/requests": return route.fulfill({json:{items:[]}});
        case "/api/workspace/ai-check": return route.fulfill({json:{
          configured:true,model:"mock",draft:0,dailyLimit:100,news:0,newsLimit:15,research:true
        }});
        case "/api/dashboard/meeting-sheet": return route.fulfill({json:{status:"unavailable"}});
      }
      return route.fulfill({status:503,json:{}});
    }
    if(path==="/api/workspace/session"&&req.method()==="POST"){
      const body=req.postDataJSON();
      if(body.action==="login"&&body.actor==="manager"&&body.code===loginCode){
        writes.push({action:"login",actor:"manager"});
        signedIn=true;
        return route.fulfill({json:session()});
      }
      if(signedIn&&body.action==="rotate"){
        writes.push(body);
        return route.fulfill({json:{code:issuedCode,access}});
      }
    }
    writes.push({unexpected:path});
    return route.fulfill({status:403,json:{}});
  });
  return {loginCode,issuedCode,writes};
}

for(const actor of ["manager","marita","daniel"]){
  test(`the ${actor} link selects the account and waits for a private code`,async({page})=>{
    const {writes}=await mockWorkspace(page);
    await page.goto("/?signin="+actor);
    const dialog=page.getByRole("main");
    await expect(dialog.getByRole("button",{name:actor})).toHaveAttribute("aria-pressed","true");
    const input=dialog.getByLabel(actor==="manager"?"Manager code":"Personal code");
    await expect(input).toHaveAttribute("type","password");
    await expect(input).toHaveValue("");
    await expect(page.getByRole("button",{name:"Assign",exact:true})).toHaveCount(0);
    expect(writes).toEqual([]);
  });
}

test("Abdullah can cancel or confirm a single replacement and hide the new code",async({page})=>{
  const {loginCode,issuedCode,writes}=await mockWorkspace(page);
  await page.goto("/?signin=manager");
  const dialog=page.getByRole("main");
  await dialog.getByLabel("Manager code").fill(loginCode);
  await dialog.getByRole("button",{name:"Sign in",exact:true}).click();
  await expect(dialog.getByLabel("Manager code")).toHaveCount(0);
  await page.getByRole("button",{name:"Assign",exact:true}).click();
  const panel=page.getByRole("region",{name:"Team sign-in codes"});
  const button=(name:string)=>panel.getByRole("button",{name,exact:true});
  await button("Team access").click();
  await expect(button("Replace code for Abdullah")).toBeEnabled();
  await expect(button("Replace code for Marita")).toBeEnabled();
  const replace=button("Replace code for Daniel");
  await replace.click();
  await expect(panel.getByText(/Daniel will need to sign in again/)).toBeVisible();
  await expect(button("Replace code for Abdullah")).toBeDisabled();
  await button("Cancel").click();
  await expect(replace).toBeEnabled();
  const login={action:"login",actor:"manager"};
  expect(writes).toEqual([login]);
  await replace.click();
  await button("Confirm replacement").click();
  await expect(panel.locator("code")).toHaveText(issuedCode);
  await expect(button("Copy code")).toBeEnabled();
  await button("Hide").click();
  await expect(panel.locator("code")).toHaveCount(0);
  await expect(replace).toBeEnabled();
  expect(writes).toEqual([login,{action:"rotate",actor:"daniel",confirm:true}]);
});
