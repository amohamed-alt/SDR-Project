import { expect, test, type Page } from '@playwright/test'

async function open(page: Page, attempts: number, partial = false, ai = false) {
  const task = {
    id:'764', owner:'daniel', insights:true, contactId:'323', companyId:'201', type:'CALL',
    firstName:'Alex', lastName:'Sample', company:'Example', domain:'example.com', subject:'Call Alex', status:'NOT_STARTED',
    kind:'new', email:'alex@example.invalid', country:'Egypt', phone:'+12025550101', doNotContact:false,
    linkedin:'https://www.linkedin.com/in/test.person/', whatsappOptIn:true, emailOptOut:false,
    priority:'MEDIUM', due:new Date(Date.now()-30000).toISOString(),
    trials:{ attempts, lastAttempt:Date.now()-10000, connected:false, replied:false, wrong:false,
      exhausted:attempts >= 3, email:true, whatsapp:false, linkedin:false },
  }
  const posts: {action?:string; confirm?:boolean}[] = []
  await page.route('**/api/**', route => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const reply = (json:object) => route.fulfill({json})
    if (req.method() !== 'GET') posts.push(req.postDataJSON())
    if (path.endsWith('/session')) return reply({actor:'daniel', demo:false, ai})
    if (path.endsWith('/draft') && ai) return reply({
      draft:{call:'A new branch is opening. How do you check skills?',subject:'A new branch',email:'A question about hiring.',whatsapp:'Which roles are first?',linkedin:'How do you shortlist?'},
      source:{url:'https://example.com/news/branch',date:'2026-12-09',title:'Branch opening',publisher:'company',kind:'expansion'},
      newsStatus:'found',newsReason:'Check the original announcement.',angle:0,angleCount:3,
    })
    if (path.endsWith('/tasks')) return reply({tasks:[task], after:null, owner:'daniel', total:1})
    if (path.endsWith('/activity')) return reply({logged:true, activityId:'121'})
    if (path.endsWith('/context')) return reply({
      count:attempts, lastCall:{at:Date.now()-10000,outcome:'Unanswered',note:'No answer on direct line'},notesChecked:true,
    })
    if (path.endsWith('/worklist/history')) return reply({
      partial, messages:[],
      lastCall:{channel:'Call', direction:'Outgoing', title:'Unanswered', at:Date.now()-10000, text:'No answer on direct line'},
      coverage:{outboundCalls:attempts, email:'sent', whatsapp:partial ? null : 'none', linkedin:partial ? null : 'none'},
    })
    if (path.endsWith('/trials')) return req.postDataJSON().action === 'find'
      ? reply({options:[{id:'a'.repeat(32),label:'Another recruiter',detail:'Head of Talent Acquisition · +12025550102'}]})
      : reply({createdId:'987'})
    return route.fulfill({status:503,json:{}})
  })
  await page.setViewportSize({width:1440,height:940})
  await page.goto('/worklist')
  await page.getByRole('button',{name:'View Alex Sample',exact:true}).click()
  const card = page.getByRole('region',{name:'Contact timeline'})
  await expect(card).toContainText('Last call · Unanswered')
  await expect(card).not.toContainText('No answer on direct line')
  return {card,posts}
}

test('research is optional, preserves edits on cancellation and shares a pack across channels',async({page})=>{
  const {posts}=await open(page,0,false,true)
  await page.getByRole('button',{name:'Start call',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:/Outreach for/})
  const draft=dialog.getByLabel('Draft',{exact:true})
  await draft.fill('Keep this introduction.')
  const research=dialog.getByRole('button',{name:'Find news & draft'})
  await research.click()
  await dialog.getByRole('button',{name:'Keep edits'}).click()
  await expect(draft).toHaveValue('Keep this introduction.')
  expect(posts).toEqual([])
  await research.click()
  await dialog.getByRole('button',{name:'Replace drafts'}).click()
  await expect(dialog.getByRole('link',{name:'Branch opening'})).toHaveAttribute('href','https://example.com/news/branch')
  await expect(draft).toHaveValue(/new branch/)
  await dialog.getByRole('button',{name:'WhatsApp',exact:true}).click()
  await expect(draft).toHaveValue('Which roles are first?')
  expect(posts).toHaveLength(1)
  expect(posts[0]).toMatchObject({research:true,taskId:'764'})
})

