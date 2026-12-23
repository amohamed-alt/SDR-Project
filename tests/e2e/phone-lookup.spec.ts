import {test,expect,type Page} from "@playwright/test";

const profile="https://www.linkedin.com/in/sample-sam";
const task={owner:"daniel",id:"72",companyId:"81",contactId:"51",company:"North Demo",firstName:"Saud",
  title:"Talent manager",country:"Saudi Arabia",phone:"+966500000000",email:"example@example.invalid",
  linkedin:"https://www.linkedin.com/in/sample-saud",doNotContact:false,emailOptOut:false,type:"CALL",kind:"new",
  status:"NOT_STARTED",subject:"Check contact details",insights:true,
  ats:{linked:true,vendor:"",status:"",careerUrl:"",careerNotFound:false,evidenceUrl:""},due:new Date().toISOString()};
const usage={enabled:true,limit:100,used:0,reserved:0,remaining:100};
const button=(p:Page,name:string)=>p.getByRole("button",{name,exact:true});
async function prepare(page:Page,manager=false){
  const actions:string[]=[];
  await page.route("**/api/**",async route=>{
    const r=route.request(),url=new URL(r.url()),path=url.pathname;
    const send=(json:unknown)=>route.fulfill({json});
    if(path.endsWith("/session"))return send({actor:manager?"manager":"daniel",managerName:manager?"Abdullah":undefined,demo:false,ai:false});
    if(path.endsWith("/tasks"))return send({owner:"daniel",tasks:[task],total:1,after:null});
    if(path.endsWith("/phones/settings")){
      expect(manager).toBeTruthy();
      const state={usage:{marita:usage,daniel:usage},paused:false};
      if(r.method()==="GET")return send({...state,connected:false});
      const req=r.postDataJSON();
      expect(req).toEqual({action:"connect",limits:{marita:100,daniel:100},price:20,key:"mock-phone-key"});
      actions.push(req.action);
      return send({...state,connected:true,balance:500});
    }
    if(path.endsWith("/phones")){
      const body=r.postDataJSON(),action=body.action;
      expect(body.companyId).toBe(task.companyId);expect(body.taskId).toBe(task.id);expect(body.contactId).toBe(task.contactId);
      actions.push(action);
      const person={firstName:"",lastName:"",title:""};
      const base={profile:body.profile,budget:usage};
      if(action==="check")return send({...base,status:"ready"});
      expect(body.profile).toBe(profile);
      if(action==="find"){expect(body.confirmCost).toBe(20);return send({...base,status:"pending"});}
      if(action==="poll")return send({...base,status:"found",phone:"+966500000002",lookupId:"sample-id",person,budget:{...usage,used:20,remaining:80}});
      expect(body.phone).toBeUndefined();expect(body.firstName).toBe("Sam");expect(body.confirm).toBe(true);
      return send({...base,status:"created",contactUrl:"https://app.hubspot.com/contacts/demo",phone:"+966500000002"});
    }
    if(path.endsWith("/handoff")){
      actions.push("open");
      expect(r.postDataJSON()).toMatchObject({channel:"linkedin",destination:task.linkedin});
      return send({handoff:"test-linkedin-receipt",expiresAt:Date.now()+300000});
    }
    if(path.endsWith("/activity")){
      actions.push("confirm");
      expect(r.postDataJSON()).toMatchObject({channel:"linkedin",confirm:true,handoff:"test-linkedin-receipt"});
      return send({logged:true});
    }
    return send({items:[],results:[],dailyActivities:[]});
  });
  await page.goto(manager?"/worklist?signin=manager&rep=daniel":"/worklist?rep=daniel");
  if(!manager)await button(page,"View Saud").click();
  return actions;
}
test("select one vendor, review a contact, then create a verified task or keep an open one",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await prepare(page);
  const calls:string[]=[];
  const identity={firstName:"Sam",lastName:"Demo",title:"HR manager"};
  const options={apollo:{enabled:true,remaining:5},signalHire:{enabled:true,remaining:5,empty:false},lemlistEmpty:false};
  await page.route("**/api/workspace/phones",async route=>{
    const {action,...payload}=route.request().postDataJSON();calls.push(action);
    const base={profile:payload.profile,budget:usage,options};
    if(action==="check")return route.fulfill({json:{...base,status:"ready"}});
    if(action==="apollo"){
      expect(payload.confirmProfileCredit).toBe(true);
      return route.fulfill({json:{...base,status:"ready",options:{...options,apollo:{...options.apollo,
        state:"found",match:{person:identity,company:task.company,domain:"example.org"}}}}});
    }
    const phone="+12025550120";
    if(action==="signal"){
      expect(payload.confirmCost).toBe(1);
      return route.fulfill({json:{...base,status:"found",phone,lookupId:"example",person:identity,source:"SignalHire"}});
    }
    expect(action).toBe("create");expect(payload.lookupId).toBe("example");
    return route.fulfill({json:{...base,status:"created",phone,contactId:"444"}});
  });
  await page.route("**/api/workspace/phones/task",async route=>{
    calls.push("task");
    expect(route.request().postDataJSON()).toEqual({taskId:task.id,companyId:task.companyId,contactId:task.contactId,
      profile,targetId:"444",confirm:true});
    return route.fulfill({json:{verified:true,taskId:"545",reused:true}});
  });
  await button(page,"Contact tools").click();await button(page,"Find phone from LinkedIn").click();
  const popup=page.getByRole("dialog",{name:"Find phone from LinkedIn"});
  await expect(button(page,"Bayt data · Awaiting access")).toBeDisabled();
  await expect(button(page,"Find phone · 1 credit")).toBeEnabled();
  await popup.getByLabel("LinkedIn profile URL").fill(profile);
  await button(page,"Check saved results · Free").click();
  await button(page,"Apollo · Match profile · May use credit").click();
  await expect(popup).toContainText("Apollo · Profile match");
  expect(await popup.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
  await button(page,"Find phone · 1 credit").click();
  await expect(popup).toContainText("Phone found by SignalHire");
  await button(page,"Create contact in HubSpot").click();
  const push=button(page,"Create call task in HubSpot");
  await expect(push).toBeVisible();
  expect(calls).toEqual(["check","check","apollo","signal","create"]);
  await push.click();await expect(popup).toContainText("Open task kept · HubSpot verified");
  await expect(push).toHaveCount(0);
  expect(calls).toEqual(["check","check","apollo","signal","create","task"]);
});
for(const width of [1440,390])test("free preview, single phone request and contact review at "+width,async({page})=>{
  await page.setViewportSize({width,height:860});
  const actions=await prepare(page);
  await button(page,"Contact tools").click();
  await button(page,"Find phone from LinkedIn").click();
  const popup=page.getByRole("dialog",{name:"Find phone from LinkedIn"});
  const find=button(page,"Find phone · 20 credits");
  await expect(find).toBeEnabled();
  await popup.getByLabel("LinkedIn profile URL").fill("https://linkedin.com/company/org");
  await expect(button(page,"Check saved results · Free")).toBeDisabled();
  await popup.getByLabel("LinkedIn profile URL").fill(profile+"/?trk=ignored");
  await button(page,"Check saved results · Free").click();
  await expect(find).toBeEnabled();
  expect(actions).toEqual(["check","check"]);
  await find.click();
  await expect(popup).toContainText("80 / 100 credits left today");
  await expect(popup).toContainText("+966500000002");
  await expect(button(page,"Create contact in HubSpot")).toBeDisabled();
  expect(await popup.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
  await popup.getByLabel("First name").fill("Sam");await popup.getByLabel("Last name").fill("Tester");
  await button(page,"Create contact in HubSpot").click();
  await expect(popup).toContainText("Contact created in HubSpot");
  expect(actions).toEqual(["check","check","find","poll","create"]);
  await button(page,"Back to task").click();
  await expect(page.getByRole("dialog",{name:"Contact tools"})).toContainText("Saud");
});
test("administrator connects by checking credits only, with a masked field",async({page})=>{
  const actions=await prepare(page,true);
  await button(page,"Assign").click();
  await button(page,"Connect lemlist").click();
  const region=page.getByRole("region",{name:"Phone credits"});
  await expect(region.getByLabel("lemlist API key")).toHaveAttribute("type","password");
  await region.getByLabel("lemlist API key").fill("mock-phone-key");
  await expect(button(page,"Verify balance & connect")).toBeDisabled();
  await region.getByRole("checkbox").check();
  await button(page,"Verify balance & connect").click();
  await expect(region).toContainText("500 credits");
  await expect(region.getByLabel("lemlist API key")).toHaveCount(0);
  expect(actions).toEqual(["connect"]);
});
test("a blocked LinkedIn window never offers confirmation, then a real handoff needs an explicit report",async({page})=>{
  const actions=await prepare(page);
  await page.context().route(/^https:\/\/www\.linkedin\.com\//,r=>r.fulfill({body:"Mock network"}));
  await button(page,"Choose LinkedIn").click();
  await button(page,"Draft LinkedIn").click();
  const send=button(page,"Log LinkedIn in HubSpot"),link=button(page,"Copy & open LinkedIn");
  await expect(send).toHaveCount(0);
  await page.evaluate(()=>{
    const open=window.open;
    window.open=()=>{window.open=open;return null;};
  });
  await link.click();await expect(page.getByText(/Allow pop-ups/)).toBeVisible();
  await expect(send).toHaveCount(0);expect(actions).toEqual([]);
  const waiting=page.waitForEvent("popup");await link.click();
  const tab=await waiting;await tab.waitForURL(/^https:\/\/www\.linkedin\.com\//);await tab.close();
  expect(actions).toEqual(["open"]);
  await send.click();await expect(page.getByText("LinkedIn logged in HubSpot")).toBeVisible();
  expect(actions).toEqual(["open","confirm"]);
});

for (const same of [true, false]) test('a missing phone lookup only enables calling the same verified person · ' + same, async ({page}) => {
  const current = {...task, type:'TODO', phone:'', subject:'Find current decision maker | North Demo'}
  const posts: string[] = []
  await page.route('**/api/**', route => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const send = (json: object) => route.fulfill({json})
    if (req.method() === 'POST') posts.push(path + '/' + req.postDataJSON().action)
    if (path.endsWith('/session')) return send({actor:current.owner, demo:false, ai:false})
    if (path.endsWith('/tasks')) return send({owner:current.owner,tasks:[current],total:1,after:null})
    if (path.endsWith('/phones')) return send({
      status:'existing', profile:req.postDataJSON().profile, budget:usage,
      phone:'+966500000002', contactId:same ? current.contactId : '999',
    })
    return route.fulfill({status:503,json:{}})
  })
  await page.goto('/worklist')
  await button(page,'View Saud').click()
  await button(page,'Choose Call').click()
  await button(page,'Start call').click()
  const dial = page.getByRole('button', {name:/Call via Maqsam/})
  await expect(dial).toHaveCount(0)
  await button(page,'Find phone from LinkedIn').click()
  await expect(page.getByText('Already in HubSpot · Free')).toBeVisible()
  await button(page,'Back to task').click()
  await expect(page.getByRole('dialog',{name:'Find phone from LinkedIn'})).toBeHidden()
  if (same) {
    await expect(dial).toContainText('+966500000002')
    await expect(page.getByLabel('Call comment',{exact:true})).toBeFocused()
  } else {
    await expect(page.getByText('No verified number yet. Look it up here or choose another channel.')).toBeVisible()
    await expect(dial).toHaveCount(0)
  }
  expect(posts).toEqual(['/api/workspace/phones/check'])
})
