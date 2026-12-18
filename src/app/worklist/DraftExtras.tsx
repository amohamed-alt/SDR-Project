'use client'

import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { contactName, type Channel, type DraftSet, type OutreachLanguage } from '@/lib/outreach-copy'
import { localOpening } from '@/lib/local-opening'
import { sectorHook } from '@/lib/sector-hooks'
import { inferSector } from '@/lib/outreach-personal'
import { JobExcerpt } from '@/components/JobExcerpt'
import type { WorkspaceTask } from '@/lib/workspace-task-types'
import local from '@/components/ContactOpening.module.css'
import styles from '@/components/WorkspaceTools.module.css'

const names = { call: 'Call', email: 'Email', whatsapp: 'WhatsApp', linkedin: 'LinkedIn' }
type Detail = { name: string; opening: string }
const empty: Detail = { name: '', opening: '' }
function checkDetail(value: Detail, lang: OutreachLanguage) {
  const name = value.name.trim(),
    opening = value.opening.trim()
  const letters = lang === 'ar' ? /^[\u0621-\u064A\u064B-\u065F'’ -]+$/u : /^[\p{Script=Latin}\p{M}'’ -]+$/u
  const correctScript = (text: string) =>
    [...text].filter((c) => /\p{L}/u.test(c)).every((c) => letters.test(c))
  const nameError =
    name && (!letters.test(name) || !/\p{L}/u.test(name))
      ? 'Use the recipient’s first name in ' + (lang === 'ar' ? 'Arabic.' : 'English.')
      : ''
  const openingError =
    opening &&
    (!correctScript(opening) ||
      !/\p{L}/u.test(opening) ||
      /[@:/\\<>#\p{Cf}]|https?|www\.|[.。!?؟…].*\S/iu.test(opening) ||
      (opening.match(/\p{N}/gu)?.length ?? 0) > 4)
      ? 'Use one ' +
        (lang === 'ar' ? 'Arabic' : 'English') +
        ' sentence without links, phone numbers or email addresses.'
      : ''
  return { name: nameError ? '' : name, opening: openingError ? '' : opening, nameError, openingError }
}

// Keep local details out of generation requests. If the rep rewrites the
// greeting, preserve their exact text rather than adding a second greeting.
export function useDraftExtras(base: DraftSet, language: OutreachLanguage) {
  const [inputs, setInputs] = useState({ ar: empty, en: empty })
  const [manual, setManual] = useState<Partial<Record<string, string>>>({})
  const input = inputs[language]
  const detail = checkDetail(input, language)
  const draft = { ...base }
  const channels = ['call', 'email', 'linkedin', 'whatsapp'] as const
  for (const key of channels) {
    if (manual[language + key] !== base[key])
      draft[key] = localOpening(base[key], language, detail.name, detail.opening)
  }

  function unformat(key: Channel, value: string) {
    const formatted = draft[key],
      original = base[key]
    if (value === formatted) return original
    let suffix = 0
    while (
      suffix < Math.min(formatted.length, original.length) &&
      formatted.at(-1 - suffix) === original.at(-1 - suffix)
    )
      suffix++
    const prefix = formatted.slice(0, formatted.length - suffix)
    if (formatted !== original && value.startsWith(prefix))
      return original.slice(0, original.length - suffix) + value.slice(prefix.length)
    if (formatted !== original || manual[language + key] === original)
      setManual((prev) => ({ ...prev, [language + key]: value }))
    return value
  }
  function personalize(patch: Partial<Detail>) {
    setInputs((prev) => ({ ...prev, [language]: { ...prev[language], ...patch } }))
  }
  const personalized = Object.values(inputs).some((item) => !!(item.name || item.opening))
  return { input, detail, draft, personalize, unformat, manual, personalized }
}

type Props = {
  task: WorkspaceTask
  lang: OutreachLanguage
  step: Channel
  extras: ReturnType<typeof useDraftExtras>
  disabled: boolean
  edit: (key: keyof DraftSet, value: string) => void
}
export function DraftExtras({ task, lang: language, step, extras, disabled: busy, edit }: Props) {
  const { input, detail, personalize, manual, draft } = extras
  const [sector, chooseSector] = useState(inferSector(task))
  const hook = sectorHook(task, language, sector)
  return (
    <div className={local.extras}>
      <details className={local.fold}>
        <summary>
          Personalize
          {(detail.name || detail.opening) && (
            <span>Applied · {language === 'ar' ? 'Arabic' : 'English'}</span>
          )}
        </summary>
        <div className={local.fields}>
          <label>
            Recipient first name
            <input
              autoComplete="off"
              spellCheck={false}
              lang={language}
              dir={language === 'ar' ? 'rtl' : 'ltr'}
              aria-label="Recipient first name"
              maxLength={40}
              disabled={busy}
              value={input.name}
              placeholder={contactName(task.firstName || '', language)}
              aria-invalid={!!detail.nameError}
              onChange={(ev) => personalize({ name: ev.target.value })}
            />
          </label>
          <label>
            Personal opening
            <input
              autoComplete="off"
              spellCheck={false}
              lang={language}
              dir={language === 'ar' ? 'rtl' : 'ltr'}
              aria-label="Personal opening"
              maxLength={180}
              disabled={busy}
              value={input.opening}
              aria-invalid={!!detail.openingError}
              onChange={(ev) => personalize({ opening: ev.target.value })}
            />
          </label>
          <small>
            Use one detail you know. These fields stay in this task’s{' '}
            {language === 'ar' ? 'Arabic' : 'English'} drafts and are never sent to AI.
          </small>
          <JobExcerpt
            key={language}
            task={task}
            language={language}
            current={input.opening}
            disabled={busy}
            apply={(opening) => personalize({ opening })}
          />
          {(detail.nameError || detail.openingError) && (
            <small role="alert">{detail.nameError || detail.openingError}</small>
          )}
          {manual[language + step] === draft[step] && <small>Your edited opening is unchanged.</small>}
          {(input.name || input.opening) && (
            <button type="button" className={styles.light} disabled={busy} onClick={() => personalize(empty)}>
              Clear details
            </button>
          )}
        </div>
      </details>
      <details className={local.fold}>
        <summary>
          Industry hook · {hook?.proof?.name || 'choose an example'}
          <span>No AI credits</span>
        </summary>
        <div className={local.fields}>
          <label>
            Industry for this draft
            <select
              value={sector}
              disabled={busy}
              onChange={(e) => chooseSector(e.target.value as typeof sector)}
            >
              {!(
                task.owner === 'daniel'
                  ? ['healthcare', 'sports', 'education']
                  : ['healthcare', 'sports', 'banking', 'airline']
              ).includes(sector) && <option value={sector}>Choose a verified sector</option>}
              <option value="healthcare">Healthcare</option>
              <option value="sports">Sports</option>
              {task.owner === 'daniel' ? (
                <option value="education">Education</option>
              ) : (
                <>
                  <option value="banking">Banking</option>
                  <option value="airline">Aviation</option>
                </>
              )}
            </select>
          </label>
          {hook && (
            <>
              <p dir={language === 'ar' ? 'rtl' : 'ltr'} style={{ whiteSpace: 'pre-line' }}>
                {localOpening(hook.draft[step], language, detail.name, detail.opening)}
              </p>
              {hook.proof ? (
                <a href={hook.proof.url} target="_blank" rel="noreferrer">
                  {hook.proof.kind} · {hook.proof.name}
                  <ExternalLink size={14} />
                </a>
              ) : (
                <small>Example only · no customer endorsement</small>
              )}

              <button
                className={styles.secondary}
                disabled={busy}
                onClick={() => {
                  if (!window.confirm('Replace this channel’s draft with the selected example?')) return
                  edit(step, localOpening(hook.draft[step], language, detail.name, detail.opening))
                  if (step === 'email') edit('subject', hook.draft.subject)
                }}
              >
                Use for {names[step]}
              </button>
            </>
          )}
        </div>
      </details>
    </div>
  )
}
