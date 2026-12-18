import {expect,test} from "@playwright/test";

test("new numbers suggest the call gap and skip numbers from both queues before confirmation",async({page})=>{
  const writes:Array<{confirm:boolean;newNumbers:Record<string,string>}>=[];
  const candidate=(id:number,phone:string,country="Saudi Arabia")=>({
    contactId:String(id),companyId:String(id+200),company:"Example "+id,firstName:"SDR",country,phone,doNotContact:false,
  });
  await page.route("**/api/**",async route=>{
    const req=route.request(),url=new URL(req.url());
    const owner=url.searchParams.get("owner")||"";
    if(url.pathname.endsWith("/session"))return route.fulfill({json:{actor:"manager",managerName:"Abdullah",demo:false,ai:false}});
    if(url.pathname.endsWith("/tasks")){
      const tasks=Array.from({length:owner==="marita"?73:1},(_,i)=>({
        ...candidate(1000+i,owner==="marita"?"+96650000"+String(i).padStart(4,"0"):"+971500000000"),owner,id:String(i+1),
      }));
      return route.fulfill({json:{tasks,total:tasks.length,owner,after:null}});
    }
    if(url.pathname.endsWith("/candidates")){
      expect(url.searchParams.get("target")).toBe("marita");
      expect(owner).toBe("marita");
      const items=[candidate(1,"00966500000001"),candidate(2,"+971 50 000 0000"),candidate(3,"+966511111111"),
        candidate(4,"00966511111111"),candidate(5,"+971512345678","United Arab Emirates")];
      return route.fulfill({json:{items,after:null,scanned:5,total:5}});
    }
    if(url.pathname.endsWith("/assign")){
      const data=req.postDataJSON();
      writes.push(data);
      return route.fulfill({json:{items:data.contactIds.map((contactId:string)=>({contactId,status:data.confirm?"created":"eligible"}))}});
    }
    return route.fulfill({json:{items:[],tasks:[],dailyActivities:[]}});
  });
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await page.goto("/");
  await expect(button("Sign out")).toBeVisible();
  await button("Assign").click();
  await button("Add new numbers").click();
  const modal=page.getByRole("dialog",{name:"Add new numbers"});
  await expect(modal.getByText(/73 distinct callable numbers/)).toBeVisible();
  await expect(modal.getByLabel("Total to select")).toHaveValue("2");
  await expect(modal.getByLabel("First country share",{exact:true})).toHaveValue("60");
  await button("Select by country").click();
  await expect(modal.getByRole("checkbox",{checked:true})).toHaveCount(2);
  await expect(modal.getByRole("checkbox")).toHaveCount(2);
  expect(writes).toHaveLength(0);
  await button("Preview tasks").click();
  await expect(button("Confirm assignment (2)")).toBeVisible();
  expect(writes[0]).toMatchObject({confirm:false,newNumbers:{"3":"966511111111","5":"971512345678"}});
  await button("Confirm assignment (2)").click();
  await expect(modal.getByText("2 new tasks verified")).toBeVisible();
  expect(writes[1]).toMatchObject({confirm:true,newNumbers:writes[0].newNumbers});
});
