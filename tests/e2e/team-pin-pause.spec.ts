import {expect,test,type Page} from "@playwright/test";

async function workspace(page:Page,options:{paused:boolean;manager?:boolean;configured?:boolean;googleExtra?:boolean;googleTalentera?:boolean;googleEvalufy?:boolean}) {
  let paused=options.paused;
  let manager=!!options.manager;
  const writes:unknown[]=[];
  const access={manager:true,marita:true,daniel:true,ursula:false,zein:false};
  const session=()=>({actor:manager?"manager":null,pinsPaused:paused,demo:false,ai:false,googleExtra:options.googleExtra,
    googleTalentera:options.googleTalentera,googleEvalufy:options.googleEvalufy,
    ...(manager?{managerName:"Abdullah",googleReady:options.configured??true,access}:{})});

  await page.route("**/api/**",route=>{
    const req=route.request();
    const path=new URL(req.url()).pathname;
    if(req.method()==="GET"){
      if(path==="/api/workspace/session")return route.fulfill({json:session()});
      if(path==="/api/workspace/requests")return route.fulfill({json:{items:[]}});
      return route.fulfill({status:503,json:{}});
    }
    const data=req.postDataJSON();
    writes.push(data);
    if(path==="/api/workspace/session"){
      if(data.action==="logout"){
        manager=false;
        return route.fulfill({json:{actor:null}});
      }
      if(manager&&data.action==="pause-pins"&&data.confirm===true){
        paused=data.paused;
        return route.fulfill({json:session()});
      }
    }
    return route.fulfill({status:403,json:{}});
  });
  return writes;
}

test("paused accounts use work sign-in, with recovery only for Abdullah",async({page})=>{
  await page.setViewportSize({width:390,height:850});
  const writes=await workspace(page,{paused:true});
  await page.goto("/?signin=daniel&login=error");
  const dialog=page.getByRole("main");
  const choice=(key:string)=>dialog.getByRole("button",{name:key,exact:false}).first().click();
  const google=dialog.getByRole("link",{name:"Continue with Google"});
  const recovery=dialog.locator("summary").filter({hasText:"Manager recovery"});
  await expect(dialog.getByRole("alert")).toContainText("Sign-in was cancelled");
  await expect(dialog.getByRole("button",{name:"Daniel"})).toHaveAttribute("aria-pressed","true");
  await expect(dialog.getByRole("link")).toHaveCount(1);
  await expect(dialog.getByText("Evalufy sign-in is unavailable. Use your Bayt account.")).toBeVisible();
  for(const key of ["daniel","marita","manager"]){
    await choice(key);
    const primary=key==="daniel"?dialog.getByRole("link",{name:"Continue with Bayt"}):google;
    await expect(primary).toHaveAttribute("href","/api/workspace/google?worklist=1&actor="+key);
    await expect(dialog.locator("input:visible")).toHaveCount(0);
    await expect(recovery).toHaveCount(key==="manager"?1:0);
  }
  await recovery.click();
  await expect(dialog.getByLabel("Admin password")).toHaveAttribute("type","password");
  await choice("ursula");
  await expect(google).toHaveCount(0);
  await expect(dialog.getByLabel("Personal code")).toBeVisible();
  await choice("manager");
  await expect(dialog.locator("input:visible")).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  expect(writes).toEqual([]);
});

for(const googleEvalufy of [false,true]){
  test("Daniel sees only configured Google sign-in options with Evalufy "+(googleEvalufy?"enabled":"unavailable"),async({page})=>{
    await page.setViewportSize({width:375,height:667});
    const writes=await workspace(page,{paused:true,googleTalentera:true,googleEvalufy});
    await page.goto("/?signin=daniel");
    const dialog=page.getByRole("main");
    const link=(name:string)=>dialog.getByRole("link",{name:"Continue with "+name,exact:true});
    const base="/api/workspace/google?worklist=1&actor=daniel";
    await expect(dialog.getByText(/primary Google email/)).toBeVisible();
    await expect(link("Bayt")).toHaveAttribute("href",base);
    await expect(link("Talentera")).toHaveAttribute("href",base+"&account=talentera");
    if(googleEvalufy){
      await expect(link("Evalufy")).toHaveAttribute("href",base+"&account=evalufy");
      await expect(dialog.getByText(/Evalufy sign-in is unavailable/)).toHaveCount(0);
    }else{
      await expect(link("Evalufy")).toHaveCount(0);
      await expect(dialog.getByText("Evalufy sign-in is unavailable. Use your Bayt or Talentera account.")).toBeVisible();
    }
    await expect(dialog.getByRole("link")).toHaveCount(googleEvalufy?3:2);
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBeTruthy();
    for(const actor of ["marita","manager"]){
      await dialog.getByRole("button",{name:actor}).click();
      await expect(dialog.getByRole("link")).toHaveCount(1);
      await expect(link("Google")).toHaveAttribute("href","/api/workspace/google?worklist=1&actor="+actor);
      await expect(dialog.getByText(/Evalufy sign-in is unavailable/)).toHaveCount(0);
    }
    expect(writes).toEqual([]);
  });
}

