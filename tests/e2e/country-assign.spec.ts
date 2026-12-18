import { expect, test, type Page, type Route } from "@playwright/test";

const sa="Saudi Arabia", ae="United Arab Emirates";
const row=(id:number,country:string,companyId=id)=>({
  contactId:String(id),companyId:String(companyId),company:"Company "+companyId,
  firstName:"Person "+id,country,title:"Director",
});
const batch=(items:ReturnType<typeof row>[],after:string|null=null)=>({json:{items,after,total:items.length,scanned:50}});
type Payload={contactIds:string[];countries?:Record<string,string>;confirm:boolean;requestId?:string};

async function manager(page:Page,candidates:(route:Route,params:URLSearchParams)=>Promise<void>,options:{
  stale?:boolean; request?:{id:string;count:number;filled:number}
}={}) {
  const posts:Payload[]=[];
  await page.route("**/api/**",route=>{
    const request=route.request();
    const {pathname,searchParams}=new URL(request.url());
    if(pathname==="/api/workspace/session")return route.fulfill({json:{actor:"manager",managerName:"Abdullah",demo:false,ai:false}});
    if(pathname==="/api/workspace/requests")return route.fulfill({json:{items:options.request?[{owner:"marita",...options.request}]:[]}});
    if(pathname==="/api/workspace/candidates")return candidates(route,searchParams);
    if(pathname==="/api/workspace/assign"){
      const data:Payload=request.postDataJSON();
      posts.push(data);
      if(options.stale)return route.fulfill({status:409,json:{error:"Eligibility changed"}});
      return route.fulfill({json:{items:data.contactIds.map(contactId=>({
        contactId,status:data.confirm?"created":"eligible",
      }))}});
    }
    expect(request.method()).toBe("GET");
    return route.fulfill({json:{items:[],tasks:[],dailyActivities:[]}});
  });
  await page.goto("/");
  await expect(page.getByRole("button",{name:"Sign out"})).toBeVisible();
  await page.getByRole("button",{name:"Assign",exact:true}).click();
  await page.getByRole("button",{name:options.request?/Fill request/:"Assign tasks",exact:!options.request}).click();
  const dialog=page.getByRole("dialog",{name:"Assign call tasks"});
  const button=(name:string)=>dialog.getByRole("button",{name,exact:true});
  const total=dialog.getByLabel("Total to select");
  await expect(button("All countries")).toBeVisible();
  return {dialog,button,total,posts};
}

test("mixed batches retain manual picks, deduplicate companies and recheck the edited selection before confirmation",async({page})=>{
  const cursors:(string|null)[]=[];
  const {dialog,button,total,posts}=await manager(page,async(route,params)=>{
    expect(params.getAll("countries")).toEqual([sa,ae]);
    const cursor=params.get("after");
    cursors.push(cursor);
    if(!cursor)return route.fulfill(batch([row(1,sa),row(2,sa),row(3,ae)],"50"));
    if(cursor==="50")return route.fulfill(batch([row(4,ae,3),row(5,ae),row(6,ae,5)],"100"));
    return route.fulfill(batch([row(7,ae),row(8,ae)]));
  });
  await button("Country mix").click();
  await expect(total).toHaveAttribute("max","25");
  await total.fill("4");
  await dialog.getByLabel("First country share",{exact:true}).fill("25");
  expect(cursors).toEqual([]);
  await button("Find eligible companies").click();
  const manual=dialog.getByRole("checkbox",{name:/Company 2 /});
  await manual.check();
  await button("Select by country").click();
  await expect(button("Preview tasks")).toBeEnabled();
  await expect(manual).toBeChecked();
  await expect(dialog.getByRole("checkbox",{checked:true})).toHaveCount(4);
  await expect(dialog.getByRole("checkbox",{name:/Company 1 /})).not.toBeChecked();
  expect(cursors).toEqual([null,"50","100"]);
  expect(posts).toEqual([]);
  await button("Preview tasks").click();
  await expect(button("Confirm assignment (4)")).toBeEnabled();
  expect(posts[0].countries).toEqual({"2":sa,"3":ae,"5":ae,"7":ae});
  await button("Edit selection").click();
  await expect(manual).toBeChecked();
  await expect(dialog.getByRole("checkbox",{checked:true})).toHaveCount(4);
  await dialog.getByRole("checkbox",{name:/Company 5 /}).uncheck();
  await expect(button("Preview tasks")).toBeDisabled();
  await dialog.getByRole("checkbox",{name:/Company 8 /}).check();
  await button("Preview tasks").click();
  await expect(button("Confirm assignment (4)")).toBeEnabled();
  await expect(dialog.getByText(/Eligible 4/)).toContainText("UAE 3 · Saudi 1");
  expect(posts.map(p=>p.confirm)).toEqual([false,false]);
  await button("Confirm assignment (4)").click();
  await expect(dialog.getByText("4 new tasks verified")).toBeVisible();
  expect(posts.map(p=>p.confirm)).toEqual([false,false,true]);
  expect(posts[2].countries).toEqual({"2":sa,"3":ae,"7":ae,"8":ae});
  expect(posts[2].countries).toEqual(posts[1].countries);
  expect(posts[2].contactIds).toEqual(posts[1].contactIds);
});

