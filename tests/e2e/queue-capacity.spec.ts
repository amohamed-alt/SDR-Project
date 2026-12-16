import {test,expect} from "@playwright/test";

for(const width of [1440,375])test("separate ready calls, holds and qualifying replies on one screen at "+width,async({page})=>{
 await page.setViewportSize({width,height:840});
 const now=Date.now(),posts:Record<string,unknown>[]=[];
 const task=(id:number,n:number,overrides:object={})=>({
   id:String(id),contactId:"1"+id,companyId:"2"+id,owner:"marita",company:"Office "+id,sector:"retail",firstName:"Buyer"+id,
   country:"Saudi Arabia",type:"CALL",kind:"new",subject:"New account",due:new Date(now-60_000).toISOString(),managedNew:true,status:"NOT_STARTED",
   phone:n?"+96650000000"+n:"",doNotContact:false,...overrides});
 const rows=[
   task(1,1,{kind:"followup",subject:"Callback",managedNew:false}),
   task(2,2,{kind:"followup",subject:"Callback",managedNew:false,due:new Date(now+3600000).toISOString()}),
   task(3,1,{trials:{attempts:1}}),task(4,3,{trials:{attempts:1}}),task(5,4),task(6,0),
   task(7,5,{trials:{replied:true,replyAt:now-60_000,attempts:0}}),task(8,6,{doNotContact:true})];
 let release!:()=>void;
 const received=new Promise<void>(resolve=>{release=resolve});
 await page.route("**/api/**",async route=>{
   const req=route.request(),url=new URL(req.url());
   const send=(x:object)=>route.fulfill({json:x});
   if(req.method()==="POST"){posts.push(req.postDataJSON());return route.fulfill({status:403})}
   if(url.pathname.endsWith("/session"))return send({actor:"marita",ai:false,demo:false});
   if(url.pathname.endsWith("/tasks")){
     const next=url.searchParams.has("after");
     if(next&&url.searchParams.get("scope")==="today")await received;
     return send({owner:"marita",tasks:next?rows.slice(2):rows.slice(0,2),after:next?null:"2",total:8});
   }
   return send({items:[],results:[],dailyActivities:[],contact:"none",company:"none",status:"unavailable",notesChecked:true});
 });
 const button=(name:string)=>page.getByRole("button",{name,exact:true});
 await page.goto("/");
 await button("Outreach").click();
 const coverage=page.getByRole("region",{name:"Call coverage"});
 try{
  await expect(coverage.getByText(/Partial list/)).toBeVisible({timeout:4000});
  await expect(coverage.getByRole("button",{name:/Distinct calls/})).toBeDisabled();
 }finally{release()}
 await expect(coverage.getByText(/4 distinct numbers/)).toBeVisible();
 await expect(coverage.locator("summary")).toContainText("3 now · 1 later · 0 held");
 await expect(button("Review replies · 1")).toBeVisible();
 await button("Distinct calls · 3").click();
 await expect(page.getByRole("heading",{name:"Buyer1",exact:true})).toBeVisible();
 const warning=page.getByRole("note",{name:"Shared number"});
 await expect(warning).toContainText("Verify the recipient");
 await expect(warning).not.toContainText("Buyer3");
 await button("Next task").click();
 await expect(warning).toHaveCount(0);
 await expect(button("Distinct calls · 2")).toBeVisible();
 await expect(coverage.locator("summary")).toContainText("2 now · 1 later · 1 held");
 await expect(page.getByRole("heading",{name:"Buyer4",exact:true})).toBeVisible();
 await expect(page.getByText("8 left",{exact:true})).toBeVisible();
 await expect(button("Return to skipped · 1")).toBeVisible();
 await button("Review replies · 1").click();
 await expect(button("Resume after reviewing reply")).toBeVisible();
 await expect(page.getByLabel("Draft",{exact:true})).toHaveCount(0);
 await button("Return to skipped · 1").click();
 await expect(page.getByRole("heading",{name:"Buyer1",exact:true})).toBeVisible();
 await coverage.locator("summary").click();
 await expect(coverage.getByText(/1 duplicate number/)).toBeVisible();
 await expect(coverage.getByText(/1 missing number/)).toBeVisible();
 await expect(button("Distinct calls · 3")).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
 expect(posts).toEqual([]);
});

test("a newly due callback waits for the active draft and returns first among skipped tasks",async({page})=>{
 const at="2026-12-16T07:00:00Z";
 await page.clock.install({time:new Date("2026-12-16T06:55:00Z")});
 await page.clock.pauseAt(new Date(at));
 const posts:string[]=[];
 const tasks=[1,2,3].map(i=>({id:String(i),contactId:"1"+i,companyId:"2"+i,owner:"daniel",type:"CALL",
  subject:i===3?"Customer requested a callback":"New account",company:"Store "+i,firstName:"Buyer"+i,kind:i===3?"followup":"new",
  country:"Saudi Arabia",sector:"retail",phone:"+96650000000"+i,managedNew:i!==3,status:"NOT_STARTED",
  due:new Date(Date.parse(at)+(i===3?60000:-30000+i)).toISOString()}));
 await page.route("**/api/**",route=>{
  const req=route.request(),path=new URL(req.url()).pathname;
  if(req.method()==="POST"){posts.push(path);return route.fulfill({status:403})}
  return route.fulfill({json:path.endsWith("/session")?{actor:"daniel",ai:false,demo:false}:
    path.endsWith("/tasks")?{owner:"daniel",tasks,after:null,total:3}:
    {items:[],results:[],status:"unavailable",contact:"none",company:"none",notesChecked:true,dailyActivities:[]}});
 });
 const button=(name:string)=>page.getByRole("button",{name,exact:true});
 await page.goto("/");
 await button("Outreach").click();
 await button("Distinct calls · 2").click();
 await button("Next task").click();
 await expect(page.getByRole("heading",{name:"Buyer2",exact:true})).toBeVisible();
 const editor=page.getByLabel("Draft",{exact:true});
 await editor.fill("My opener is not ready");
 await page.clock.fastForward(61000);
 const prompt=button("Due callback · 10:01 Riyadh");
 await expect(prompt).toBeVisible();
 await expect(editor).toHaveValue("My opener is not ready");
 page.once("dialog",dialog=>dialog.dismiss());
 await prompt.click();
 await expect(editor).toHaveValue("My opener is not ready");
 page.once("dialog",dialog=>dialog.accept());
 await prompt.click();
 await expect(page.getByRole("heading",{name:"Buyer3",exact:true})).toBeVisible();
 await button("Next task").click();
 await button("Return to skipped · 2").click();
 await expect(page.getByRole("heading",{name:"Buyer3",exact:true})).toBeVisible();
 expect(posts).toHaveLength(0);
});
