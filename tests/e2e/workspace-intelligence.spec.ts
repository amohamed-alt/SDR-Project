import {test,expect} from "@playwright/test";

test("second attempt shows prior touches, private notes and new AI angles without sending",async({page})=>{
 const posts:Record<string,unknown>[]=[];
 const task={id:"101",owner:"marita",company:"Team Clinic",companyId:"33",contactId:"501",country:"Egypt",firstName:"Lina",
  phone:"+201000000000",doNotContact:false,whatsappOptIn:true,due:"2026-12-14T08:00:00Z",type:"CALL",kind:"unknown",
  domain:"example.invalid",trials:{attempts:1,email:true},status:"NOT_STARTED",insights:true,subject:"Call Team Clinic",context:"",email:"lina@example.invalid"};
 await page.route("**/api/**",route=>{
  const req=route.request(),p=new URL(req.url()).pathname;
  const json=(body:object)=>route.fulfill({json:body});
  if(req.method()==="POST"){
   const b=req.postDataJSON();posts.push(b);
   if(p!=="/api/workspace/draft")return route.fulfill({status:405});
   const angle=b.angle??0;
   return json({draft:{email:"email",subject:"subject",linkedin:"linkedin",whatsapp:"وهل في وقت مناسب؟",call:"أهلا يا لينا "+angle},
    angle,angleCount:6,angleLabel:angle?"Handoff":"Scheduling",newsStatus:"empty",source:null,newsReason:"No recent event matched."});
  }
  if(p.endsWith("/session"))return json({actor:"marita",ai:true,demo:false});
  if(p.endsWith("/tasks"))return json({owner:"marita",total:1,tasks:[task],after:null});
  if(p.endsWith("/worklist/history"))return json({messages:[],partial:false,
    coverage:{outboundCalls:1,email:"sent",whatsapp:"none",linkedin:"none"},
    lastCall:{channel:"Call",direction:"Outgoing",at:Date.now(),title:"Unanswered",text:"Call after meeting"}});
  if(p.endsWith("/dashboard"))return json({meta:{},kpis:{calls:0,connectedCalls:0},dailyActivities:[]});
  return json({items:[],results:[],status:"unavailable"});
 });
 await page.goto("/worklist?rep=marita");
 await page.getByRole("button",{name:"View Lina",exact:true}).click();
 const timeline=page.getByRole("region",{name:"Contact timeline"});
 await expect(timeline).toContainText("2nd call");
 await expect(timeline).toContainText("Last call · Unanswered");
 await expect(timeline).not.toContainText("Call after meeting");
 await page.locator(".profile").getByRole("button",{name:"Messages",exact:true}).click();
 await timeline.getByRole("button",{name:"Recent activity (1)",exact:true}).click();
 await expect(timeline.getByText("Call after meeting")).toBeVisible();
 await expect(timeline.getByRole("group",{name:"HubSpot contact logs"})).toContainText("Sent");
 await page.getByRole("button",{name:"Start call",exact:true}).click();
 const dialog=page.getByRole("dialog",{name:"Outreach for Lina"});
 await dialog.getByRole("button",{name:"العربية"}).click();
 await dialog.getByRole("button",{name:"AI draft",exact:true}).click();
 const draft=page.getByLabel("Draft",{exact:true});
 await expect(draft).toHaveValue("أهلا يا لينا 0");
 await dialog.getByRole("button",{name:"New angle",exact:true}).click();
 await expect(draft).toHaveValue("أهلا يا لينا 1");
 await page.getByRole("button",{name:"Find news & draft"}).click();
 await expect(page.getByText(/No recent event matched/)).toBeVisible();
 expect(posts).toEqual([{taskId:"101",lang:"ar",research:false},{taskId:"101",lang:"ar",research:false,angle:1},{taskId:"101",lang:"ar",research:true,angle:1}]);
});
