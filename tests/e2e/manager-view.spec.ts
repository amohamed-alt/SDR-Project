import {test,expect,type Page} from "@playwright/test";

const button=(page:Page,name:string)=>page.getByRole("button",{name,exact:true});
const channel=(page:Page,name:string)=>page.getByRole("list",{name:"Outreach sequence"}).getByRole("button",{name,exact:true});
const draft=(page:Page)=>page.getByLabel("Draft",{exact:true});
const danielReview="/?signin=manager&rep=daniel&screen=outreach&review=contact";
const arabicDraft={
  call:"هلا سعود، معك دانيال من إيفاليوفاي. كيف تقارنون خبرة التمريض قبل المقابلة؟",
  subject:"موقف قصير لمرشحي التمريض",
  email:"هلا سعود،\n\nلو تقدّم ممرضَين عندكم، كيف تقيّمون ترتيب الحالات قبل المقابلة؟\n\nدانيال\nإيفاليوفاي",
  whatsapp:"السلام عليكم أستاذ سعود، معك دانيال من إيفاليوفاي. عندي مثال لفرز حالات الطوارئ، يناسبك أرسله؟",
  linkedin:"هلا سعود، عندي مثال قصير لتقييم التمريض قبل المقابلة. ودّك تشوفه؟",
};
const screenshots=async(page:Page,name:string)=>{
  if(!process.env.SDR_WALKTHROUGH_DIR)return;
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:process.env.SDR_WALKTHROUGH_DIR+"/"+name+".png",fullPage:/^(01|02|06|07)-/.test(name),animations:"disabled"});
};
const sample=["Northshore Medical","Greenfield Academy","Cedar Athletics","Harbour Retail","Vista Logistics","Meridian Hotels"];
function tasks(owner:string){
  return sample.map((company,i)=>({
    company,id:"10"+i,owner,contactId:"20"+i,companyId:"30"+i,
    firstName:["Saud","Salma","Ali","Omar","Lina","Fahad"][i],title:"Talent Acquisition Lead",
    phone:"+96650000000"+i,email:"sample"+i+"@example.invalid",country:i%2?"United Arab Emirates":"Saudi Arabia",
    linkedin:"https://www.linkedin.com/in/sample-test/",whatsappOptIn:true,emailOptOut:false,
    subject:i===2?"Follow-up · Hiring review":"[SDR · Abdullah] Call · "+company,
    kind:i===2?"followup":"new",assignedByAbdullah:i!==2,managedNew:i!==2,
    type:"CALL",status:"NOT_STARTED",domain:"example.invalid",ats:{linked:true,vendor:"Talentera",careerUrl:"https://example.invalid/careers"},
    doNotContact:false,due:new Date(Date.now()-(i===2?-3600:600-i)*1000).toISOString(),
  }));
}
async function mock(page:Page,actor="manager",managerName="Abdullah") {
  const posts:Array<{path:string;owner:string;mode:string;confirm:string;body:Record<string,unknown>}>=[];
  await page.route("**/api/**",route=>{
    const r=route.request(),url=new URL(r.url()),path=url.pathname,h=r.headers();
    const owner=url.searchParams.get("owner")||"marita";
    const send=(json:unknown)=>route.fulfill({json});
    if(path.endsWith("/handoff"))return send({handoff:"stub-manager",expiresAt:Date.now()+300000});
    if(r.method()!=="GET"){
      posts.push({path,owner:h["x-workspace-owner"],mode:h["x-workspace-mode"],confirm:h["x-workspace-confirm"],body:r.postDataJSON()});
      if(path.endsWith("/tasks"))return send({completed:true});
      if(path.endsWith("/call"))return send({code:"accepted",retryAfterSeconds:45});
      if(path.endsWith("/activity"))return send({logged:true});
      if(path.endsWith("/requests"))return send({...r.postDataJSON(),id:"7",owner:h["x-workspace-owner"],filled:0});
      if(path.endsWith("/draft"))return send({local:false,source:null,draft:r.postDataJSON().lang==="ar"?arabicDraft:
        {call:"Sample opener",subject:"Sample",whatsapp:"Sample message",email:"Sample email",linkedin:"Sample LinkedIn"}});
      return route.fulfill({status:403,json:{}});
    }
    if(path.endsWith("/session"))return send({actor,managerName:actor==="manager"?managerName:undefined,demo:false,ai:true,pinsPaused:true,access:{marita:true,daniel:true}});
    if(path.endsWith("/tasks"))return send({owner,tasks:tasks(owner),total:sample.length,after:null});
    if(path.endsWith("/call"))return send({status:h["x-workspace-owner"]==="daniel"&&h["x-workspace-mode"]==="live"&&url.searchParams.get("taskId")==="100"?"logged":"unknown"});
    if(path.endsWith("/requests"))return send({items:[]});
    if(path.endsWith("/gmail"))return send({configured:true,connected:false,delegated:false,canSend:false,email:"demo-"+url.searchParams.get("organizer")+"@talentera.com"});
    if(path.endsWith("/status")){
      const id=url.searchParams.get("organizer");
      return send({organizerId:id,configured:true,connected:false,timeZone:"Asia/Riyadh",expectedEmail:"demo-"+id+"@talentera.com",
        bassamEmail:"bassam@talentera.com",salesOwners:[{name:"Sample host",id:"115",email:"host@talentera.com"}]});
    }
    if(path.endsWith("/dashboard"))return send({meta:{},kpis:{calls:0,connectedCalls:0},dailyActivities:[]});
    if(path.endsWith("/team"))return send({results:[]});
    if(path.endsWith("/morning"))return send({enabled:false});
    return send({items:[],dailyActivities:[],status:"unavailable"});
  });
  return posts;
}

