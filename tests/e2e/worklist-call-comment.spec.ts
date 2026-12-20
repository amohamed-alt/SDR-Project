import { test, expect } from '@playwright/test'

for (const type of ['CALL', 'TODO']) test(type + ' saves a call comment and a new follow-up requires its own confirmation', async ({ page }) => {
  const task = {
    id: '123', companyId: '234', contactId: '345', insights: true, owner: 'daniel',
    firstName: 'Alex', lastName: 'Sample', title: 'Recruiter', company: 'Example Co',
    country: 'Egypt', type, subject: 'Find current decision maker | Example Co', status: 'NOT_STARTED', kind: 'new',
    due: new Date(Date.now() - 60000).toISOString(), lastContacted: '', priority: 'MEDIUM',
    doNotContact: false, whatsappOptIn: false, emailOptOut: false, phone: '+12025550101',
  }
  const posts: unknown[] = []
  await page.route('**/api/**', route => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const send = (json: object) => route.fulfill({ json })
    if (req.method() === 'POST') {
      posts.push(req.postDataJSON())
      if (path.endsWith('/activity')) return send({ logged: true, activityId: '405' })
      if (path.endsWith('/worklist')) return send({ created: true, taskId: '456' })
    }
    if (path.endsWith('/session')) return send({ actor: task.owner, demo: false, ai: false })
    if (path.endsWith('/tasks') && req.method() === 'GET')
      return send({ owner: task.owner, after: null, tasks: [task] })
    return route.fulfill({ status: 503, json: {} })
  })
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.goto('/worklist')
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await btn('View Alex Sample').click()
  await btn('Mark complete').click()
  await btn('Reschedule instead').click()
  await expect(btn('Reschedule in HubSpot')).toBeVisible()
  await btn('Cancel').click()
  await btn('Start call').click()
  const comment = 'قال لي كلّمني بعد الميتينج الساعة ٣'
  await page.getByLabel('Call outcome').selectOption('connected')
  await page.getByLabel('Call comment').fill(comment)
  page.once('dialog', dialog => dialog.dismiss())
  await btn('Back to queue').click()
  await expect(page.getByLabel('Call comment')).toHaveValue(comment)
  expect(posts).toHaveLength(0)
  await btn('Log call in HubSpot').click()
  await expect(page.getByText('Call comment saved in HubSpot.')).toBeVisible()
  expect(posts).toHaveLength(1)
  expect(posts[0]).toMatchObject({ taskId: task.id, channel: 'call', outcome: 'connected', comment })
  await page.getByRole('dialog', { name: /Outreach for/ }).getByRole('button', { name: 'Schedule follow-up' }).click()
  await expect(btn('Create in HubSpot')).toBeVisible()
  expect(posts).toHaveLength(1)
  await btn('Create in HubSpot').click()
  await expect.poll(() => posts.length).toBe(2)
  expect(posts[1]).toMatchObject({ taskId: task.id, type: 'Call', contactId: task.contactId })
  expect(posts[1]).not.toHaveProperty('note')
  await expect(page.getByText('Follow-up saved in HubSpot')).toBeVisible()
  expect(posts[1]).not.toHaveProperty('action', 'complete')
})

