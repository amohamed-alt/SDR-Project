import { expect, test } from '@playwright/test';
const profiles=[{slug:'zein',id:'31558980',name:'Zein Fares',short:'Zein',initials:'ZF'},{slug:'bassam',id:'75863674',name:'Bassam Hamed',short:'Bassam',initials:'BH'}];
const fixture={rows:[{responsibleRmIds:['31558980'],responsibleRmNames:['Zein Fares'],responsibilitySource:'Contact owner',id:'1',title:'Example discovery',start:'2026-10-20T08:00:00Z',end:'2026-10-20T09:00:00Z',outcome:'COMPLETED',version:'v1',people:{creatorId:'31558980',assignedId:'31558980',attendees:['31644369'],sdrs:[{id:'31644369',name:'Marita',roles:['Attendee'],booked:false}],rms:[{...profiles[0],roles:['Creator','Assigned owner']}]},creatorName:'Zein Fares',assignedName:'Zein Fares',company:{id:'company',name:'Example Logistics',domain:'example.invalid',url:'https://example.invalid'},contacts:[{id:'contact',name:'Example Director',email:'director@example.invalid',title:'HR Director',createdAt:'2026-10-01T08:00:00Z',source:'OFFLINE',url:'https://example.invalid'}],deals:[],tasks:[],notes:'Discovery recorded.',summary:'Assessment discussion.',description:'',hasTranscript:true,recordUrl:'https://example.invalid',prospectKey:'company:company',followups:[]}],profiles,fields:[],outcomes:[],updatedAt:'2026-10-23T10:00:00Z',from:'2026-09-23',to:'2026-10-23',counts:{scannedMeetings:1,matchedMeetings:1},coverage:'Explicit CRM evidence',warnings:[]};
async function setup(page:import('@playwright/test').Page){
 await page.addInitScript(()=>{localStorage.setItem('sdr_v2_visitor_id','visitor_rm_journey_ci');localStorage.setItem('sdr_v2_visitor_name','RM Journey CI');sessionStorage.setItem('sdr_v2_session_id','session_rm_journey_ci');});
 await page.request.post('/api/sdr-admin',{data:{password:'playwright-tools-only-password'}});
 await page.route('**/api/sdr-admin',r=>r.request().method()==='GET'?r.fulfill({json:{unlocked:true}}):r.continue());
 await page.route('**/api/rm-journey/trackers?**',r=>r.fulfill({json:{sources:[]}}));
 await page.route('**/api/rm-journey?**',r=>r.fulfill({json:fixture}));
 await page.route('**/api/rm-journey/detail?**',r=>r.fulfill({json:{events:[{id:'call1',type:'Call',title:'Follow-up attempt',body:'Customer asked for pricing',at:'2026-10-21T08:00:00Z',ownerId:'31558980',owner:'Zein',status:'COMPLETED',followup:true,scope:'Contact-linked'}],warnings:[],coverage:'Contact-linked events may relate to another opportunity.',generatedAt:'2026-10-23T10:00:00Z'}}));
}
test('starts loading the RM snapshot before JavaScript runs', async ({ browser, baseURL }) => {
 const page = await browser.newPage({ baseURL, javaScriptEnabled: false });
 try {
  await page.route('**/api/rm-journey?**', route => route.fulfill({ json: fixture }));
  const [snapshot] = await Promise.all([
   page.waitForRequest(request => new URL(request.url()).pathname === '/api/rm-journey', { timeout: 5_000 }),
   page.goto('/rm'),
  ]);
  expect(new URL(snapshot.url()).searchParams.get('view')).toBe('workspace');
 } finally {
  await page.close();
 }
});

test('shows the last saved RM snapshot while live data updates', async ({ page }) => {
 await setup(page);
 let calls = 0;
 await page.route('**/api/rm-journey?**', route => {
  calls++;
  const headers = { 'Cache-Control': 'private, no-store' };
  if (calls === 1) return route.fulfill({ headers, json: { ...fixture, cache: { source: 'disk', ageSeconds: 180, refreshing: true, stale: true } } });
  const rows = [{ ...fixture.rows[0], company: { ...fixture.rows[0].company, name: 'Updated Logistics' } }];
  return route.fulfill({ headers, json: { ...fixture, rows, cache: { source: 'memory', ageSeconds: 0, refreshing: false, stale: false } } });
 });
 await page.goto('/rm/zein');
 await expect(page.getByText('Example Logistics', { exact: true })).toBeVisible();
 await expect(page.getByText(/Last saved.*Updating from HubSpot/)).toBeVisible();
 await expect(page.getByText('Updated Logistics', { exact: true })).toBeVisible();
 await expect(page.getByText(/Updating from HubSpot/)).toHaveCount(0);
 expect(calls).toBe(2);
});

