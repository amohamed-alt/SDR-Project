import { test, expect } from '@playwright/test'

test('a callback comment is saved on the call and a new follow-up requires its own confirmation', async ({ page }) => {
  const task = {
    id: '123', companyId: '234', contactId: '345', insights: true, owner: 'daniel',
    firstName: 'Alex', lastName: 'Sample', title: 'Recruiter', company: 'Example Co',
    country: 'Egypt', type: 'CALL', subject: 'Review contact', status: 'NOT_STARTED', kind: 'new',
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
