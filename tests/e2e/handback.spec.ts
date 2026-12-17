import {test,expect,type Page} from "@playwright/test";
async function channel(page:Page,which:"whatsapp"|"linkedin",restore:"ok"|"conflict"|"broken"|"offline"="ok"){
 const task={id:"200",owner:"daniel",contactId:"201",companyId:"202",company:"Example Services",firstName:"Alex",
   phone:"+201000000000",linkedin:"https://www.linkedin.com/in/example-outreach",country:"Egypt",subject:"Call Alex",
   doNotContact:false,type:"CALL",status:"NOT_STARTED",kind:"new",whatsappOptIn:true,due:new Date(Date.now()-3600000).toISOString()};
 const posts:{path:string,data:Record<string,unknown>}[]=[];
 let recovered=0,opens=0,requested="";
 const sample="Message actually opened · تفاصيل للتجربة فقط";
 const expiresAt=Date.now()+1_799_000;
 const token={handoff:"test-handoff",expiresAt};
 const receipt="r".repeat(16)+"."+"T".repeat(22)+"."+"a".repeat(128);
 await page.context().route(/^https:\/\/(wa\.me|www\.linkedin\.com)\//,r=>r.fulfill({body:"Mock external app"}));
 await page.route("**/api/**",r=>{
   const req=r.request(),path=new URL(req.url()).pathname;
   const json=(value:object,status=200)=>r.fulfill({json:value,status});
   if(path.endsWith("/session"))return json({actor:"daniel",ai:false,demo:false});
   if(path.endsWith("/tasks")&&req.method()==="GET")return json({owner:"daniel",total:1,tasks:[task],after:null});
   if(path.endsWith("/handoff")){
     const data=req.postDataJSON();
     if(data.action==="recover"){
       recovered++;expect(data).toEqual({action:"recover",receipt,channel:which,taskId:task.id,companyId:task.companyId,contactId:task.contactId});
       if(restore==="conflict")return json({error:"Changed owner"},409);
       if(restore==="offline"&&recovered===1)return json({error:"Offline"},503);
       return json({...token,body:requested,consent:which==="whatsapp"});
     }
     opens++;requested=data.draft;
     return json(restore==="broken"?token:{...token,receipt});
   }
   if(req.method()==="POST"){
     posts.push({path,data:req.postDataJSON()});
     return path.endsWith("/activity")?json({logged:true,activityId:"77"}):json({},403);
   }
   return json({tasks:[],items:[],results:[],status:"unavailable",dailyActivities:[]});
 });
 const button=(name:string)=>page.getByRole("button",{name,exact:true});
 const ready=async()=>{
   await expect(page.getByRole("heading",{name:"Alex",exact:true})).toBeVisible();
 };
 await page.goto("/?rep=daniel&screen=outreach&review=contact");await ready();
 const label=which==="whatsapp"?"WhatsApp":"LinkedIn";
 await page.getByRole("list",{name:"Outreach sequence"}).getByRole("button",{name:label,exact:true}).click();
 await page.getByLabel("Draft",{exact:true}).fill(sample);
 const link=button(which==="whatsapp"?"Open WhatsApp":"Copy & open LinkedIn");
 const popup=page.waitForEvent("popup");
 await link.click();const tab=await popup;await tab.waitForURL(/^https:\/\/(wa\.me|www\.linkedin\.com)\//);await tab.close();
 await expect(button("Log "+label+" in HubSpot")).toBeVisible();
 expect(posts).toHaveLength(0);
 const stored=()=>page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith("sdr.channel-review.")).map(k=>sessionStorage.getItem(k)));
 const reload=async()=>{await page.reload();await ready()};
 return {posts,link,sample,stored,reload,button,label,state:()=>({opens,recovered,requested})};
}
for(const which of ["whatsapp","linkedin"] as const)test("reopen the same task without sending or losing the "+which+" confirmation",async({page})=>{
 const h=await channel(page,which);
 const cache=await h.stored();
 expect(cache).toHaveLength(1);
 expect(cache[0]).not.toMatch(/Message actually|تفاصيل|example-outreach|201000000000|test-handoff/);
 expect(h.state().requested).toBe(h.sample);
 for(let n=1;n<=2;n++){
   await h.reload();
   await expect(page.getByRole("region",{name:"Review "+h.label+" message"})).toBeVisible();
   await expect(h.link).toHaveCount(0);
   await expect(page.getByLabel("Sent text",{exact:true})).toHaveValue(h.sample);
   await expect(h.button("Mark done in HubSpot")).toBeDisabled();
   expect(h.posts).toHaveLength(0);expect(h.state().opens).toBe(1);
 }
 if(which==="whatsapp"){
   await page.getByLabel("Sent text",{exact:true}).fill("Final version typed outside");
   await h.button("Log WhatsApp in HubSpot").click();
   await expect(page.getByText("WhatsApp logged in HubSpot.")).toBeVisible();
   expect(h.posts).toHaveLength(1);
   expect(h.posts[0].data).toMatchObject({body:"Final version typed outside",taskId:"200",channel:which,confirm:true,handoff:"test-handoff"});
 }else{
   await h.button("Copy LinkedIn text").click();
   await h.button("Not sent").click();
   expect(h.posts).toHaveLength(0);
 }
 await expect.poll(h.stored).toHaveLength(0);
 await h.reload();
 await expect(page.getByRole("region",{name:"Review "+h.label+" message"})).toHaveCount(0);
 expect(h.state().opens).toBe(1);
});
for(const mode of ["conflict","broken","offline"] as const)test("a "+mode+" recovery never reopens a channel, restores stale text or writes to HubSpot",async({page})=>{
 const h=await channel(page,"whatsapp",mode);
 await h.reload();
 const review=page.getByRole("region",{name:"Review WhatsApp message"});
 await expect(review).toBeVisible();
 await expect(review.getByText(/Check WhatsApp/i)).toBeVisible();
 await expect(h.link).toHaveCount(0);
 await expect(page.getByLabel("Sent text",{exact:true})).toHaveCount(0);
 await expect(h.button("Log WhatsApp in HubSpot")).toHaveCount(0);
 if(mode==="offline"){
   await h.button("Retry review").click();
   await expect(page.getByLabel("Sent text",{exact:true})).toHaveValue(h.sample);
   await h.button("Not sent").click();
 }else{
   await h.button("I checked · clear reminder").click();
 }
 await expect.poll(h.stored).toHaveLength(0);
 expect(h.state().opens).toBe(1);
 expect(h.posts).toHaveLength(0);
});