test('a refresh-status poll can keep the full RM snapshot without downloading it again', async ({ page }) => {
 await setup(page);
 const etag = 'W/"saved-workspace"';
 const validators: Array<string | undefined> = [];
 await page.route('**/api/rm-journey?**', route => {
  const validator = route.request().headers()['if-none-match'];
  validators.push(validator);
  if (validator === etag) {
   return route.fulfill({ status: 304, headers: { ETag: etag, 'Cache-Control': 'private, no-store', 'X-RM-Stale': '1', 'X-RM-Refreshing': '0' } });
  }
  return route.fulfill({ headers: { ETag: etag, 'Cache-Control': 'private, no-store' }, json: { ...fixture, cache: { stale: true, refreshing: true } } });
 });
 await page.goto('/rm/zein');
 await expect(page.getByText('Example Logistics', { exact: true })).toBeVisible();
 await expect(page.getByText(/Last saved.*Updating from HubSpot/)).toBeVisible();
 await expect.poll(() => validators.includes(etag)).toBe(true);
 await expect(page.getByText(/Updating from HubSpot/)).toHaveCount(0);
 await expect(page.getByText('Example Logistics', { exact: true })).toBeVisible();
 expect(validators[0]).toBeUndefined();
});

test('separate RM URLs preserve reverse participant evidence and open the complete journey',async({page})=>{
 await setup(page);await page.goto('/rm/zein');await expect(page.getByRole('heading',{name:'Zein’s workspace'})).toBeVisible();await expect(page.getByText('Example Logistics',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'View account'}).click();const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();
 await dialog.getByRole('tab',{name:'Notes & transcript'}).click();await expect(dialog.getByText('participation only; not booking credit',{exact:false})).toBeVisible();await expect(dialog.getByRole('link',{name:'Open meeting / transcript in HubSpot'})).toBeVisible();
 await dialog.getByRole('tab',{name:'Activity timeline'}).click();await expect(dialog.getByText('Follow-up attempt')).toBeVisible();await page.keyboard.press('Escape');await expect(dialog).not.toBeVisible();await expect(page.getByRole('button',{name:'View account'})).toBeFocused();
 await page.getByRole('link',{name:'BH Bassam'}).click();await expect(page).toHaveURL(/\/rm\/bassam$/);await expect(page.getByRole('heading',{name:'Bassam’s workspace'})).toBeVisible();await expect(page.getByText('Example Logistics',{exact:true})).toHaveCount(0);
});
test('full meeting notes are loaded from the detail request when the workspace carries a preview', async ({ page }) => {
 await setup(page);
 let detailReads = 0;
 await page.route('**/api/rm-journey?**', route => {
  expect(new URL(route.request().url()).searchParams.get('view')).toBe('workspace');
  return route.fulfill({ json: { ...fixture, rows: [{ ...fixture.rows[0], notes: 'Notes preview…', notesTruncated: true }] } });
 });
 await page.route('**/api/rm-journey/detail?**', route => {
  detailReads++;
  return route.fulfill({ json: { events: [], warnings: [], meetingNotes: 'Notes preview followed by the full notes.' } });
 });
 await page.goto('/rm/zein');
 await page.getByRole('button', { name: 'View account' }).click();
 const dialog = page.getByRole('dialog');
 await expect(dialog).toBeVisible();
 expect(detailReads).toBe(0);
 await dialog.getByRole('tab', { name: 'Notes & transcript' }).click();
 await expect(dialog.getByText('Notes preview followed by the full notes.', { exact: true })).toBeVisible();
 expect(detailReads).toBe(1);
});
test('team navigation remains usable on mobile and search filters prospects',async({page})=>{
 await setup(page);await page.setViewportSize({width:390,height:844});await page.goto('/rm');await expect(page.getByRole('navigation',{name:'Relationship managers'})).toBeVisible();await expect(page.getByRole('heading',{name:'Relationships, moving forward.'})).toBeVisible();await page.getByRole('textbox',{name:'Search prospects'}).fill('No matching company');await expect(page.getByRole('heading',{name:'No matching prospect meetings'})).toBeVisible();
});
test('an RM invited as an attendee is visible without being blamed for another RM follow-up',async({page})=>{
 await setup(page);
 const shared=structuredClone(fixture);
 shared.rows[0].people.rms.push({...profiles[1],roles:['Attendee']});
 await page.route('**/api/rm-journey?**',r=>r.fulfill({json:shared}));
 await page.goto('/rm/bassam');
 await expect(page.getByText('Example Logistics',{exact:true})).toBeVisible();
 await expect(page.getByText('Owner needs review',{exact:true})).toBeVisible();
 await expect(page.getByRole('article').filter({hasText:'21-day SLA overdue'})).toContainText('0');
 await page.getByRole('button',{name:'View account'}).click();
 await expect(page.getByRole('dialog').getByText('attendance alone does not assign follow-up SLA.',{exact:false})).toBeVisible();
});

