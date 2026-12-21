import { useEffect, useState } from 'react'
import { tabReviews } from '@/lib/channel-review'
import { reviewTaskNote } from '@/lib/prep-eligibility'
import { hasWorkContact } from '@/lib/work-contact'
import type { WorkspaceTask } from '@/lib/workspace-task-types'
import type { WorkSession } from './Gate'

type Match = {
  source: WorkspaceTask
  status: string
  linked?: WorkspaceTask
}

const messages = {
  ambiguous: 'Multiple possible companies · Contact only',
  unverified: 'No verified company match · Contact only',
  unavailable: 'Company lookup unavailable · Contact only',
  conflict: 'Company details conflict · No automatic link',
  deferred: 'Company check deferred · Contact only',
}

function eligible(session: WorkSession, task: WorkspaceTask) {
  return !session.preview && !session.guest && session.actor !== 'demo' &&
    (session.actor === session.owner || session.actor === 'manager') && task.owner === session.owner &&
    task.contactOnly && hasWorkContact(task) && !!(task.email || task.domain || task.company) &&
    task.doNotContact === false && !task.workspaceStop && !task.mailReceipt &&
    !task.trials?.replied && !task.trials?.wrong && !task.trials?.exhausted && !task.trials?.evidenceUnavailable &&
    ['NOT_STARTED', 'IN_PROGRESS', 'WAITING', 'DEFERRED'].includes(task.status) &&
    !reviewTaskNote(task) && !tabReviews(task, session.actor === 'manager' ? 'live' : undefined).length
}

async function resolve(session: WorkSession, source: WorkspaceTask): Promise<Match> {
  const unavailable = { source, status: messages.unavailable }
  try {
    const res = await fetch('/api/workspace/resolve-company', {
      method: 'POST',
      headers: { ...session.headers, 'Content-Type': 'application/json' },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(58000),
      // HubSpot supplies all matching evidence. Never submit a guessed company.
      body: JSON.stringify({ taskId: source.id, contactId: source.contactId, companyId: '' }),
    })
    if (!res.ok) return unavailable
    const { state, task }: { state: 'linked' | keyof typeof messages; task?: WorkspaceTask } = await res.json()
    if (state !== 'linked') return Object.hasOwn(messages, state) ? { source, status: messages[state] } : unavailable
    if (!task?.companyId || !hasWorkContact(task) || task.id !== source.id ||
        task.owner !== source.owner || task.contactId !== source.contactId) return unavailable
    return { source, linked: task, status: 'Company linked in HubSpot' }
  } catch {
    return unavailable
  }
}

// One check per actively selected queue record. Keep a pending lookup alive
// across editor transitions, but never apply its response to a refreshed row.
export function useCompanyMatch(session: WorkSession, task: WorkspaceTask | undefined, selected: boolean) {
  const [matches] = useState(() => new WeakMap<WorkspaceTask, Match>())
  const [, render] = useState(0)
  const match = task && matches.get(task)
  useEffect(() => {
    if (!selected || !task || matches.has(task) || !eligible(session, task)) return
    let timer: number | undefined
    function schedule() {
      window.clearTimeout(timer)
      if (document.hidden) return
      timer = window.setTimeout(async () => {
        if (document.hidden || !task || matches.has(task) || !eligible(session, task)) return
        matches.set(task, { source: task, status: 'Checking company in HubSpot…' })
        render(n => n + 1)
        const result = await resolve(session, task)
        matches.set(task, result)
        if (result.linked) matches.set(result.linked, result)
        render(n => n + 1)
      }, 350)
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [session, task, selected, matches, match])
  return match
}
