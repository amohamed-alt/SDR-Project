import {test,expect} from "@playwright/test";

test("second attempt offers call and one WhatsApp, history is separate and angles rotate without sending",async({page})=>{
 const posts:Record<string,unknown>[]=[];
 const task={id:"101",owner:"marita",company:"Team Clinic",companyId:"33",contactId:"501",country:"Egypt",firstName:"Lina",
  phone:"+201000000000",doNotContact:false,whatsappOptIn:true,due:"2026-12-14T08:00:00Z",type:"CALL",kind:"unknown",
  status:"NOT_STARTED",insights:true,subject:"Call Team Clinic",context:"",email:"lina@example.invalid"};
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
  if(p.endsWith("/context"))return json({contact:"attempted",count:1,company:"connected",notesChecked:true,
    lastNote:{at:Date.now(),note:"Call after meeting"},lastCall:{at:Date.now(),note:"Ring out",outcome:"Unanswered"}});
  if(p.endsWith("/dashboard"))return json({meta:{},kpis:{calls:0,connectedCalls:0},dailyActivities:[]});
  return json({items:[],results:[],status:"unavailable"});
 });
 await page.goto("/?signin=marita&rep=marita&screen=worklist");
 await expect(page.getByRole("button",{name:"Sign out"})).toBeVisible();
 await page.getByRole("button",{name:"Worklist",exact:true}).click();
 await expect(page.getByText("Company-linked calls · connected")).toBeVisible();
 await expect(page.getByText("Call after meeting",{exact:true})).toBeVisible();
 const sequence=page.getByLabel("Outreach sequence");
 await expect(sequence.getByRole("button")).toHaveCount(2);
 await expect(sequence.getByText("WhatsApp")).toBeVisible();
 const draft=page.getByLabel("Draft",{exact:true});
 await expect(draft).toHaveValue("أهلا يا لينا 0");
 await page.getByRole("button",{name:"New angle"}).click();
 await expect(draft).toHaveValue("أهلا يا لينا 1");
 await page.getByRole("button",{name:"Find news & draft"}).click();
 await expect(page.getByText(/No recent event matched/)).toBeVisible();
 expect(posts).toEqual([{taskId:"101",lang:"ar",research:false},{taskId:"101",lang:"ar",research:false,angle:1},{taskId:"101",lang:"ar",research:true,angle:1}]);
});
