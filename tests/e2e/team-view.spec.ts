import {expect,test} from "@playwright/test";

for(const width of [1440,390])test("Team View reports verified time and reviews an ownership conflict at "+width,async({page})=>{
  const writes:string[]=[],queueReads:string[]=[],visits:{area:string;elapsedMs:number}[]=[];
  const now=Date.now(),today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Riyadh"}).format(now);
  await page.setViewportSize({width,height:900});
  await page.route("**/api/**",route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    const reply=(json:unknown)=>route.fulfill({json});
    if(path.endsWith("/session"))return reply({actor:"manager",managerName:"Abdullah",ai:false,demo:false,teamPulse:true});
    if(path.endsWith("/team-presence")){
      if(req.method()==="POST"){visits.push(req.postDataJSON());return reply({ok:true})}
      return reply({today,now,daysKept:14,visits:[
        {label:"guest@example.invalid",role:"Guest",first:now-900000,last:now-20000,activeMs:300000,area:"Simulation",visits:1,day:today},
        {label:"Daniel",role:"SDR",first:now-3600000,last:now-160000,activeMs:900000,area:"Worklist",visits:1,day:today},
      ]});
    }
    if(req.method()!=="GET")writes.push(path);
    if(path.endsWith("/ai-check"))return reply({configured:true,model:"gpt-6-luna",day:today,workspace:10,
      workspaceDailyLimit:600,workspaceCacheHits:20,workspaceFailed:0,workspaceMeasured:9,
      workspacePromptTokens:100000,workspaceCompletionTokens:10000});
    if(path.endsWith("/tasks")){
      const owner=url.searchParams.get("owner")!;
      queueReads.push(owner);
      const tasks=[1,2].map((n)=>({owner,id:(owner==="daniel"?"10":"20")+n,companyId:n===1?"50":owner==="daniel"?"51":"52",
        firstName:n===1?"Sample":"Separate",lastName:"Contact",type:"CALL",subject:"Review contact",company:n===1?"Shared Co":"Other Co",
        status:"NOT_STARTED",phone:"+12025550"+(owner==="daniel"?"11":"12")+"0"+n,kind:"new",
        contactId:String(30+n),due:new Date(now-10000).toISOString(),doNotContact:false,priority:"MEDIUM",emailOptOut:false,
        whatsappOptIn:true,insights:true,email:"sample@example.invalid",country:"Egypt",lastContacted:""}));
      return reply({owner,total:tasks.length,tasks,after:null});
    }
    if(path.endsWith("/history"))return reply({messages:[]});
    return reply({status:"unavailable",dailyActivities:[],items:[],tasks:[],results:[]});
  });
  await page.goto("/?team=usage&signin=manager");
  const team=page.getByRole("region",{name:"Team View",exact:true});
  await expect(team.getByText("guest@example.invalid")).toBeVisible();
  await expect(team.getByText("5m",{exact:true})).toBeVisible();
  await expect(team.getByText("$0.015",{exact:true})).toBeVisible();
  expect(queueReads).toEqual([]);
  await team.getByRole("button",{name:"Check today’s queues"}).click();
  await expect(team.getByText("2 open · 1 distinct callable number")).toHaveCount(2);
  expect(queueReads).toEqual(["marita","daniel"]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await team.getByText("Review 1 flag").first().click();
  if(process.env.TEAM_PREVIEW)await team.screenshot({path:process.env.TEAM_PREVIEW+width+".png"});
  await team.getByRole("link",{name:/Shared Co/}).first().click();
  await expect(page).toHaveURL(/worklist\?rep=marita&scope=today&signin=manager&task=201/);
  await page.getByRole("button",{name:"Preview without writes"}).click();
  await expect(page.getByText(/Team View · Selected task/)).toBeVisible();
  await expect(page.getByRole("button",{name:"View Sample Contact"})).toBeVisible();
  await expect(page.getByRole("button",{name:"View Separate Contact"})).toHaveCount(0);
  await page.getByRole("button",{name:"Show full worklist"}).click();
  await expect(page.getByRole("button",{name:"View Separate Contact"})).toBeVisible();
  expect(writes).toEqual([]);
  for(const beat of visits)expect(Object.keys(beat).sort()).toEqual(["area","elapsedMs"]);
});