for(const width of [1440,390]){
 test("manager switches all rep worklists and rehearses a full queue without writes at "+width,async({page})=>{
   await page.setViewportSize({width,height:960});
   const posts=await mock(page);
   await page.goto(danielReview);
   await expect(page.getByRole("dialog",{name:"Sign in"})).toHaveCount(0);
   await expect(page.locator("b").filter({hasText:"Abdullah · Manager"})).toBeVisible();
   await expect(draft(page)).toHaveValue(/Daniel from Evalufy/);
   await expect(page.getByRole("region",{name:"Manager controls"})).toContainText("Live");
   await expect(page.getByRole("button",{name:/Call via Maqsam/})).toBeEnabled();
   await button(page,"Start simulation").click();
   await expect(page.getByRole("region",{name:"Manager controls"})).toContainText("Simulation");
   await screenshots(page,width===1440?"01-contact-review":"07-mobile");
   const selector=page.getByRole("combobox",{name:"SDR",exact:true});
   for(const rep of ["ursula","zein","marita"]){
     await selector.selectOption(rep);
     await expect(draft(page)).toHaveValue(new RegExp(rep+" from Talentera","i"));
     await expect(button(page,"Enable live actions")).toBeVisible();
     await expect(page.getByRole("dialog",{name:"Sign in"})).toHaveCount(0);
   }
   await button(page,"Outreach").click();
   await expect(button(page,"Ready · 5")).toBeVisible();
   await page.getByRole("button",{name:/^Simulate call \+/}).click();
   await expect(page.getByText(/No call was placed/)).toBeVisible();
   await page.getByLabel("Call outcome").selectOption("no_answer");
   await button(page,"Simulate call log").click();
   await expect(page.getByText(/Call log simulated/)).toBeVisible();
   if(width===1440)await screenshots(page,"02-queue");
   for(const name of ["Email","WhatsApp","LinkedIn"]){
     await channel(page,name).click();
     await expect(page.locator('a[href^="mailto:"],a[href^="tel:"],a[href*="wa.me"],a[href*="linkedin.com"]')).toHaveCount(0);
     if(name==="WhatsApp"){
       await button(page,"Arabic").click();
       await draft(page).fill("هلا سعود، معك ماريتا من تالنتيرا. لو ممرّض قدّم عندكم على فرعين، كيف تعرفون مين تواصل معه من كل فرع؟ أقدر أرسل لك مثال قصير يوضح كيف تجمعون متابعة الفرعين في ملف واحد للمرشح؟");
     }
     if(name==="LinkedIn")await button(page,"English").click();
     const reviewed=await draft(page).inputValue();
     await button(page,"Preview "+name).click();
     const dialog=page.getByRole("dialog",{name:name+" preview"});
     await expect(dialog).toContainText("Nothing was sent");
     await expect(dialog).toContainText(reviewed);
     await expect(dialog).toContainText(name==="WhatsApp"?"+966500000000":name==="Email"?"sample0@example.invalid":"https://www.linkedin.com/in/sample-test/");
     if(width===1440)await screenshots(page,name==="WhatsApp"?"03-whatsapp":name==="Email"?"08-email":"09-linkedin");
     await button(page,"Back to draft").click();
     if(name!=="Email")await button(page,"Simulate "+name+" log").click();
   }
   await button(page,"Schedule meeting").click();
   await expect(page.getByText("Marita · Booking account")).toBeVisible();
   const guests=page.getByRole("region",{name:"Meeting guests"});
   await expect(guests).toContainText("Always included · bassam@talentera.com");
   await guests.getByRole("checkbox",{name:"Include Marita as a guest"}).uncheck();
   await page.getByLabel(/Sales host ·/).selectOption("115");
   await page.getByLabel("Start time").fill("13:00");
   await button(page,"Preview meeting").click();
   await expect(page.getByText("Nothing was sent, booked or logged.")).toBeVisible();
   const review=page.getByRole("dialog").getByRole("status").filter({hasText:"Invitations to"});
   await expect(review).toContainText("bassam@talentera.com");
   await expect(review).not.toContainText("demo-marita@talentera.com");
   await expect(page.getByRole("link",{name:/connect Google/i})).toHaveCount(0);
   if(width===1440)await screenshots(page,"04-meeting");
   await button(page,"Close scheduler").click();
   await button(page,"Simulate completion").click();
   await button(page,"Confirm simulation").click();
   await expect(button(page,"Ready · 4")).toBeVisible();
   await expect(page.getByRole("heading",{name:"Salma",exact:true})).toBeVisible();
   await button(page,"Review a contact").click();
   await expect(page.getByRole("heading",{name:"Salma",exact:true})).toBeVisible();
   await button(page,"Reset simulation").click();
   await expect(page.getByRole("heading",{name:"Saud",exact:true})).toBeVisible();
   await button(page,"Request tasks").click();
   await button(page,"Simulate request").click();
   await expect(page.getByRole("dialog")).toContainText("No request sent");
   if(width===1440)await screenshots(page,"10-request");
   await page.keyboard.press("Escape");
   await button(page,"Team").click();
   await button(page,"Open Daniel’s worklist").click();
   await expect(page).toHaveURL(url=>url.pathname==="/worklist"&&url.searchParams.get("rep")==="daniel");
   const picker=page.getByRole("group",{name:"Select worklist"});
   await expect(picker.getByRole("button",{name:/Daniel/})).toHaveAttribute("aria-pressed","true");
   await expect(button(page,"Preview without writes")).toBeEnabled();
   await page.goto(danielReview);
   await expect(draft(page)).toHaveValue(/Daniel from Evalufy/);
   await expect(button(page,"Enable live actions")).toBeVisible();
   await button(page,"Refresh").click();
   await expect(page.getByRole("button",{name:/^Simulate call \+/})).toBeVisible();
   await page.reload();
   await expect(page.getByRole("button",{name:/^Simulate call \+/})).toBeVisible();
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   expect(posts).toEqual([]);
 });
}

