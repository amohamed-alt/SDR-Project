import { SDR_OWNERS, type SdrKey } from './sdr-owners'
import type { WorkspaceScope } from './workspace-task-types'

type Entry = {
  rep?: SdrKey
  signin?: SdrKey | 'manager'
  scope?: WorkspaceScope
  gmail?: 'connected' | 'denied' | 'error'
}

// These are navigation hints only. Gate checks the current session and mode.
export function worklistHref({ rep, signin, scope, gmail }: Entry) {
  const query = new URLSearchParams()
  if (rep) query.set('rep', rep)
  if (scope) query.set('scope', scope)
  if (signin) query.set('signin', signin)
  if (gmail) query.set('gmail', gmail)
  return query.size ? '/worklist?' + query : '/worklist'
}

export function isRep(value: unknown): value is SdrKey {
  return typeof value === 'string' && Object.hasOwn(SDR_OWNERS, value)
}

export function workspaceDestination(params: Record<string, string | string[] | undefined>) {
  const { rep, signin, scope, gmail } = params
  const url = new URL(
    worklistHref({
      rep: isRep(rep) ? rep : isRep(signin) ? signin : isRep(params.acq) ? params.acq : undefined,
      signin: signin === 'manager' || isRep(signin) ? signin : undefined,
      scope: scope === 'overdue' || scope === 'today' || scope === 'all' ? scope : undefined,
      gmail: gmail === 'connected' || gmail === 'denied' || gmail === 'error' ? gmail : undefined,
    }),
    'https://workspace.invalid',
  )
  const query = url.searchParams
  if (params.team === 'usage') query.set('team', 'usage')
  for (const key of ['calendar', 'reader', 'login', 'guest']) {
    const value = params[key]
    if (typeof value === 'string' && /^(connected|denied|error|success|expired)$/.test(value))
      query.set(key, value)
  }
  for (const key of ['from', 'to']) {
    const value = params[key]
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)))
      query.set(key, value)
  }
  if (typeof params.task === 'string' && /^[1-9]\d{0,19}$/.test(params.task)) query.set('task', params.task)
  return url.pathname + url.search
}
