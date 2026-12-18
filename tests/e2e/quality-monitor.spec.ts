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
        return send({basis:"y".repeat(43),text:"Prospect · Next Thursday is better.",truncated:false});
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
  await page.goto("/worklist?signin=manager&rep=daniel");
  return {posts,reads};
}

async function openReschedule(page:Page) {
  await button(page,"Open live worklist").click();
  await page.getByRole("button",{name:/View Saud/}).first().click();
  await button(page,"Contact tools").click();
  await button(page,"Reschedule").click();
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
  await page.route("**/api/workspace/quality/practice",async route=>{
    expect(route.request().postDataJSON()).toEqual({days:1,id:row.id,basis:"y".repeat(43)});
    return route.fulfill({json:{mode:"ai",focus:"Timing",signals:[{topic:"Timing",line:1,prompt:"Check the time."}],
      practice:"Listen for the next step.",example:"Is the morning convenient?"}});
  });
  await button(page,"Coach this call").click();
  await expect(panel).toContainText("Timing · line 1");
  await expect(panel).toContainText("Is the morning convenient?");
  expect(posts).toEqual([]);
});

test("workload opens on demand and only both verified next-call changes advance the worklist",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const {posts,reads}=await setup(page);
  expect(reads).toEqual([]);
  await openReschedule(page);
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
  await expect(page.getByText("Completed in HubSpot · Next call scheduled")).toBeVisible();
  await expect(page.getByRole("button",{name:/View Lina/})).toBeVisible();
  expect(posts).toEqual([{action:"nextCall",taskId:"501",companyId:"41",contactId:"33",expectedDue:prior,due:"2026-12-17T10:30:00.000Z",confirm:true}]);
});

for(const mode of ["partial","wrong"] as const)test("next-call "+mode+" result keeps both the task and progress unchanged",async({page})=>{
  const {posts}=await setup(page,mode);
  await openReschedule(page);
  await button(page,"Done today + schedule next call").click();
  await button(page,"Confirm done + next call").click();
  const modal=page.getByRole("dialog",{name:"Reschedule task"});
  await expect(modal.getByRole("alert")).toContainText("check both tasks");
  await expect(button(page,"Confirm done + next call")).toBeDisabled();
  await button(page,"Close reschedule").click();
  await expect(page.getByRole("dialog",{name:"Contact tools"})).toContainText("Saud");
  await expect(page.getByText(/Completed in HubSpot/)).toHaveCount(0);
  expect(posts).toHaveLength(1);
});

test("a failed workload read leaves custom dates available and simulation never offers a new live call",async({page})=>{
  const {posts}=await setup(page,"failed-week");
  await openReschedule(page);
  const dialog=page.getByRole("dialog",{name:"Reschedule task"});
  await expect(dialog).toContainText("Workload unavailable");
  await dialog.getByLabel("Due date").fill("2026-12-24");
  await expect(button(page,"Confirm reschedule in HubSpot")).toBeEnabled();
  await button(page,"Close reschedule").click();
  await page.reload();
  await button(page,"Preview without writes").click();
  await button(page,"Contact tools").click();
  await expect(button(page,"Done today + schedule next call")).toHaveCount(0);
  await expect(button(page,"Reschedule")).toHaveCount(0);
  expect(posts).toEqual([]);
});

test("a do-not-contact task cannot schedule a new call",async({page})=>{
  const {posts}=await setup(page,"blocked");
  await openReschedule(page);
  await expect(button(page,"Done today + schedule next call")).toHaveCount(0);
  expect(posts).toEqual([]);
});

