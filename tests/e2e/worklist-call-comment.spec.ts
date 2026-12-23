import { test, expect } from '@playwright/test'

test('a verified contact without a company can work the task without automatically closing it', async ({ page }) => {
  const now = Date.parse('2026-12-20T10:00:00Z')
  await page.clock.setFixedTime(new Date(now))
  const task = {
    id: '111', companyId: '', contactOnly: true, contactId: '311', owner: 'marita',
    firstName: 'Alex', lastName: 'Sample', company: '', country: 'Egypt', leadStatus: '',
    type: 'TODO', subject: 'Find current decision maker', status: 'NOT_STARTED', kind: 'new',
    due: new Date(now - 120000).toISOString(), phone: '+12025550101', doNotContact: false,
  }
  const second = {
    ...task, id: '112', contactId: '312', firstName: 'Bea', phone: '+12025550102',
    subject: 'Call Bea', due: new Date(now - 60000).toISOString(), doNotContact: true,
  }
  const posts: unknown[] = []
  let completed = false
  await page.route('**/api/**', route => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const send = (json: object) => route.fulfill({ json })
    if (req.method() === 'POST') {
      const body = req.postDataJSON()
      posts.push(body)
      if (path.endsWith('/note')) return send({ noteId: '901', verified: true })
      if (path.endsWith('/status')) {
        task.leadStatus = body.status
        return send({ contactId: task.contactId, status: body.status, verified: true })
      }
      if (path.endsWith('/call')) return send({ code: 'accepted', retryAfterSeconds: 90 })
      if (path.endsWith('/activity')) return send({ logged: true, activityId: '405' })
      if (path.endsWith('/tasks') && body.action === 'complete') {
        completed = true
        return send({ completed, taskId: task.id })
      }
    } else {
      if (path.endsWith('/session')) return send({ actor: task.owner, demo: false, ai: false })
      if (path.endsWith('/tasks')) {
        const tasks = completed ? [second] : [task, second]
        return send({ owner: task.owner, tasks, after: null, total: tasks.length })
      }
      if (path.endsWith('/status')) return send({ status: task.leadStatus, options: [{value: 'IN_PROGRESS', label: 'In Progress'}] })
      if (url.searchParams.get('companyId') === '' && url.searchParams.get('contactId') === task.contactId) {
        if (path.endsWith('/context')) return send({ contact: 'none', company: 'unknown', count: 0, notesChecked: true })
        if (path.endsWith('/history')) return send({ messages: [], partial: false, coverage: {outboundCalls: 1} })
      }
    }
    return route.fulfill({ status: 503, json: {} })
  })
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto('/worklist')
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await btn('View Alex Sample').click()
  await expect(page.locator('.profile')).not.toContainText('No verified task company')
  for (const name of ['Start call', 'Contact lead status', 'Mark complete', 'Schedule follow-up', 'Next contact task'])
    await expect(btn(name)).toBeEnabled()
  await expect(page.getByText('1 outbound call on this contact', { exact: true })).toBeVisible()
  await btn('Schedule follow-up').click()
  await expect(btn('Create in HubSpot')).toBeEnabled()
  await btn('Cancel').click()
  await page.locator('.profile').getByRole('button', { name: 'Notes', exact: true }).click()
  await expect(page.getByText('No HubSpot notes yet.')).toBeVisible()
  await page.getByLabel('HubSpot note', { exact: true }).fill('Call after the meeting')
  await btn('Save to HubSpot').click()
  await expect(page.getByText('Saved in HubSpot.', {exact: true})).toBeVisible()
  await btn('Start call').click()
  const run = page.getByRole('dialog', { name: 'Outreach for Alex Sample' })
  await run.getByRole('button', { name: /^Lead status/ }).click()
  const editor = page.getByRole('dialog', { name: 'Contact lead status' })
  await editor.getByRole('button', { name: 'In Progress' }).click()
  await editor.getByRole('button', { name: 'Save to HubSpot' }).click()
  await expect(editor).toBeHidden()
  await run.getByLabel('Call comment', { exact: true }).fill('No answer today')
  await run.getByRole('button', { name: /Call via Maqsam/ }).click()
  await expect(run.getByText(/Call requested on/)).toBeVisible()
  await run.getByLabel('Call outcome').selectOption('no_answer')
  await run.getByRole('button', { name: 'Log call in HubSpot' }).click()
  await expect(page.getByText('Call comment saved in HubSpot.')).toBeVisible()
  expect(posts).toMatchObject([
    { taskId: task.id, contactId: task.contactId, companyId: '', body: 'Call after the meeting' },
    { taskId: task.id, contactId: task.contactId, status: 'IN_PROGRESS' },
    { taskId: task.id, contactId: task.contactId, companyId: '', phone: task.phone },
    { taskId: task.id, contactId: task.contactId, companyId: '', channel: 'call', comment: 'No answer today' },
  ])
  expect(completed).toBe(false)
  await run.getByRole('button', { name: 'Complete & next' }).click()
  const next = page.getByRole('dialog', { name: 'Outreach for Bea Sample' })
  await expect(next.getByText(/Outreach is stopped/)).toBeVisible()
  await expect(next.getByRole('button', { name: /Call via Maqsam/ })).toHaveCount(0)
  expect(posts[4]).toMatchObject({ taskId: task.id, action: 'complete', confirm: true })
})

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
  const outreach = page.getByRole('dialog', { name: /Outreach for/ })
  await expect(outreach.getByRole('button', { name: /Complete/ })).toBeEnabled()
  await expect(outreach.getByText('Call comment saved in HubSpot.')).toBeVisible()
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
  expect(dialBody).toMatchObject({
    taskId: task.id, owner: task.owner, phone: task.phone, contactId: task.contactId, companyId: task.companyId,
  })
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

