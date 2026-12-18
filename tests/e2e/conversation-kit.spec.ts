import {test,expect,type Page} from "@playwright/test";
import {exampleDraft} from "../../src/lib/example-draft";

async function tools(page:Page) {
 await page.getByRole("button",{name:"Contact tools",exact:true}).click();
 await expect(page.getByRole("dialog",{name:"Contact tools"})).toBeVisible();
}
async function closeDraft(page:Page) {
 await page.getByRole("button",{name:"Close outreach"}).click();
 await expect(page.getByRole("dialog",{name:/Outreach for/})).toHaveCount(0);
}

async function example(page:Page,settings:{stale?:boolean,requested?:boolean,blocked?:boolean,connected?:boolean,ai?:boolean,linked?:boolean,suggested?:boolean,autoPrep?:boolean,draft?:boolean}={}){
 const posts:{path:string,data:Record<string,unknown>}[]=[];
 const task={owner:"daniel",id:"30",company:"Nile Desk",domain:"example.org",country:"Egypt",contactId:"44",companyId:"45",
  phone:"+201000000000",firstName:"Omar",email:"sample@example.org",context:"PRIVATE DETAIL",subject:"Email Omar",
  type:"EMAIL",kind:"new",due:new Date(Date.now()-3600000).toISOString(),doNotContact:!!settings.blocked,insights:true,
  status:"NOT_STARTED",trials:settings.requested?{attempts:0,replied:true,replyAt:415,evidence:{channel:"email",revision:1,value:"example",pack:{language:"en",example:"refund"}}}:settings.connected?{connected:true,attempts:0}:undefined};
 const tasks=settings.linked?[task,{...task,id:"46",kind:"followup",type:"CALL",phone:"+202000000000",
   subject:"Callback",trials:{attempts:1,email:true},due:"2031-12-15T12:00:00Z"}]:[task];
 await page.route("**/api/**",route=>{
   const request=route.request(),path=new URL(request.url()).pathname;
   const json=(body:object)=>route.fulfill({json:body});
   if(request.method()==="POST"){
    const data=request.postDataJSON();posts.push({path,data});
    if(path.endsWith("/draft")&&settings.suggested&&!data.caseId)return json({draft:exampleDraft(task,"analytics",data.lang),suggestedExample:"analytics",angle:0,angleCount:6,source:null});
    if(path.endsWith("/draft"))return json({draft:exampleDraft(task,data.caseId||"unknown",data.lang),angle:0,angleCount:6,source:null});
    if(path.endsWith("/contact-stop")&&data.action==="restrict")return json({keys:Object.fromEntries(data.channels.map((c:string)=>[c,"b".repeat(32)]))});
    if(path.endsWith("/contact-stop"))return json({key:"e".repeat(32)});
    if(path.endsWith("/trials")&&settings.stale&&data.action==="resume")return route.fulfill({status:409});
    if(path.endsWith("/trials")&&(data.action==="label"||data.action==="reply"&&data.channel==="email"))return json({
     linked:true,trials:{attempts:0,replied:true,replyAt:settings.stale?151:data.reviewedAt??151,
       evidence:{channel:"email",value:data.value||"unknown",revision:data.action==="label"?data.revision+1:0}}});
    if(path.endsWith("/trials"))return json({trials:{attempts:0,replied:data.action==="reply",replyAt:151}});
    return route.fulfill({status:403});
   }
   if(path.endsWith("/session"))return json({actor:"daniel",ai:!!settings.ai,demo:false,autoPrep:!!settings.autoPrep});
   if(path.endsWith("/tasks"))return json({owner:"daniel",total:tasks.length,tasks,after:null});
   if(path.endsWith("/context"))return json({contact:settings.connected?"connected":"none",count:0,company:"none",notesChecked:true});
   if(path.endsWith("/status"))return json({organizerId:"daniel",configured:true,connected:true,expectedEmail:"test@bayt.net",
     email:"test@bayt.net",bassamEmail:"lead@talentera.com",timeZone:"Asia/Riyadh",salesOwners:[{id:"76369995",name:"Sales One",email:"sales@talentera.com",secondaryEmail:"sales@bayt.net"}]});
   return json({items:[],results:[],status:"unavailable",dailyActivities:[]});
 });
 await page.goto("/worklist?rep=daniel");
 await page.getByRole("button",{name:"View Omar",exact:true}).click();
 if(settings.draft)await page.getByRole("button",{name:"Write email",exact:true}).click();
 else await tools(page);
 return posts;
}