test("a changed country or eligibility blocks assignment until a fresh selection",async({page})=>{
  const {dialog,button,total,posts}=await manager(page,route=>route.fulfill(batch([row(1,sa)])),{stale:true});
  await button("Saudi only").click();
  await total.fill("1");
  await button("Select by country").click();
  await button("Preview tasks").click();
  await expect(dialog.getByRole("alert")).toContainText("country or eligibility changed");
  await expect(button("Preview tasks")).toBeDisabled();
  await expect(dialog.getByRole("button",{name:/Confirm assignment/})).toHaveCount(0);
  await button("Refresh data").click();
  await expect(button("All countries")).toHaveAttribute("aria-pressed","true");
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
  expect(posts.map(p=>p.confirm)).toEqual([false]);
});

test("single-country presets reset cursors and keep conflicting picks visible on mobile",async({page})=>{
  await page.setViewportSize({width:375,height:812});
  const countries:string[][]=[];
  const request={id:"31e11405-0492-44ed-871d-748eff5e3b9d",count:5,filled:3};
  const {dialog,button,total,posts}=await manager(page,async(route,params)=>{
    const scope=params.getAll("countries");
    countries.push(scope);
    expect(params.has("after")).toBe(false);
    return route.fulfill(scope[0]===sa?batch([row(1,sa)],"50"):batch([row(2,ae),row(3,""),row(4,"Egypt")]));
  },{request});
  await button("Saudi only").click();
  await expect(total).toHaveAttribute("max","2");
  await total.fill("3");
  await expect(button("Select by country")).toBeDisabled();
  await total.fill("1");
  await button("Select by country").click();
  await expect(button("Preview tasks")).toBeEnabled();
  await button("UAE only").click();
  await expect(dialog.getByRole("checkbox",{name:/Company 1 /})).toBeChecked();
  await expect(button("Preview tasks")).toBeDisabled();
  await button("Clear").click();
  await total.fill("2");
  await button("Select by country").click();
  await expect(dialog.getByText(/UAE short by 1/)).toBeVisible();
  await expect(button("Preview tasks")).toBeDisabled();
  await expect(dialog.getByRole("checkbox",{name:/Company/})).toHaveCount(1);
  expect(countries).toEqual([[sa],[ae]]);
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
  await total.fill("1");
  await button("Preview tasks").click();
  await expect(button("Confirm assignment (1)")).toBeEnabled();
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({requestId:request.id,countries:{"2":ae},confirm:false});
});

test("each country search pauses after five pages, supports cancellation and resumes from its last completed cursor",async({page})=>{
  const cursors:(string|null)[]=[];
  let release=()=>{};
  const pause=new Promise<void>(resolve=>{release=resolve});
  const {button,total,dialog,posts}=await manager(page,async(route,params)=>{
    cursors.push(params.get("after"));
    if(cursors.length===6)await pause;
    return route.fulfill(batch([row(cursors.length,sa)],String(cursors.length*50)));
  });
  await button("Saudi only").click();
  await total.fill("6");
  await button("Select by country").click();
  await expect(dialog.getByText(/again to continue/)).toBeVisible();
  expect(cursors).toEqual([null,"50","100","150","200"]);
  await button("Select by country").click();
  try {
    await expect.poll(()=>cursors.length).toBe(6);
    await button("Stop").click();
    await expect(dialog.getByText(/Stopped/)).toBeVisible();
    await expect(dialog.getByRole("checkbox",{checked:true})).toHaveCount(5);
  } finally {release()}
  await button("Select by country").click();
  await expect(button("Preview tasks")).toBeEnabled();
  expect(cursors.slice(-2)).toEqual(["250","250"]);
  expect(posts).toEqual([]);
});