test('a reassigned task refreshes without dialing again, discarding notes or closing either task', async ({ page }) => {
  const now = Date.parse('2026-12-20T10:00:00Z')
  await page.clock.setFixedTime(new Date(now))
  const first = {
    id: '111', companyId: '211', contactId: '311', insights: true, owner: 'marita',
    firstName: 'Alex', lastName: 'Sample', company: 'Example One', country: 'Egypt',
    type: 'CALL', subject: 'Call Alex', status: 'NOT_STARTED', kind: 'new', priority: 'MEDIUM',
    due: new Date(now - 120000).toISOString(), phone: '+12025550101', doNotContact: false,
  }
  const second = {
    ...first, id: '112', companyId: '212', contactId: '312', firstName: 'Bea', company: 'Example Two',
    subject: 'Call Bea', due: new Date(now - 60000).toISOString(), phone: '+12025550102',
  }
  const posts: string[] = []
  let reassigned = false
  let refreshed = false
  await page.route('**/api/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (request.method() === 'POST') {
      posts.push(path)
      if (path.endsWith('/call')) {
        reassigned = true
        return route.fulfill({ status: 409, json: { code: 'ownership' } })
      }
    }
    if (path.endsWith('/session')) return route.fulfill({ json: { actor: first.owner, ai: false, demo: false } })
    if (path.endsWith('/tasks') && request.method() === 'GET') {
      const tasks = reassigned ? [second] : [first, second]
      refreshed = reassigned
      return route.fulfill({ json: { owner: first.owner, tasks, after: null, total: tasks.length } })
    }
    return route.fulfill({ status: 503, json: {} })
  })
  await page.goto('/worklist')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('View Alex Sample').first().click()
  await button('Start call').click()
  const dialog = page.getByRole('dialog', { name: 'Outreach for Alex Sample' })
  const comment = dialog.getByLabel('Call comment', { exact: true })
  await comment.fill('Draft before ownership changed')
  await dialog.getByRole('button', { name: /Call via Maqsam/ }).click()
  await expect(dialog.getByText(/No call was placed/)).toBeVisible()
  await expect.poll(() => refreshed).toBe(true)
  await expect(comment).toHaveValue('Draft before ownership changed')
  await expect(dialog.getByRole('button', { name: /Call via Maqsam|Log call in HubSpot/ })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /Complete & next/ })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: /Lead status/ })).toBeDisabled()
  page.once('dialog', prompt => prompt.accept())
  await dialog.getByRole('button', { name: 'Next task' }).click()
  const next = page.getByRole('dialog', { name: 'Outreach for Bea Sample' })
  await expect(next.getByLabel('Call comment', { exact: true })).toHaveValue('')
  await expect(next.getByRole('button', { name: /Call via Maqsam/ })).toBeEnabled()
  expect(posts).toEqual(['/api/workspace/call'])
})