test("heavy days show the projected load, a lighter choice stays optional, and closing writes nothing",async({page})=>{
 const {posts}=await setup(page);
 await page.route("**/api/workspace/context?week=1",route=>route.fulfill({json:{
   days:week.map((d,i)=>i?d:{...d,open:88,calls:80}),suggested:week[1].date,
 }}));
 await openReschedule(page);
 const modal=page.getByRole("dialog",{name:"Reschedule task"});
 await expect(modal.getByText(/Busy day.*89 open tasks/)).toBeVisible({timeout:3000});
 await expect(modal).toContainText("81 calls after this change");
 await expect(modal.getByLabel("Due date")).toHaveValue("2026-12-16");
 await modal.getByRole("button",{name:/Choose .*4 open now/}).click();
 await expect(modal.getByLabel("Due date")).toHaveValue("2026-12-17");
 await expect(modal).toContainText("3 calls after this change");
 await button(page,"Close reschedule").click();
 expect(posts).toEqual([]);
});

test("hook outcomes separate meetings from replies, show data gaps and wait for a full window on request",async({page})=>{
 const {posts}=await setup(page);
 const paths:string[]=[];
 await page.route("**/api/workspace/hooks*",route=>{
   const u=new URL(route.request().url());
   paths.push(u.searchParams.get("window")||"all");
   return route.fulfill({json:{rows:u.searchParams.get("window")==="full"?[]:[
     {label:"One invitation",lang:"ar",market:"SA",owner:"marita",sector:"retail",news:false,
     channel:"email",evidence:{example:1,process:0,need:0,meeting:0,declined:0,unknown:1},sent:6,positive:1,replies:2,meetings:3,held:1,noShows:1,changed:0,upcoming:0,unverified:1,fullWindow:0}]}});
 });
 await button(page,"Assign").click();
 await button(page,"Hook performance").click();
 const panel=page.getByRole("region",{name:"Hook outcomes"});
 await expect(panel).toContainText("1 held",{timeout:3000});
 await expect(panel).toContainText("1 no-show");
 await expect(panel).toContainText("1 to check");
 await expect(panel).toContainText("Small sample");
 const signals=panel.getByRole("group",{name:"Buyer responses"});
 await expect(signals).toContainText("1 Example only");
 await expect(signals).toContainText("1 Unlabelled");
 await expect(signals).toContainText("0 Asked to meet");
 await expect(panel.getByRole("row",{name:/One invitation/})).toContainText("1 Example only");
 await panel.getByLabel("Observation window").selectOption("full");
 await expect(panel).toContainText(/No confirmed messages/);
 expect(paths).toEqual(["all","full"]);
 expect(posts).toEqual([]);
});

test("sales feedback is a separate explicit decision and cannot qualify a no-show",async({page})=>{
 const {posts}=await setup(page);
 const writes:unknown[]=[];
 const row={key:"a".repeat(64),owner:"daniel",company:"Example Company",host:"Example Host",
  end:Date.parse("2026-12-16T12:00:00Z"),decision:"pending",revision:0,status:"held"};
 await page.route("**/api/workspace/meeting-reviews",route=>{
  if(route.request().method()==="POST"){
   writes.push(route.request().postDataJSON());
   return route.fulfill({json:{ok:true}});
  }
  return route.fulfill({json:{rows:[{...row,decision:writes.length?"qualified":"pending"},
    {...row,key:"b".repeat(64),status:"noShows"}],unverified:2}});
 });
 await page.route("**/api/workspace/hooks*",route=>route.fulfill({json:{rows:[]}}));
 await button(page,"Assign").click();await button(page,"Hook performance").click();
 await button(page,"Review sales feedback").click();
 const box=page.getByRole("region",{name:"Sales feedback"});
 await expect(box).toContainText("2 to check");
 await expect(box.getByLabel("Sales outcome")).toHaveCount(1);
 await box.getByLabel("Sales outcome").selectOption("qualified");
 const save=box.getByRole("button",{name:"Save feedback"});
 await expect(save).toBeDisabled();
 await box.getByRole("checkbox").check();await save.click();
 await expect(box).toContainText("1 qualified");
 expect(writes).toEqual([{key:row.key,end:row.end,revision:0,decision:"qualified",confirm:true}]);
 expect(posts).toEqual([]);
});

