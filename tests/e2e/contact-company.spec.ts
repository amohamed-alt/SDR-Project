import { expect, test, type Page } from '@playwright/test'

const draft = {
  call: 'How do you assess store managers?', email: 'Which site needs its new team first?',
  subject: 'Hiring at your two sites', whatsapp: 'Who reviews the shortlist?', linkedin: 'Do the roles overlap?',
}
const news = { source: null, newsStatus: 'empty', newsReason: 'No verified recent news.' }
const intelligence = { ats: { status: 'not_found' }, jobs: { status: 'empty' }, news }
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function setup(page: Page, mode: 'unverified' | 'linked' | 'late' | 'preview' | 'receipt') {
  const manager = mode === 'late' || mode === 'preview'
  const owner = manager ? 'daniel' : 'marita'
  const task = {
    id: '801', owner, contactId: '802', contactOnly: true, companyId: '', domain: '',
    company: mode === 'unverified' ? 'North Stores' : '', title: 'Recruiter',
    email: mode === 'unverified' ? 'test@gmail.com' : 'lina@example.org',
    firstName: 'Lina', lastName: 'Sample', phone: '', linkedin: '', country: 'Egypt',
    type: 'EMAIL', status: 'NOT_STARTED', kind: 'new', subject: 'Email Lina',
    priority: 'HIGH', due: new Date(Date.now() - 120000).toISOString(),
    lastContacted: '', doNotContact: false, emailOptOut: false,
  }
  const contact = { taskId: task.id, contactId: task.contactId, companyId: '' }
  const lookups: unknown[] = [], drafts: unknown[] = [], mail: unknown[] = [], unexpected: string[] = []
  const reads: (string | null)[] = []
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.setViewportSize({ width: manager ? 390 : 1366, height: 890 })
  await page.context().route('**/api/**', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname
    const send = (json: unknown) => route.fulfill({ json })
    if (req.method() === 'GET') {
      if (path.endsWith('/session')) return send({
        actor: manager ? 'manager' : owner, managerName: manager ? 'Abdullah' : undefined,
        demo: false, ai: true, autoPrep: false,
      })
      if (path.endsWith('/tasks')) return send({
        owner, total: 2, after: null,
        tasks: [
          mode === 'receipt' ? { ...task, mailReceipt: 'retry' } : task,
          { ...task, id: '804', contactId: '805', firstName: 'Alex', email: 'alex@example.org' },
        ],
      })
      if (path === '/api/google/gmail') {
        if (url.searchParams.has('taskId')) reads.push(url.searchParams.get('companyId'))
        return send({ configured: true, connected: true, delegated: true, canSend: true, email: owner + '@talentera.com' })
      }
      if (path.endsWith('/requests')) return send({ items: [] })
      return route.fulfill({ status: 503, json: {} })
    }
    if (path.endsWith('/resolve-company')) {
      lookups.push({ body: req.postDataJSON(), owner: req.headers()['x-workspace-owner'], mode: req.headers()['x-workspace-mode'] })
      if (mode === 'unverified') return send({ state: 'unverified', name: task.company, domain: '' })
      await gate
      return send({
        state: 'linked', name: 'North Stores', domain: 'example.org',
        task: { ...task, company: 'North Stores', companyId: '803', domain: 'example.org',
          contactOnly: undefined, insights: true, ats: { linked: true } },
      })
    }
    if (path.endsWith('/draft')) {
      drafts.push(req.postDataJSON())
      return send({ ...news, draft, intelligence, ...(mode === 'unverified' && {
        companyResolution: { name: task.company, domain: '', state: 'unverified', researchDomain: 'example.org' },
      }) })
    }
    if (path === '/api/google/gmail' && req.postDataJSON().action === 'verify') {
      mail.push(req.postDataJSON())
      return send({ result: 'ok', sync: 'saved', checkedAt: Date.now(), expiresAt: Date.now() + 60000 })
    }
    if (path === '/api/google/gmail' && mode === 'receipt' && req.postDataJSON().action === 'retryLog') {
      mail.push(req.postDataJSON())
      return send({ sent: true, logged: true, reused: true })
    }
    unexpected.push(path)
    return route.abort()
  })
  await page.goto('/worklist?rep=' + owner)
  if (manager) await button(page, mode === 'preview' ? 'Preview without writes' : 'Open live worklist').click()
  await expect(button(page, 'View Lina Sample')).toBeVisible()
  return { contact, task, lookups, drafts, mail, unexpected, reads, release }
}