test("keep the open confirmation in view, protect internal notes and let a reply take priority",async({page})=>{
 const h=await channel(page,"linkedin");
 const lane=page.getByRole("list",{name:"Outreach sequence"});
 await expect(lane.getByRole("button",{name:"Call",exact:true})).toBeDisabled();
 await expect(h.button("Mark done in HubSpot")).toBeDisabled();
 await page.getByText("Review or edit the sent text").click();
 await page.getByLabel("Sent text",{exact:true}).fill("Private sales brief · manager review");
 await expect(h.button("Log LinkedIn in HubSpot")).toBeDisabled();
 await expect(h.button("Copy LinkedIn text")).toBeDisabled();
 await expect(page.getByText(/Remove the private sales brief/)).toBeVisible();
 await h.button("Reply received · pause").click();
 await expect(page.getByText(/Check LinkedIn.*before resuming/)).toBeVisible();
 await expect(h.button("Mark done in HubSpot")).toBeEnabled();
 await expect(page.getByLabel("Sent text",{exact:true})).toHaveCount(0);
 expect(h.posts.some(r=>r.path.endsWith("/activity"))).toBe(false);
});
test("expiring a confirmation keeps only a reminder and cannot log a stale send",async({page})=>{
 const h=await channel(page,"whatsapp");
 await page.evaluate(()=>{
   const key=Object.keys(sessionStorage).find(k=>k.startsWith("sdr.channel-review."))!;
   const stored=JSON.parse(sessionStorage.getItem(key)!);
   sessionStorage.setItem(key,JSON.stringify({...stored,expiresAt:Date.now()-1}));
 });
 await h.reload();
 await expect(h.button("I checked · clear reminder")).toBeVisible();
 expect(JSON.parse((await h.stored())[0]!)).toEqual({expiresAt:0,receipt:""});
 await h.button("I checked · clear reminder").click();
 await expect(page.getByText(/Restriction not confirmed/)).toHaveCount(0);
 await expect(h.link).toHaveCount(0);expect(h.posts).toHaveLength(0);
});

test("the tab badge follows a real handoff and clearing it never logs a message",async({page})=>{
 const h=await channel(page,"linkedin");
 const badge=h.button("Check sends · 1");
 await expect(badge).toBeVisible();
 await badge.click();
 const list=page.getByRole("dialog",{name:"Check sends"});
 await expect(list).toContainText("LinkedIn");
 await expect(list).toContainText(/\d+ min left/);
 await expect(list).not.toContainText(/Message actually|201000000000|test-handoff|example-outreach/);
 await list.getByRole("button",{name:/Review Alex/}).click();
 await expect(list).not.toBeVisible();
 expect(h.state().opens).toBe(1);
 expect(h.state().recovered).toBe(0);
 await h.button("Not sent").click();
 await expect(badge).toHaveCount(0);
 expect(h.posts).toHaveLength(0);
});

