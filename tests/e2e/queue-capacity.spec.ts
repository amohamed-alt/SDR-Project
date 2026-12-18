import {test,expect,type Page} from "@playwright/test";

const at=Date.parse("2026-12-16T07:00:00Z");
const task=(id:number,n:number,changes:object={})=>({
  id:String(id),contactId:"1"+id,companyId:"2"+id,owner:"marita",company:"Office "+id,sector:"retail",firstName:"Buyer"+id,
  country:"Saudi Arabia",type:"CALL",kind:"new",subject:"New account",due:new Date(at-60000+id).toISOString(),
  managedNew:true,status:"NOT_STARTED",insights:true,priority:"MEDIUM",doNotContact:false,phone:n?"+96650000000"+n:"",
  ...changes,
});
const callback={kind:"followup",managedNew:false,subject:"Customer requested a callback"};
const button=(page:Page,name:string)=>page.getByRole("button",{name,exact:true});
const dialog=(page:Page,n:number)=>page.getByRole("dialog",{name:"Outreach for Buyer"+n});
async function desk(page:Page,rows:ReturnType<typeof task>[],wait?:Promise<void>){
  const posts:string[]=[];
  await page.route("**/api/**",async route=>{
    const req=route.request(),url=new URL(req.url());
    const send=(json:object)=>route.fulfill({json});
    if(req.method()!=="GET"){posts.push(url.pathname);return route.fulfill({status:403,json:{}})}
    if(url.pathname.endsWith("/session"))return send({actor:"marita",ai:false,demo:false});
    if(url.pathname==="/api/workspace/tasks"){
      const next=url.searchParams.has("after");
      if(next&&wait)await wait;
      return send({owner:"marita",tasks:next?rows.slice(2):rows.slice(0,2),after:next?null:"2",total:rows.length});
    }
    if(url.pathname.endsWith("/requests"))return send({items:[]});
    return route.fulfill({status:503,json:{}});
  });
  await page.goto("/worklist");
  return posts;
}

for(const width of [1440,375])test("partial inventory, callbacks, shared numbers, stops and replies at "+width,async({page})=>{
  await page.setViewportSize({width,height:840});
  await page.clock.setFixedTime(new Date(at));
  const rows=[
    task(1,1,callback),task(2,2,{...callback,due:new Date(at+3600000).toISOString()}),
    task(3,1),task(4,3),task(5,4),task(6,0),task(7,5,{trials:{replied:true,replyAt:at-60000,attempts:0}}),
    task(8,6,{doNotContact:true}),task(9,7),task(10,7,{...callback,due:new Date(at+86400000).toISOString()}),
  ];
  let release!:()=>void;
  const received=new Promise<void>(resolve=>{release=resolve});
  const posts=await desk(page,rows,received);
  const coverage=page.getByRole("region",{name:"Call coverage"});
  try{
    await expect(coverage).toContainText("Checking numbers");
    await expect(coverage.getByRole("button",{name:/Distinct calls/})).toBeDisabled();
    await expect(page.getByText(/Loading more tasks · 2 verified so far/)).toBeVisible();
  }finally{release()}
  await expect(coverage).toContainText("5 distinct numbers");
  await expect(coverage).toContainText("1 later · 1 held");
  await button(page,"Distinct calls · 3").click();
  for(const n of [1,4,5])await expect(button(page,"View Buyer"+n)).toBeVisible();
  for(const n of [2,3,6,7,8,9,10])await expect(button(page,"View Buyer"+n)).toHaveCount(0);
  await button(page,"Start focus").click();
  await expect(dialog(page,1)).toBeVisible();
  await dialog(page,1).getByRole("button",{name:"Next task"}).click();
  await expect(dialog(page,4)).toBeVisible();
  await dialog(page,4).getByRole("button",{name:"Next task"}).click();
  await expect(dialog(page,5)).toBeVisible();
  await expect(dialog(page,5).getByRole("button",{name:"Next task"})).toHaveCount(0);
  await button(page,"Back to queue").click();
  await button(page,"Replies · 1").click();
  await expect(button(page,"View Buyer7")).toBeVisible();
  await expect(button(page,"View Buyer1")).toHaveCount(0);
  await button(page,"Replies · 1").click();
  await button(page,"View Buyer1").click();
  await button(page,"Contact tools").click();
  const warning=page.getByRole("dialog",{name:"Contact tools"}).getByRole("note",{name:"Shared number"});
  await expect(warning).toContainText("Verify the recipient");
  await expect(warning).not.toContainText("Buyer3");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  expect(posts).toEqual([]);
});

test("a newly due callback leaves the active draft untouched and leads the next focus session",async({page})=>{
  await page.clock.install({time:new Date(at)});
  const posts=await desk(page,[task(1,1),task(2,2),task(3,3,{...callback,due:new Date(at+60000).toISOString()})]);
  await expect(button(page,"Distinct calls · 2")).toBeEnabled();
  await button(page,"Start focus").click();
  await dialog(page,1).getByRole("button",{name:"Next task"}).click();
  const editor=dialog(page,2).getByLabel("Draft",{exact:true});
  await editor.fill("My opener is not ready");
  await page.clock.fastForward(61000);
  await expect(editor).toHaveValue("My opener is not ready");
  page.once("dialog",d=>d.dismiss());
  await button(page,"Back to queue").click();
  await expect(editor).toHaveValue("My opener is not ready");
  page.once("dialog",d=>d.accept());
  await button(page,"Back to queue").click();
  await expect(button(page,"Distinct calls · 3")).toBeEnabled();
  await button(page,"Start focus").click();
  await expect(dialog(page,3)).toBeVisible();
  expect(posts).toEqual([]);
});
