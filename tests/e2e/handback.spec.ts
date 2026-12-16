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
   await button("Worklist").click();
   await expect(page.getByRole("heading",{name:"Alex",exact:true})).toBeVisible();
 };
 await page.goto("/");await ready();
 const label=which==="whatsapp"?"WhatsApp":"LinkedIn";
 await page.getByRole("list",{name:"Outreach sequence"}).getByRole("button",{name:label,exact:true}).click();
 await page.getByLabel("Draft",{exact:true}).fill(sample);
 const link=page.getByRole("link",{name:which==="whatsapp"?"Open WhatsApp":"Copy & open profile",exact:true});
 const popup=page.waitForEvent("popup");
 await link.click();const tab=await popup;await tab.waitForURL(/^https:\/\/(wa\.me|www\.linkedin\.com)\//);await tab.close();
 await expect(button("I sent it · Log in HubSpot")).toBeVisible();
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
   await h.button("I sent it · Log in HubSpot").click();
   await expect(page.getByText("WhatsApp logged in HubSpot.")).toBeVisible();
   expect(h.posts).toHaveLength(1);
   expect(h.posts[0].data).toMatchObject({body:"Final version typed outside",taskId:"200",channel:which,confirm:true,handoff:"test-handoff"});
 }else{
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
 await expect(h.button("I sent it · Log in HubSpot")).toHaveCount(0);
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
 await expect(h.button("I sent it · Log in HubSpot")).toBeDisabled();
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