test("manager can keep an edited draft when changing rows, filters or scope",async({page})=>{
 const posts=await mock(page);
 await page.goto(danielReview);
 await expect(page.getByRole("searchbox",{name:"Search tasks"})).not.toBeVisible();
 await page.getByText("Find another task",{exact:true}).click();
 await draft(page).fill("Keep this text");
 const other=page.getByRole("button",{name:/Greenfield Academy/});
 await page.getByPlaceholder("Search all tasks in this view").fill("Saud");
 await page.getByPlaceholder("Search all tasks in this view").clear();
 for(const target of [other,button(page,"Overdue"),page.getByRole("button",{name:/^Follow-up/}),button(page,"Worklist")]){
   page.once("dialog",async d=>{expect(d.message()).toContain("Unsaved edits");await d.dismiss()});
   await target.click();
   await expect(draft(page)).toHaveValue("Keep this text");
 }
 page.once("dialog",async d=>d.accept());
 await other.click();
 await expect(draft(page)).toHaveValue(/Salma/);
 await page.getByRole("combobox",{name:"SDR",exact:true}).selectOption("marita");
 await expect(draft(page)).toHaveValue(/Marita from Talentera/);
 expect(posts).toEqual([]);
});

test("managers start live, preserve optional practice and dial a named rep in one click",async({page})=>{
 await page.setViewportSize({width:1440,height:960});
 const posts=await mock(page);
 await page.goto("/?signin=manager&rep=daniel&screen=outreach&mode=simulate");
 await expect(button(page,"Ready · 5")).toBeVisible();
 await expect(page.getByRole("button",{name:/Call via Maqsam/})).toBeEnabled();
 await button(page,"Start simulation").click();
 await button(page,"Enable live actions").click();
 await screenshots(page,"05-confirm");
 await button(page,"Stay in simulation").click();
 expect(posts).toHaveLength(0);
 await button(page,"Enable live actions").click();
 await button(page,"Go live for Daniel").click();
 const call=page.getByRole("button",{name:/Call via Maqsam/});
 await expect(call).toBeEnabled();
 await screenshots(page,"06-live");
 await expect(call).toContainText("Daniel");
 expect(posts).toHaveLength(0);
 await call.click();
 await expect(page.getByText(/Call requested on Daniel/)).toBeVisible();
 await expect(call).toBeDisabled();
 await expect(page.getByRole("timer")).toContainText("Manual retry in");
 expect(posts[0]).toMatchObject({path:"/api/workspace/call",owner:"daniel",mode:"live",confirm:"dial",body:{owner:"daniel"}});
 await button(page,"Check HubSpot").click();
 await expect(page.getByText("Call logged in HubSpot",{exact:true})).toBeVisible();
 await expect(button(page,"Log call in HubSpot")).toHaveCount(0);
 expect(posts).toHaveLength(1);
 await channel(page,"Email").click();
 await expect(page.getByText(/Daniel must connect Gmail/)).toBeVisible();
 await expect(draft(page)).toHaveValue(arabicDraft.email);
 await expect(page.getByLabel("Subject",{exact:true})).toHaveValue(arabicDraft.subject);
 expect(posts.at(-1)).toMatchObject({path:"/api/workspace/draft",owner:"daniel",mode:"live",body:{taskId:"100",lang:"ar"}});
 await expect(page.locator('a[href^="mailto:"],a[href*="mail.google.com"]')).toHaveCount(0);
 await channel(page,"WhatsApp").click();
 await expect(draft(page)).toHaveValue(arabicDraft.whatsapp);
 await expect(button(page,"Log WhatsApp in HubSpot")).toHaveCount(0);
 await page.context().route(/^https:\/\/wa\.me\//,r=>r.fulfill({body:"Mock WhatsApp"}));
 const waiting=page.waitForEvent("popup");
 await button(page,"Open WhatsApp").click();
 const tab=await waiting;
 await tab.waitForURL(/^https:\/\/wa\.me\//);
 expect(new URL(tab.url()).pathname).toBe("/966500000000");
 expect(new URL(tab.url()).searchParams.get("text")).toBe(arabicDraft.whatsapp);
 expect(posts.map(p=>p.path)).toEqual(["/api/workspace/call","/api/workspace/draft"]);
 await tab.close();
 await button(page,"Log WhatsApp in HubSpot").click();
 await expect(page.getByText("WhatsApp logged in HubSpot")).toBeVisible();
 await button(page,"Mark done in HubSpot").click();
 await button(page,"Confirm completion").click();
 await expect(button(page,"Ready · 4")).toBeVisible();
 expect(posts.map(p=>[p.path,p.owner,p.mode])).toEqual(["call","draft","activity","tasks"].map(x=>["/api/workspace/"+x,"daniel","live"]));
 await page.getByRole("combobox",{name:"SDR",exact:true}).selectOption("marita");
 await expect(page.getByRole("button",{name:/Call via Maqsam/})).toBeEnabled();
 await expect(draft(page)).toHaveValue(/Marita from Talentera/);
 await button(page,"AI draft").click();
 await expect(draft(page)).toHaveValue("Sample opener");
 expect(posts.at(-1)).toMatchObject({path:"/api/workspace/draft",owner:"marita",mode:"live"});
 await page.reload();
 await expect(button(page,"Start simulation")).toBeVisible();
});

test("a previously accepted dial restores only the remaining cooldown and allows checking HubSpot without redialing",async({page})=>{
 const start=Date.parse("2026-12-14T09:00:00Z");
 await page.clock.setFixedTime(new Date(start));
 await mock(page);
 let calls=0;
 await page.route("**/api/workspace/call",route=>{
   expect(route.request().method()).toBe("POST");
   calls++;
   return route.fulfill({status:429,json:{code:"recent",prior:"accepted",retryAfterSeconds:17}});
 });
 await page.goto(danielReview);
 const call=page.getByRole("button",{name:/Call via Maqsam/});
 const timer=page.getByRole("timer");
 await call.click();
 await expect(timer).toHaveText("Manual retry in 17s");
 await expect(call).toBeDisabled();
 await expect(page.getByText(/already accepted this task’s request.*Daniel/)).toBeVisible();
 await expect(button(page,"Check HubSpot")).toBeEnabled();
 const stored=await page.evaluate(()=>Object.entries(sessionStorage).filter(([key])=>key.startsWith("sdr-dial-")));
 expect(stored).toHaveLength(1);
 expect(JSON.stringify(stored)).not.toMatch(/daniel|966500000000|saud|sample0@/i);
 await channel(page,"WhatsApp").click();
 await page.clock.setFixedTime(new Date(start+5000));
 await channel(page,"Call").click();
 await expect(timer).toHaveText("Manual retry in 12s");
 await expect(call).toBeDisabled();
 await page.reload();
 await expect(timer).toHaveText("Manual retry in 12s");
 await expect(call).toBeDisabled();
 await button(page,"Check HubSpot").click();
 await expect(page.getByText("Call logged in HubSpot",{exact:true})).toBeVisible();
 await page.clock.setFixedTime(new Date(start+17000));
 await expect(timer).toHaveCount(0);
 await expect(call).toBeEnabled();
 expect(calls).toBe(1);
});

for(const [prior,text] of [
 ["same-number","for this number on another task"],
 ["uncertain","previous request for this number is unconfirmed"],
 ["another-request","request for another number is pending"],
] as const){
 test("a "+prior+" Maqsam pause never claims acceptance for the current task",async({page})=>{
   await page.clock.setFixedTime(new Date("2026-12-14T09:00:00Z"));
   await mock(page);
   let calls=0;
   await page.route("**/api/workspace/call",route=>{
     calls++;
     return route.fulfill({status:429,headers:{"Retry-After":"29"},json:{code:"recent",prior}});
   });
   await page.goto(danielReview);
   const call=page.getByRole("button",{name:/Call via Maqsam/});
   await call.click();
   await expect(page.getByRole("timer")).toHaveText("Manual retry in 29s");
   await expect(page.getByText(text,{exact:false})).toContainText("Daniel’s Maqsam dialer");
   await expect(call).toBeDisabled();
   await expect(button(page,"Check HubSpot")).toHaveCount(0);
   await button(page,"Start simulation").click();
   await expect(page.getByRole("button",{name:/^Simulate call \+/})).toBeEnabled();
   await expect(page.getByRole("timer")).toHaveCount(0);
   await button(page,"Enable live actions").click();
   await button(page,"Go live for Daniel").click();
   await expect(call).toBeDisabled();
   await page.getByRole("combobox",{name:"SDR",exact:true}).selectOption("marita");
   await expect(call).toBeEnabled();
   await expect(page.getByRole("timer")).toHaveCount(0);
   expect(calls).toBe(1);
 });
}

test("a rep sees an uncertain request pause without a second dial or a premature call log",async({page})=>{
 await page.clock.setFixedTime(new Date("2026-12-14T09:00:00Z"));
 await mock(page,"daniel");
 let calls=0;
 await page.route("**/api/workspace/call",route=>{
   calls++;
   return route.fulfill({status:503,json:{code:"uncertain",retryAfterSeconds:7}});
 });
 await page.goto("/");
 await expect(button(page,"Sign out")).toBeVisible();
 await button(page,"Outreach").click();
 await button(page,"Review a contact").click();
 const call=page.getByRole("button",{name:/Call via Maqsam/});
 await call.click();
 await expect(page.getByText(/Call request unconfirmed.*Daniel/)).toBeVisible();
 await expect(page.getByRole("timer")).toHaveText("Manual retry in 7s");
 await expect(call).toBeDisabled();
 await expect(button(page,"Check HubSpot")).toHaveCount(0);
 expect(calls).toBe(1);
});

test("Bassam sees only performance even from an administrator worklist deep link",async({page})=>{
 const posts=await mock(page,"manager","Bassam");
 await page.goto("/?signin=manager&rep=daniel&screen=worklist&managerName=Abdullah");
 await expect(page.getByText("Bassam · Performance only")).toBeVisible();
 await expect(page.getByRole("heading",{name:"Call performance"})).toBeVisible();
 for(const name of ["Assign","Team","Worklist","Outreach","Ask Talentera","Scheduler","Open GTM command palette"])
   await expect(button(page,name)).toHaveCount(0);
 await page.keyboard.press("Control+k");
 await expect(page.getByRole("dialog")).toHaveCount(0);
 await expect(page.getByRole("region",{name:"Manager controls"})).toHaveCount(0);
 expect(posts).toEqual([]);
});

test("an SDR never gets management controls from manager deep links",async({page})=>{
 await mock(page,"marita");
 await page.addInitScript(()=>sessionStorage.setItem("sdr-practice-Abdullah","live"));
 const owners:string[]=[];
 page.on("request",request=>{
   const url=new URL(request.url());
   if(url.pathname==="/api/workspace/tasks")owners.push(url.searchParams.get("owner")||"");
 });
 await page.goto("/?rep=daniel&screen=worklist&mode=live&managerName=Abdullah");
 await expect(page).toHaveURL(url=>url.pathname==="/worklist"&&!url.searchParams.has("mode")&&!url.searchParams.has("managerName"));
 await expect(page.getByRole("heading",{name:"My worklist",exact:true})).toBeVisible();
 await expect.poll(()=>owners).toContain("marita");
 expect(owners.every(owner=>owner==="marita")).toBe(true);
 await expect(page.getByRole("group",{name:"Select worklist"})).toHaveCount(0);
 await expect(button(page,"Switch rep")).toHaveCount(0);
 await page.goto("/?rep=daniel&screen=outreach&review=contact&mode=live&managerName=Abdullah");
 await expect(draft(page)).toHaveValue(/Marita from Talentera/);
 await expect(page.getByRole("combobox",{name:"SDR",exact:true})).toHaveValue("marita");
 await expect(page.getByRole("region",{name:"Manager controls"})).toHaveCount(0);
 await expect(button(page,"Enable live actions")).toHaveCount(0);
 await expect(button(page,"Start simulation")).toHaveCount(0);
});