test("extra Google accounts keep the personal code option",async({page})=>{
  await workspace(page,{paused:true,googleExtra:true});
  await page.goto("/?signin=manager");
  const dialog=page.getByRole("main");
  const choice=(key:string)=>dialog.getByRole("button",{name:key,exact:false}).first().click();
  await expect(dialog.getByRole("button",{name:"Manager",exact:true})).toHaveCount(1);
  for(const actor of ["zein","ursula"]){
    await choice(actor);
    await expect(dialog.getByRole("link",{name:"Continue with Google"})).toHaveAttribute("href","/api/workspace/google?worklist=1&actor="+actor);
    await expect(dialog.getByLabel("Personal code")).toBeVisible();
    await expect(dialog.locator("summary").filter({hasText:"Manager recovery"})).toHaveCount(0);
  }
});

test("team access requires confirmation to pause or restore codes",async({page})=>{
  const writes=await workspace(page,{paused:false,manager:true});
  await page.goto("/?signin=manager");
  await expect(page.getByRole("button",{name:"Sign out"})).toBeVisible();
  await page.getByRole("button",{name:"Assign",exact:true}).click();
  const panel=page.getByRole("region",{name:"Team sign-in codes"});
  const button=(name:string)=>panel.getByRole("button",{name,exact:true});
  await button("Team access").click();
  await button("Pause codes and use Google").click();
  await expect(button("Replace code for Marita")).toBeDisabled();
  await button("Cancel").click();
  expect(writes).toHaveLength(0);
  await button("Pause codes and use Google").click();
  await button("Confirm pause").click();
  const change={action:"pause-pins",actor:"manager",confirm:true};
  await expect(button("Restore codes")).toBeEnabled();
  expect(writes).toEqual([{...change,paused:true}]);
  for(const name of ["Abdullah","Marita","Daniel"])await expect(button("Replace code for "+name)).toHaveCount(0);
  await expect(button("Issue code for Ursula")).toBeEnabled();
  await button("Restore codes").click();
  await button("Confirm restore").click();
  await expect(button("Replace code for Daniel")).toBeEnabled();
  expect(writes).toEqual([{...change,paused:true},{...change,paused:false}]);
});

test("Google return uses the verified manager session and sign-out preserves Google sign-in",async({page})=>{
  const writes=await workspace(page,{paused:true,manager:true});
  await page.goto("/?signin=manager&login=success");
  await page.getByRole("button",{name:"Assign",exact:true}).click();
  await expect(page.getByRole("button",{name:"Team access"})).toBeVisible();
  await page.getByRole("button",{name:"Sign out"}).click();
  await expect(page.getByRole("link",{name:"Continue with Google"})).toHaveAttribute("href","/api/workspace/google?worklist=1&actor=manager");
  await expect(page.getByLabel("Manager code")).toHaveCount(0);
  expect(writes).toHaveLength(1);
});

test("a Google return URL alone grants no manager access",async({page})=>{
  const writes=await workspace(page,{paused:true});
  await page.goto("/?signin=manager&login=success");
  await expect(page.getByRole("heading",{name:"Sign in to your worklist"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Team access"})).toHaveCount(0);
  expect(writes).toHaveLength(0);
});

test("expired Google links without an account allow a fresh selection",async({page})=>{
  const writes=await workspace(page,{paused:true});
  await page.goto("/?login=error");
  const dialog=page.getByRole("main");
  await expect(dialog.getByRole("alert")).toContainText("Sign-in was cancelled");
  await dialog.getByRole("button",{name:"Marita"}).click();
  await expect(dialog.getByRole("link",{name:"Continue with Google"})).toHaveAttribute("href","/api/workspace/google?worklist=1&actor=marita");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  expect(writes).toHaveLength(0);
});

test("the manager can restore codes when Google is unavailable",async({page})=>{
  const writes=await workspace(page,{paused:true,manager:true,configured:false});
  await page.goto("/?signin=manager&login=success");
  await page.getByRole("button",{name:"Assign",exact:true}).click();
  await page.getByRole("button",{name:"Team access"}).click();
  await page.getByRole("button",{name:"Restore codes"}).click();
  await page.getByRole("button",{name:"Confirm restore"}).click();
  await expect(page.getByRole("button",{name:"Replace code for Daniel"})).toBeEnabled();
  await expect(page.getByRole("button",{name:"Pause codes and use Google"})).toBeDisabled();
  expect(writes).toEqual([{action:"pause-pins",actor:"manager",confirm:true,paused:false}]);
});
