import { test, expect, type Page } from "@playwright/test";

const at="2026-12-15T10:00:00.000Z";
const task={
  id:"101",contactId:"201",companyId:"301",owner:"marita",company:"Cedar Football Club",sector:"sports",
  firstName:"Saud",country:"Saudi Arabia",title:"Talent Acquisition Lead",type:"CALL",kind:"new",subject:"New account",
  status:"NOT_STARTED",priority:"MEDIUM",insights:true,due:"2026-12-15T08:30:00.000Z",
  phone:"+966500000000",email:"test@example.invalid",doNotContact:false,whatsappOptIn:true,managedNew:true,
};
const button=(page:Page,name:string)=>page.getByRole("button",{name,exact:true});
async function queue(page:Page,confirm=true){
  await page.clock.setFixedTime(new Date(at));
  let all=[task,
    {...task,id:"102",companyId:"302",contactId:"202",company:"Valley Medical",firstName:"Salma",phone:"+966500000001",due:"2026-12-15T09:30:00.000Z"},
    {...task,id:"103",companyId:"303",contactId:"203",company:"Harbor Logistics",firstName:"Hani",phone:"+966500000002",
      kind:"followup",subject:"Callback",managedNew:false,due:"2026-12-15T11:00:00.000Z"}];
  const writes:Record<string,unknown>[]=[];
  await page.route("**/api/**",route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    const send=(json:object)=>route.fulfill({json});
    if(path.endsWith("/session"))return send({actor:"marita",ai:false,demo:false});
    if(path.endsWith("/handoff"))return send({handoff:"mock-receipt",expiresAt:Date.parse(at)+300000});
    if(req.method()==="POST"){
      const body=req.postDataJSON();
      writes.push(body);
      if(path.endsWith("/activity"))return send({logged:true,activityId:"700"});
      if(path.endsWith("/tasks")){
        if(body.action==="complete"){
          if(confirm)all=all.filter(t=>t.id!==body.taskId);
          return send({completed:confirm,taskId:body.taskId});
        }
        if(body.action==="reschedule"){
          if(confirm)all=all.map(t=>t.id===body.taskId?{...t,due:body.due}:t);
          return send({rescheduled:true,taskId:confirm?body.taskId:"999",due:body.due});
        }
      }
    }
    if(path.endsWith("/tasks"))return send({owner:"marita",tasks:all,after:null,total:all.length});
    if(path.endsWith("/requests"))return send({items:[]});
    return route.fulfill({status:503,json:{}});
  });
  await page.goto("/worklist");
  await expect(button(page,"View Saud")).toBeVisible();
  return writes;
}