test('unmatched contact can research a possible site, reuse drafts and review Gmail without a company or send', async ({ page }) => {
  const { contact, task, lookups, drafts, mail, reads, unexpected } = await setup(page, 'unverified')
  // Implicit first row must not cause writes, even after the debounce window.
  await page.waitForTimeout(550)
  expect(lookups).toEqual([])
  await button(page, 'View Lina Sample').click()
  await expect(page.locator('.profile')).toContainText('No verified company match')
  await button(page, 'Research & Personalize').click()
  const research = page.getByRole('dialog', { name: 'Research & Personalize' })
  await expect(research).toContainText('Possible company site · example.org')
  for (const text of Object.values(draft)) await expect(research).toContainText(text)
  await button(page, 'Close research').click()
  await button(page, 'Choose Email').click()
  await button(page, 'Write email').click()
  await expect(page.getByLabel('Draft', { exact: true })).toHaveValue(draft.email)
  await expect(button(page, 'Find news & draft')).toBeEnabled()
  await button(page, 'Review email').click()
  const review = page.getByRole('dialog', { name: 'Review email' })
  await expect(review).toContainText('MillionVerifier · Verified')
  await expect(review).toContainText(task.email)
  await expect(button(page, 'Send email')).toBeEnabled()
  expect(lookups).toEqual([{ body: contact }])
  expect(reads).toContain('')
  expect(mail).toEqual([{ action: 'verify', ...contact, to: task.email }])
  expect(drafts).toEqual([{ ...contact, lang: 'en', research: true, personalize: true, angle: 0 }])
  expect(unexpected).toEqual([])
})

test('verified match updates the selected row and Gmail without losing open research or generating twice', async ({ page }) => {
  const { contact, lookups, drafts, mail, reads, unexpected, release } = await setup(page, 'linked')
  await button(page, 'View Lina Sample').click()
  await button(page, 'Research & Personalize').click()
  const dialog = page.getByRole('dialog', { name: 'Research & Personalize' })
  await expect(dialog).toContainText(draft.email)
  await expect.poll(() => lookups.length).toBe(1)
  release()
  await expect(dialog).toContainText('Company linked in HubSpot')
  await expect(dialog).toBeVisible()
  await button(page, 'Close research').click()
  await expect(page.locator('.profile .profmain')).toContainText('North Stores')
  await button(page, 'Choose Email').click()
  await button(page, 'Write email').click()
  await expect(page.getByLabel('Draft', { exact: true })).toHaveValue(draft.email)
  await button(page, 'Review email').click()
  await expect(page.getByRole('dialog', { name: 'Review email' })).toContainText('MillionVerifier · Verified')
  expect(lookups).toEqual([{ body: contact }])
  expect(reads).toContain('803')
  expect(mail).toMatchObject([{ companyId: '803' }])
  expect(drafts).toHaveLength(1)
  expect(unexpected).toEqual([])
})

test('late delegated match on mobile preserves edited email, current recipient and verification', async ({ page }) => {
  const { contact, lookups, drafts, mail, unexpected, release } = await setup(page, 'late')
  await button(page, 'View Lina Sample').click()
  await button(page, 'Choose Email').click()
  await button(page, 'Write email').click()
  await expect(button(page, 'AI draft')).toBeEnabled()
  await button(page, 'Find news & draft').click()
  const body = page.getByLabel('Draft', { exact: true })
  await expect(body).toHaveValue(draft.email)
  await body.fill('My own copy')
  await button(page, 'Review email').click()
  const review = page.getByRole('dialog', { name: 'Review email' })
  await expect(review).toContainText('MillionVerifier · Verified')
  release()
  // The native Gmail dialog makes the underlying outreach modal inert.
  const outreach = page.locator('[aria-label="Outreach for Lina Sample"]')
  await expect(outreach).toContainText('Company linked in HubSpot')
  await expect(review).toContainText('My own copy')
  await expect(review).toContainText('MillionVerifier · Verified')
  await button(page, 'Back to draft').click()
  await expect(body).toHaveValue('My own copy')
  expect(lookups).toEqual([{ body: contact, owner: 'daniel', mode: 'live' }])
  expect(mail).toMatchObject([contact])
  expect(drafts).toHaveLength(1)
  expect(unexpected).toEqual([])
})

test('manager preview never requests automatic association or Gmail verification', async ({ page }) => {
  const { lookups, mail, reads, unexpected } = await setup(page, 'preview')
  await button(page, 'View Lina Sample').click()
  await button(page, 'Research & Personalize').click()
  await expect(page.getByRole('dialog', { name: 'Research & Personalize' })).toContainText(draft.email)
  await page.waitForTimeout(550)
  expect([lookups, mail, reads, unexpected]).toEqual([[], [], [], []])
})

test('Check sends can restore the CRM log alone for a contact-only Gmail receipt', async ({ page }) => {
  const { contact, lookups, mail, drafts, unexpected } = await setup(page, 'receipt')
  await button(page, 'View Lina Sample').click()
  await button(page, 'Check sends · 1').click()
  const dialog = page.getByRole('dialog', { name: 'Check sends' })
  await expect(dialog).toContainText('Lina Sample')
  await button(page, 'Retry HubSpot log only').click()
  await expect(dialog).toContainText('No new email was sent.')
  expect(mail).toEqual([{ action: 'retryLog', ...contact }])
  expect([lookups, drafts, unexpected]).toEqual([[], [], []])
})
