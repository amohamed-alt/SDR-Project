import { expect,test } from "@playwright/test";

for(const width of [390,1440]) {
  test("lead inventory groups both owners across pages before suggesting a move at "+width,async({page})=>{
    await page.setViewportSize({width,height:844});
    const actions:string[]=[];
    const candidate={companyId:"42",name:"Sample clinic",country:"Egypt",bucket:"candidate",reason:""};
    await page.route("**/api/**",route=>{
      const request=route.request();
      const {pathname,searchParams}=new URL(request.url());
      const reply=(json:unknown)=>route.fulfill({json});
      if(request.method()==="GET"){
        if(pathname==="/api/workspace/session")return reply({
          actor:"manager", managerName:"Abdullah", demo:false, ai:false, access:{manager:true,marita:true,daniel:true},
        });
        if(pathname==="/api/workspace/requests")return reply({items:[]});
        if(pathname==="/api/workspace/transfer"){
          const owner=searchParams.get("owner");
          if(owner==="daniel")return reply({owner,total:0,after:null,rows:[]});
          if(!searchParams.has("after"))return reply({owner,total:4,after:"2",rows:[
            {...candidate,id:"10"},{...candidate,id:"11",companyId:"43",name:"Protected clinic"},
          ]});
          return reply({owner,total:4,after:null,rows:[
            {...candidate,id:"12"},{...candidate,id:"13",companyId:"43",name:"Protected clinic",bucket:"followup",reason:"Follow-up stays with its SDR"},
          ]});
        }
        return reply({items:[],dailyActivities:[],tasks:[],status:"unavailable",enabled:false});
      }
      actions.push(pathname);
      if(pathname==="/api/workspace/transfer"){
        expect(request.postDataJSON()).toEqual({from:"marita",to:"daniel",seeds:["10"],action:"preview"});
        return reply({from:"marita",to:"daniel",accounts:[
          {id:"42",name:"Sample clinic",countries:["Egypt"],tasks:2,contacts:3,token:"preview-only"},
        ],blocked:[]});
      }
      return route.abort();
    });
    await page.goto("/?signin=manager&rep=marita");
    await page.getByRole("navigation",{name:"Workspace"}).getByRole("button",{name:"Assign",exact:true}).click();
    await page.getByRole("button",{name:"Lead inventory"}).click();
    const inventory=page.getByRole("dialog",{name:"Lead inventory"});
    await inventory.getByRole("button",{name:/Marita.*4 open/}).click();
    await expect(inventory.getByText(/2 net-new candidates · 1 follow-ups · 1 held/)).toBeVisible();
    await inventory.getByRole("button",{name:"Follow-ups",exact:true}).click();
    await expect(inventory.getByRole("checkbox",{name:/Protected clinic/})).toBeDisabled();
    await inventory.getByRole("button",{name:"Net-new candidates",exact:true}).click();
    await inventory.getByRole("button",{name:"Suggest balance"}).click();
    await expect(inventory.getByText(/Estimated after move · Marita 2 · Daniel 2/)).toBeVisible();
    await inventory.getByRole("button",{name:"Preview move to Daniel"}).click();
    const review=page.getByRole("dialog",{name:"Marita → Daniel"});
    await expect(review.getByText(/3 contacts · 2 open tasks/)).toBeVisible();
    await expect(review.getByRole("button",{name:"Move companies"})).toBeDisabled();
    await review.getByRole("button",{name:"Back to inventory"}).click();
    expect(actions).toEqual(["/api/workspace/transfer"]);
  });
}
