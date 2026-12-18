import {test,expect,type Page} from "@playwright/test";

const button=(page:Page,name:string)=>page.getByRole("button",{name,exact:true});
const channel=(page:Page,name:string)=>page.getByRole("group",{name:"Outreach channel"}).getByRole("button",{name,exact:true});
const draft=(page:Page)=>page.getByLabel("Draft",{exact:true});
const danielReview="/worklist?signin=manager&rep=daniel";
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
    type:"CALL",insights:true,status:"NOT_STARTED",domain:"example.invalid",ats:{linked:true,vendor:"Talentera",careerUrl:"https://example.invalid/careers"},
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
      if(path.endsWith("/tasks"))return send({completed:true,taskId:r.postDataJSON().taskId});
      if(path.endsWith("/call"))return send({code:"accepted",retryAfterSeconds:45});
      if(path.endsWith("/activity"))return send({logged:true});
      if(path.endsWith("/requests"))return send({...r.postDataJSON(),id:"7",owner:h["x-workspace-owner"],filled:0});
      if(path.endsWith("/draft"))return send({local:false,source:null,draft:r.postDataJSON().lang==="ar"?arabicDraft:
        {call:"Sample opener",subject:"Sample",whatsapp:"Sample message",email:"Sample email",linkedin:"Sample LinkedIn"}});
      return route.fulfill({status:403,json:{}});
    }
    if(path.endsWith("/session"))return send({actor,managerName:actor==="manager"?managerName:undefined,demo:false,ai:true,pinsPaused:true,access:{marita:true,daniel:true}});
    if(path.endsWith("/tasks"))return send({owner,tasks:tasks(owner),total:sample.length,after:null});
    if(path.endsWith("/call"))return send({status:h["x-workspace-owner"]==="daniel"&&h["x-workspace-mode"]==="live"&&url.searchParams.get("taskId")==="100"?"logged":"unknown",outcome:"no_answer",activityId:"345"});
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

async function openCall(page:Page, name="Saud"){
  await button(page,"View "+name).click();
  await button(page,"Start call").click();
  await expect(page.getByRole("dialog",{name:"Outreach for "+name})).toBeVisible();
}

async function live(page:Page) {
  await page.goto(danielReview);
  await button(page,"Open live worklist").click();
  await openCall(page);
}

for(const width of [1440,390]){
 test("manager previews every rep without a live action or inherited drafts at "+width,async({page})=>{
   await page.setViewportSize({width,height:960});
   const posts=await mock(page);
   for(const rep of ["daniel","ursula","zein","marita"]){
     await page.goto("/worklist?rep="+rep+"&signin=manager&mode=live");
     await expect(page.getByText("Abdullah · Manager",{exact:true})).toBeVisible();
     await expect(page.getByRole("group",{name:"Select worklist"}).getByRole("button",{name:new RegExp(rep,"i")})).toHaveAttribute("aria-pressed","true");
     await button(page,"Preview without writes").click();
     await openCall(page);
     const dialog=page.getByRole("dialog",{name:"Outreach for Saud"});
     await expect(dialog).toContainText("Preview only");
     await expect(draft(page)).toHaveValue(new RegExp(rep+" from "+(rep==="daniel"?"Evalufy":"Talentera"),"i"));
     await expect(page.getByRole("button",{name:/Call via Maqsam/})).toHaveCount(0);
     await expect(button(page,"Log call in HubSpot")).toHaveCount(0);
     if(rep==="daniel")await screenshots(page,width===1440?"01-contact-review":"07-mobile");
   }
   for(const name of ["Email","WhatsApp","LinkedIn"]){
     await channel(page,name).click();
     const dialog=page.getByRole("dialog",{name:"Outreach for Saud"});
     await expect(dialog.locator('a[href^="mailto:"],a[href^="tel:"],a[href*="wa.me"],a[href*="linkedin.com"]')).toHaveCount(0);
     await expect(dialog).toContainText("Calls, messages and HubSpot updates are disabled");
     await expect(dialog).toContainText(name==="WhatsApp"?"+966500000000":name==="Email"?"sample0@example.invalid":"https://www.linkedin.com/in/sample-test");
     if(name==="WhatsApp"){
       await button(page,"العربية").click();
       await draft(page).fill("هلا سعود، معك ماريتا من تالنتيرا. كيف توحّدون توظيف التمريض بين الفرعين؟");
       await expect(draft(page)).toHaveValue(/ماريتا/);
       await expect(button(page,"Open WhatsApp")).toBeDisabled();
     }
     if(name==="LinkedIn")await expect(button(page,"Copy & open LinkedIn")).toBeDisabled();
     if(width===1440)await screenshots(page,name==="WhatsApp"?"03-whatsapp":name==="Email"?"08-email":"09-linkedin");
   }
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   await page.reload();
   await expect(button(page,"Preview without writes")).toBeEnabled();
   await expect(draft(page)).toHaveCount(0);
   expect(posts).toEqual([]);
 });
}

test("a manager can keep edited drafts when dismissing outreach or navigating to another contact",async({page})=>{
 const posts=await mock(page);
 await live(page);
 await draft(page).fill("Keep this text");
 await channel(page,"Email").click();
 page.once("dialog",async d=>{expect(d.message()).toContain("unsaved draft");await d.dismiss()});
 await button(page,"Back to queue").click();
 await channel(page,"Call").click();
 await expect(draft(page)).toHaveValue("Keep this text");
 page.once("dialog",async d=>d.accept());
 await button(page,"Close outreach").click();
 await openCall(page,"Salma");
 await expect(draft(page)).toHaveValue(/Salma/);
 expect(posts).toEqual([]);
});

