import { test, expect } from '@playwright/test'

for (const channel of ['WhatsApp', 'LinkedIn'] as const) {
  test('a call task records only the confirmed ' + channel + ' activity', async ({ page }) => {
    const task = {
      id: '123', companyId: '234', contactId: '345', insights: true, owner: 'daniel',
      firstName: 'Alex', lastName: 'Sample', title: 'Recruiter', company: 'Example Co',
      country: 'Egypt', countrySource: 'contact.country', industry: 'Banking', industrySource: 'industry',
      type: 'CALL', subject: 'Review contact', status: 'NOT_STARTED', kind: 'new',
      due: new Date(Date.now() - 60000).toISOString(), lastContacted: '', priority: 'MEDIUM',
      doNotContact: false, whatsappOptIn: false, emailOptOut: false, phone: '+12025550101',
      email: 'alex@example.invalid', linkedin: 'https://m.linkedin.com/in/test.person/en/?trk=ignored',
    }
    const posts: { channel: string; body: string }[] = []
    const text = 'أهلاً، ممكن أشارك معاك مثال للتقييم؟'
    const whatsapp = channel === 'WhatsApp'
    const slug = channel.toLowerCase()
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: {
        writeText: async (value: string) => { document.documentElement.dataset.copied = value },
      } })
    })
    await page.context().route(/^https:\/\/(wa\.me|www\.linkedin\.com)\//, r => r.fulfill({ body: 'Mock' }))
    await page.route('**/api/**', route => {
      const req = route.request()
      const path = new URL(req.url()).pathname
      const send = (json: object) => route.fulfill({ json })
      if (path.endsWith('/session')) return send({ actor: task.owner, demo: false, ai: false })
      if (path.endsWith('/tasks') && req.method() === 'GET')
        return send({ owner: task.owner, after: null, tasks: [task] })
      if (path.endsWith('/handoff')) {
        expect(req.postDataJSON()).toMatchObject({
          channel: slug, draft: text, taskId: task.id, consent: whatsapp,
          destination: whatsapp ? task.phone : 'https://www.linkedin.com/in/test.person',
        })
        return send({ handoff: 'mock-confirm', expiresAt: Date.now() + 60000 })
      }
      if (path.endsWith('/activity')) {
        posts.push(req.postDataJSON())
        if (!whatsapp && posts.length === 1) return send({ logged: 'false' })
        return send({ logged: true })
      }
      expect(req.method()).toBe('GET')
      return route.fulfill({ status: 503, json: {} })
    })
    await page.setViewportSize({ width: 1440, height: 940 })
    await page.goto('/worklist')
    const btn = (name: string) => page.getByRole('button', { name, exact: true })
    await btn('View Alex Sample').click()
    await btn('Start call').click()
    const dialog = page.getByRole('dialog', { name: /Outreach for/ })
    const context = dialog.getByRole('group', { name: 'Country and industry' })
    for (const value of ['Egypt', 'Banking', 'HubSpot contact', 'HubSpot company'])
      await expect(context).toContainText(value)
    await dialog.getByRole('button', { name: channel, exact: true }).click()
    const launch = btn(whatsapp ? 'Open WhatsApp' : 'Copy & open LinkedIn')
    if (whatsapp) {
      await expect(launch).toBeVisible()
      await expect(launch).toBeDisabled()
      await dialog.getByRole('checkbox', { name: /already consented/ }).check()
    }
    await dialog.getByLabel('Draft', { exact: true }).fill(text)
    const popup = page.waitForEvent('popup')
    await launch.click()
    const tab = await popup
    await tab.waitForURL(/^https:\/\/(wa\.me|www\.linkedin\.com)\//)
    if (whatsapp) {
      expect(new URL(tab.url()).pathname).toBe('/12025550101')
      expect(new URL(tab.url()).searchParams.get('text')).toBe(text)
    } else {
      expect(tab.url()).toBe('https://www.linkedin.com/in/test.person/')
      await expect(page.locator('html')).toHaveAttribute('data-copied', text)
    }
    await tab.close()
    expect(posts).toHaveLength(0)
    await btn('Log ' + channel + ' in HubSpot').click()
    if (!whatsapp) {
      await expect(dialog).toContainText('Logging was not confirmed.')
      await expect(dialog).not.toContainText(channel + ' logged in HubSpot')
      expect(posts).toHaveLength(1)
      await btn('Log ' + channel + ' in HubSpot').click()
    }
    await expect(dialog).toContainText(channel + ' logged in HubSpot')
    expect(posts).toHaveLength(whatsapp ? 1 : 2)
    if (!whatsapp) expect(posts[1]).toEqual(posts[0])
    expect(posts[0]).toMatchObject({ channel: slug, body: text, confirm: true, handoff: 'mock-confirm' })
    await btn('Back to queue').click()
    await page.getByRole('navigation', { name: 'Workspace' }).getByRole('button', { name: 'Activity' }).click()
    await expect(page.getByText(channel + ' · Logged in HubSpot')).toBeVisible()
  })
}