test('follow-up task confirms owner, time and contact and displays success only after server verification', async ({page}) => {
 await setup(page);
 let creates = 0;
 await page.route('**/api/rm-journey/task', async route => {
   creates++;
   const body = route.request().postDataJSON();
   expect(body).toMatchObject({meetingId:'1',rmId:'31558980',contactId:'contact',dealId:'',type:'TODO',title:'Follow up with HR'});
   expect(body.dueAt).toBe('2027-10-25T06:30:00.000Z');
   expect(body.reminderAt).toBe('2027-10-25T05:30:00.000Z');
   await route.fulfill({json:{confirmed:true,taskId:'9001',reused:false,task:{id:'9001',properties:{hs_task_subject:body.title,hs_timestamp:body.dueAt,hubspot_owner_id:body.rmId,hs_task_type:body.type,hs_task_status:'NOT_STARTED'}}}});
 });
 await page.goto('/rm/zein');
 await page.getByRole('button',{name:'View account'}).click();
 await page.getByRole('tab',{name:'Update HubSpot'}).click();
 await page.getByLabel('Task title',{exact:true}).fill('Follow up with HR');
 await page.getByLabel('HubSpot reminder',{exact:true}).selectOption('60');
 await page.getByLabel('Task due time (Riyadh)',{exact:true}).fill('2027-10-25T09:30');
 page.on('dialog', async dialog => { expect(dialog.message()).toContain('Zein Fares'); expect(dialog.message()).toContain('Example Director'); await dialog.accept(); });
 await page.getByRole('button',{name:'Create & verify task'}).click();
 await expect(page.getByRole('status')).toContainText('Task 9001 created and verified in HubSpot.');
 await expect(page.getByRole('button',{name:'Create & verify task'})).toHaveCount(0);
 expect(creates).toBe(1);
});

test('failed task create preserves the draft on mobile and never claims success', async ({page}) => {
 await setup(page);
 await page.route('**/api/rm-journey/task', route => route.fulfill({status:502,json:{error:'Task creation could not be confirmed. Review HubSpot before retrying.'}}));
 await page.setViewportSize({width:390,height:844});
 await page.goto('/rm/zein');
 await page.getByRole('button',{name:'View account'}).click();
 await page.getByRole('tab',{name:'Update HubSpot'}).click();
 await page.getByLabel('Task title',{exact:true}).fill('Retain this task draft');
 await page.getByLabel('Task due time (Riyadh)',{exact:true}).fill('2027-10-25T09:30');
 page.on('dialog', dialog => dialog.accept());
 await page.getByRole('button',{name:'Create & verify task'}).click();
 await expect(page.getByRole('status')).toContainText('Review HubSpot before retrying');
 await expect(page.getByLabel('Task title',{exact:true})).toHaveValue('Retain this task draft');
 await expect(page.getByText('created and verified in HubSpot.',{exact:false})).toHaveCount(0);
});

