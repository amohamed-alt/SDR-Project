import { expect, test, type Page } from '@playwright/test'

const draft = 'Can I share a hiring example?'
const internal = 'اتفقنا نراجع التفاصيل يوم الأحد'
const task = {
  id: '123', companyId: '234', contactId: '345', owner: 'marita', insights: true,
  firstName: 'Alex', lastName: 'Sample', company: 'Example Co', country: 'United States',
  type: 'CALL', subject: 'Call Alex', status: 'NOT_STARTED', kind: 'new',
  doNotContact: false, whatsappOptIn: true, phone: '+12025550101',
}

async function review(page: Page, baseURL: string) {
  const origin = new URL(baseURL).origin
  const handoffs: unknown[] = []
  const logs: unknown[] = []
  const external: string[] = []
  await page.context().route('**/*', route => {
    const request = route.request(), url = new URL(request.url())
    if (url.origin !== origin) {
      external.push(url.href)
      return route.fulfill({ contentType: 'text/html', body: '<p>Mock conversation</p>' })
    }
    const path = url.pathname
    if (!path.startsWith('/api/')) return route.continue()
    const reply = (json: object, status = 200) => route.fulfill({ json, status })
    if (path.endsWith('/session')) return reply({ actor: task.owner, demo: false, ai: false })
    if (request.method() === 'GET' && path.endsWith('/tasks'))
      return reply({ owner: task.owner, total: 2, after: null, tasks: [
        { ...task, due: new Date(Date.now() - 60_000).toISOString(), priority: 'HIGH' },
        { ...task, id: '456', contactId: '567', companyId: '678', firstName: 'Lee', phone: '+12025550102',
          subject: 'Call Lee', due: new Date(Date.now() - 30_000).toISOString(), priority: 'MEDIUM' },
      ] })
    if (request.method() === 'GET' && path.endsWith('/context'))
      return reply({ contact: 'connected', company: 'connected', count: 2, callsComplete: true, connectedCount: 1, notesChecked: true, timeline: [
        { kind: 'Call', at: Date.now() - 60_000, text: 'Sample callback note', outcome: 'Connected' },
        { kind: 'WHATS_APP', at: Date.now() - 40_000, text: 'WHATS_APP · Sample earlier conversation' },
      ] })
    if (path.endsWith('/handoff')) {
      handoffs.push(request.postDataJSON())
      return reply({ handoff: 'mock-confirm', expiresAt: Date.now() + 600_000 })
    }
    if (path.endsWith('/activity') && request.method() === 'POST') {
      logs.push(request.postDataJSON())
      return logs.length === 1
        ? reply({ logged: true, activityId: '77', commentSaved: false, error: 'Internal comment not confirmed.' }, 502)
        : reply({ logged: true, reused: true, activityId: '77', noteId: '78', commentSaved: true })
    }
    return reply({}, 503)
  })
  await page.setViewportSize({ width: 1366, height: 800 })
  await page.goto('/worklist')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('View Alex Sample').click()
  await button('Start call').click()
  const dialog = page.getByRole('dialog', { name: /Outreach for/ })
  await dialog.getByRole('group', { name: 'Outreach channel' }).getByRole('button', { name: 'WhatsApp' }).click()
  const history = dialog.getByText(/Contact history/).first()
  await history.click()
  await expect(dialog.getByText(/Sample callback note/)).toBeVisible()
  await expect(dialog.getByText(/Sample earlier conversation/)).toBeVisible()
  await history.click()
  await dialog.getByLabel('Draft', { exact: true }).fill(draft)
  const note = dialog.getByLabel('Internal comment', { exact: true })
  await expect(note).toHaveCount(0)
  const popup = page.waitForEvent('popup')
  await button('Open WhatsApp').click()
  const tab = await popup
  await tab.waitForURL(/^https:\/\/wa\.me\//)
  expect(new URL(tab.url()).searchParams.get('text')).toBe(draft)
  await tab.close()
  await expect(note).toBeVisible()
  expect(logs).toHaveLength(0)
  return { logs, handoffs, external, note, dialog, button }
}

test('WhatsApp saves a separate internal comment and retries the same log without reopening the conversation', async ({ page, baseURL }) => {
  const { logs, handoffs, external, note, dialog, button } = await review(page, baseURL!)
  await expect(note).toHaveAttribute('maxlength', '1000')
  await button('Profile sent').click()
  await expect(note).toHaveValue('Profile sent')
  await button('Pricing shared').click()
  await button('Pricing shared').click()
  await expect(note).toHaveValue('Profile sent')
  const text = 'Profile sent\n' + internal
  await note.fill(text)
  await dialog.getByText('Review or edit the sent text').click()
  const sent = dialog.getByLabel('Sent text', { exact: true })
  await expect(sent).toHaveValue(draft)
  await sent.fill('Here is the profile we discussed.')
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(internal)
  await button('Log WhatsApp in HubSpot').click()
  await expect(dialog.getByText('Internal comment not confirmed.')).toBeVisible()
  await expect(note).toHaveValue(text)
  await expect(note).not.toBeEditable()
  await expect(sent).not.toBeEditable()
  await expect(button('Not sent')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Complete & next' })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Next task' })).toBeDisabled()
  page.once('dialog', prompt => prompt.dismiss())
  await page.keyboard.press('Escape')
  await expect(note).toHaveValue(text)
  await button('Retry saving comment').click()
  await expect(dialog.getByText(/WhatsApp and internal comment saved in HubSpot/)).toBeVisible()
  await expect(note).toHaveCount(0)
  expect(logs).toHaveLength(2)
  expect(logs[0]).toMatchObject({
    channel: 'whatsapp', body: 'Here is the profile we discussed.', internalComment: text,
    taskId: task.id, companyId: task.companyId, contactId: task.contactId, handoff: 'mock-confirm', confirm: true,
  })
  expect(logs[1]).toEqual(logs[0])
  expect(handoffs).toHaveLength(1)
  expect(JSON.stringify(handoffs)).not.toContain(internal)
  expect(external).toHaveLength(1)
})

test('the rep can check a partial save and continue without a second WhatsApp or note request', async ({ page, baseURL }) => {
  const { note, logs, button, dialog, handoffs } = await review(page, baseURL!)
  await note.fill(internal)
  await button('Log WhatsApp in HubSpot').click()
  const checked = button('I checked the comment · Continue')
  await expect(checked).toBeVisible()
  await expect(dialog.getByText(/Refresh Contact history and check/)).toBeVisible()
  page.once('dialog', prompt => prompt.dismiss())
  await checked.click()
  await expect(note).toHaveValue(internal)
  page.once('dialog', prompt => prompt.accept())
  await checked.click()
  await expect(dialog.getByText(/WhatsApp already recorded/)).toBeVisible()
  await expect(note).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Next task' })).toBeEnabled()
  expect(logs).toHaveLength(1)
  expect(handoffs).toHaveLength(1)
})

test('discarding a WhatsApp review with a private comment needs confirmation and records nothing', async ({ page, baseURL }) => {
  const { note, logs, button } = await review(page, baseURL!)
  await note.fill(internal)
  page.once('dialog', prompt => prompt.dismiss())
  await button('Not sent').click()
  await expect(note).toHaveValue(internal)
  page.once('dialog', prompt => prompt.accept())
  await button('Not sent').click()
  await expect(note).toHaveCount(0)
  await expect(button('Open WhatsApp')).toBeEnabled()
  expect(logs).toEqual([])
})
