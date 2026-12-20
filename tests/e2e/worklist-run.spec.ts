import { expect, test, type Locator, type Page } from '@playwright/test'

const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true })
const outreach = (page: Page, name: string) => page.getByRole('dialog', { name: 'Outreach for ' + name + ' Sample', exact: true })
const names = ['Alex', 'Bea', 'Chris', 'Dana', 'Erin', 'Faye', 'Gina', 'Hana']

// Every write is intercepted, including requests made from a channel other
// than the one suggested by the task. The queue refresh reads confirmed IDs.
async function worklist(page: Page, count: number, options: {
  filter?: boolean
  holdFirst?: Promise<void>
  status?: { saves: unknown[]; mismatch?: boolean; sibling?: boolean }
} = {}) {
  const now = Date.parse('2026-12-20T10:00:00Z')
  await page.clock.setFixedTime(new Date(now))
  let tasks = names.slice(0, count).map((firstName, i) => ({
    owner: 'marita', id: String(101 + i), contactId: String(201 + i), companyId: String(301 + i),
    firstName, lastName: 'Sample', company: 'Example ' + i, country: 'Egypt',
    type: options.filter && i === 1 ? 'EMAIL' : 'CALL', subject: 'Reach ' + firstName,
    due: new Date(now - (count - i) * 60_000).toISOString(), kind: 'new',
    status: 'NOT_STARTED', priority: 'MEDIUM', insights: true, doNotContact: false, leadStatus: 'NEW',
    phone: '+1202555010' + i, email: firstName.toLowerCase() + '@example.invalid',
    linkedin: 'https://www.linkedin.com/in/sample-' + i, whatsappOptIn: true, emailOptOut: false,
  }))
  if (options.status?.sibling) {
    tasks[1] = { ...tasks[0], id: tasks[1].id, due: tasks[1].due, type: 'EMAIL', subject: 'Email Alex' }
  }
  const writes: { path: string; action?: string; taskId?: string; confirm?: boolean }[] = []
  await page.route('**/api/**', async route => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const send = (json: object) => route.fulfill({ json })
    if (options.status && path.endsWith('/worklist/status')) {
      if (req.method() === 'GET') {
        const task = tasks.find(t => t.id === new URL(req.url()).searchParams.get('taskId'))
        return send({ status: task?.leadStatus, options: [
          { value: 'NEW', label: 'New' },
          { value: 'IN_PROGRESS', label: 'In Progress' },
          { value: 'UNQUALIFIED', label: 'Unqualified' },
        ] })
      }
      const body = req.postDataJSON()
      options.status.saves.push(body)
      if (options.status.mismatch) return send({ verified: true, status: body.status, contactId: '999' })
      tasks = tasks.map(t => t.contactId === body.contactId ? { ...t, leadStatus: body.status } : t)
      return send({ verified: true, status: body.status, contactId: body.contactId })
    }
    if (req.method() !== 'GET') {
      const { action, taskId, confirm } = req.postDataJSON() ?? {}
      writes.push({ path, action, taskId, confirm })
      if (path !== '/api/workspace/tasks' || action !== 'complete' || !confirm)
        return route.fulfill({ status: 405, json: {} })
      if (options.holdFirst && writes.length === 1) {
        await options.holdFirst
        return send({ completed: true, taskId: '999' })
      }
      tasks = tasks.filter(t => t.id !== taskId)
      return send({ completed: true, taskId })
    }
    if (path.endsWith('/session')) return send({ actor: 'marita', ai: false, demo: false })
    if (path.endsWith('/tasks')) return send({ owner: 'marita', tasks, after: null, total: tasks.length })
    if (path.endsWith('/gmail')) return send({ configured: true, connected: false })
    return route.fulfill({ status: 503, json: {} })
  })
  await page.goto('/worklist')
  const alex = button(page, 'View Alex Sample').first()
  await expect(alex).toBeVisible()
  if (options.filter) {
    await page.locator('.tasktabs').getByRole('button', { name: /^Calls/ }).click()
    await expect(button(page, 'View Bea Sample')).toHaveCount(0)
  }
  await alex.click()
  await button(page, 'Start call').click()
  await expect(outreach(page, 'Alex')).toBeVisible()
  return writes
}

const completion = (taskId: string) => ({ path: '/api/workspace/tasks', action: 'complete', taskId, confirm: true })

