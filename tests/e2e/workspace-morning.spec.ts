import {expect,test,type Page} from "@playwright/test";

const day="2026-12-14";
const ready={callable:75,added:7,reason:"ready"};
const notice=(page:Page)=>page.getByRole("status",{name:"Morning queues"});

async function dashboard(page:Page,report:unknown) {
  let actor="manager",enabled=true;
  const reads:string[]=[];
  await page.clock.setFixedTime(new Date(day+"T07:30:00+03:00"));
  await page.route("**/api/**",route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    if(path==="/api/workspace/session")return route.fulfill({json:{actor,managerName:actor==="manager"?"Abdullah":undefined,demo:false,ai:false}});
    if(path==="/api/workspace/morning"){
      reads.push(req.method());
      return route.fulfill({json:{day,enabled,report}});
    }
    return route.fulfill({json:{items:[],tasks:[],dailyActivities:[]}});
  });
  await page.goto("/");
  await expect(page.getByRole("button",{name:"Sign out"})).toBeVisible();
  return {
    reads,
    async update(next:unknown,on=true){
      report=next;
      enabled=on;
      const response=page.waitForResponse(r=>r.url().endsWith("/api/workspace/morning"));
      await page.getByRole("button",{name:"Refresh",exact:true}).first().click();
      await (await response).finished();
    },
    async signInAsRep(){
      actor="daniel";
      await page.reload();
      await expect(page.getByRole("heading",{name:"My worklist"})).toBeVisible();
    },
  };
}

test("manager sees callable gaps separately from unverified numbers and SDRs cannot see the report",async({page})=>{
  const ui=await dashboard(page,{day,state:"finished",results:{
    marita:{callable:72,added:9,reason:"inventory"},daniel:{callable:null,added:2,reason:"uncertain"}
  }});
  const alert=notice(page);
  await expect(alert).toContainText("Marita · 72/75 callable · 3 short · 9 added · No more eligible leads");
  await expect(alert).toContainText("Daniel · Unverified · 2 added · Check HubSpot");
  await expect(alert).not.toContainText("75 short");
  await page.setViewportSize({width:375,height:800});
  expect(await alert.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
  expect(ui.reads).toEqual(["GET"]);
  await ui.signInAsRep();
  await expect(alert).toBeHidden();
  expect(ui.reads).toEqual(["GET"]);
});

test("manager sees missing, overdue or failed morning runs and no warning after success or when disabled",async({page})=>{
  const ui=await dashboard(page,null);
  const alert=notice(page);
  await expect(alert).toContainText("missing after 7:30 AM Riyadh time");
  await ui.update({day,state:"running"});
  await expect(alert).toContainText("still being prepared");
  await ui.update({day,state:"failed"});
  await expect(alert).toContainText("update failed");
  await ui.update({day,state:"finished",results:{marita:ready,daniel:ready}});
  await expect(alert).toBeHidden();
  await ui.update({day:"2026-12-13",state:"finished",results:{marita:ready,daniel:ready}});
  await expect(alert).toContainText("missing");
  await ui.update(null,false);
  await expect(alert).toBeHidden();
});
