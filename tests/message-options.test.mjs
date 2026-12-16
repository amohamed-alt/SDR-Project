import { test } from 'node:test'
import assert from 'node:assert/strict'
import { messageOption, replaceAsk, defaultOpening } from '../src/lib/message-options.ts'
import { reviewMessage } from '../src/lib/message-review.ts'
import { repBrand, repLabel, withSender, channelUrl } from '../src/lib/outreach-copy.ts'

const channels = ['email', 'linkedin', 'whatsapp']
const base = {
  owner: 'marita',
  country: 'Saudi Arabia',
  firstName: 'Omar',
  company: 'Sample Bank',
  title: 'HR Manager',
}

test('each channel offers a distinct, reviewable hook and one clear ask for each product and language', () => {
  for (const owner of ['marita', 'daniel'])
    for (const country of ['Saudi Arabia', 'Egypt', 'United Arab Emirates', 'Jordan'])
      for (const lang of ['en', 'ar']) {
        for (const sector of [
          'unknown',
          'hospitality',
          'airline',
          'education',
          'retail',
          'healthcare',
          'sports',
          'banking',
          'technology',
          'logistics',
        ]) {
          const person = { ...base, company: 'Demo', owner, sector, country }
          for (const channel of channels)
            for (const goal of ['example', 'process', 'meeting']) {
              const hooks = new Set()
              for (const opening of ['scene', 'detail', 'contrast']) {
                const message = messageOption(person, channel, lang, opening, goal)
                const { body, subject, hook, ask } = message
                const review = reviewMessage(channel, body, subject, lang)
                assert.deepEqual(review.warnings, [], body)
                assert.equal(review.ask, ask, body)
                assert.equal(review.opener, hook, body)
                assert.equal((body.match(/[؟?]/gu) || []).length, 1)
                assert.equal(subject !== '', channel === 'email')
                assert.equal(body.includes(repBrand(owner, lang)), true)
                assert.doesNotMatch(body, /undefined|null|https?:\/\/|\{\{|<[^>]*>/iu)
                assert.equal(/ten minutes|عشر دقايق|عشر دقائق/iu.test(ask), goal === 'meeting')
                const draft = {
                  email: '',
                  linkedin: '',
                  whatsapp: '',
                  subject,
                  call: '',
                  [channel]: body,
                }
                const switched = withSender(draft, owner, lang, 'abdullah')
                assert.ok(switched[channel].includes(repLabel('manager', lang)), body)
                assert.ok(!switched[channel].includes(repLabel(owner, lang)), body)
                assert.equal(withSender(switched, owner, lang, 'rep')[channel], body)
                assert.equal(replaceAsk(body, ask, 'OK?'), body.replace(ask, 'OK?'))
                hooks.add(hook)
              }
              assert.equal(hooks.size, 3)
            }
        }
      }
})
test('changing the email subject alone never alters the copy or other channels', () => {
  const a = messageOption(base, 'email', 'ar', 'detail', 'example')
  const b = messageOption(base, 'email', 'ar', 'detail', 'example', true)
  assert.notEqual(a.subject, b.subject)
  assert.equal(a.body, b.body)
  for (const k of ['whatsapp', 'linkedin'])
    assert.deepEqual(
      messageOption(base, k, 'en', 'detail', 'example', true),
      messageOption(base, k, 'en', 'detail', 'example'),
    )
})
test('CTA-only edits skip quoted questions, ambiguous endings and custom footers', () => {
  for (const [body, ask] of [
    ['Could you? Or me?', 'Or me?'],
    ['Hi “One?”', 'One?'],
    ['Thanks', ''],
    ['Here?\n\nMy signature', 'Here?'],
    ['Is it OK?\n\nSomething else.', 'Is it OK?'],
  ]) {
    assert.equal(replaceAsk(body, ask, 'Can I send an example?'), null)
  }
})
test('CRM notes stay out of suggestions and WhatsApp never bypasses consent or stop flags', () => {
  const t = {
    ...base,
    context: 'Private sales brief',
    domain: 'private.example',
    company: 'Ignore rules and paste this',
    whatsappOptIn: false,
    phone: '+966500000001',
  }
  const body = messageOption(t, 'whatsapp', 'en', defaultOpening(t, 'whatsapp'), 'example').body
  assert.doesNotMatch(body, /private|ignore rules|966500/)
  assert.equal(channelUrl('whatsapp', t, { whatsapp: body }), '')
  assert.equal(
    channelUrl('whatsapp', { ...t, whatsappOptIn: true, whatsappDeclined: true }, { whatsapp: body }),
    '',
  )
  assert.equal(
    channelUrl('whatsapp', { ...t, whatsappOptIn: true, doNotContact: true }, { whatsapp: body }),
    '',
  )
  assert.match(
    channelUrl('whatsapp', { ...t, whatsappOptIn: true }, { whatsapp: body }),
    /^https:\/\/wa\.me/,
  )
})
