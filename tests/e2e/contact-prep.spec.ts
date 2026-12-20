import { expect, test, type Page, type Route } from '@playwright/test'
import { invitation } from '../../src/lib/outreach-copy'

const example = {
  id: '301', contactId: '421', companyId: '513', insights: true, owner: 'marita',
  firstName: 'Lina', lastName: 'Sample', title: 'Hiring manager', company: 'Example Retail', domain: 'example.com',
  industry: 'Retail', country: 'Saudi Arabia', type: 'CALL', kind: 'new', status: 'NOT_STARTED',
  subject: 'Call Lina', context: 'Ask about the two new branches and the opening dates.',
  priority: 'MEDIUM', lastContacted: '', email: 'example@example.invalid', phone: '+966500000001',
  linkedin: 'https://www.linkedin.com/in/lina-sample', doNotContact: false, whatsappOptIn: true, emailOptOut: false,
}
const pack = {
  draft: {
    call: 'How are you recruiting for both branches?',
    subject: 'Two branches, one hiring team',
    email: 'Who coordinates interviews across the two new branches?',
    linkedin: 'Do both branches share a shortlist?',
    whatsapp: 'Which branch will open first?',
  },
  brief: {
    hook: 'Two teams are staffing new stores.',
    question: 'How are interviews shared?',
    basis: 'Company announcement and HubSpot task.',
  },
  newsStatus: 'found', angle: 0, angleCount: 3,
  source: { title: 'New locations', url: 'https://example.com/news/new-stores', date: '2026-12-15', publisher: 'company' },
}

async function worklist(page: Page, draft: (route: Route, index: number) => Promise<void>, width = 1440) {
  const posts: {path: string; data: unknown}[] = []
  const tasks = [
    example,
    {...example, id: '302', contactId: '422', companyId: '514', firstName: 'Nora', company: 'Example Clinic',
      subject: 'Call Nora', context: 'Discuss clinical hiring.'},
    {...example, id: '303', contactId: '423', firstName: 'Omar', doNotContact: true},
    {...example, id: '304', contactId: '424', firstName: 'Amal', context: 'Do not contact until the issue is resolved.'},
  ].map(t => ({...t, due: new Date(Date.now() - 60000).toISOString()}))
  await page.route('**/api/**', async route => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    if (req.method() !== 'GET') posts.push({ path, data: req.postDataJSON() })
    if (path.endsWith('/session')) return route.fulfill({json: {actor: 'marita', demo: false, ai: true, autoPrep: true}})
    if (path.endsWith('/tasks')) return route.fulfill({json: {owner: 'marita', after: null, tasks, total: tasks.length}})
    if (path.endsWith('/draft')) return draft(route, posts.length)
    return route.fulfill({status: 503, json: {}})
  })
  await page.setViewportSize({width, height: 900})
  await page.goto('/worklist')
  const view = (name: string) => page.getByRole('button', {name: 'View ' + name + ' Sample', exact: true})
  const dialog = page.getByRole('dialog', {name: /Outreach for/})
  const brief = page.getByRole('region', {name: 'Contact brief'})
  await expect(view('Lina')).toBeVisible()
  return { posts, view, dialog, brief }
}

test('explicit selection prepares one complete pack, with task evidence, a source and language reuse', async ({page}) => {
  const { posts, view, brief, dialog } = await worklist(page, route => route.fulfill({json:
    route.request().postDataJSON().lang === 'ar'
      ? {...pack, draft: {...pack.draft, call: 'كيف تنسّقون المقابلات للفرعين؟'}}
      : pack,
  }))
  await page.waitForTimeout(850)
  expect(posts).toHaveLength(0)
  await view('Lina').click()
  await expect(brief).not.toContainText(example.context)
  await expect(brief).toContainText(pack.brief.hook)
  await expect(brief).toContainText(pack.source.date)
  await expect(brief.getByRole('link', {name: /New locations/})).toHaveAttribute('href', pack.source.url)
  await expect(brief).toContainText(pack.draft.call)
  await page.getByRole('button', {name: 'Choose Email', exact:true}).click()
  await expect(brief).toContainText(pack.draft.subject)
  await page.getByRole('button', {name: 'Choose Call', exact:true}).click()
  await page.getByRole('button', {name: 'Start call', exact:true}).click()
  const draft = dialog.getByLabel('Draft', {exact:true})
  await expect(draft).toHaveValue(pack.draft.call)
  for (const [name, text] of [['Email', pack.draft.email], ['WhatsApp', pack.draft.whatsapp], ['LinkedIn', pack.draft.linkedin]]) {
    await dialog.getByRole('button', {name, exact:true}).click()
    await expect(draft).toHaveValue(text)
    if (name === 'Email') await expect(dialog.getByLabel('Subject', {exact:true})).toHaveValue(pack.draft.subject)
  }
  expect(posts).toEqual([{path: '/api/workspace/draft', data:{taskId: '301', lang:'en', research:true, prepare:true, angle:0}}])
  await dialog.getByRole('button', {name:'Call', exact:true}).click()
  await dialog.getByRole('button', {name:'العربية'}).click()
  await expect(draft).toHaveValue('كيف تنسّقون المقابلات للفرعين؟')
  await dialog.getByRole('button', {name:'English'}).click()
  await expect(draft).toHaveValue(pack.draft.call)
  expect(posts).toHaveLength(2)
})

