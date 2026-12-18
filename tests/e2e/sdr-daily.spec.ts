import {test,expect} from "@playwright/test";
test("performance questions show remaining allowance without calling on each edit",async({page})=>{
 let charged=0;
 await page.route("**/api/**",route=>{
   const req=route.request(),path=new URL(req.url()).pathname;
   const reply=(json:unknown)=>route.fulfill({json});
   if(path.endsWith("/session"))return reply({actor:"marita",ai:true});
   if(path.endsWith("/ask")){
    if(req.method()==="GET")return reply({remaining:1,limit:5});
    expect(req.postDataJSON()).toEqual({question:"How am I doing today?",owner:"marita"});
    charged++;return reply({remaining:0,limit:5,answer:"You have 17 calls left today."});
   }
   return reply({tasks:[],dailyActivities:[],status:"unavailable"});
 });
 await page.goto("/");
 await page.getByRole("button",{name:"Ask Talentera"}).click();
 await expect(page.getByText(/1 of 5 questions/)).toBeVisible();
 await page.getByRole("button",{name:"How am I doing today?"}).click();
 expect(charged).toBe(0);
 await page.getByRole("button",{name:"Ask AI"}).click();
 await expect(page.getByText("You have 17 calls left today.")).toBeVisible();
 await expect(page.getByText(/Daily limit reached/)).toBeVisible();
 expect(charged).toBe(1);
});
for(const wrong of [false,true]){
 test("recovery needs real confirmation and is never auto-created "+wrong,async({page})=>{
 const actions:string[]=[];
 const task={id:"10",owner:"marita",company:"Example",firstName:"Ali",subject:"Call",type:"CALL",status:"NOT_STARTED",insights:true,companyId:"20",contactId:"30",
  phone:"+966500000000",country:"Saudi Arabia",doNotContact:false,kind:"new",due:new Date().toISOString(),
  trials:{attempts:wrong?0:3,exhausted:!wrong,wrong}};
 await page.route("**/api/**",route=>{
   const req=route.request(),path=new URL(req.url()).pathname;
   const reply=(json:unknown)=>route.fulfill({json});
   if(path.endsWith("/session"))return reply({actor:"marita",ai:false});
   if(path.endsWith("/tasks"))return reply({tasks:[task],owner:"marita",total:1,after:null});
   if(path.endsWith("/trials")){
    const p=req.postDataJSON();
    actions.push(p.action);
    if(p.action==="find")return reply({options:[{id:"1".repeat(32),label:"Find contact",detail:"Confirm details"}]});
    expect(p.confirm).toBe(true);
    return reply({createdId:"986"});
   }
   return reply({items:[],dailyActivities:[],status:"unavailable"});
 });
 await page.goto("/worklist?rep=marita");
 await page.getByRole("button",{name:"Start call",exact:true}).first().click();
 await expect(page.getByRole("region",{name:"Contact recovery"})).toBeVisible();
 await expect(page.getByRole("button",{name:/Call via/})).toHaveCount(0);
 if(!wrong){expect(actions).toEqual([]);await page.getByRole("region",{name:"Contact recovery"}).getByRole("button",{name:"Get another contact"}).click()}
 await page.getByRole("button",{name:/Find contact ·/}).click();
 expect(actions).toEqual(["find"]);
 await page.getByRole("button",{name:"Confirm new HubSpot task"}).click();
 await expect(page.getByText(/HubSpot confirmed task 986/)).toBeVisible();
 expect(actions).toEqual(["find","create"]);
 });
}
