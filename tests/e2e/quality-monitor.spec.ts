import {expect,test,type Page} from "@playwright/test";

const button=(page:Page,name:string)=>page.getByRole("button",{name,exact:true});
const now=Date.parse("2026-12-15T07:00:00Z");
const prior=new Date(now-60_000).toISOString();
const week=Array.from({length:7},(_,i)=>({date:"2026-12-"+(16+i),open:i===1?4:60,calls:i===1?2:50}));
const call={owner:"daniel",id:"501",phone:"+966500000000",subject:"Follow-up · Skyline",type:"CALL",
  due:prior,contactId:"33",companyId:"41",company:"Skyline",firstName:"Saud",country:"Saudi Arabia",
  kind:"followup",status:"NOT_STARTED",insights:true,doNotContact:false,email:"test@example.invalid",linkedin:""};
const row={id:"x".repeat(43),at:now-3600000,rep:"daniel",contact:"Skyline",last4:"0000",
  status:"serviced",answered:true,duration:40,sync:"missing",meeting:"none",
  quality:{negative:true,sentiment:"Negative",tags:[],hasTranscript:true,summary:"Asked to reschedule",noteStatus:"not_applicable"}};

async function setup(page:Page,mode:"success"|"partial"|"wrong"|"failed-week"|"blocked"="success"){
  const posts:Array<Record<string,unknown>>=[],reads:string[]=[];
  await page.clock.setFixedTime(new Date(now));
  await page.route("**/api/**",route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname;
    const send=(json:unknown,status=200)=>route.fulfill({json,status});
    if(request.method()!=="GET"){
      const input=request.postDataJSON();
      posts.push(input);
      if(path!=="/api/workspace/tasks")return send({},403);
      expect(request.headers()["x-workspace-owner"]).toBe("daniel");
      expect(request.headers()["x-workspace-mode"]).toBe("live");
      if(mode==="partial")return send({error:"The next call exists. Completion is unconfirmed. Refresh and check both tasks before continuing."},502);
      return send({taskId:input.taskId,due:input.due,completed:true,nextId:mode==="wrong"?input.taskId:"902",reused:false});
    }
    if(path==="/api/workspace/session")return send({actor:"manager",managerName:"Abdullah",demo:false,ai:false});
    if(path==="/api/workspace/tasks")return send({owner:"daniel",tasks:[
      {...call,doNotContact:mode==="blocked"},
      {...call,id:"502",company:"Northstar",firstName:"Lina",contactId:"34",companyId:"42",due:new Date(now).toISOString()},
    ],total:2,after:null});
    if(path==="/api/workspace/context"){
      if(url.searchParams.get("week")!=="1")return send({contact:"none",company:"none",count:0,lastCall:null,lastNote:null,notesChecked:true});
      reads.push("week");
      expect(request.headers()["x-workspace-owner"]).toBe("daniel");
      return mode==="failed-week"?send({},503):send({days:week,suggested:week[1].date});
    }
    if(path==="/api/workspace/quality"){
      expect(request.headers()["x-workspace-owner"]).toBeUndefined();
      if(url.searchParams.has("conversation")){
        reads.push("conversation");
        return send({text:"Prospect · Next Thursday is better.",truncated:false});
      }
      reads.push("quality");
      return send({from:"2026-12-15",days:1,generatedAt:now,warnings:[],messages:[],team:[
        {rep:"daniel",provider:1,crm:0,matched:0,missing:1,pending:0,unresolved:0,answered:1,negative:1,attributable:1,converted:0,rows:[row]},
        {rep:"marita",provider:0,crm:0,matched:0,missing:0,pending:0,unresolved:0,answered:0,negative:0,attributable:0,converted:0,rows:[]},
      ]});
    }
    if(path.endsWith("/dashboard"))return send({meta:{},kpis:{calls:0,connectedCalls:0},dailyActivities:[]});
    return send({items:[],results:[],status:"unavailable",dailyActivities:[]});
  });
  await page.goto("/?signin=manager&rep=daniel&screen=worklist");
  await expect(page.getByRole("heading",{name:"Saud",exact:true})).toBeVisible();
  return {posts,reads};
}

