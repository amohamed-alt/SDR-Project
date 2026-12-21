'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, LoaderCircle, Pause, Play, Sparkles } from 'lucide-react'
import { replyDraft, type ReplyQuestions } from '@/lib/draft-asks'
import type { Channel, DraftSet, OutreachLanguage } from '@/lib/outreach-copy'
import { privateBriefText } from '@/lib/private-brief'
import { publicAtsLink } from '@/lib/workspace-ats-fields'
import type { PersonalizeEvidence } from '@/lib/personalize-evidence'
import type { NewsResult } from '@/lib/workspace-news'
import type { WorkspaceTask } from '@/lib/workspace-task-types'
import type { WorkSession } from './Gate'
import s from './ContactPrep.module.css'

export type Generation = Partial<NewsResult> & {
  companyResolution?: { name: string; domain: string; state: string; researchDomain?: string }
  opportunity?: string
  intelligence?: PersonalizeEvidence & { news: NewsResult }
  draft: DraftSet
  questions?: ReplyQuestions
  local?: boolean
  cached?: boolean
  localChannels?: Channel[]
  newsChannels?: Channel[]
  angle?: number
  angleCount?: number
  angleLabel?: string
  brief?: { hook: string; basis: string; question: string }
  fallbackReason?: 'limit' | 'validation' | 'unavailable' | 'budget'
}

export async function readGeneration(res: Response) {
  if (!res.ok) throw Error(res.status === 429 ? 'limit' : 'unavailable')
  const result = (await res.json()) as Generation
  if (!result.draft || !(['call', 'subject', 'email', 'whatsapp', 'linkedin'] as const).every(
    (k) => typeof result.draft[k] === 'string' && result.draft[k].trim(),
  )) throw Error('unavailable')
  return result
}

type Entry = { key: string; result?: Generation; error?: string; researchError?: boolean }
export type Prep = NonNullable<ReturnType<typeof useContactPrep>>

// Shared by the inspector and the outreach dialog. An implicit first row, a
// hidden tab and a quick pass through the list never trigger a paid request.
export function useContactPrep(session: WorkSession, task: WorkspaceTask | undefined, selected: boolean, automatic: boolean, linkedFrom?: WorkspaceTask) {
  const [lang, setLang] = useState<OutreachLanguage>('en')
  const [meeting, setMeeting] = useState(true)
  const [paused, setPaused] = useState(false)
  const [deferred, defer] = useState('')
  const inFlight = useRef('')
  const [entries, save] = useState<Entry[]>([])
  const id = task?.id
  const [requestKey, requestResearch] = useState('')
  // Keep the prepared pack through this exact verified transition only. New
  // requests still carry the current IDs. A fresh CRM snapshot gets a new key.
  const source = linkedFrom ?? task
  const keyFor = (language: OutreachLanguage) => task && source ? JSON.stringify([
    session.actor, session.owner, task.id, task.contactId, source.companyId, task.subject, task.context,
    task.firstName, task.lastName, task.title, task.email, source.company, source.domain, source.country, source.industry,
    task.lastContacted, task.trials, source.hiring, source.ats, source.recruiting, task.form, language,
  ]) : ''
  const key = keyFor(lang)
  const entry = entries.find((e) => e.key === key)
  const requested = !!key && requestKey === key
  const manual = requested && !entry?.result?.intelligence && !entry?.researchError
  const auto = automatic && !!key && selected && !paused && !entry && deferred !== key
  const pending = manual || auto
  const contactId = task?.contactId
  const companyId = task?.companyId
  const headers = session.headers
  useEffect(() => {
    if (!pending || !id) return
    const prior = entry?.result
    const request = new AbortController()
    const retain = (v: Entry) => {
      if (request.signal.aborted) return
      if (manual) requestResearch('')
      save((prev) => [v, ...prev.filter((e) => e.key !== key)].slice(0, 4))
    }
    let started = false
    let timer: number | undefined
    async function prepare() {
      if (document.hidden || request.signal.aborted || started) return
      started = true
      inFlight.current = key
      try {
        const res = await fetch('/api/workspace/draft', {
          method: 'POST',
          cache: 'no-store',
          redirect: 'error',
          headers: { 'Content-Type': 'application/json', ...headers },
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(manual ? 58000 : 45000)]),
          body: JSON.stringify({
            taskId: id, lang, research: true, angle: 0,
            ...(manual ? { personalize: true, contactId, companyId } : { prepare: true }),
          }),
        })
        const result = await readGeneration(res)
        if (manual && !result.intelligence) throw Error('incomplete')
        retain({ key, result })
      } catch (err) {
        retain({ key, researchError: manual, result: prior, error: err instanceof Error && err.message === 'limit'
          ? 'AI allowance reached. Templates are available.'
          : 'Preparation unavailable. Review the task or use a template.' })
      }
    }
    const schedule = () => {
      window.clearTimeout(timer)
      if (!document.hidden && !started) timer = window.setTimeout(prepare, manual ? 0 : 650)
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    return () => {
      inFlight.current = ''
      document.removeEventListener('visibilitychange', schedule)
      window.clearTimeout(timer)
      request.abort()
    }
  }, [headers, id, key, lang, pending, manual, contactId, companyId, entry?.result])

  if (!id || !task) return
  const result = entry?.result
  const reply = result && replyDraft(task, lang, result.draft, result.questions)
  return {
    id, lang, setLang, paused, setPaused, pending, result, meeting, setMeeting, reply, error: entry?.error,
    active: automatic || !!result || pending || !!entry?.error,
    research: (language: OutreachLanguage = lang, refresh = false) => {
      const target = keyFor(language)
      setLang(language)
      setMeeting(true)
      if (!refresh && entries.some(e => e.key === target && e.result?.intelligence)) {
        requestResearch('')
        return
      }
      requestResearch(target)
      save(prev => prev.map(e => e.key === target && (e.researchError || refresh)
        ? { key: e.key, result: e.result && { ...e.result, intelligence: undefined } }
        : e))
    },
    draft: result && { source: result, text: meeting || !reply ? result.draft : reply },
    // Don't launch a delayed paid request mid-call. A pack that has
    // already started can still supply the other channels.
    dialing: () => { if (pending && inFlight.current !== key) defer(key) },
    retry: () => {
      defer('')
      save((prev) => prev.filter((e) => e.key !== key))
    },
  }
}

