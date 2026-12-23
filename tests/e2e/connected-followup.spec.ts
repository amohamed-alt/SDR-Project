import { expect, test } from '@playwright/test'

test('Marita can dial and log a fresh follow-up on an open task with a previous connection', async ({ page, baseURL }) => {
  const now = Date.parse('2026-12-21T10:00:00Z')
  await page.clock.setFixedTime(new Date(now))
  const first = {
    id: '101', owner: 'marita', contactId: '201', companyId: '301', insights: true,
    firstName: 'Alex', lastName: 'Sample', title: 'HR Manager', company: 'Sample Motors',
    country: 'United States', phone: '+12025550101', doNotContact: false,
    subject: 'FOLLOW-UP | Alex Sample | Sample Motors', type: 'CALL', kind: 'followup',
    status: 'IN_PROGRESS', due: new Date(now - 120000).toISOString(), priority: 'HIGH',
    trials: {
      connected: true, callCount: 1, lastCallAt: now - 86400000, attempts: 0, lastAttempt: 0,
      replied: false, wrong: false, exhausted: false, email: false, linkedin: false, whatsapp: false,
    },
  }
  const second = {
    ...first, id: '102', contactId: '202', companyId: '302', firstName: 'Bea', company: 'Sample Labs',
    phone: '+12025550102', subject: 'Call Bea Sample', kind: 'new', status: 'NOT_STARTED',
    priority: 'MEDIUM', due: new Date(now - 60000).toISOString(), trials: undefined,
  }
  const writes: { path: string; body: unknown }[] = []
  const external: string[] = []
  let completed = false
  const origin = new URL(baseURL!).origin
  await page.context().route('**/*', route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== origin) {
      external.push(url.origin)
      return route.abort()
    }
    const path = url.pathname
    if (!path.startsWith('/api/')) return route.continue()
    const reply = (json: object) => route.fulfill({ json })
    if (request.method() === 'GET') {
      if (path.endsWith('/session')) return reply({ actor: first.owner, ai: false, demo: false })
      if (path.endsWith('/tasks')) {
        const tasks = completed ? [second] : [first, second]
        return reply({ owner: first.owner, tasks, total: tasks.length, after: null })
      }
      if (path.endsWith('/call')) return reply({ status: 'pending' })
    } else {
      const body = request.postDataJSON()
      writes.push({ path, body })
      if (path.endsWith('/call')) return reply({ code: 'accepted', retryAfterSeconds: 90 })
      if (path.endsWith('/activity')) return reply({ logged: true, activityId: '401' })
      if (path.endsWith('/tasks') && body.action === 'complete') {
        completed = true
        return reply({ completed, taskId: body.taskId })
      }
    }
    return route.fulfill({ status: 503, json: {} })
  })
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto('/worklist')
  await page.getByRole('button', { name: 'View Alex Sample' }).click()
  await page.getByRole('button', { name: 'Start call', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Outreach for Alex Sample' })
  const dial = dialog.getByRole('button', { name: /Call via Maqsam/ })
  const complete = dialog.getByRole('button', { name: 'Complete & next' })
  await expect(dial).toBeEnabled()
  expect(writes).toEqual([])
  await dial.click()
  await expect(dialog.getByText(/Call requested on/)).toBeVisible()
  await expect(dial).toBeDisabled()
  await expect(complete).toBeDisabled()
  const comment = 'Second conversation. Agreed a new time.'
  await dialog.getByLabel('Call comment', { exact: true }).fill(comment)
  await dialog.getByLabel('Call outcome').selectOption('connected')
  await dialog.getByRole('button', { name: 'Log call in HubSpot' }).click()
  await expect(page.getByText('Call comment saved in HubSpot.')).toBeVisible()
  expect(completed).toBe(false)
  await complete.click()
  const next = page.getByRole('dialog', { name: 'Outreach for Bea Sample' })
  await expect(next.getByLabel('Call comment', { exact: true })).toHaveValue('')
  await expect(next.getByRole('button', { name: /Call via Maqsam/ })).toBeEnabled()
  const ids = { taskId: first.id, contactId: first.contactId, companyId: first.companyId }
  expect(writes).toMatchObject([
    { path: '/api/workspace/call', body: { ...ids, owner: first.owner, phone: first.phone } },
    { path: '/api/workspace/activity', body: { ...ids, channel: 'call', attempt: 2, outcome: 'connected', comment, confirm: true } },
    { path: '/api/workspace/tasks', body: { taskId: first.id, action: 'complete', confirm: true } },
  ])
  expect(external).toEqual([])
})
