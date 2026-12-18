import {test,expect,type Page} from "@playwright/test";

// Keep the response in flight until the rep has started speaking. No real
// provider, dialer, calendar or CRM endpoint may receive a request.
async function session(page:Page,options:{ai?:boolean,quickDial?:boolean}={}){
 let release!:()=>void;
 const gate=new Promise<void>(done=>{release=done});
 const task={id:"71",owner:"daniel",company:options.quickDial?"Nile Desk":"Oasis Retail",companyId:"31",contactId:"42",
   country:"Saudi Arabia",firstName:"Noura",phone:"+966500000001",email:"noura@example.invalid",type:"CALL",
   doNotContact:false,kind:"new",subject:"Call Noura",insights:true,due:"2026-12-14T09:00:00Z",context:"PRIVATE DETAIL",status:"NOT_STARTED"};
 const posts:string[]=[];
 await page.route("**/api/**",async route=>{
   const req=route.request(),path=new URL(req.url()).pathname;
   const json=(value:object)=>route.fulfill({json:value});
   if(req.method()==="POST"){
     posts.push(path);
     if(path.endsWith("/draft")){
       await gate;
       return json({source:null,angle:0,angleLabel:"Two candidate replies",angleCount:6,
         draft:{call:"الافتتاحية الجديدة",email:"المسودة الجديدة",subject:"العنوان الجديد",whatsapp:"رسالة",linkedin:"مثال"}});
     }
     if(path.endsWith("/call"))return json({code:"accepted",retryAfterSeconds:90});
     return route.fulfill({status:409});
   }
   if(path.endsWith("/session"))return json({actor:"daniel",ai:!!options.ai,autoPrep:!!options.ai,demo:false});
   if(path.endsWith("/tasks"))return json({owner:"daniel",tasks:[task],total:1,after:null});
   if(path.endsWith("/context"))return json({contact:"none",company:"none",count:0,notesChecked:true});
   return json({items:[],results:[],status:"unavailable",dailyActivities:[]});
 });
 await page.emulateMedia({reducedMotion:"reduce"});
 await page.goto("/worklist?rep=daniel");
 const view = page.getByRole("button",{name:"View Noura",exact:true});
 await expect(view).toBeVisible();
 // Allow the lazy desk to mount before pausing the preparation debounce.
 if (options.quickDial) await page.clock.pauseAt(new Date("2026-12-15T10:01:00Z"));
 await view.click();
 await page.getByRole("button",{name:"Start call",exact:true}).click();
 if (options.quickDial) await page.clock.runFor(150);
 await expect(page.getByRole("dialog",{name:"Outreach for Noura"})).toBeVisible();
 const draft=page.getByLabel("Draft",{exact:true});
 return {release,posts,draft};
}
test("a recognized first-touch industry opens on the role example before any AI request",async({page})=>{
 const {posts,draft}=await session(page);
 await page.getByRole("button",{name:"العربية"}).click();
 await expect(draft).toHaveValue(/نورة، معك دانيال من إيفاليوفاي.*عميل يطلب منتج خلص من الفرع/);
 await page.getByLabel("Outreach channel").getByRole("button",{name:"Email",exact:true}).click();
 await expect(draft).toHaveValue(/عميل يطلب منتج خلص من الفرع[\s\S]*اختيار بديل مناسب للعميل/);
 await expect(draft).not.toHaveValue(/PRIVATE DETAIL|عشر دقايق/);
 expect(posts).toEqual([]);
});
test("a live dial fixes the visible opener while the same in-flight pack still supplies the next email",async({page})=>{
 const {posts,release,draft}=await session(page,{ai:true});
 await expect.poll(()=>posts.slice()).toEqual(["/api/workspace/draft"]);
 const before=await draft.inputValue();
 await page.getByRole("button",{name:/Call via Maqsam/}).click();
 await expect.poll(()=>posts.includes("/api/workspace/call")).toBeTruthy();
 release();
 await page.getByLabel("Outreach channel").getByRole("button",{name:"Email",exact:true}).click();
 await expect(draft).toHaveValue("المسودة الجديدة");
 await page.getByLabel("Outreach channel").getByRole("button",{name:"Call",exact:true}).click();
 await expect(draft).toHaveValue(before);
 expect(posts.filter(path=>path.endsWith("/draft"))).toHaveLength(1);
 expect(posts.filter(path=>path.endsWith("/call"))).toHaveLength(1);
});
test("a call started before automatic generation does not start a surprise lookup mid-conversation",async({page})=>{
 await page.clock.install({time:new Date("2026-12-15T10:00:00Z")});
 const {draft,posts,release}=await session(page,{ai:true,quickDial:true});
 const before=await draft.inputValue();
 release();
 await page.getByRole("button",{name:/Call via Maqsam/}).click();
 await expect(page.getByText(/Call requested on/)).toBeVisible();
 await page.clock.fastForward(3000);
 await expect(page.getByText(/Checking company & drafts/)).toHaveCount(0);
 await expect(draft).toHaveValue(before);
 expect(posts.filter(path=>path.endsWith("/draft"))).toHaveLength(0);
});