for(const view of ["Contact review","Outreach"] as const)test(view+" returns to another task without sending, overwriting edits or rescheduling",async({page})=>{
 await page.setViewportSize({width:360,height:740});
 const at=Date.now(),due=(offset:number)=>new Date(at+offset).toISOString();
 const row={owner:"daniel",id:"320",contactId:"31",companyId:"33",company:"North Store",firstName:"Anne",
   phone:"+201000000001",linkedin:"https://www.linkedin.com/in/example-outreach",country:"Egypt",subject:"Call Anne",
   doNotContact:false,type:"CALL",status:"NOT_STARTED",kind:"new",whatsappOptIn:true,due:due(-90000)};
 const other={...row,id:"321",company:"South Branch",firstName:"Omar",contactId:"32",companyId:"44",subject:"Call Omar",due:due(-70000)};
 const later={...other,id:"322",contactId:"35",firstName:"Lee",kind:"followup",subject:"Call Lee later",due:due(2300000)};
 const stopped={...other,id:"323",contactId:"36",firstName:"Hidden",doNotContact:true};
 const writes:string[]=[];
 await page.addInitScript(()=>{
  for(const [key,raw] of [["rep.daniel.321.whatsapp","bad marker"],["rep.daniel.322.linkedin","{}"],["rep.daniel.323.whatsapp","{}"],
   ["live.daniel.320.linkedin","{}"],["rep.marita.320.whatsapp","{}"]])sessionStorage.setItem("sdr.channel-review.v1."+key,raw);
 });
 await page.route("**/api/**",route=>{
   const req=route.request(),u=new URL(req.url());
   if(req.method()!=="GET")writes.push(u.pathname);
   if(u.pathname.endsWith("/session"))return route.fulfill({json:{actor:"daniel",ai:false,demo:false}});
   if(u.pathname.endsWith("/tasks"))return route.fulfill({json:{owner:"daniel",total:4,tasks:[row,other,later,stopped],after:null}});
   return route.fulfill({json:{tasks:[],items:[],results:[],status:"unavailable",dailyActivities:[]}});
 });
 await page.goto("/");
 const button=(name:string)=>page.getByRole("button",{name,exact:true});
 await button("Outreach").click();
 if(view==="Contact review")await button("Review a contact").click();
 await expect(page.getByRole("heading",{name:"Anne",exact:true})).toBeVisible();
 if(view==="Contact review"){
  await page.getByText("Find another task",{exact:true}).click();
  await page.getByRole("searchbox",{name:"Search tasks"}).fill("Anne");
 }
 else{
  await button("Next task").click();
  await expect(page.getByRole("heading",{name:"Omar",exact:true})).toBeVisible();
  await expect(page.getByRole("region",{name:"Review WhatsApp message"})).toBeVisible();
  // An unconfirmed handoff also protects the card when skipping it.
  page.once("dialog", async dialog => {
    expect(dialog.type()).toBe("confirm");
    expect(dialog.message()).toContain("Leave this draft?");
    await dialog.accept();
  });
  await button("Next task").click();
  await button("Return to skipped · 2").click();
 }
 await page.getByLabel("Draft",{exact:true}).fill("Keep this edit");
 await button("Check sends · 2").click();
 const list=page.getByRole("dialog",{name:"Check sends"});
 await expect(list).toContainText("This tab");
 await expect(list).toContainText(/expired|unavailable/i);
 await expect(list).not.toContainText(/Hidden|Keep this edit|bad marker|2010000|example-outreach/);
 expect(await list.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
 if(view==="Outreach")await expect(list.getByRole("button",{name:/Review Lee/})).toBeDisabled();
 page.once("dialog",dialog=>dialog.dismiss());
 const go=list.getByRole("button",{name:/Review Omar/});
 await go.click();
 await expect(list).toBeVisible();
 await expect(page.getByLabel("Draft",{exact:true})).toHaveValue("Keep this edit");
 page.once("dialog",dialog=>dialog.accept());
 await go.click();
 await expect(list).not.toBeVisible();
 await expect(page.getByRole("heading",{name:"Omar",exact:true})).toBeVisible();
 const pending=page.getByRole("region",{name:"Review WhatsApp message"});
 await expect(pending).toBeFocused();
 await expect(pending).toBeInViewport();
 await expect(page.getByRole("button",{name:"Open WhatsApp"})).toHaveCount(0);
 await button("I checked · clear reminder").click();
 await expect(button("Check sends · 1")).toBeVisible();
 expect(writes).toEqual([]);
});

test("a missing second task page is visible inside the check list, without an automatic CRM retry",async({page})=>{
 const h=await channel(page,"whatsapp");
 const task={id:"200",owner:"daniel",contactId:"201",companyId:"202",company:"Example Services",firstName:"Alex",
   phone:"+201000000000",country:"Egypt",subject:"Call Alex",doNotContact:false,type:"CALL",status:"NOT_STARTED",
   kind:"new",whatsappOptIn:true,due:new Date(Date.now()-3600000).toISOString()};
 let pages=0;
 await page.route("**/api/workspace/tasks?*",route=>{
  pages++;
  return new URL(route.request().url()).searchParams.has("after")
    ?route.fulfill({status:403,json:{}}):route.fulfill({json:{owner:"daniel",tasks:[task],total:2,after:"1000"}});
 });
 await h.reload();
 await h.button("Check sends · 1").click();
 await expect(page.getByRole("dialog",{name:"Check sends"})).toContainText("Partial list");
 expect(h.posts).toHaveLength(0);expect(pages).toBe(2);
});
