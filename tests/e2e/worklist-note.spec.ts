import { expect, test } from '@playwright/test'

test('a worklist note stays editable until HubSpot verifies the contact and company', async ({ page }) => {
  const task = {
    id: '123', companyId: '234', contactId: '345', insights: true, owner: 'daniel',
    firstName: 'Alex', lastName: 'Sample', title: 'Recruiter', company: 'Example Co',
    country: 'Egypt', type: 'CALL', subject: 'Review contact', status: 'NOT_STARTED', kind: 'new',
    due: new Date(Date.now() - 60000).toISOString(), lastContacted: '', priority: 'MEDIUM',
    doNotContact: false, whatsappOptIn: false, emailOptOut: false, phone: '+12025550101',
  }
  const other = { ...task, id: '456', contactId: '678', firstName: 'Jamie' }
  const notes: unknown[] = []
  const text = 'كلمني بعد الاجتماع'
  let rejectFirst!: () => void
  const firstResponse = new Promise<void>((resolve) => { rejectFirst = resolve })
  await page.route('**/api/**', async route => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const send = (json: object) => route.fulfill({ json })
    if (path.endsWith('/session')) return send({ actor: task.owner, demo: false, ai: false })
    if (path.endsWith('/tasks') && req.method() === 'GET')
      return send({ owner: task.owner, after: null, tasks: [task, other] })
    if (path.endsWith('/worklist/note')) {
      notes.push(req.postDataJSON())
      if (notes.length === 1) {
        await firstResponse
        return send({ verified: false })
      }
      return send({ verified: true, noteId: '900' })
    }
    if (path.endsWith('/context')) return send({
      contact: 'none', company: 'none', notesChecked: true, count: 0,
      lastNote: notes.length > 1 && new URL(req.url()).searchParams.get('contactId') === task.contactId
        ? { note: text, at: Date.now() } : null,
    })
    return route.fulfill({ status: 503, json: {} })
  })
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.goto('/worklist')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  async function openNotes(name: string) {
    await button('View ' + name).click()
    await expect(page.locator('.profile h2')).toHaveText([name])
    await button('Notes').click()
  }
  await openNotes('Alex Sample')
  const input = page.getByLabel('HubSpot note', { exact: true })
  await input.fill(text)
  await button('Overview').click()
  await button('Notes').click()
  await expect(input).toHaveValue(text)
  await openNotes('Jamie Sample')
  await expect(input).toHaveValue('')
  await input.fill('Separate draft')
  await openNotes('Alex Sample')
  await expect(input).toHaveValue(text)
  expect(notes).toHaveLength(0)
  await button('Save to HubSpot').click()
  await button('Overview').click()
  await button('Notes').click()
  await expect(input).toBeDisabled()
  await openNotes('Jamie Sample')
  await expect(input).toHaveValue('Separate draft')
  const response = page.waitForResponse('**/api/workspace/worklist/note')
  rejectFirst()
  await response
  await expect(page.getByText(/Note not confirmed/)).toHaveCount(0)
  await openNotes('Alex Sample')
  await expect(page.getByText(/Note not confirmed/)).toBeVisible()
  await expect(input).toHaveValue(text)
  await button('Save to HubSpot').click()
  await expect(page.getByText('Saved in HubSpot.', { exact: true })).toBeVisible()
  await expect(input).toHaveValue('')
  await expect(page.getByRole('article').filter({ hasText: text })).toHaveCount(1)
  await expect(button('Notes 1')).toBeVisible()
  const entry = { taskId: task.id, contactId: task.contactId, companyId: task.companyId, body: text, confirm: true }
  expect(notes).toEqual([entry, entry])
})