async function openEvaluation(page:Page,reject=false,answered=true){
 const {posts}=await setup(page);
 const writes:Record<string,unknown>[]=[];
 const target={...row,localDay:"2026-12-15",answered,duration:answered?40:0,
  basis:"e".repeat(43),lines:2,sync:"probable",
  match:{source:"HubSpot UI",elapsed:17,destination:false,outbound:false,via:"contact",url:"https://app.hubspot.com/calls/123/review/321"},
  quality:{...row.quality,hasTranscript:answered}};
 await page.route("**/api/workspace/quality**",route=>{
   const req=route.request();
   expect(req.headers()["x-workspace-owner"]).toBeUndefined();
   if(req.method()==="POST"){
     const r=req.postDataJSON();writes.push(r);
     return route.fulfill({status:reject?409:200,json:reject?{}:{status:"saved",entry:{at:now,review:r.review,revision:1}}});
   }
   if(req.url().includes("conversation="))return route.fulfill({json:{basis:target.basis,text:"Advisor · A quick example.\nBuyer · Tomorrow morning."}});
   return route.fulfill({json:{days:1,from:"2026-12-15",generatedAt:now,warnings:[],messages:[],team:[
    {rep:"daniel",rows:[target],manual:1,noDestination:1,crm:1,provider:1,probable:1,answered:1,unresolved:0,missing:0,pending:0}
   ]}});
 });
 await button(page,"Assign").click();
 await page.getByRole("button",{name:/Quality & sync/i}).click();
 await button(page,"Check sync & quality").click();
 const panel=page.getByRole("region",{name:"HubSpot sync monitor"});
 await panel.locator("summary").filter({hasText:"Skyline"}).click();
 await expect(panel).toContainText("17s after");
 await expect(panel).toContainText("No destination number");
 await expect(panel).toContainText("Direction unknown");
 await expect(panel.getByRole("link",{name:"Compare CRM call"})).toHaveAttribute("href",/review\/321/);
 await button(page,"Review evidence").click();
 const dialog=page.getByRole("dialog",{name:"Review call evidence"});
 await expect(dialog).toBeVisible();
 return {posts,writes,panel,dialog,save:dialog.getByRole("button",{name:"Save private review"})};
}

test("manager anchors a private review, excludes unknowns, and corrects without exposing the buyer",async({page})=>{
 await page.setViewportSize({width:390,height:840});
 const {panel,dialog,save,writes,posts}=await openEvaluation(page);
 await expect(save).toBeDisabled();
 await dialog.getByLabel("Evidence source").selectOption("transcript");
 await expect(dialog).toContainText("Tomorrow morning.");
 await dialog.getByRole("spinbutton",{name:"Transcript line",exact:true}).fill("2");
 await dialog.getByLabel("Relevant reason").selectOption("met");
 await dialog.getByLabel("Listening").selectOption("na");
 await dialog.getByLabel("Next step").selectOption("coach");
 await expect(dialog).toContainText("1 of 2 observed");
 await expect(dialog.getByLabel("Critical review")).toBeDisabled();
 await dialog.getByLabel("Record accuracy").selectOption("met");
 await expect(save).toBeDisabled();
 await dialog.getByRole("checkbox",{name:/compared the CRM/i}).check();
 await expect(save).toBeEnabled();
 expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 await save.click();
 await expect(dialog).toBeHidden();
 await expect(panel).toContainText("2 of 3 observed");
 await expect(panel).toContainText("Transcript · line 2");
 await expect(panel).toContainText("1 reviewed");
 await panel.getByRole("button",{name:"Arabic retry"}).click();
 await expect(panel).toContainText("بكرة الصبح");
 expect(writes).toHaveLength(1);expect(posts).toEqual([]);
 expect(JSON.stringify(writes)).not.toMatch(/Skyline|Tomorrow morning|966|Asked to reschedule/);
 expect(writes[0]).toMatchObject({confirm:true,id:row.id,revision:0,review:{position:2,flag:"none",source:"transcript",checkedRecord:true}});
 await button(page,"Edit review").click();
 await expect(dialog.getByLabel("Listening")).toHaveValue("na");
 await dialog.getByRole("button",{name:"Cancel"}).click();
 expect(writes).toHaveLength(1);
});