for(const width of [1440,390])test("skip respects edited drafts, due times and HubSpot logging at "+width+"px",async({page})=>{
  await page.setViewportSize({width,height:960});
  const writes=await queue(page);
  await expect(button(page,"Distinct calls · 2")).toBeEnabled();
  await button(page,"Start focus").click();
  const first=page.getByRole("dialog",{name:"Outreach for Saud"});
  const draft=first.getByLabel("Draft",{exact:true});
  await draft.fill("An unsaved opener");
  page.once("dialog",d=>d.dismiss());
  await first.getByRole("button",{name:"Next task"}).click();
  await expect(draft).toHaveValue("An unsaved opener");
  page.once("dialog",d=>d.accept());
  await first.getByRole("button",{name:"Next task"}).click();
  const second=page.getByRole("dialog",{name:"Outreach for Salma"});
  await expect(second).toBeVisible();
  await expect(second.getByRole("button",{name:"Next task"})).toHaveCount(0);
  expect(writes).toHaveLength(0);
  const log=second.getByRole("button",{name:"Log call in HubSpot"});
  await expect(log).toBeDisabled();
  const comment="كلّمني بعد الميتينج الساعة ٣\nFollow up <Thursday> & next steps";
  await second.getByLabel("Call comment").fill(comment);
  await expect(log).toBeDisabled();
  await second.getByLabel("Call outcome",{exact:true}).selectOption("connected");
  await log.click();
  await expect(second.getByText("Call comment saved in HubSpot.")).toBeVisible();
  await second.getByRole("button",{name:"Back to queue"}).click();
  await expect(button(page,"View Saud")).toBeVisible();
  await expect(button(page,"View Salma")).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({taskId:"102",channel:"call",outcome:"connected",comment});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test("WhatsApp opens the exact draft and records only the confirmed final text",async({page})=>{
  await page.context().route(/^https:\/\/wa\.me\//,r=>r.fulfill({body:"Mock chat"}));
  const writes=await queue(page);
  await button(page,"View Saud").click();
  await button(page,"Start call").click();
  const dialog=page.getByRole("dialog",{name:"Outreach for Saud"});
  await dialog.getByRole("button",{name:"WhatsApp",exact:true}).click();
  const edited="هلا سعود، موعد الأربعاء ٣؟ & الخميس";
  await dialog.getByLabel("Draft",{exact:true}).fill(edited);
  const open=async()=>{
    const popup=page.waitForEvent("popup");
    await button(page,"Open WhatsApp").click();
    const tab=await popup;
    await tab.waitForURL(/^https:\/\/wa\.me\//);
    expect(new URL(tab.url()).searchParams.get("text")).toBe(edited);
    await tab.close();
  };
  await open();
  await button(page,"Not sent").click();
  await expect(button(page,"Log WhatsApp in HubSpot")).toHaveCount(0);
  expect(writes).toHaveLength(0);
  await open();
  const sent=dialog.getByLabel("Sent text",{exact:true});
  if(!await sent.isVisible())await dialog.getByText("Review or edit the sent text").click();
  await sent.fill("Final sent message");
  await button(page,"Log WhatsApp in HubSpot").click();
  await expect(dialog).toContainText("WhatsApp logged in HubSpot");
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({channel:"whatsapp",taskId:"101",confirm:true,handoff:"mock-receipt",body:"Final sent message"});
});

for(const confirm of [true,false])test("completion updates the queue only for a verified receipt ("+confirm+")",async({page})=>{
  const writes=await queue(page,confirm);
  await page.getByRole("checkbox",{name:"Complete Saud task"}).click();
  const dialog=page.getByRole("dialog",{name:"Complete this task in HubSpot?"});
  await expect(dialog).toBeVisible();
  expect(writes).toHaveLength(0);
  await dialog.getByRole("button",{name:"Complete task",exact:true}).click();
  if(confirm){
    await expect(button(page,"View Saud")).toHaveCount(0);
    await expect(button(page,"View Salma")).toBeVisible();
    await expect(button(page,"View Hani")).toBeVisible();
  }else{
    await expect(dialog.getByRole("alert")).toContainText("Could not confirm");
    await dialog.getByRole("button",{name:"Cancel"}).click();
    await expect(button(page,"View Saud")).toBeVisible();
  }
  expect(writes).toEqual([{action:"complete",taskId:"101",confirm:true}]);
});

for(const confirm of [true,false])test("a reschedule keeps the expected due time and verifies the receipt ("+confirm+")",async({page})=>{
  const writes=await queue(page,confirm);
  await button(page,"Options for Saud").click();
  await button(page,"Reschedule").click();
  const dialog=page.getByRole("dialog",{name:"Reschedule task"});
  await dialog.getByRole("button",{name:"Tomorrow",exact:true}).click();
  await expect(dialog.locator('input[type=time]')).toHaveValue("11:30");
  expect(writes).toHaveLength(0);
  await dialog.getByRole("button",{name:"Reschedule in HubSpot"}).click();
  if(confirm){
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("heading",{name:"My worklist",exact:true})).toBeVisible();
    await expect(button(page,"View Saud")).toHaveCount(0);
    await expect(button(page,"View Hani")).toBeVisible();
    await button(page,"Upcoming").click();
    await expect(page.getByRole("heading",{name:"Upcoming",exact:true})).toBeVisible();
    await expect(button(page,"View Saud")).toBeVisible();
    await expect(button(page,"View Hani")).toHaveCount(0);
  }else{
    await expect(dialog.getByRole("alert")).toContainText("Could not confirm");
    await dialog.getByRole("button",{name:"Cancel"}).click();
    await expect(button(page,"View Saud")).toBeVisible();
  }
  expect(writes).toEqual([{action:"reschedule",taskId:"101",expectedDue:task.due,due:"2026-12-16T08:30:00.000Z",confirm:true}]);
});

test("focus includes a due decision-maker to-do once without counting it as call stock", async ({page}) => {
  await page.clock.setFixedTime(new Date(at))
  const todo = {...task, type:"TODO", kind:"unknown", managedNew:false, subject:"Find current decision maker"}
  const records = [todo, {...todo,id:"102"}, {...todo,id:"103",contactId:"303",phone:"+966500000001",
    subject:"Follow-up · Wrong number · Check alternate number"}]
  const writes: string[] = []
  await page.route("**/api/**",route=>{
    const req=route.request(),path=new URL(req.url()).pathname
    if(req.method()==="POST") writes.push(path)
    if(path.endsWith("/session"))return route.fulfill({json:{actor:"marita",demo:false,ai:false}})
    if(path.endsWith("/tasks"))return route.fulfill({json:{owner:"marita",tasks:records,total:records.length,after:null}})
    return route.fulfill({status:503,json:{}})
  })
  await page.goto("/worklist")
  await expect(button(page,"Distinct calls · 0")).toBeVisible()
  await button(page,"Start focus").click()
  const dialog=page.getByRole("dialog",{name:"Outreach for Saud"})
  await expect(dialog.getByRole("button",{name:/Call via Maqsam/})).toBeVisible()
  await expect(dialog.getByRole("button",{name:"Next task"})).toHaveCount(0)
  expect(writes).toEqual([])
})