test('task creation API rejects cross-origin writes and demo-mode writes', async ({page,baseURL}) => {
 await setup(page);
 const locked = await page.request.post('/api/rm-journey/task',{data:{}});
 expect(locked.status()).toBe(401);
 // next start uses a Secure cookie. Exercise the route's authenticated guards
 // with the existing test-only automation credential over the isolated HTTP server.
 const auth = {'x-acquisition-owner-token':'playwright-tools-only-password'};
 const cross = await page.request.post('/api/rm-journey/task',{headers:{...auth,origin:'https://untrusted.invalid'},data:{}});
 expect(cross.status()).toBe(403);
 const demo = await page.request.post('/api/rm-journey/task',{headers:{...auth,origin:baseURL!},data:{}});
 expect(demo.status()).toBe(403);
 expect((await demo.json()).error).toContain('demo mode');
});

 test('Fadi tracker meetings remain visible without CRM participation and never invent SLA',async({page})=>{
 await setup(page);
 await page.route('**/api/rm-journey/trackers?**',r=>r.fulfill({json:{sources:[{owner:'Marita',ownerId:'31644369',status:'ready',syncedAt:'2026-10-23T10:00:00Z',url:'https://docs.google.com/spreadsheets/d/example/edit',warnings:[],rows:[{id:'sheet-1',date:'2026-10-20',company:'Tracker-only Company',salesRep:'Fadi',product:'Talentera',status:'Completed',motion:'Inbound',sheetUrl:'https://docs.google.com/spreadsheets/d/example/edit#range=A2',hubspotUrl:'',rmId:'76369998',meetingId:'',sdrId:'31644369',sdr:'Marita'}]}]}}));
 await page.goto('/rm/fadi');
 await page.getByText('View tracker meetings · 1 entries',{exact:true}).click();
 await expect(page.getByText('Tracker-only Company',{exact:true})).toBeVisible();
 await expect(page.getByText('Follow-up and SLA unverified for this entry')).toBeVisible();
 await expect(page.getByRole('img',{name:'Talentera',exact:true})).toBeVisible();
 await page.setViewportSize({width:390,height:844});
 await expect(page.getByText('Tracker-only Company',{exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.screenshot({path:'/tmp/rm-mobile-review.png',fullPage:true});
 await page.setViewportSize({width:1440,height:1000});
 await page.screenshot({path:'/tmp/rm-desktop-review.png',fullPage:true});
 });


test('passwordless RM view shows account updates without contact review requirements',async({page})=>{
 await setup(page);
 await page.context().clearCookies();
 await page.route('**/api/sdr-admin',r=>r.fulfill({json:{unlocked:false}}));
 await page.goto('/rm/zein');
 await expect(page.getByRole('heading',{name:'Zein’s workspace'})).toBeVisible();
 await page.getByRole('button',{name:'View account',exact:true}).click();
 const dialog=page.getByRole('dialog');
 await expect(dialog.getByText('Latest account update',{exact:true})).toBeVisible();
 for(const text of ['CONTACT VALIDATION','RM outcome','RM feedback','Next follow-up date']) await expect(dialog.getByText(text,{exact:true})).toHaveCount(0);
 await dialog.getByRole('tab',{name:'Update HubSpot'}).click();
 await expect(dialog.getByRole('heading',{name:'Update in HubSpot'})).toBeVisible();
 await expect(dialog.getByRole('link',{name:'Example Director'})).toHaveAttribute('href','https://example.invalid');
 await expect(dialog.getByRole('button',{name:'Create & verify task'})).toHaveCount(0);
});

test('contact update endpoint rejects cross-origin and demo writes',async({page})=>{
 await setup(page);const auth={'x-acquisition-owner-token':'playwright-tools-only-password'};
 expect((await page.request.post('/api/rm-journey/contact',{headers:{...auth,origin:'https://untrusted.invalid'},data:{}})).status()).toBe(403);
 expect((await page.request.post('/api/rm-journey/contact',{headers:auth,data:{}})).status()).toBe(403);
});

test('RM reporting starts July 13 and ends on the current Riyadh day',async({page})=>{
 await setup(page);
 const requests:string[]=[];
 page.on('request',r=>{if(r.url().includes('/api/rm-journey?')||r.url().includes('/api/rm-journey/trackers?'))requests.push(r.url());});
 await page.goto('/rm/zein');
 await expect(page.getByRole('heading',{name:'Zein’s workspace'})).toBeVisible();
 await expect(page.getByText('Fixed start · updates through today · Riyadh')).toBeVisible();
 await expect(page.getByRole('button',{name:'Last 30 days'})).toHaveCount(0);
 await expect.poll(()=>requests.length).toBeGreaterThanOrEqual(2);
 const today=new Date(Date.now()+3*3600000).toISOString().slice(0,10);
 for(const request of requests){const u=new URL(request);expect(u.searchParams.get('from')).toBe('2026-07-13');expect(u.searchParams.get('to')).toBe(today);}
 await page.getByRole('button',{name:'View account',exact:true}).click();
 await page.getByRole('tab',{name:'Update HubSpot'}).click();
 await expect(page.getByRole('region',{name:'Where changes are saved'})).toContainText('Saved directly to HubSpot');
 await expect(page.getByRole('region',{name:'Where changes are saved'}).getByRole('link',{name:'Contact: Example Director'})).toHaveAttribute('href','https://example.invalid');
});

test('long RM queues paginate without changing totals and reset pages after filtering',async({page})=>{
 await setup(page);
 const many=structuredClone(fixture);
 many.rows=Array.from({length:21},(_,i)=>({...structuredClone(fixture.rows[0]),id:String(i+1),prospectKey:`company:${i}`,company:{...fixture.rows[0].company,id:String(i),name:`Review account ${i+1}`}}));
 await page.route('**/api/rm-journey?**',r=>r.fulfill({json:many}));
 await page.goto('/rm/zein');
 await expect(page.getByRole('button',{name:'View account',exact:true})).toHaveCount(20);
 await expect(page.getByRole('article').filter({hasText:'Linked CRM prospects'})).toContainText('21');
 const pages=page.getByRole('navigation',{name:'Account pages'});
 await pages.getByRole('button',{name:'Next',exact:true}).click();
 await expect(page.getByRole('button',{name:'View account',exact:true})).toHaveCount(1);
 await expect(page.getByText('Review account 21',{exact:true})).toBeVisible();
 await expect(pages.getByRole('button',{name:'Next',exact:true})).toBeDisabled();
 await page.getByRole('textbox',{name:'Search prospects'}).fill('Review account 1');
 await expect(pages).toHaveCount(0);
 await expect(page.getByText('Review account 1',{exact:true})).toBeVisible();
 const row=page.getByRole('row').filter({has:page.getByText('Review account 1',{exact:true})});
 await expect(row.getByText('No upcoming task',{exact:true})).toHaveCount(1);
 await row.getByRole('button',{name:'Update HubSpot',exact:true}).click();
 await expect(page.getByRole('tab',{name:'Update HubSpot',exact:true})).toHaveAttribute('aria-selected','true');
 await expect(page.getByRole('region',{name:'Where changes are saved'})).toBeVisible();
});

test('overdue tasks and 21-day account SLA have independent queues',async({page})=>{
 await setup(page);
 const recent={...fixture.rows[0],tasks:[{id:'late',title:'Call HR',ownerId:'31558980',due:'2026-10-22T09:00:00Z',status:'NOT_STARTED',dealIds:[]}]};
 const stale={...fixture.rows[0],id:'stale',prospectKey:'company:stale',company:{...fixture.rows[0].company,name:'Stale Account'},start:'2026-09-01T08:00:00Z',end:'2026-09-01T09:00:00Z'};
 await page.route('**/api/rm-journey?**',r=>r.fulfill({json:{...fixture,rows:[recent,stale]}}));
 await page.goto('/rm/zein');
 await expect(page.getByRole('article').filter({hasText:'21-day SLA overdue'})).toContainText('1');
 await expect(page.getByRole('article').filter({hasText:'Overdue RM tasks'})).toContainText('1');
 await page.getByRole('button',{name:'Overdue tasks',exact:true}).click();
 await expect(page.getByText('Example Logistics',{exact:true})).toBeVisible();
 await expect(page.getByText('Stale Account',{exact:true})).toHaveCount(0);
 await expect(page.getByText('1 overdue task',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'21-day SLA overdue',exact:true}).click();
 await expect(page.getByText('Stale Account',{exact:true})).toBeVisible();
 await expect(page.getByText('Example Logistics',{exact:true})).toHaveCount(0);
 await expect(page.getByText('Follow-up overdue',{exact:true})).toBeVisible();
});