test("a concern needs a manually reviewed recording and a stale save does not replace existing evidence",async({page})=>{
 const {dialog,writes,save}=await openEvaluation(page,true);
 await dialog.getByLabel("Evidence source").selectOption("recording");
 await dialog.getByLabel("Recording second").fill("41");
 await dialog.getByLabel("Relevant reason").selectOption("coach");
 await expect(dialog.getByLabel("Critical review").locator('option[value="preference"]')).toHaveJSProperty("disabled",true);
 await dialog.getByLabel("Next step").selectOption("coach");
 await dialog.getByLabel("Critical review").selectOption("preference");
 await expect(save).toBeDisabled();
 await dialog.getByLabel("Recording second").fill("12");
 await expect(save).toBeDisabled();
 await dialog.getByRole("checkbox",{name:/heard this moment/i}).check();
 await save.click();
 await expect(dialog.getByRole("alert")).toContainText("changed");
 expect(writes[0]).toMatchObject({review:{heard:true,source:"recording",position:12,flag:"preference"}});
 await expect(save).toBeDisabled();
 expect(writes).toHaveLength(1);
});

test("an unanswered attempt can be marked for sync checks without a performance score",async({page})=>{
 const {dialog,writes,panel,save}=await openEvaluation(page,false,false);
 await expect(dialog.getByLabel("Evidence source").locator('option[value="recording"]')).toHaveJSProperty("disabled",true);
 await dialog.getByLabel("Evidence source").selectOption("sync");
 await expect(dialog.getByLabel("Next step")).toHaveCount(0);
 await save.click();
 await expect(dialog).toBeHidden();
 await expect(panel).toContainText("Sync review · no score");
 expect(writes[0].review).toEqual({kind:"sync"});
});