test("manager checks a missing call and reads the selected conversation without writing",async({page})=>{
  const {posts,reads}=await setup(page);
  await button(page,"Assign").click();
  await page.getByRole("button",{name:/Quality & sync/i}).click();
  await button(page,"Check sync & quality").click();
  const panel=page.getByRole("region",{name:"HubSpot sync monitor"});
  await expect(panel).toContainText("1 without a CRM match");
  await panel.getByLabel("Review filter").selectOption("negative");
  await panel.locator("summary").filter({hasText:"Skyline"}).click();
  await expect(panel).toContainText("Asked to reschedule");
  expect(reads).toEqual(["quality"]);
  await button(page,"Read Maqsam conversation").click();
  await expect(panel).toContainText("Next Thursday is better");
  expect(reads).toEqual(["quality","conversation"]);
  expect(posts).toEqual([]);
});

test("workload opens on demand and only both verified next-call changes advance the worklist",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const {posts,reads}=await setup(page);
  expect(reads).toEqual([]);
  await button(page,"Reschedule").click();
  const modal=page.getByRole("dialog",{name:"Reschedule task"});
  const weekGrid=modal.getByRole("region",{name:"Next 7 days"});
  await expect(weekGrid.getByRole("button")).toHaveCount(7);
  expect(reads).toEqual(["week"]);
  await weekGrid.getByRole("button",{name:/4 open.*2 calls.*Suggested/}).click();
  await expect(modal.getByLabel("Due date")).toHaveValue("2026-12-17");
  await modal.getByLabel("Time in Riyadh").fill("13:30");
  expect(await modal.evaluate(element=>element.scrollWidth<=element.clientWidth+1)).toBe(true);
  await button(page,"Done today + schedule next call").click();
  expect(posts).toEqual([]);
  await button(page,"Confirm done + next call").click();
  await expect(page.getByRole("heading",{name:"Lina",exact:true})).toBeVisible();
  expect(posts).toEqual([{action:"nextCall",taskId:"501",companyId:"41",contactId:"33",expectedDue:prior,due:"2026-12-17T10:30:00.000Z",confirm:true}]);
});

for(const mode of ["partial","wrong"] as const)test("next-call "+mode+" result keeps both the task and progress unchanged",async({page})=>{
  const {posts}=await setup(page,mode);
  await button(page,"Reschedule").click();
  await button(page,"Done today + schedule next call").click();
  await button(page,"Confirm done + next call").click();
  const modal=page.getByRole("dialog",{name:"Reschedule task"});
  await expect(modal.getByRole("alert")).toContainText("check both tasks");
  await expect(button(page,"Confirm done + next call")).toBeDisabled();
  await button(page,"Close reschedule").click();
  await expect(page.getByRole("heading",{name:"Saud",exact:true})).toBeVisible();
  await expect(page.getByRole("progressbar",{name:"Tasks resolved in this view"})).toHaveAttribute("value","0");
  expect(posts).toHaveLength(1);
});

test("a failed workload read leaves custom dates available and simulation never offers a new live call",async({page})=>{
  const {posts}=await setup(page,"failed-week");
  await button(page,"Reschedule").click();
  const dialog=page.getByRole("dialog",{name:"Reschedule task"});
  await expect(dialog).toContainText("Workload unavailable");
  await dialog.getByLabel("Due date").fill("2026-12-24");
  await expect(button(page,"Confirm reschedule in HubSpot")).toBeEnabled();
  await button(page,"Close reschedule").click();
  await button(page,"Start simulation").click();
  await button(page,"Reschedule").click();
  await expect(button(page,"Done today + schedule next call")).toHaveCount(0);
  await expect(button(page,"Simulate reschedule")).toBeVisible();
  expect(posts).toEqual([]);
});

test("a do-not-contact task cannot schedule a new call",async({page})=>{
  const {posts}=await setup(page,"blocked");
  await button(page,"Reschedule").click();
  await expect(button(page,"Done today + schedule next call")).toHaveCount(0);
  expect(posts).toEqual([]);
});
