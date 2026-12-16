import test from 'node:test'
import assert from 'node:assert/strict'
import { reviewMessage } from '../src/lib/message-review.ts'
import { templates } from '../src/lib/outreach-copy.ts'
import { caseIds } from '../src/lib/conversation-examples.ts'
import { exampleDraft } from '../src/lib/example-draft.ts'
import { replyDraft } from '../src/lib/draft-asks.ts'

test('Worklist drafts surface the opening and one buyer question across channels and markets', () => {
  for (const [country, lang] of [['AE', 'en'], ['EG', 'ar'], ['SA', 'ar'], ['QA', 'ar']]) {
    for (const owner of ['marita', 'daniel']) {
      const task = { owner, country, firstName: 'Dr. Sara', sector: 'sports' }
      for (const id of [undefined, ...caseIds]) {
        const base = id ? exampleDraft(task, id, lang) : templates(task, lang)
        const draft = replyDraft(task, lang, base, undefined, id)
        for (const channel of ['email', 'whatsapp', 'linkedin']) {
          const body = draft[channel]
          const { opener, ask, warnings } = reviewMessage(channel, body, draft.subject, lang)
          assert.deepEqual(warnings, [], body)
          assert.ok(opener && body.includes(opener), body)
          assert.doesNotMatch(opener, /^(?:Hi\b|السلام|هلا|أهل|مرحب|معك |أنا |(?:Daniel|Marita) (?:from|here))/u)
          assert.match(ask, /[?؟]$/u, body)
          assert.ok(body.split('\n\n').at(channel === 'email' ? -2 : -1).endsWith(ask), body)
        }
      }
    }
  }
})

test('quoted samples, query strings, dates and addresses do not count as requests or links', () => {
  const body = 'Hi Noor,\r\n\r\nThe interview was on 16.12.2026.\r\n“Would you accept?”\r\nSee https://example.org/note?v=2.\r\nWould you ask “Why?” at 10:30?\r\n\r\nRegards,\r\nMaya <m.s@example.org>'
  assert.deepEqual(reviewMessage('email', body, 'The interview note', 'en'), {
    opener: 'The interview was on 16.12.2026.',
    ask: 'Would you ask “Why?” at 10:30?',
    warnings: [],
  })
})

test('a draft edit changes the ask and ignores hidden email fields on chat channels', () => {
  for (const channel of ['linkedin', 'whatsapp']) {
    const before = 'هلا سارة، معك ماريتا من تالنتيرا. الملاحظة فيها «متى يتابع؟».'
    const hidden = 'RE: {{company}}!!!'
    const incomplete = reviewMessage(channel, before, hidden, 'ar')
    assert.equal(incomplete.opener, 'الملاحظة فيها «متى يتابع؟».')
    assert.equal(incomplete.ask, '')
    assert.match(incomplete.warnings.join(' '), /question|request/i)
    const ask = 'أرسل لك مثال؟'
    assert.deepEqual(reviewMessage(channel, before + ' ' + ask, hidden, 'ar'), {
      ...incomplete, ask, warnings: [],
    })
  }
})

test('requests without question marks and independent asks are recognized', () => {
  for (const [lang, offer, request] of [
    ['en', 'Would Friday work?', 'Please share a time.'],
    ['ar', 'يناسبك الخميس؟', 'أرسل لي الوقت المناسب.'],
  ]) {
    assert.deepEqual(reviewMessage('linkedin', request, '', lang), {
      opener: request, ask: request, warnings: [],
    })
    const edited = reviewMessage('whatsapp', offer + ' ' + request, '', lang)
    assert.equal(edited.ask, request)
    assert.match(edited.warnings.join(' '), /one (?:question|request)/i)
  }
})

test('email checks cover blank fields, unfinished placeholders and thread prefixes', () => {
  const empty = reviewMessage('email', ' ', '   ', 'en')
  assert.equal(empty.opener, '')
  assert.equal(empty.ask, '')
  assert.match(empty.warnings.join(' '), /subject/i)
  for (const field of ['{{first_name}}', '{{contact.firstname', '[Company]', '[اسم الشركة]']) {
    const result = reviewMessage('email', 'May I share a note?', 'Fwd: ' + field, 'en')
    assert.match(result.warnings.join(' '), /placeholder/i)
    assert.match(result.warnings.join(' '), /thread|forward/i)
  }
  assert.deepEqual(reviewMessage('email', 'Please reply by 17/12.', 'Regarding the interview', 'en').warnings, [])
})

test('repeated marks are one ask and pressure and extra links each get one suggestion', () => {
  for (const [lang, body] of [
    ['en', 'Hi {{name}}, last chance!!! Worth a look??'],
    ['ar', 'أهلاً [الاسم]، آخر فرصة!!! أرسل لك التفاصيل؟؟'],
  ]) {
    const result = reviewMessage('whatsapp', body + ' https://a.example www.b.example', '', lang)
    assert.equal(result.warnings.length, 4)
    for (const check of [/link/i, /punctuation/i, /pressure|urgency/i, /placeholder/i]) {
      assert.match(result.warnings.join(' '), check)
    }
  }
})

test('a pasted signature and earlier correspondence are outside the draft', () => {
  const ask = 'Could you confirm Thursday?'
  const email = [
    'Hello Dr. Noor,',
    ask,
    'Best regards,',
    'Maya',
    'Book a call at https://example.org/calendar',
    'https://example.org',
    'On Wednesday, 16 December, Noor wrote:',
    '> Would 10 work???',
  ].join('\n')
  assert.deepEqual(reviewMessage('email', email, 'Re: Thursday', 'en'), {
    opener: ask, ask, warnings: [],
  })
  assert.match(reviewMessage('email', ask, 'Re: Thursday', 'en').warnings.join(' '), /thread/i)
})

test('flag explicit urgency while preserving an example about an urgent order', () => {
  const copy = 'An urgent order comes in. Who reviews the plan?'
  assert.deepEqual(reviewMessage('email', copy, 'Interview decisions', 'en').warnings, [])
  for (const subject of ['URGENT: Interview decisions', 'عاجل!']) {
    assert.match(reviewMessage('email', copy, subject, 'en').warnings.join(' '), /pressure|urgency/i)
  }
  const empty = reviewMessage('email', 'Hi Noor,\n\nMarita\nTalentera', 'Interviews', 'en')
  assert.equal(empty.opener, '')
  assert.equal(empty.ask, '')
})