function draftStatus(result: Generation) {
  if (result.fallbackReason === 'budget') return 'Monthly AI budget reached · templates'
  if (result.local) return result.fallbackReason === 'limit' ? 'AI limit · templates' : 'Local drafts'
  if (result.localChannels?.length || result.newsChannels?.length) return 'Mixed drafts · review'
  return result.cached ? 'Saved AI drafts' : 'AI drafts ready'
}

export function ContactBrief({ task, prep, choose, compact, source, channel }: {
  task: WorkspaceTask
  prep: Prep
  choose?: () => void
  compact?: boolean
  source?: Generation
  channel?: Channel
}) {
  const result = source || prep.result
  const brief = result?.brief
  const news = result?.source
  const url = news && publicAtsLink(news.url)
  const note = compact ? task.context?.trim() : undefined
  const status = prep.pending ? 'Checking company & drafts…' : result ? draftStatus(result)
    : prep.error ? 'Check preparation' : prep.paused ? 'Auto prep paused' : 'Contact brief'
  const retry = !!prep.error || (result?.local && result.fallbackReason === 'unavailable')
  const hook = brief?.hook || result?.angleLabel
  const draft = prep.draft?.text
  const preview = channel && draft && !privateBriefText(draft[channel]) &&
    (channel !== 'email' || !privateBriefText(draft.subject)) ? draft[channel] : ''
  return (
    <section className={s.card} aria-label="Contact brief">
      <div className={s.header}>
        <strong role="status">
          {prep.pending ? <LoaderCircle size={15} className={s.spin}/> : <Sparkles size={15}/>}
          {status}
        </strong>
        {!compact && <button type="button" onClick={() => {
          prep.setLang(prep.lang === 'en' ? 'ar' : 'en')
          choose?.()
        }}>{prep.lang === 'en' ? 'العربية' : 'English'}</button>}
        <button type="button"
          aria-label={prep.paused ? 'Resume automatic preparation' : 'Pause automatic preparation'}
          title={prep.paused ? 'Resume for this worklist' : 'Pause automatic preparation in this worklist'}
          onClick={() => {
            prep.setPaused(!prep.paused)
            if (prep.paused) choose?.()
          }}>
          {prep.paused ? <Play size={14}/> : <Pause size={14}/>}
        </button>
      </div>
      {!!note && <details className={s.body}>
        <summary><span>Task note</span><bdi dir="auto">{note}</bdi></summary>
        <p dir="auto">{note}</p>
      </details>}
      {hook && <p className={s.hook} dir="auto">{hook}</p>}
      {brief?.question && !compact && !preview && <p dir="auto">{brief.question}</p>}
      {brief?.basis && <small dir="auto">{brief.basis}</small>}
      {result?.companyResolution?.researchDomain && <small>
        Possible site · <bdi>{result.companyResolution.researchDomain}</bdi> · Verify before use
      </small>}
      {news && url && <a href={url} target="_blank" rel="noreferrer">
        <ArrowUpRight size={13}/><span dir="auto">{news.title}</span> · {news.date}
      </a>}
      {!url && result?.newsReason && <small>{result.newsReason}</small>}
      {preview && <details key={channel} data-email={channel === 'email' ? '' : undefined} className={s.preview}>
        <summary>
          <span>{channel === 'call' ? 'Call opener' : channel === 'email' ? 'Email subject' : channel === 'linkedin' ? 'LinkedIn draft' : 'WhatsApp draft'}</span>
          <bdi dir="auto">{channel === 'email' ? draft?.subject : preview}</bdi>
        </summary>
        <p dir="auto">{preview}</p>
      </details>}
      {prep.error && <small>{prep.error}</small>}
      {!prep.paused && !prep.pending && (retry || (!result && choose)) && (
        <button type="button" className={s.action} onClick={() => { prep.retry(); choose?.() }}>
          {retry ? 'Retry preparation' : 'Prepare all drafts'}
        </button>
      )}
    </section>
  )
}
