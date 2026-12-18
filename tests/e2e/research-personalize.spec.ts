import { expect, test } from '@playwright/test'

const task = {
  id: '301', contactId: '421', companyId: '513', insights: true, owner: 'marita', ats: {linked:true},
  firstName: 'Lina', lastName: 'Sample', title: 'Hiring manager', company: 'Example Retail', domain: 'example.com',
  country: 'Saudi Arabia', type: 'CALL', kind: 'new', status: 'NOT_STARTED', subject: 'Call Lina',
  priority: 'MEDIUM', lastContacted: '', email: 'lina@example.invalid', phone: '+966500000001',
  linkedin: 'https://www.linkedin.com/in/lina-sample', doNotContact: false, whatsappOptIn: true, emailOptOut: false,
}
const draft = {
  call: 'What needs to happen before your stores open?',
  subject: 'Staffing two new stores',
  email: 'How do you schedule interviews across both locations?',
  linkedin: 'Which roles do both locations share?',
  whatsapp: 'Who checks the final shortlist for each store?',
}
const source = {
  title: 'Two new locations', url: 'https://example.com/news/new-stores', date: '2026-12-15',
  publisher: 'company', kind: 'expansion',
}
const ats = {
  status: 'verified', vendor: 'Workday', careerUrl: 'https://example.com/careers',
  evidenceUrl: 'https://example.com/careers/apply', reason: 'Employer application portal',
}
const job = { title: 'Store manager', url: 'https://example.com/jobs/9', postedAt: '2026-12-16', location: 'Riyadh' }
const news = { source, newsStatus: 'found' }
const jobs = {
  status: 'verified', checkedAt: '2026-12-18T08:00:00Z', sourceUrl: ats.careerUrl,
  activeJobs: 1, items: [job], reason: 'One listing verified',
}

for (const [role, width] of [['marita', 1440], ['manager', 390]] as const) {
  test(`one research request prepares evidence and all channels for ${role} at ${width}px without sending`, async ({ page }) => {
    const preview = role === 'manager'
    const requests: unknown[] = []
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await page.setViewportSize({ width, height: 900 })
    await page.context().route('**/api/**', route => {
      const req = route.request()
      const path = new URL(req.url()).pathname
      const send = (json: unknown) => route.fulfill({ json })
      if (req.method() !== 'GET') {
        requests.push({
          path, method: req.method(), body: req.postDataJSON(),
          owner: req.headers()['x-workspace-owner'], mode: req.headers()['x-workspace-mode'],
        })
        if (path === '/api/workspace/draft') return send({ ...news, draft, intelligence: { ats, jobs, news } })
        return route.abort()
      }
      if (path.endsWith('/session')) return send({
        actor: role, managerName: preview ? 'Abdullah' : undefined, ai: true, autoPrep: false, demo: false,
      })
      if (path.endsWith('/tasks')) return send({
        owner: task.owner, after: null, total: 1, tasks: [{ ...task, due: new Date(Date.now() - 60000).toISOString() }],
      })
      if (path.endsWith('/requests')) return send({ items: [] })
      return route.fulfill({ status: 503, json: {} })
    })
    await page.goto('/worklist?rep=marita')
    if (preview) await button('Preview without writes').click()
    await button('View Lina Sample').click()
    expect(requests).toEqual([])
    await button('Research & Personalize').click()
    const dialog = page.getByRole('dialog', { name: 'Research & Personalize', exact: true })
    await expect(dialog).toBeVisible()
    for (const text of [ats.vendor, source.title, job.title, ...Object.values(draft)]) {
      await expect(dialog).toContainText(text)
    }
    for (const url of [ats.careerUrl, job.url, source.url]) {
      await expect(dialog.locator('a[href="' + url + '"]').first()).toBeVisible()
    }
    await page.evaluate(()=>document.fonts.ready)
    expect(await dialog.evaluate(el=>el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    if (process.env.RESEARCH_IMAGE) await page.screenshot({path:process.env.RESEARCH_IMAGE+'-'+width+'.png',animations:'disabled'})
    await expect(dialog.getByRole('button', { name: /^(send|dial|log|mark done)\b/i })).toHaveCount(0)
    await button('Close research').click()
    await button('View research').click()
    await expect(dialog).toContainText(draft.email)
    await button('Close research').click()
    await button('Choose Email').click()
    await button('Write email').click()
    const outreach = page.getByRole('dialog', { name: /Outreach for/ })
    await expect(outreach.getByLabel('Subject', { exact: true })).toHaveValue(draft.subject)
    await expect(outreach.getByLabel('Draft', { exact: true })).toHaveValue(draft.email)
    expect(page.context().pages()).toHaveLength(1)
    expect(requests).toEqual([{
      path: '/api/workspace/draft', method: 'POST',
      body: { taskId: task.id, contactId: task.contactId, companyId: task.companyId, lang: 'en', research: true, personalize: true, angle: 0 },
      owner: preview ? task.owner : undefined, mode: preview ? 'simulate' : undefined,
    }])
  })
}
