import {expect,test} from "@playwright/test";

for(const width of [1440,390])test("manager daily brief separates CRM and Maqsam, and discloses incomplete data at "+width,async({page})=>{
  const writes:string[]=[];
  const now=Date.now();
  const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Riyadh"}).format(now);
  const rep={
    target:75,dials:61,answered:12,logged:60,connected:9,booked:3,negative:1,timing:1,preference:0,
    lemlist:{found:4,credits:80,dialed:3,answered:2,booked:1},bestHour:{hour:11,dials:30,answered:12},
  };
  let available=true;
  await page.setViewportSize({width,height:920});
  await page.route("**/api/**",route=>{
    const request=route.request(),path=new URL(request.url()).pathname;
    const reply=(json:unknown)=>route.fulfill({json});
    if(path.endsWith("/session"))return reply({actor:"manager",managerName:"Abdullah",ai:false,demo:false});
    if(path.endsWith("/team-presence"))return reply({today,now,daysKept:14,visits:[]});
    if(request.method()!=="GET")writes.push(path);
    if(path.endsWith("/meeting-reviews")){
      const missed={key:"1",owner:"marita",company:"Review this booking",status:"noShows",host:"Host",end:now-123400,
        contactUrl:"https://app.hubspot.com/contacts/123/record/0-1/456"};
      const later={...missed,key:"2",company:"Already rebooked",contactUrl:missed.contactUrl+"1"};
      return reply({unverified:1,rows:[missed,later,{...later,key:"3",owner:"daniel",status:"upcoming",end:now+3600000}]});
    }
    if(path.endsWith("/daily-brief"))return available?reply({
      day:today,generatedAt:now,maqsamCurrent:false,team:[rep,{...rep,booked:null,bestHour:null,lemlist:null}],
      hooks30:{sent:45,replies:11,positive:5,meetings:4,held:2,noShows:1,unverified:1},
      example:{label:"Role fit",channel:"email",sent:10,positive:3,meetings:1,held:1},
    }):route.fulfill({status:503,json:{}});
    return reply({status:"unavailable",items:[],tasks:[],dailyActivities:[]});
  });
  await page.goto("/?team=usage&signin=manager");
  const panel=page.getByRole("region",{name:"Manager daily brief"});
  await expect(panel.getByText("120 / 150 logged · 18 connected · — meetings booked")).toBeVisible();
  await expect(panel.getByText(/Maqsam history is missing/)).toBeVisible();
  await expect(panel.getByText(/Lookup ledger unavailable/)).toBeVisible();
  await expect(panel.getByText(/45 sent · 11 replies/)).toBeVisible();
  await panel.getByRole("button",{name:"Check no-shows"}).click();
  await expect(panel.getByText("Review this booking")).toBeVisible();
  await expect(panel.getByText("Already rebooked")).toHaveCount(0);
  await expect(panel.getByRole("link",{name:"Review contact"})).toHaveCount(1);
  await expect(panel.getByRole("link",{name:"Open Marita’s queue"})).toHaveAttribute("href","/worklist?rep=marita&scope=today&signin=manager");
  await panel.getByText("What counts and how to read the signals").click();
  await expect(panel.getByText(/Credits are estimated/)).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  if(process.env.BRIEF_PREVIEW)await panel.screenshot({path:process.env.BRIEF_PREVIEW+width+".png"});
  available=false;
  await panel.getByRole("button",{name:"Refresh brief"}).click();
  await expect(panel.getByText(/Daily brief unavailable/)).toBeVisible();
  await expect(panel.getByText(/120 \/ 150/)).toHaveCount(0);
  expect(writes).toEqual([]);
});