test('call notes stay accessible in Activity while Overview shows only the outcome', async({page})=>{
  const {posts}=await open(page,1)
  await page.locator('.profile').getByRole('button',{name:'Activity',exact:true}).click()
  await expect(page.locator('.profile').getByText('No answer on direct line',{exact:true})).toBeVisible()
  expect(posts).toEqual([])
})

test('second call exposes a missing WhatsApp log and opens review without an external action',async({page})=>{
  const {card,posts} = await open(page,1)
  await expect(card).toContainText('2nd call')
  await expect(card.getByRole('group',{name:'HubSpot contact logs'})).toContainText('No log')
  await card.getByRole('button',{name:'Review WhatsApp draft'}).click()
  await expect(page.getByRole('dialog',{name:/Outreach for/}).getByRole('button',{name:'Open WhatsApp'})).toBeVisible()
  expect(posts).toEqual([])
})

test('third call with incomplete history shows unknown channel activity and no send suggestion',async({page})=>{
  const {card,posts} = await open(page,2,true)
  await expect(card).toContainText('3rd call')
  await expect(card).toContainText('Unknown')
  await expect(card.getByRole('button',{name:/Review .* draft/})).toHaveCount(0)
  expect(posts).toEqual([])
})

test('exhausted call task only creates recovery after a separate confirmation',async({page})=>{
  const {card,posts} = await open(page,3)
  await card.getByRole('button',{name:'Get another contact'}).click()
  const dialog = page.getByRole('dialog',{name:/Outreach for/})
  await dialog.getByRole('button',{name:'Get another contact'}).click()
  await expect(dialog.getByRole('group',{name:'Eligible alternatives'})).toContainText('Ask who sets the screening criteria.')
  await expect(dialog.getByRole('button',{name:'Confirm new HubSpot task'})).toHaveCount(0)
  await dialog.getByRole('button',{name:/Another recruiter/}).click()
  expect(posts.map(x=>x.action)).toEqual(['find'])
  await dialog.getByRole('button',{name:'Confirm new HubSpot task'}).click()
  await expect(dialog).toContainText('HubSpot confirmed task 987')
  expect(posts.map(x=>x.action)).toEqual(['find','create'])
  expect(posts[1].confirm).toBe(true)
})

for (const [outcome, attempts, status] of [
  ['wrong_number', 0, 'Wrong number · Dialing stopped'],
  ['no_answer', 2, 'All trials done · 3 unsuccessful calls'],
] as const) test('a confirmed ' + outcome + ' stops further outreach even while refreshed tasks are stale', async ({page}) => {
  const { posts } = await open(page, attempts)
  await page.getByRole('button',{name:'Choose Call',exact:true}).click()
  await page.getByRole('button',{name:'Start call',exact:true}).click()
  const dialog = page.getByRole('dialog',{name:/Outreach for/})
  await dialog.getByLabel('Call outcome').selectOption(outcome)
  await dialog.getByRole('button',{name:'Log call in HubSpot'}).click()
  await expect(dialog).toContainText('Call logged in HubSpot')
  await expect(dialog).toContainText(status)
  expect(posts[0]).toMatchObject({taskId:'764', channel:'call', outcome, confirm:true})
  await expect(dialog.getByRole('button',{name:'Schedule follow-up'})).toHaveCount(0)
  await dialog.getByRole('button',{name:'WhatsApp',exact:true}).click()
  await expect(dialog).toContainText(status)
  await expect(dialog.getByRole('button',{name:'Open WhatsApp'})).toBeDisabled()
  expect(posts.filter(post => post.confirm)).toHaveLength(1)
})