test("hook practice and coverage never reveal a real recipient, send a message, or call a model",async({page})=>{
 const {posts}=await setup(page);
 const paths:string[]=[];
 const base={
   label:"One invitation · Reply",lang:"ar",market:"SA",owner:"marita",sector:"retail",example:"retail",news:false,
   people:3,operator:"rep",channel:"whatsapp",evidence:{example:2,price:0,process:0,need:0,meeting:0,declined:0,unknown:0},
   sent:3,positive:1,replies:2,meetings:0,held:0,noShows:0,changed:0,upcoming:0,unverified:0,fullWindow:3,
   qualified:0,notQualified:0,companies:{known:3,overlap:2,single:0,unknown:1,incomplete:0},
 };
 await page.route("**/api/workspace/hooks*",route=>{
   const u=new URL(route.request().url());
   paths.push(u.search);
   return route.fulfill({json:{rows:u.searchParams.get("company")==="single"?[]:[base]}});
 });
 await button(page,"Assign").click();
 await button(page,"Hook performance").click();
 const panel=page.getByRole("region",{name:"Hook outcomes"});
 const coverage=panel.getByRole("group",{name:"Company history"});
 await expect(coverage).toContainText("2 overlap");
 await expect(coverage).toContainText("1 unknown");
 await expect(panel.getByRole("row",{name:/One invitation/})).not.toContainText("%");
 await panel.getByRole("button",{name:/Review One invitation/}).click();
 const d=page.getByRole("dialog",{name:"Review this hook"});
 await expect(d).toContainText("Try one more specific question");
 await expect(d).toContainText("Local rehearsal");
 await expect(d).toContainText("سامي");
 await expect(d).toContainText("تالنتيرا");
 await expect(d).not.toContainText("Skyline");
 await expect(d.getByRole("link")).toHaveCount(0);
 await expect(d.getByRole("button")).toHaveCount(1);
 await expect(d.locator('[dir="rtl"]')).toHaveCount(1);
 await page.setViewportSize({width:390,height:844});
 expect(await d.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 if(process.env.SDR_WALKTHROUGH_DIR)await d.screenshot({path:process.env.SDR_WALKTHROUGH_DIR+"/hook-rehearsal-21.png",animations:"disabled"});
 await d.getByRole("button",{name:"Close"}).click();
 await panel.getByLabel("Company scope").selectOption("single");
 await expect(panel).toContainText("No sends with a complete company history");
 await panel.getByLabel("Observation window").selectOption("full");
 await expect(panel).toContainText("No sends with a complete company history");
 expect(paths).toEqual(["","?company=single","?window=full&company=single"]);
 expect(posts).toEqual([]);
});

test("one booking request and two price-only labels stay distinct inside a manager review",async({page})=>{
 const {posts}=await setup(page);
 const orig={label:"Candidate replies · Meeting",lang:"en",market:"EG",owner:"daniel",operator:"rep",sector:"support",example:"refund",news:false,
   channel:"email",evidence:{example:0,price:2,process:0,need:0,meeting:1,declined:0,unknown:1},
   sent:10,people:9,positive:1,replies:4,meetings:0,held:0,noShows:0,changed:0,upcoming:0,unverified:0,fullWindow:5,
   qualified:0,notQualified:0,companies:{known:7,overlap:5,single:0,unknown:0,incomplete:5}};
 const other={...orig,owner:"marita",label:"Handover · Reply",market:"SA",operator:"manager",channel:"whatsapp",lang:"ar",sent:20,people:20,fullWindow:20,
   companies:{known:20,overlap:0,single:20,unknown:0,incomplete:0}};
 await page.route("**/api/workspace/hooks*",route=>route.fulfill({json:{rows:[orig,other]}}));
 await button(page,"Assign").click();
 await button(page,"Hook performance").click();
 const panel=page.getByRole("region",{name:"Hook outcomes"});
 await expect(panel.getByRole("row",{name:/Handover/})).toContainText("20%");
 await panel.getByLabel("Filter by channel").selectOption("email");
 await expect(panel.getByRole("row",{name:/Handover/})).toHaveCount(0);
 await expect(panel.getByRole("group",{name:"Company history"})).toContainText("5 overlap");
 await expect(panel.getByRole("group",{name:"Buyer responses"})).toContainText("2 Price only");
 await expect(panel.getByRole("group",{name:"Buyer responses"})).toContainText("1 Asked to meet");
 await panel.getByRole("button",{name:/Review Candidate replies/}).click();
 const d=page.getByRole("dialog",{name:"Review this hook"});
 await expect(d).toContainText("1 of 4 replies asked to meet");
 await expect(d).toContainText("2 price-only");
 await expect(d).toContainText("5 sends still have time");
 await expect(d).not.toContainText("Local rehearsal");
 await expect(d.getByRole("button")).toHaveCount(1);
 await page.keyboard.press("Escape");
 await expect(d).not.toBeVisible();
 expect(posts).toEqual([]);
});

test("only a sealed confirmation offers a read-only per-email check, with clear outcome and one click",async({page})=>{
 const {posts}=await setup(page);
 const states=["verified","pending","missing","changed","review","expired"];
 const gap=(n:number)=>({owner:"daniel",at:now-120000-n*60000,state:"unconfirmed",check:"reference-"+n});
 const read:string[]=[];
 await page.route("**/api/workspace/quality**",async route=>{
  const req=route.request(),url=new URL(req.url());
  expect(req.headers()["x-workspace-owner"]).toBeUndefined();
  if(url.pathname.endsWith("/receipt")){
   expect(req.method()).toBe("POST");
   const data=req.postDataJSON();
   expect(Object.keys(data)).toEqual(["check"]);
   read.push(data.check);
   const result=states[Number(data.check.split("-").pop())];
   if(result==="expired")return route.fulfill({status:409,json:{error:"Expired"}});
   return route.fulfill({json:{result}});
  }
  expect(req.method()).toBe("GET");
  return route.fulfill({json:{from:"2026-12-15",days:1,generatedAt:now,warnings:[],team:[],messages:[
   {channel:"gmail",confirmed:7,logged:0,unconfirmed:7,uncertain:1,skipped:0,
    gaps:[...states.map((_,i)=>gap(i)),{...gap(9),owner:"marita",state:"uncertain"},{owner:"unknown",at:now-18000,state:"unconfirmed"}]},
   {channel:"whatsapp",confirmed:1,logged:0,unconfirmed:1,skipped:0,gaps:[gap(7)]}
  ]}});
 });
 await page.setViewportSize({width:390,height:844});
 await button(page,"Assign").click();
 await page.getByRole("button",{name:/Quality & sync/i}).click();
 await button(page,"Check sync & quality").click();
 const panel=page.getByRole("region",{name:"HubSpot sync monitor"});
 const receipts=panel.getByRole("region",{name:"Message receipts"});
 await expect(receipts).toContainText("7 sent");
 for(const summary of await receipts.locator("summary").all())await summary.click();
 const check=receipts.getByRole("button",{name:/Check HubSpot for/});
 await expect(check).toHaveCount(6);
 await expect(receipts).toContainText("Check the sender’s Sent folder");
 expect(read).toEqual([]);
 const results=["One exact activity","write may have started","No exact match","links or address","could not verify","Refresh the monitor"];
 for(let i=0;i<states.length;i++){
  const target=check.first();
  await target.click();
  await expect(receipts).toContainText(results[i]);
  expect(read).toEqual(states.slice(0,i+1).map((_,i)=>"reference-"+i));
  if(i===1&&process.env.SDR_WALKTHROUGH_DIR)await receipts.screenshot({path:process.env.SDR_WALKTHROUGH_DIR+"/receipt-22.png",animations:"disabled"});
 }
 await expect(check).toHaveCount(0);
 await expect(receipts).toContainText("1 logged");
 await expect(receipts).toContainText("6 sync unconfirmed");
 await expect(receipts).not.toContainText("reference-");
 expect(await receipts.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 expect(posts).toEqual([]);
});

test("one click sorts read-only sync questions without changing a quality review or counting an answered call as connected",async({page})=>{
  const {posts}=await setup(page);
  let checks=0;
  const make=(contact:string,n:number,sync:string,more:Record<string,unknown>={})=>({...row,id:String(n).padStart(43,"x"),contact,
    sync,at:now-(10+n)*60000,quality:{...row.quality,negative:false,hasTranscript:false,summary:""},...more});
  const rows=[
    make("Confirmed entry",0,"logged",{disposition:"Connected"}),
    make("Waiting for sync",1,"pending"),
    make("Nearby contact",2,"probable",{match:{via:"contact",destination:false,outbound:false,source:"HubSpot UI",elapsed:40}}),
    make("Other activity",3,"review"),
    make("Check the contact",4,"missing"),
    make("Outcome only",5,"logged",{disposition:"No answer"}),
    make("Two calls",6,"ambiguous",{conflict:"record-reused"}),
    make("Second number",7,"ambiguous",{conflict:"different-number"}),
    make("Possible owner",8,"ambiguous",{conflict:"other-owner"}),
  ];
  await page.route("**/api/workspace/quality?days=*",route=>{
    checks++;
    expect(route.request().method()).toBe("GET");
    return route.fulfill({json:{from:"2026-12-15",days:1,generatedAt:now,warnings:[],messages:[],team:[
      {rep:"daniel",provider:9,crm:6,matched:2,missing:1,pending:1,probable:1,unresolved:4,answered:9,negative:0,rows},
      {rep:"marita",provider:0,crm:0,matched:0,missing:0,pending:0,probable:0,unresolved:0,answered:0,negative:0,rows:[]}
    ]}});
  });
  await button(page,"Assign").click();
  await page.getByRole("button",{name:/Quality & sync/i}).click();
  await button(page,"Check sync & quality").click();
  const panel=page.getByRole("region",{name:"HubSpot sync monitor"});
  const focus=button(page,"Review sync gaps");
  await focus.click({timeout:5000});
  const groups=panel.getByRole("region",{name:"Sync review order"});
  for(const s of ["3 conflicts","1 without a CRM match","1 same-day log","1 outcome to check","1 probable"])
    await expect(groups).toContainText(s);
  const calls=panel.locator("summary").filter({hasText:"Daniel ·"});
  await expect(calls).toHaveCount(7);
  await expect(calls).toHaveText([/Two calls/,/Second number/,/Possible owner/,/Check the contact/,/Other activity/,/Outcome only/,/Nearby contact/]);
  await expect(calls.last()).toContainText("No destination");
  await calls.nth(2).click();
  await expect(panel).toContainText("other rep");
  await expect(panel).toContainText("No verified disposition");
  await calls.nth(2).click();
  await calls.nth(5).click();
  await expect(panel).toContainText("voicemail");
  await calls.nth(5).click();
  if(process.env.SDR_WALKTHROUGH_DIR)await groups.screenshot({path:process.env.SDR_WALKTHROUGH_DIR+"/sync-order-25.png",animations:"disabled"});
  await page.setViewportSize({width:390,height:844});
  await expect(groups).toBeVisible();
  expect(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBeTruthy();
  await panel.getByLabel("Review calls for").selectOption("marita");
  await expect(calls).toHaveCount(0);
  await expect(groups).not.toContainText("3 conflicts");
  await expect(groups).not.toContainText("0 conflicts");
  await panel.getByLabel("Review calls for").selectOption("daniel");
  await button(page,"Show all calls").click();
  await expect(calls.first()).toContainText("Confirmed entry");
  expect(checks).toBe(1);
  expect(posts).toEqual([]);
});

test("retry usage and phone settings after an interrupted read without testing a provider or discarding the preview",async({page})=>{
  const {posts}=await setup(page);
  const urls:string[]=[];
  let usageAttempts=0,phoneAttempts=0;
  await page.route("**/api/workspace/ai-check*",route=>{
    const url=new URL(route.request().url());
    urls.push(route.request().method()+" "+url.pathname+url.search);
    return ++usageAttempts===1?route.fulfill({status:503,json:{error:"Interrupted"}}):
      route.fulfill({json:{configured:true,verifierConfigured:true,model:"test-model",dailyLimit:100,draft:4,workspace:7,research:true,news:0,newsLimit:15}});
  });
  const usage={used:20,reserved:0,limit:100,remaining:80};
  await page.route("**/api/workspace/phones/settings*",route=>{
    const url=new URL(route.request().url());
    urls.push(route.request().method()+" "+url.pathname+url.search);
    return ++phoneAttempts===1?route.fulfill({status:503,json:{error:"Interrupted"}}):
      route.fulfill({json:{connected:true,paused:false,usage:{marita:usage,daniel:usage}}});
  });
  await button(page,"Assign").click();
  await expect(button(page,"Retry usage")).toBeVisible({timeout:4000});
  await expect(button(page,"Retry phone settings")).toBeVisible();
  const preview=page.locator("details").filter({hasText:"Preview without sending"});
  await preview.locator("summary").first().click();
  const domain=preview.getByRole("textbox",{name:/Company domain/});
  await domain.fill("example.org");
  await button(page,"Retry usage").click();
  await expect(page.getByText(/Workspace drafts · 7/)).toBeVisible();
  expect(phoneAttempts).toBe(1);
  await button(page,"Retry phone settings").click();
  await expect(page.getByText("80 of 100 left")).toHaveCount(2);
  await expect(domain).toHaveValue("example.org");
  expect(urls.sort()).toEqual(["GET /api/workspace/ai-check","GET /api/workspace/ai-check",
    "GET /api/workspace/phones/settings","GET /api/workspace/phones/settings"]);
  expect(posts).toEqual([]);
});
