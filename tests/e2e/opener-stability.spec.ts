import {test,expect,type Page} from "@playwright/test";

// Keep the response in flight until the rep has started speaking. No real
// provider, dialer, calendar or CRM endpoint may receive a request.
async function session(page:Page,options:{ai?:boolean,unknown?:boolean}={}){
 let release!:()=>void;
 const gate=new Promise<void>(done=>{release=done});
 const task={id:"71",owner:"daniel",company:options.unknown?"Nile Desk":"Oasis Retail",companyId:"31",contactId:"42",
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
   if(path.endsWith("/session"))return json({actor:"daniel",ai:!!options.ai,demo:false});
   if(path.endsWith("/tasks"))return json({owner:"daniel",tasks:[task],total:1,after:null});
   if(path.endsWith("/context"))return json({contact:"none",company:"none",count:0,notesChecked:true});
   return json({items:[],results:[],status:"unavailable",dailyActivities:[]});
 });
 await page.goto("/?signin=daniel&rep=daniel&screen=worklist");
 await page.getByRole("button",{name:"Worklist",exact:true}).click();
 await expect(page.getByRole("heading",{name:"Noura",exact:true})).toBeVisible();
 const draft=page.getByLabel("Draft",{exact:true});
 return {release,posts,draft};
}
test("a recognized first-touch industry opens on the role example before any AI request",async({page})=>{
 const {posts,draft}=await session(page);
 await expect(draft).toHaveValue(/مقابلة مشرف فرع/);
 await expect(page.getByText(/Suggested example · Store supervisor/)).toBeVisible();
 await page.getByLabel("Outreach sequence").getByRole("button",{name:"Email",exact:true}).click();
 await expect(draft).toHaveValue(/أمسك الصندوق بنفسي[\s\S]*زميلي المدرّب يمسك الصندوق[\s\S]*تدريب الموظف الجديد/);
 await expect(draft).not.toHaveValue(/PRIVATE DETAIL|عشر دقايق/);
 await page.getByRole("button",{name:"Meet · 10 min"}).click();
 await expect(draft).toHaveValue(/عشر دقايق/);
 expect(posts).toEqual([]);
});
test("a live dial fixes the visible opener while the same in-flight pack still supplies the next email",async({page})=>{
 const {posts,release,draft}=await session(page,{ai:true});
 await expect.poll(()=>posts.slice()).toEqual(["/api/workspace/draft"]);
 const before=await draft.inputValue();
 await page.getByRole("button",{name:/Call via Maqsam/}).click();
 await expect.poll(()=>posts.includes("/api/workspace/call")).toBeTruthy();
 release();
 await expect(page.getByText(/Preparing opener/)).toHaveCount(0);
 await expect(draft).toHaveValue(before);
 await page.getByLabel("Outreach sequence").getByRole("button",{name:"Email",exact:true}).click();
 await expect(draft).toHaveValue("المسودة الجديدة");
 expect(posts.filter(path=>path.endsWith("/draft"))).toHaveLength(1);
 expect(posts.filter(path=>path.endsWith("/call"))).toHaveLength(1);
});
test("a call started before automatic generation does not start a surprise lookup mid-conversation",async({page})=>{
 await page.clock.install({time:new Date("2026-12-15T10:00:00Z")});
 await page.clock.pauseAt(new Date("2026-12-15T10:05:00Z"));
 const {draft,posts,release}=await session(page,{ai:true,unknown:true});
 const before=await draft.inputValue();
 release();
 await page.getByRole("button",{name:/Call via Maqsam/}).click();
 await expect(page.getByText(/Call requested on/)).toBeVisible();
 await page.clock.fastForward(3000);
 await expect(page.getByText(/Preparing opener/)).toHaveCount(0);
 await expect(draft).toHaveValue(before);
 expect(posts.filter(path=>path.endsWith("/draft"))).toHaveLength(0);
});
