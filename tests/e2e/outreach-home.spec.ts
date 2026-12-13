import {test,expect} from "@playwright/test";

test("the default landing keeps manual contact channels independent and confirms CRM completion", async ({page})=>{
 const task={id:"123",firstName:"سعود",subject:"[SDR · Abdullah] Call",owner:"daniel",company:"Practice",
  country:"Saudi Arabia",type:"CALL",due:"2026-11-23T14:00:00Z",phone:"+966500000000",email:"mock@example.invalid",
  linkedin:"https://www.linkedin.com/in/example-test/",whatsappOptIn:true,assignedByAbdullah:true};
 let completions=0, calls=0;
 await page.route("**/api/workspace/**",route=>{
  const {pathname}=new URL(route.request().url());
  if(pathname.endsWith("/session"))return route.fulfill({json:{actor:"daniel",demo:false,ai:false}});
  if(pathname.endsWith("/requests"))return route.fulfill({json:{items:[]}});
  if(pathname.endsWith("/tasks")&&route.request().method()==="POST"){
   expect(route.request().postDataJSON()).toEqual({action:"complete",confirm:true,taskId:"123"});
   completions++;return route.fulfill({json:{completed:true}});
  }
  if(pathname.endsWith("/call"))calls++;
  return route.fulfill({json:{tasks:completions?[]:[task],owner:"daniel",after:null,total:completions?0:1}});
 });
 await page.goto("/?from=2026-12-01&to=2026-12-13");
 await expect(page.getByText("هدف المكالمات")).toBeVisible();
 await expect(page.getByLabel("المسودة")).toHaveValue(/هلا سعود، معك دانيال من إيفاليوفاي/);
 await page.getByRole("button",{name:"واتساب",exact:true}).click();
 await expect(page.getByRole("link",{name:"افتح واتساب"})).toHaveAttribute("href",/^https:\/\/wa.me\/966500000000/);
 await page.getByRole("button",{name:"EN",exact:true}).click();
 await expect(page.getByLabel("المسودة")).toHaveValue(/Hi Saud, Daniel here from Evalufy/);
 await page.getByRole("button",{name:"لينكدإن",exact:true}).click();
 await expect(page.getByRole("link",{name:"نسخ وفتح البروفايل"})).toHaveAttribute("href",task.linkedin);
 await page.getByRole("button",{name:"إيميل",exact:true}).click();
 await expect(page.getByRole("link",{name:"افتح إيميل"})).toHaveAttribute("href",/^mailto:mock@example.invalid/);
 expect(calls).toBe(0);
 await page.getByRole("button",{name:"تمّت المهمة في HubSpot"}).click();
 expect(completions).toBe(0);
 await page.getByRole("button",{name:"تأكيد الإتمام"}).click();
 await expect(page.getByText(/اتسجّلت كمكتملة/)).toBeVisible();
 expect(completions).toBe(1);
});

test("mobile public view shows daily goals and opens manager sign-in without showing contacts",async({page})=>{
 await page.setViewportSize({width:375,height:820});
 await page.goto("/");
 await expect(page.getByText("مهامك متاحة بعد تسجيل الدخول")).toBeVisible();
 await expect(page.getByText(/1,650/)).toBeVisible();
 await page.getByRole("button",{name:"التوزيع",exact:true}).click();
 await expect(page.getByLabel("كلمة مرور الإدارة الحالية")).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});