test('prepared drafts start with the meeting ask and change closing locally without overwriting edits', async ({page}) => {
  const meeting = 'One candidate is on two lists. '+invitation(example,'en','whatsapp')
  const { posts, view, dialog } = await worklist(page, route => route.fulfill({json:{...pack,draft:{...pack.draft,whatsapp:meeting}}}))
  await view('Lina').click()
  await page.getByRole('button', {name:'Start call', exact:true}).click()
  await dialog.getByRole('button',{name:'WhatsApp',exact:true}).click()
  const draft = dialog.getByLabel('Draft', {exact:true})
  await expect(draft).toHaveValue(meeting)
  await dialog.getByRole('button',{name:'Reply',exact:true}).click()
  await expect(draft).not.toHaveValue(meeting)
  await dialog.getByRole('button',{name:'Meet · 10 min',exact:true}).click()
  await expect(draft).toHaveValue(meeting)
  await draft.fill('A personal note')
  await expect(dialog.getByRole('group',{name:'Closing question'})).toHaveCount(0)
  expect(posts).toHaveLength(1)
})

test('an in-flight preparation never replaces typed text and applying it requires explicit confirmation', async ({page}) => {
  let resolve!: () => void
  const wait = new Promise<void>(finish => { resolve = finish })
  const { posts, view, dialog } = await worklist(page, async route => {
    await wait
    await route.fulfill({json:pack})
  })
  await view('Lina').click()
  await page.getByRole('button', {name: 'Start call', exact:true}).click()
  const draft = dialog.getByLabel('Draft', {exact:true})
  await draft.fill('My own opener')
  await expect.poll(() => posts.length).toBe(1)
  resolve()
  await expect(dialog).toContainText('Kept your current draft.')
  await expect(draft).toHaveValue('My own opener')
  await dialog.getByRole('button',{name:'Review prepared drafts'}).click()
  await expect(draft).toHaveValue('My own opener')
  await dialog.getByRole('button',{name:'Replace drafts'}).click()
  await expect(draft).toHaveValue(pack.draft.call)
  expect(posts).toHaveLength(1)
})

test('manual retry on mobile and monthly fallback remain usable without sending or looping', async ({page}) => {
  const { posts, brief, view } = await worklist(page, (route, index) => index === 1
    ? route.fulfill({status:503, json:{}})
    : route.fulfill({json:{draft:pack.draft,local:true,fallbackReason:'budget'}}), 390)
  await view('Lina').click()
  await expect(brief).toContainText('Preparation unavailable')
  await brief.getByRole('button',{name:'Retry preparation'}).click()
  await expect(brief).toContainText('Monthly AI budget reached')
  await expect(brief).toContainText(pack.draft.call)
  await expect(brief.getByRole('button',{name:'Retry preparation'})).toHaveCount(0)
  expect(await brief.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  expect(posts).toHaveLength(2)
})

test('no automatic calls for restricted people or during pause, and only the selected contact is prepared', async ({page}) => {
  const { posts, brief, view } = await worklist(page, route => route.fulfill({json: pack}))
  await view('Omar').click()
  await expect(brief).toHaveCount(0)
  await view('Amal').click()
  await expect(page.getByText('Review the contact restriction or wrong number before continuing.')).toBeVisible()
  await expect(page.getByText('Do not contact until the issue is resolved.', {exact:true})).toBeHidden()
  await page.getByRole('button', {name:'Write a note', exact:true}).click()
  await expect(page.getByLabel('HubSpot note')).toBeFocused()
  await page.keyboard.type('Check the restriction before outreach')
  await expect(page.getByLabel('HubSpot note')).toHaveValue('Check the restriction before outreach')
  await expect(brief).toHaveCount(0)
  await page.waitForTimeout(800)
  await view('Lina').click()
  await brief.getByRole('button', {name:'Pause automatic preparation'}).click()
  await view('Nora').click()
  await expect(brief).toContainText('Auto prep paused')
  await page.waitForTimeout(800)
  expect(posts).toHaveLength(0)
  await brief.getByRole('button', {name:'Resume automatic preparation'}).click()
  await expect(brief).toContainText('AI drafts ready')
  expect(posts).toHaveLength(1)
  expect(posts[0].data).toMatchObject({taskId:'302'})
})