test("a manager explicitly enters live mode, confirms a message and completes the task separately",async({page})=>{
 await page.setViewportSize({width:1440,height:960});
 const posts=await mock(page);
 await page.goto("/?signin=manager&rep=daniel&screen=outreach&mode=live");
 await expect(button(page,"Open live worklist")).toBeEnabled();
 await screenshots(page,"05-confirm");
 await button(page,"Open live worklist").click();
 await openCall(page);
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
 await expect(page.getByText(/Call logged in HubSpot/)).toBeVisible();
 await expect(button(page,"Log call in HubSpot")).toHaveCount(0);
 expect(posts).toHaveLength(1);
 await channel(page,"Email").click();
 await expect(page.getByText(/Daniel must connect Gmail/)).toBeVisible();
 await button(page,"العربية").click();
 await button(page,"AI draft").click();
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
 await button(page,"Back to queue").click();
 await button(page,"Mark complete").click();
 expect(posts).toHaveLength(3);
 await button(page,"Complete task").click();
 await expect(page.getByText("Completed in HubSpot",{exact:true})).toBeVisible();
 expect(posts.map(p=>[p.path,p.owner,p.mode])).toEqual(["call","draft","activity","tasks"].map(x=>["/api/workspace/"+x,"daniel","live"]));
 await button(page,"Daniel Beaini").click();
 await page.getByRole("group",{name:"Select worklist"}).getByRole("button",{name:/Marita/}).click();
 await button(page,"Open live worklist").click();
 await openCall(page);
 await expect(page.getByRole("button",{name:/Call via Maqsam/})).toBeEnabled();
 await expect(draft(page)).toHaveValue(/Marita from Talentera/);
 await button(page,"AI draft").click();
 await expect(draft(page)).toHaveValue("Sample opener");
 expect(posts.at(-1)).toMatchObject({path:"/api/workspace/draft",owner:"marita",mode:"live"});
 await page.reload();
 await expect(button(page,"Open live worklist")).toBeVisible();
});

test("a previously accepted dial restores only the remaining cooldown and allows checking HubSpot without redialing",async({page})=>{
 const start=Date.now();
 await page.clock.setFixedTime(new Date(start));
 await mock(page);
 let calls=0;
 await page.route("**/api/workspace/call",route=>{
   expect(route.request().method()).toBe("POST");
   calls++;
   return route.fulfill({status:429,json:{code:"recent",prior:"accepted",retryAfterSeconds:17}});
 });
 await live(page);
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
 await button(page,"Open live worklist").click();
 await openCall(page);
 await expect(timer).toHaveText("Manual retry in 12s");
 await expect(call).toBeDisabled();
 await button(page,"Check HubSpot").click();
 await expect(page.getByText(/Call logged in HubSpot/)).toBeVisible();
 await page.clock.setFixedTime(new Date(start+17000));
 await expect(timer).toHaveCount(0);
 await expect(call).toHaveCount(0);
 expect(calls).toBe(1);
});

for(const [prior,text] of [
 ["same-number","for this number on another task"],
 ["uncertain","previous request for this number is unconfirmed"],
 ["another-request","request for another number is pending"],
] as const){
 test("a "+prior+" Maqsam pause never claims acceptance for the current task",async({page})=>{
   await page.clock.setFixedTime(new Date());
   await mock(page);
   let calls=0;
   await page.route("**/api/workspace/call",route=>{
     calls++;
     return route.fulfill({status:429,headers:{"Retry-After":"29"},json:{code:"recent",prior}});
   });
   await live(page);
   const call=page.getByRole("button",{name:/Call via Maqsam/});
   await call.click();
   await expect(page.getByRole("timer")).toHaveText("Manual retry in 29s");
   await expect(page.getByText(text,{exact:false})).toContainText("Daniel’s Maqsam dialer");
   await expect(call).toBeDisabled();
   await expect(button(page,"Check HubSpot")).toHaveCount(0);
   await page.goto(danielReview);
   await button(page,"Preview without writes").click();
   await openCall(page);
   await expect(call).toHaveCount(0);
   await expect(page.getByRole("timer")).toHaveCount(0);
   await live(page);
   await expect(call).toBeDisabled();
   await page.goto("/worklist?rep=marita&signin=manager");
   await button(page,"Open live worklist").click();
   await openCall(page);
   await expect(call).toBeEnabled();
   await expect(page.getByRole("timer")).toHaveCount(0);
   expect(calls).toBe(1);
 });
}

test("a rep sees an uncertain request pause without a second dial or a premature call log",async({page})=>{
 await page.clock.setFixedTime(new Date());
 await mock(page,"daniel");
 let calls=0;
 await page.route("**/api/workspace/call",route=>{
   calls++;
   return route.fulfill({status:503,json:{code:"uncertain",retryAfterSeconds:7}});
 });
 await page.goto("/");
 await openCall(page);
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
 await openCall(page);
 await expect(draft(page)).toHaveValue(/Marita from Talentera/);
 await expect(button(page,"Assign")).toHaveCount(0);
 await expect(page.getByRole("region",{name:"Manager controls"})).toHaveCount(0);
 await expect(button(page,"Enable live actions")).toHaveCount(0);
 await expect(button(page,"Start simulation")).toHaveCount(0);
});