test("a prepared email switches between reply and meeting without another AI request or losing edits",async({page})=>{
 const posts=await example(page,{ai:true,autoPrep:true,draft:true,suggested:true});
 const draft=page.getByLabel("Draft",{exact:true});
 const choice=page.getByRole("group",{name:"Closing question"});
 await expect(choice.getByRole("button",{name:"Meet · 10 min"})).toHaveAttribute("aria-pressed","true");
 const meeting=await draft.inputValue();
 await choice.getByRole("button",{name:"Reply"}).click();
 await expect(draft).not.toHaveValue(meeting);
 await draft.fill("Keep my text");
 await expect(choice).toHaveCount(0);
 page.once("dialog",dialog=>dialog.dismiss());
 await page.getByRole("button",{name:"Close outreach"}).click();
 await expect(draft).toHaveValue("Keep my text");
 expect(posts).toHaveLength(1);
});
test("a buyer-selected example becomes a local email or a reviewed ten-minute agenda, without sending or exposing notes",async({page})=>{
 await page.setViewportSize({width:375,height:812});
 const posts=await example(page,{connected:true,ai:true});
 const guide=page.getByRole("dialog",{name:"Conversation guide"});
 const talk=page.getByRole("button",{name:"Talk track",exact:true});
 await page.getByRole("group",{name:"Guide language"}).getByRole("button",{name:"English",exact:true}).click();
 await talk.click();
 await guide.getByLabel("Work example").selectOption("refund");
 await guide.getByRole("button",{name:"Send an example"}).click();
 await expect(guide).toContainText("today");
 await expect(guide).toContainText("refund");
 expect(await guide.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
 await guide.getByRole("button",{name:"Use in email"}).click();
 const draft=page.getByLabel("Draft",{exact:true});
 await expect(draft).toHaveValue(/today[\s\S]*Daniel\nEvalufy$/);
 await expect(draft).not.toHaveValue(/PRIVATE DETAIL|10 min/);
 await closeDraft(page);
 await tools(page);
 await page.getByRole("group",{name:"Guide language"}).getByRole("button",{name:"English",exact:true}).click();
 await talk.click();
 await guide.getByLabel("Work example").selectOption("refund");
 await guide.getByRole("button",{name:"Let’s meet"}).click();
 await guide.getByRole("button",{name:"Open scheduler"}).click();
 const dialog=page.getByRole("dialog",{name:"Schedule meeting",exact:true});
 await dialog.getByRole("button",{name:"Use 10-minute agenda"}).click();
 await expect(dialog.getByLabel("Duration")).toHaveValue("10");
 const agenda=dialog.getByLabel(/Agenda/);
 await expect(agenda).toHaveValue(/refund/);
 await expect(agenda).not.toHaveValue(/Omar|PRIVATE DETAIL|Nile Desk/);
 await agenda.fill("My own agenda");
 await expect(dialog.getByRole("button",{name:"Use 10-minute agenda"})).toHaveCount(0);
 await dialog.getByRole("button",{name:"Close scheduler"}).click();
 expect(posts).toHaveLength(0);
});
test("a selected brief costs one pack and pause on an email task survives return with an explicit review",async({page})=>{
 const posts=await example(page,{ai:true});
 const talk=page.getByRole("button",{name:"Talk track",exact:true});
 expect(posts).toHaveLength(0);
 await talk.click();
 const guide=page.getByRole("dialog",{name:"Conversation guide"});
 await guide.getByLabel("Work example").selectOption("refund");
 await guide.getByRole("button",{name:"Draft this case"}).click();
 await expect(page.getByLabel("Draft",{exact:true})).toHaveValue(/هرجع لك النهارده[\s\S]+هتابع مع البنك وأكلّمك أول ما يأكد/);
 expect(posts[0].data).toMatchObject({taskId:"30",caseId:"refund",research:false});
 await closeDraft(page);
 await tools(page);
 await page.getByRole("button",{name:"Reply received · pause"}).click();
 const resume=page.getByRole("button",{name:"Resume after reviewing reply"});
 await expect(resume).toBeVisible();
 await expect(page.getByRole("group",{name:"Label this reply"})).toHaveCount(0);
 await expect(page.getByLabel("Draft",{exact:true})).toHaveCount(0);
 await resume.click();
 await expect(talk).toBeVisible();
 expect(posts.map(p=>p.data.action)).toEqual([undefined,"reply","resume"]);
 expect(posts[2].data.reviewedAt).toBe(151);
});
test("CRM blocks cannot be bypassed from the conversation guide or scheduler",async({page})=>{
 const posts=await example(page,{blocked:true,ai:true});
 await expect(page.getByText(/Contact blocked by HubSpot/)).toBeVisible();
 await expect(page.getByRole("button",{name:/Talk track|Schedule meeting|Draft this case/})).toHaveCount(0);
 expect(posts).toHaveLength(0);
});

test("a future callback on a second number warns before drafting without taking over either task",async({page})=>{
 const posts=await example(page,{ai:true,linked:true});
 const warning=page.getByRole("note",{name:"Related tasks"});
 await expect(warning).toContainText(/1 other open task/);
 await expect(warning).toContainText(/Riyadh.*15:00.*Cairo.*14:00/);
 await expect(page.getByText(/Check your inbox/)).toBeVisible();
 await expect(page.getByRole("button",{name:"Talk track",exact:true})).toBeEnabled();
 await page.getByRole("button",{name:"Talk track",exact:true}).click();
 await page.getByLabel("Work example").selectOption("refund");
 expect(posts).toHaveLength(0);
});

test("job evidence is rep-checked and language-specific, costs no credits and resets after edits",async({page})=>{
 const posts=await example(page,{draft:true});
 await page.getByRole("group",{name:"Draft language"}).getByRole("button",{name:"العربية"}).click();
 await page.getByText("Personalize",{exact:true}).click();
 await page.getByText(/Use a published job description/).first().click();
 const use=page.getByRole("button",{name:"Use as opening"});
 const phrase=page.getByRole("textbox",{name:/Exact phrase in Arabic/});
 await phrase.fill("www.example.org");
 await expect(use).toBeDisabled();
 await phrase.fill("دعم العملاء بالعربي والإنجليزي");
 await expect(use).toBeDisabled();
 await page.getByLabel(/I checked this wording today/).check();
 await phrase.fill("متابعة شكاوى العملاء");
 await expect(use).toBeDisabled();
 await page.getByLabel(/I checked this wording today/).check();
 await use.click();
 await expect(page.getByLabel("Draft",{exact:true})).toHaveValue(/لفتتني عبارة «متابعة شكاوى العملاء»/);
 await page.getByRole("group",{name:"Draft language"}).getByRole("button",{name:"English",exact:true}).click();
 await expect(page.getByLabel("Draft",{exact:true})).not.toHaveValue(/لفتتني/);
 expect(posts).toHaveLength(0);
});

test("a do-not-contact choice is a rehearsal until explicitly confirmed, then prevents normal resume, drafts and invitations",async({page})=>{
 const posts=await example(page);
 const talk=page.getByRole("button",{name:"Talk track",exact:true});
 await talk.click();
 const guide=page.getByRole("dialog",{name:"Conversation guide"});
 await guide.getByRole("button",{name:"Do not contact",exact:true}).click();
 const apply=guide.getByRole("button",{name:"Stop outreach for this contact"});
 await expect(apply).toBeDisabled();
 expect(posts).toHaveLength(0);
 await guide.getByLabel(/explicitly asked/).check();
 await apply.click();
 await expect(page.getByText(/Workspace stop active/)).toBeVisible();
 await expect(page.getByRole("button",{name:/Resume after|Schedule meeting|Draft this case|Reply received|Talk track|Use in email/})).toHaveCount(0);
 await expect(page.getByLabel("Draft",{exact:true})).toHaveCount(0);
 expect(posts.map(p=>p.path)).toEqual(["/api/workspace/contact-stop"]);
 expect(posts[0].data).toEqual({action:"stop",taskId:"30",contactId:"44",companyId:"45",confirm:true});
});

test("use an example pack offline, protect my edits and rehearse commercial questions without requests",async({page})=>{
 const posts=await example(page);
 const guide=page.getByRole("dialog",{name:"Conversation guide"});
 const talk=page.getByRole("button",{name:"Talk track",exact:true});
 const body=page.getByLabel("Draft",{exact:true});
 await talk.click();
 for(const label of ["Pricing","Integration","Interesting idea"]){
  const choice=guide.getByRole("button",{name:label,exact:true});
  await choice.click();
  await expect(guide.getByRole("button",{name:/Open scheduler|Use in email|Copy example|Draft this case/})).toHaveCount(0);
  await choice.click();
 }
 await guide.getByLabel("Work example").selectOption("refund");
 await guide.getByRole("button",{name:/Use local drafts/}).click();
 await expect(body).toHaveValue(/هرجع لك النهارده/);
 await body.fill("Keep my edits");
 page.once("dialog",dialog=>dialog.dismiss());
 await page.getByRole("button",{name:"Close outreach"}).click();
 await expect(body).toHaveValue("Keep my edits");
 expect(posts).toHaveLength(0);
});

test("the reply picker routes a removal request to the existing team block without logging an ordinary reply",async({page})=>{
 const posts=await example(page);
 await expect(page.getByText(/Loaded list only/)).toBeVisible();
 await page.getByLabel("Reply channel and outcome").selectOption("stop");
 const guide=page.getByRole("dialog",{name:"Conversation guide"});
 const apply=guide.getByRole("button",{name:"Stop outreach for this contact"});
 await expect(guide).toBeVisible();await expect(apply).toBeDisabled();
 await guide.getByRole("button",{name:"Close guide"}).click();
 expect(posts).toHaveLength(0);
 await page.getByLabel("Reply channel and outcome").selectOption("stop");
 await guide.getByLabel(/explicitly asked/).check();
 await apply.click();
 await expect(page.getByText(/Workspace stop active/)).toBeVisible();
 expect(posts.map(p=>p.path)).toEqual(["/api/workspace/contact-stop"]);
 await expect(page.getByText(/Resume after reviewing/)).toHaveCount(0);
});

test("a verified work example leaves the next AI angle unconstrained",async({page})=>{
 const posts=await example(page,{ai:true,suggested:true,draft:true});
 const ai=page.getByRole("button",{name:"AI draft",exact:true});
 await ai.click();
 await expect(page.getByLabel("Draft",{exact:true})).toHaveValue(/Thursday/i);
 await page.getByRole("button",{name:"New angle",exact:true}).click();
 await expect.poll(()=>posts.length).toBe(2);
 expect(posts[1].data.caseId).toBeUndefined();
 expect(posts[1].data.angle).toBe(1);
});

test("label a matched reply without sending, unpausing or treating meeting interest as a booking",async({page})=>{
 const posts=await example(page);
 await page.getByLabel("Reply channel and outcome").selectOption("email-reply");
 await page.getByRole("button",{name:"Reply received · pause"}).click();
 const picker=page.getByRole("group",{name:"Label this reply"});
 const button=(name:string)=>picker.getByRole("button",{name});
 await expect(picker).toContainText("Email");
 await button("Example only").click();
 await expect(button("Example only")).toHaveAttribute("aria-pressed","true");
 await button("Asked to meet").click();
 await expect(button("Example only")).toHaveAttribute("aria-pressed","false");
 await expect(button("Asked to meet")).toHaveAttribute("aria-pressed","true");
 await button("Asked to meet").click();
 await expect(picker.locator('button[aria-pressed="true"]')).toHaveCount(0);
 await button("Declined").click();
 await expect(picker).toContainText(/no further contact/i);
 await expect(page.getByLabel("Draft",{exact:true})).toHaveCount(0);
 expect(posts.map(p=>p.data.action)).toEqual(["reply","label","label","label","label"]);
 expect(posts[1].data).toEqual({taskId:"30",companyId:"45",contactId:"44",action:"label",revision:0,reviewedAt:151,value:"example"});
 expect(posts[3].data).toMatchObject({value:"unknown",revision:2});
 await expect(page.getByRole("button",{name:"Resume after reviewing reply"})).toHaveCount(0);
 await button("Declined").click();
 await page.getByRole("button",{name:"Resume after reviewing reply"}).click();
 expect(posts.at(-1)?.data).toMatchObject({action:"resume",revision:5});
 await expect(page.getByLabel("Reply channel and outcome")).toHaveValue("unknown");
});

test("email only removes other channels across the contact and never sends or marks a task done",async({page})=>{
 await page.setViewportSize({width:375,height:812});
 const posts=await example(page,{linked:true});
 const preferences=page.getByRole("button",{name:"Channel preferences",exact:true});
 await preferences.click();
 const dialog=page.getByRole("dialog",{name:"Channel preferences"});
 await dialog.getByLabel("Buyer request").selectOption({label:"Email only"});
 const save=dialog.getByRole("button",{name:"Save restrictions"});
 await expect(save).toBeDisabled();
 await expect(dialog).toContainText("Calls, WhatsApp, LinkedIn");
 expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
 await dialog.getByRole("checkbox").check();
 await save.click();
 await expect(dialog).not.toBeVisible();
 await expect(page.getByText(/Stopped here · Calls, WhatsApp, LinkedIn/)).toBeVisible();
 await expect(page.getByRole("button",{name:/Call via Maqsam|Next · WhatsApp|Find phone/})).toHaveCount(0);
 await page.getByRole("button",{name:"Close dialog",exact:true}).click();
 await page.getByRole("button",{name:"Write email",exact:true}).click();
 const steps=page.getByRole("group",{name:"Outreach channel"});
 await expect(page.getByLabel("Draft",{exact:true})).toBeVisible();
 for (const name of ["Call","WhatsApp","LinkedIn"]){
  await steps.getByRole("button",{name,exact:true}).click();
  await expect(page.getByRole("dialog",{name:/Outreach for/})).toContainText(/restricted by the contact/);
  await expect(page.getByLabel("Draft",{exact:true})).toHaveCount(0);
 }
 expect(posts.map(p=>p.data)).toEqual([{action:"restrict",confirm:true,taskId:"30",contactId:"44",companyId:"45",channels:["call","whatsapp","linkedin"]}]);
});
test("a requested sample is available while paused but a channel stop never resumes or schedules it",async({page})=>{
 await page.setViewportSize({width:1440,height:960});
 const posts=await example(page);
 await page.getByRole("group",{name:"Guide language"}).getByRole("button",{name:"English",exact:true}).click();
 await page.getByRole("button",{name:"Talk track",exact:true}).click();
 await page.getByLabel("Work example").selectOption("refund");
 await page.keyboard.press("Escape");
 await page.getByLabel("Reply channel and outcome").selectOption("email-reply");
 await page.getByRole("button",{name:"Reply received · pause"}).click();
 await page.getByRole("button",{name:"Example only",exact:true}).click();
 const sample=page.getByRole("group",{name:"Requested example"});
 await expect(sample).toContainText("today");
 await expect(sample).not.toContainText(/PRIVATE DETAIL|10 min|meeting/);
 await expect(sample.getByRole("button",{name:"Copy example"})).toBeEnabled();
 const history=page.getByLabel("Contact history",{exact:true});
 await expect(history).toBeVisible();
 expect(await history.evaluate(el=>el.clientHeight)).toBeGreaterThanOrEqual(26);
 await page.getByRole("button",{name:"Channel preferences",exact:true}).click();
 const dialog=page.getByRole("dialog",{name:"Channel preferences"});
 await dialog.getByLabel("Buyer request").selectOption({label:"No email"});
 await dialog.getByRole("checkbox").check();
 await dialog.getByRole("button",{name:"Save restrictions"}).click();
 await expect(page.getByText(/Stopped here · Email/)).toBeVisible();
 await expect(sample).toHaveCount(0);
 await expect(page.getByRole("button",{name:"Resume after reviewing reply"})).toBeVisible();
 await expect(page.getByRole("button",{name:/Schedule meeting|Send email/})).toHaveCount(0);
 expect(posts.map(p=>p.data.action)).toEqual(["reply","label","restrict"]);
});

test("a failed channel restriction leaves the current card paused until a refresh",async({page})=>{
 const posts=await example(page);
 await page.route("**/api/workspace/contact-stop",route=>route.fulfill({status:503,json:{}}));
 await page.getByRole("button",{name:"Channel preferences",exact:true}).click();
 const dialog=page.getByRole("dialog",{name:"Channel preferences"});
 await dialog.getByLabel("Buyer request").selectOption({label:"No email"});
 await dialog.getByRole("checkbox").check();
 await dialog.getByRole("button",{name:"Save restrictions"}).click();
 await expect(dialog.getByRole("alert")).toContainText("Could not verify");
 await page.keyboard.press("Escape");
 await expect(page.getByLabel("Draft",{exact:true})).toHaveCount(0);
 await expect(page.getByRole("button",{name:/Schedule meeting|Send email|Resume after reviewing reply/})).toHaveCount(0);
 expect(posts).toHaveLength(0);
});

test("keep a process description, a shared problem and an agreed meeting distinct, even on mobile",async({page})=>{
 await page.setViewportSize({width:375,height:740});
 const posts=await example(page,{connected:true});
 const guide=page.getByRole("dialog",{name:"Conversation guide"});
 const choose=(name:string)=>guide.getByRole("button",{name,exact:true}).click();
 await page.getByRole("group",{name:"Guide language"}).getByRole("button",{name:"English",exact:true}).click();
 await page.getByRole("button",{name:"Talk track",exact:true}).click();
 await guide.getByLabel("Work example").selectOption("refund");
 for(const name of ["Explained their process","Answered the exercise","Already covered","Shared a problem"]){
   await choose(name);
   const line=guide.getByLabel("Suggested reply",{exact:true});
   await expect(line).toBeVisible();
   await expect(guide.getByRole("button",{name:/Open scheduler|Copy example|Use in email/})).toHaveCount(0);
   if(name==="Shared a problem"){
    await expect(line).toContainText(/ten min/);
    await expect(line).toBeInViewport({ratio:1});
    if(process.env.SDR_WALKTHROUGH_DIR)await page.screenshot({path:process.env.SDR_WALKTHROUGH_DIR+"/tour-problem-375.png",animations:"disabled"});
   }
   else await expect(line).not.toContainText(/\?|ten min/);
 }
 await choose("Wrong person");
 const permission=guide.getByRole("checkbox",{name:/agreed to forward/});
 const forward=guide.getByRole("button",{name:"Copy line to forward"});
 await expect(forward).toHaveCount(0);
 await permission.check();
 await expect(forward).toBeEnabled();
 await expect(forward).toBeInViewport({ratio:1,timeout:900});
 if(process.env.SDR_WALKTHROUGH_DIR)await page.screenshot({path:process.env.SDR_WALKTHROUGH_DIR+"/tour-forward-375.png",animations:"disabled"});
 await expect(guide.getByLabel("Line to forward",{exact:true})).toContainText("bilingual customer support");
 await expect(guide.getByLabel("Line to forward",{exact:true})).not.toContainText(/Omar|PRIVATE|Nile|[?@]/);
 await choose("Explained their process");
 await choose("Wrong person");
 await expect(permission).not.toBeChecked();
 await expect(forward).toHaveCount(0);
 await choose("Let’s meet");
 await expect(guide.getByRole("button",{name:"Open scheduler"})).toBeEnabled();
 expect(await guide.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
 expect(posts).toHaveLength(0);
});

test("a paused contact reopens the matched example and language and lets the rep check alternatives locally",async({page})=>{
 await page.setViewportSize({width:375,height:812});
 const posts=await example(page,{requested:true,ai:true});
 const sample=page.getByRole("group",{name:"Requested example"});
 await expect(sample).toContainText("Matched draft");
 const pick=sample.getByRole("combobox",{name:"Example to copy"});
 const lang=sample.getByRole("combobox",{name:"Example language"});
 await expect(pick).toHaveValue("refund");
 await expect(lang).toHaveValue("en");
 await expect(sample.locator("p")).toContainText(/refund/i);
 await lang.selectOption("ar");
 await pick.selectOption("retail");
 await expect(sample.locator("p")).toHaveAttribute("dir","rtl");
 await expect(sample.locator("p")).toContainText(/الكاشير|الصندوق|الفرع/);
 await expect(sample).toContainText("Your selection");
 await expect(sample).not.toContainText(/PRIVATE DETAIL|Nile Desk|10 min|meeting|Omar|@/);
 expect(await sample.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
 await sample.getByRole("button",{name:"Restore matched draft"}).click();
 await expect(pick).toHaveValue("refund");
 await expect(lang).toHaveValue("en");
 await expect(page.getByRole("button",{name:/Schedule meeting|Send email|Call via Maqsam/})).toHaveCount(0);
 await expect(page.getByRole("button",{name:"Resume after reviewing reply"})).toBeVisible();
 expect(posts).toHaveLength(0);
});


test("a price-only reply cannot be mistaken for permission to call, resume, pitch or book",async({page})=>{
 await page.setViewportSize({width:365,height:770});
 const posts=await example(page);
 await page.getByLabel("Reply channel and outcome").selectOption("email-reply");
 await page.getByRole("button",{name:"Reply received · pause"}).click();
 const picker=page.getByRole("group",{name:"Label this reply"});
 await picker.getByRole("button",{name:"Price only"}).click();
 await expect(picker).toContainText(/approved price/i);
 await expect(page.getByRole("button",{name:/Schedule meeting|Call via|Resume after|Copy reply|Find phone|Send email/i})).toHaveCount(0);
 await expect(page.getByLabel("Draft",{exact:true})).toHaveCount(0);
 expect(await picker.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 expect(posts.map(p=>p.data.action)).toEqual(["reply","label"]);
 expect(posts[1].data.value).toBe("price");
 await picker.getByRole("button",{name:"Asked to meet"}).click();
 await expect(page.getByRole("button",{name:"Check host calendars"})).toBeVisible();
 await page.getByRole("button",{name:"Check host calendars"}).click();
 await expect(page.getByRole("dialog",{name:"Schedule meeting"})).toBeVisible();
 expect(posts.map(p=>p.data.action)).toEqual(["reply","label","label"]);
});

test("buyer-specific practice gives a usable example before a time offer and never resumes outreach",async({page})=>{
 await page.setViewportSize({width:355,height:740});
 await page.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{configurable:true,value:{
   writeText:async (s:string)=>{document.documentElement.dataset.copied=s;}
 }}));
 const posts=await example(page,{requested:true});
 const labels=page.getByRole("group",{name:"Label this reply"});
 const practice=page.getByRole("group",{name:"Reply rehearsal"});
 const point=practice.getByLabel("Relevant point");
 await labels.getByRole("button",{name:"Described process"}).click();
 await expect(point.locator('option[value=worked]')).toHaveCount(0);
 await labels.getByRole("button",{name:"Named a need"}).click();
 await expect(point.locator('option[value=worked]')).toContainText("scores",{timeout:3500});
 await point.selectOption("worked");
 await expect(practice).toContainText("Fictional answer");
 for(const lang of ["en","ar"]){
  await practice.getByLabel("Reply language").selectOption(lang);
  const line=practice.getByLabel("Suggested line",{exact:true});
  await expect(line).toHaveAttribute("dir",lang==="ar"?"rtl":"ltr");
  await expect(line).toContainText(lang==="ar"?"عشر دقايق":"ten minutes");
  expect(await line.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(lang==="ar"?17:15);
  await practice.getByRole("button",{name:"Copy reply"}).click();
  await expect(practice).toContainText("Copied for review");
  expect(await page.locator("html").getAttribute("data-copied")).toBe(await line.innerText());
  await expect(line).not.toContainText(/Omar|Nile Desk|PRIVATE DETAIL|Fictional answer|@/);
  expect(await practice.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
 }
 await labels.getByRole("button",{name:"Price only"}).click();
 await expect(practice).toHaveCount(0);
 await expect(page.getByRole("button",{name:/Schedule meeting|Resume after|Copy reply/})).toHaveCount(0);
 expect(posts.map(p=>p.data.action)).toEqual(["label","label","label"]);
});

test("after a reply the rep can rehearse one conditional line without changing the CRM or opening a channel",async({page})=>{
 await page.setViewportSize({width:375,height:812});
 const posts=await example(page,{requested:true});
 const picker=page.getByRole("group",{name:"Label this reply"});
 await picker.getByRole("button",{name:"Described process"}).click();
 const guide=page.getByRole("group",{name:"Reply rehearsal"});
 const line=guide.getByLabel("Suggested line",{exact:true});
 await expect(line).not.toContainText(/ten minutes|عشر دقايق|[?؟]/);
 await expect(guide.getByRole("button",{name:"Copy reply"})).toHaveCount(0);
 await picker.getByRole("button",{name:"Named a need"}).click();
 await guide.getByLabel("Reply language").selectOption("ar");
 await guide.getByLabel("Relevant point").selectOption("handover");
 await expect(line).toContainText("الشيفت");
 await expect(line).toHaveAttribute("dir","rtl");
 await expect(line).toContainText("عشر دقايق");
 await expect(guide).not.toContainText(/PRIVATE DETAIL|Omar|Nile Desk|@/);
 await expect(guide.getByRole("button",{name:/send|resum|book/i})).toHaveCount(0);
 expect(await guide.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 await picker.getByRole("button",{name:"Declined"}).click();
 await expect(guide).toHaveCount(0);
 await expect(page.getByRole("button",{name:/Schedule meeting|Resume after|Copy reply/i})).toHaveCount(0);
 expect(posts.map(p=>p.data.action)).toEqual(["label","label","label"]);
});

test("a changed reply keeps outreach paused and requires reloading before any further action",async({page})=>{
 const posts=await example(page,{requested:true,stale:true});
 await page.getByRole("group",{name:"Label this reply"}).getByRole("button",{name:"Asked to meet"}).click();
 await expect(page.getByText(/Label not confirmed/)).toBeVisible();
 await expect(page.getByRole("button",{name:/Schedule meeting|Resume after|Check host calendars|Copy example|Talk track|Send email/i})).toHaveCount(0);
 expect(posts.map(p=>p.data.action)).toEqual(["label"]);
});

test("a stale resume conflict cannot open outreach or clear a shared pause",async({page})=>{
 const posts=await example(page,{requested:true,stale:true});
 await page.getByRole("button",{name:"Resume after reviewing reply"}).click();
 await expect(page.getByText(/The reply changed or is restricted/)).toBeVisible();
 await expect(page.getByRole("button",{name:/Schedule meeting|Resume after|Check host calendars|Copy example|Talk track|Send email/i})).toHaveCount(0);
 expect(posts.map(p=>p.data.action)).toEqual(["resume"]);
});

test("live rehearsal respects what the buyer actually said without writing a reply",async({page})=>{
 await page.setViewportSize({width:375,height:760});
 const posts=await example(page,{connected:true});
 await page.getByRole("button",{name:"Talk track"}).click();
 const guide=page.getByRole("dialog",{name:"Conversation guide"});
 await guide.getByRole("button",{name:"Explained their process"}).click();
 await guide.getByText("Rehearse a specific reply").click();
 const line=guide.getByLabel("Suggested line",{exact:true});
 await expect(line).not.toContainText(/ten minutes|[?؟]/i);
 await guide.getByRole("button",{name:"Shared a problem"}).click();
 await expect(line).toContainText(/ten minutes|عشر دقايق/i);
 await expect(guide.getByRole("button",{name:/Copy reply/i})).toHaveCount(0);
 await guide.getByRole("button",{name:"Answered the exercise"}).click();
 await expect(line).toHaveCount(0);
 expect(posts).toHaveLength(0);
});

test("all four practical choices are readable on a small phone and local use stays free",async({page})=>{
 await page.setViewportSize({width:360,height:740});
 const posts=await example(page);
 const talk=page.getByRole("button",{name:"Talk track",exact:true});
 await talk.click();
 const guide=page.getByRole("dialog",{name:"Conversation guide"});
 const selector=guide.getByLabel("Work example");
 for(const [role,signal] of [["service",/تلميع/],["merchandising",/الزيارتين/],["tender",/مش وعد للعميل/],["catalogue",/مقاس/]] as const){
  await selector.selectOption(role);
  await expect(guide).toContainText(signal);
  await expect(guide).not.toContainText(/PRIVATE DETAIL|Nile Desk|@/);
  expect(await guide.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
 }
 await guide.getByRole("button",{name:/Use local drafts/}).click();
 await expect(page.getByLabel("Draft",{exact:true})).toHaveValue(/كتالوج[\s\S]+إيفاليوفاي/);
 await expect(page.getByLabel("Draft",{exact:true})).not.toHaveValue(/عشر دقايق|PRIVATE DETAIL/);
 expect(posts).toHaveLength(0);
});