for (const type of ['CALL', 'TODO', 'EMAIL']) test(type + ' accepts typing immediately and retains it across a pending dial and automatic match', async ({ page }) => {
  const task = {
    id: '654', companyId: '234', contactId: '345', insights: true, owner: 'marita',
    firstName: 'Alex', lastName: 'Sample', title: 'Recruiter', company: 'Example Co',
    country: 'Egypt', type, subject: 'Find current decision maker | Example Co', status: 'NOT_STARTED', kind: 'new',
    due: new Date(Date.now() - 60000).toISOString(), lastContacted: '', priority: 'MEDIUM',
    doNotContact: false, whatsappOptIn: false, emailOptOut: false, phone: '+12025550101',
    phoneDetails: [{label:'Mobile', number:'+12025550101'}, {label:'Additional',number:'+12025550102'}],
    context: 'Ask about the second office.',
  }
  const posts: string[] = []
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  let dialBody: unknown
  let commentBody: unknown
  let failSave!: () => void
  const holdSave = new Promise<void>(resolve => { failSave = resolve })
  let failed = false
  await page.clock.install()
  await page.route('**/api/**', async route => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const send = (json: object) => route.fulfill({ json })
    if (req.method() === 'POST') {
      posts.push(path)
      if (path.endsWith('/call')) {
        dialBody = req.postDataJSON()
        await wait
        return send({code:'accepted', retryAfterSeconds:90})
      }
      if (path.endsWith('/call/comment')) {
        if (!failed) {
          failed = true
          await holdSave
          return route.fulfill({status:503,json:{error:'Comment not confirmed.'}})
        }
        commentBody = req.postDataJSON()
        return send({saved:true})
      }
    }
    if (path.endsWith('/session')) return send({actor:task.owner, demo:false, ai:false})
    if (path.endsWith('/tasks')) return send({tasks:[task], after:null, owner:task.owner, total:1})
    if (path.endsWith('/history')) return send({messages:[], partial:false, lastCall:{channel:'Call',text:'Previous call text',at:Date.now()-86400000}, coverage:{outboundCalls:1}})
    if (path.endsWith('/call')) return send({status:'logged', outcome:'connected', activityId:'876'})
    return route.fulfill({status:503,json:{}})
  })
  await page.setViewportSize({width:1366,height:768})
  await page.goto('/worklist')
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await btn('View Alex Sample').click()
  await expect(btn('Copy +12025550102')).toBeVisible()
  await expect(page.getByText('Company details', {exact:true})).toBeVisible()
  await expect(page.getByText('1 outbound call on this contact', {exact:true})).toBeVisible()
  await expect(page.locator('.profile')).not.toContainText(/Rep tools|Candidate journey|Task brief|Previous call text/)
  await expect(page.getByText(task.context,{exact:true})).toBeHidden()
  if (type === 'EMAIL') {
    await btn('Write email').click()
    await page.getByRole('dialog', {name:/Outreach for/}).getByRole('button', {name:'Call', exact:true}).click()
  } else {
    await btn('Start call').click()
  }
  const field = page.getByLabel('Call comment', {exact:true})
  await expect(field).toBeFocused()
  await expect(field).toBeInViewport()
  await page.keyboard.type('Asked for ')
  await expect(field).toHaveValue('Asked for ')
  expect(posts).toEqual([])
  await page.getByRole('button',{name:/Call via Maqsam/}).click()
  await expect.poll(()=>posts.length).toBe(1)
  expect(dialBody).toMatchObject({taskId:task.id, owner:task.owner, phone:task.phone})
  await expect(field).toBeEditable()
  await field.fill('Asked for a callback')
  release()
  await expect(page.getByText(/Call requested on/)).toBeVisible()
  await expect(field).toBeFocused()
  await page.clock.fastForward(13000)
  await expect(btn('Save call comment')).toBeVisible()
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('Asked for a callback')
  await page.keyboard.type(' tomorrow')
  await btn('Save call comment').click()
  await expect(page.getByText('Saving to HubSpot…')).toBeVisible()
  await expect(field).toBeDisabled()
  failSave()
  await expect(page.getByText('Comment not confirmed.')).toBeVisible()
  await expect(page.getByText('Call comment saved in HubSpot.')).toHaveCount(0)
  await expect(field).toBeEditable()
  await expect(field).toHaveValue('Asked for a callback tomorrow')
  await btn('Save call comment').click()
  await expect(page.getByText('Call comment saved in HubSpot.')).toBeVisible()
  expect(posts).toEqual(['/api/workspace/call','/api/workspace/call/comment','/api/workspace/call/comment'])
  expect(commentBody).toMatchObject({activityId:'876',taskId:task.id,comment:'Asked for a callback tomorrow'})
})