test('outreach verifies lead status and skips sibling tasks only after unqualification', async ({ page }) => {
  const saves: unknown[] = []
  const writes = await worklist(page, 3, { status: { saves, sibling: true } })
  const open = outreach(page, 'Alex').getByRole('button', { name: /^Lead status/i })
  const editor = page.getByRole('dialog', { name: 'Contact lead status', exact: true })
  await open.click()
  await button(editor, 'In Progress').click()
  await button(editor, 'Save to HubSpot').click()
  await expect(editor).toBeHidden()
  await open.click()
  await expect(editor.getByRole('button', { name: /^In Progress/ })).toBeDisabled()
  await button(editor, 'Unqualified').click()
  await button(editor, 'Save to HubSpot').click()
  await expect(outreach(page, 'Chris')).toBeVisible()
  expect(saves).toMatchObject([
    { taskId: '101', contactId: '201', expectedStatus: 'NEW', status: 'IN_PROGRESS', confirm: true },
    { taskId: '101', contactId: '201', expectedStatus: 'IN_PROGRESS', status: 'UNQUALIFIED', confirm: true },
  ])
  expect(writes).toEqual([])
})

test('an unqualified receipt for a different contact cannot remove the current task', async ({ page }) => {
  const saves: unknown[] = []
  const writes = await worklist(page, 2, { status: { saves, mismatch: true } })
  const alex = outreach(page, 'Alex')
  await alex.getByRole('button', { name: /^Lead status/i }).click()
  const editor = page.getByRole('dialog', { name: 'Contact lead status', exact: true })
  await button(editor, 'Unqualified').click()
  await button(editor, 'Save to HubSpot').click()
  await expect(editor.getByRole('alert')).toContainText(/unconfirmed/i)
  await button(editor, 'Cancel').click()
  await expect(alex).toBeVisible()
  await expect(outreach(page, 'Bea')).toHaveCount(0)
  expect(saves).toHaveLength(1)
  expect(writes).toEqual([])
})

test('direct outreach keeps the visible filter, protects edits and skips without a CRM write', async ({ page }) => {
  const writes = await worklist(page, 4, { filter: true })
  const alex = outreach(page, 'Alex')
  const draft = alex.getByLabel('Draft', { exact: true })
  await draft.fill('An unfinished opening question')
  page.once('dialog', d => d.dismiss())
  await button(alex, 'Next task').click()
  await expect(draft).toHaveValue('An unfinished opening question')
  page.once('dialog', d => d.accept())
  await button(alex, 'Next task').click()
  const chris = outreach(page, 'Chris')
  await expect(chris).toBeVisible()
  await expect(chris.getByLabel('Draft', { exact: true })).not.toHaveValue('An unfinished opening question')
  expect(writes).toEqual([])
  await button(chris, 'Complete & next').click()
  await expect(outreach(page, 'Dana')).toBeVisible()
  expect(writes).toEqual([completion('103')])
})

test('double clicking sends one request and a mismatched completion cannot advance the run', async ({ page }) => {
  let release!: () => void
  const holdFirst = new Promise<void>(resolve => { release = resolve })
  const writes = await worklist(page, 2, { holdFirst })
  const alex = outreach(page, 'Alex')
  try {
    await button(alex, 'Complete & next').dblclick()
    await expect.poll(() => writes.length).toBe(1)
    await expect(alex).toBeVisible()
  } finally {
    release()
  }
  await expect(alex.getByRole('alert').filter({ hasText: /confirm/i })).toBeVisible()
  await expect(outreach(page, 'Bea')).toHaveCount(0)
  expect(writes).toEqual([completion('101')])
  await button(alex, 'Complete & next').click()
  await expect(outreach(page, 'Bea')).toBeVisible()
  expect(writes).toEqual([completion('101'), completion('101')])
})

test('a mobile run completes each task once from all four channels without reporting an outreach', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const writes = await worklist(page, names.length)
  const channels = ['Call', 'Email', 'WhatsApp', 'LinkedIn']
  for (const [i, name] of names.entries()) {
    const current = outreach(page, name)
    await expect(current).toBeVisible()
    const channel = button(current.getByRole('group', { name: 'Outreach channel' }), channels[i % channels.length])
    await channel.click()
    await expect(channel).toHaveAttribute('aria-pressed', 'true')
    const last = i === names.length - 1
    if (last) await expect(button(current, 'Next task')).toHaveCount(0)
    await button(current, last ? 'Complete task' : 'Complete & next').click()
  }
  await expect(outreach(page, names.at(-1)!)).toHaveCount(0)
  expect(writes).toEqual(names.map((_, i) => completion(String(101 + i))))
})
