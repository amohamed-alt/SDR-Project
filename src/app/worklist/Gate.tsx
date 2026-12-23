'use client'

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import Image from 'next/image'
import dynamic from 'next/dynamic'
import type { Area } from './Panels'
const Management = dynamic(() => import('./Panels').then((m) => m.Management), {
  ssr: false,
  loading: () => <p role="status">Opening workspace…</p>,
})
import { ArrowRight, Check, LoaderCircle, LogOut, ShieldCheck } from 'lucide-react'
import { SDR_OWNERS, type SdrKey } from '@/lib/sdr-owners'
import { repHeaders, type ManagerMode } from '@/lib/rep-view'
import { isRep, worklistHref } from '@/lib/worklist-entry'
import type { WorkspaceScope } from '@/lib/workspace-task-types'
import { usesWorkGoogle } from '@/components/TeamAccess'
import { TeamPulse } from '@/components/TeamPulse'
import styles from './Gate.module.css'

type Actor = SdrKey | 'manager'
type Destination = { rep?: SdrKey; scope?: WorkspaceScope; task?: string; team?: 'usage' }
export type Login = {
  access?: Record<Actor, boolean>
  googleReady?: boolean
  actor: Actor | null
  guestDomains?: ('bayt' | 'talentera')[]
  guestExpiresAt?: number
  teamPulse?: boolean
  autoPrep?: boolean
  picture?: string
  performanceOnly?: boolean
  managerName?: string
  googleExtra?: boolean
  googleViewer?: boolean
  googleTalentera?: boolean
  googleEvalufy?: boolean
  pinsPaused?: boolean
  ai: boolean
  demo: boolean
}
export type WorkSession = {
  actor: string
  guest?: boolean
  teamPulse?: boolean
  autoPrep?: boolean
  owner: string
  initialScope?: WorkspaceScope
  name: string
  picture?: string
  ai: boolean
  preview: boolean
  headers: Record<string, string>
  logout: () => void
  chooseOwner?: () => void
  manage?: (area: Area) => void
}

const url = '/api/workspace/session'
const reps = Object.values(SDR_OWNERS)
const names = [{ key: 'manager' as const, shortName: 'Manager', initials: 'M' }, ...reps]
const previewName = 'Abdullah Muhammed'
const previewSession: Login = { actor: null, ai: false, demo: true }
const authHeaders = { 'Content-Type': 'application/json' }
const returnKey = 'talentera/worklist/google-return'
const returnLifetime = 10 * 60 * 1000
const failedGuest = 'Simulation could not start. Choose your Bayt or Talentera work account and try again.'
const expiredGuest = 'Your 20-minute simulation ended. Sign in again to try another session.'

function single(params: URLSearchParams, key: string) {
  const values = params.getAll(key)
  return values.length === 1 ? values[0] : undefined
}

// Only navigation hints survive Google sign-in. The session always supplies the actor
// and Abdullah must choose a mode in this tab, even when returning from a live view.
function destination(params: URLSearchParams): Destination {
  const rep = single(params, 'rep')
  if (params.has('rep') && !isRep(rep)) return {}
  const scope = single(params, 'scope')
  const task = single(params, 'task')
  return {
    rep: isRep(rep) ? rep : undefined,
    scope: scope === 'today' || scope === 'overdue' || scope === 'all' ? scope : undefined,
    task: isRep(rep) && task && /^[1-9]\d{0,19}$/.test(task) ? task : undefined,
    team: single(params, 'team') === 'usage' ? 'usage' : undefined,
  }
}

function destinationUrl(target: Destination, manager: boolean, signin?: Actor) {
  const url = new URL(worklistHref({ rep: target.rep, scope: target.scope, signin }), window.location.origin)
  if (manager && target.team) url.searchParams.set('team', target.team)
  if (manager && target.rep && target.task) url.searchParams.set('task', target.task)
  return url
}

function rememberDestination(actor: Actor, target: Destination) {
  try {
    const params = destinationUrl(target, actor === 'manager', actor).searchParams
    params.set('expires', String(Date.now() + returnLifetime))
    window.sessionStorage.setItem(returnKey, params.toString())
  } catch {
    // Sign-in still works when tab storage is unavailable.
  }
}

function readDestination(params: URLSearchParams, actor: Login['actor']): Destination {
  const signin = single(params, 'signin')
  const login = single(params, 'login')
  if (login === 'success' || login === 'error') {
    try {
      const saved = new URLSearchParams(window.sessionStorage.getItem(returnKey) ?? '')
      window.sessionStorage.removeItem(returnKey)
      const remaining = Number(single(saved, 'expires')) - Date.now()
      if (
        !['rep', 'scope', 'task', 'team'].some((key) => params.has(key)) &&
        signin &&
        signin === single(saved, 'signin') &&
        (login === 'success' ? actor === signin : !actor) &&
        remaining > 0 &&
        remaining <= returnLifetime
      )
        return destination(saved)
    } catch {
      // Fall back to the link itself.
    }
  }
  return destination(params)
}

const isPreview = () =>
  process.env.NEXT_PUBLIC_WORKLIST_PREVIEW === '1' &&
  ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)

export default function Gate({ children }: { children: (session: WorkSession) => ReactNode }) {
  const [login, setLogin] = useState<Login>()
  const [local, setLocal] = useState(false)
  const [entered, setEntered] = useState(true)
  const [as, setAs] = useState<Actor>('manager')
  const [target, setTarget] = useState<Destination>({})
  const [gmail, setGmail] = useState('')
  const [owner, setOwner] = useState<SdrKey>()
  const [area, setArea] = useState<Area>()
  const [mode, setMode] = useState<ManagerMode>()
  const [practiceUntil, setPracticeUntil] = useState<number>()
  const returnToPerformance = useCallback(() => setPracticeUntil(undefined), [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const epoch = useRef(0)
  const changing = useRef(false)
  const lastActor = useRef<Login['actor']>(null)

  const apply = useCallback((state: Login, requested?: SdrKey) => {
    const reportsOnly = state.performanceOnly || state.managerName === 'Bassam'
    if (!isBassamViewer(state)) setPracticeUntil(undefined)
    if (lastActor.current !== state.actor || reportsOnly) {
      setMode(undefined)
      setArea(undefined)
      const manager = state.actor === 'manager' && state.managerName === 'Abdullah' && !reportsOnly
      setOwner(manager ? requested : undefined)
    }
    lastActor.current = state.actor
    setLogin((prev) => (prev && JSON.stringify(prev) === JSON.stringify(state) ? prev : state))
  }, [])

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const localPreview = isPreview()
    const params = new URLSearchParams(window.location.search)
    let first = true
    async function load() {
      if (localPreview) {
        await Promise.resolve()
        if (active) {
          setLocal(true)
          apply(previewSession)
        }
        return
      }
      const current = ++epoch.current
      try {
        const response = await fetch(url, { cache: 'no-store', signal: controller.signal })
        if (!response.ok) throw new Error()
        const state: Login = await response.json()
        if (!active || current !== epoch.current) return
        if (first) {
          const who = single(params, 'signin')
          const signin = who === 'manager' || isRep(who) ? who : undefined
          const requested = readDestination(params, state.actor)
          if (!requested.rep && requested.scope && isRep(who)) requested.rep = who
          setTarget(requested)
          setAs(signin ?? requested.rep ?? 'manager')
          if (single(params, 'login') === 'error')
            setError('Sign-in was cancelled or the Google account did not match. Please try again.')
          if (!state.actor && single(params, 'guest') === 'error') setError(failedGuest)
          if (!state.actor && single(params, 'guest') === 'expired') setError(expiredGuest)
          const result = single(params, 'gmail')
          if (state.actor && (!params.has('signin') || who === state.actor)) {
            if (result === 'connected')
              setGmail('Gmail connected. Return to the original tab to review your draft.')
            if (result === 'error' || result === 'denied')
              setError('Gmail was not connected. Choose the displayed account and allow sending.')
          }
          if (params.has('login') || params.has('gmail') || params.has('guest')) {
            const manager = state.actor
              ? state.actor === 'manager' && state.managerName === 'Abdullah' && !state.performanceOnly
              : signin === 'manager' && single(params, 'login') === 'error'
            const clean = destinationUrl(requested, manager, state.actor ? undefined : signin)
            window.history.replaceState(window.history.state, '', clean)
          }
          first = false
          apply(state, requested.rep)
        } else {
          if (state.actor !== lastActor.current) setGmail('')
          apply(state)
        }
      } catch {
        if (active && current === epoch.current) {
          setPracticeUntil(undefined)
          setLogin(undefined)
          setMode(undefined)
          setError('Could not verify this workspace session. Check the connection and retry.')
        }
      }
    }
    void load()
    const inspect = () => {
      if (!document.hidden && !localPreview && !changing.current) void load()
    }
    document.addEventListener('visibilitychange', inspect)
    const interval = window.setInterval(inspect, 120000)
    return () => {
      active = false
      controller.abort()
      clearInterval(interval)
      document.removeEventListener('visibilitychange', inspect)
    }
  }, [apply, retry])

  const change = useCallback(
    async (code: string) => {
      if (local || changing.current) return
      changing.current = true
      const current = ++epoch.current
      setError('')
      setBusy(true)
      try {
        const result = await fetch(url, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ action: 'login', actor: as, code }),
        })
        if (!result.ok) {
          if (result.status === 429) throw new Error('Too many attempts. Please wait five minutes.')
          throw new Error('Could not sign in. Check the selected account and code.')
        }
        const state: Login = await result.json()
        if (current === epoch.current) apply(state, target.rep)
      } catch (e) {
        if (current === epoch.current)
          setError(e instanceof Error ? e.message : 'Please check your connection.')
      } finally {
        changing.current = false
        setBusy(false)
      }
    },
    [local, as, apply, target.rep],
  )
  const logout = useCallback(async () => {
    if (local) {
      setEntered(false)
      return
    }
    try {
      const result = await fetch(login?.guestExpiresAt ? '/api/workspace/guest' : url, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ action: 'logout' }),
      })
      if (!result.ok) throw new Error()
      // Discard all in-memory worklist data, selections and unsaved drafts.
      window.location.replace('/worklist')
    } catch {
      setError('Could not sign out. Check your connection and try again.')
    }
  }, [local, login])
  const manage = useCallback((area: Area) => {
    setArea(area)
    setMode(undefined)
  }, [])
  const chooseOwner = useCallback(() => manage('Worklist'), [manage])
  const restricted = login?.performanceOnly || login?.managerName === 'Bassam'
  const bassam = isBassamViewer(login)
  const inPractice = bassam && practiceUntil !== undefined
  const session = useMemo<WorkSession | undefined>(() => {
    if (login?.guestExpiresAt || inPractice)
      return {
        actor: 'demo',
        owner: 'marita',
        name: inPractice ? 'Bassam' : 'Guest',
        preview: true,
        guest: true,
        headers: {},
        ai: false,
        logout,
      }
    if (local && entered)
      return {
        actor: 'demo',
        owner: 'marita',
        name: previewName,
        preview: true,
        headers: {},
        ai: false,
        logout,
      }
    if (!login?.actor || restricted || login.demo) return
    const actor = login.actor
    if (actor === 'manager') {
      if (login.managerName !== 'Abdullah' || !owner || !mode) return
      return {
        actor,
        teamPulse: login.teamPulse,
        autoPrep: mode === 'live' && login.autoPrep === true,
        owner,
        initialScope: owner === target.rep ? target.scope : undefined,
        name: previewName,
        picture: login.picture,
        ai: login.ai,
        preview: mode === 'simulate',
        headers: repHeaders(owner, mode),
        logout,
        chooseOwner,
        manage,
      }
    }
    if (!isRep(actor)) return
    return {
      actor,
      teamPulse: login.teamPulse,
      autoPrep: login.autoPrep === true,
      owner: actor,
      initialScope: !target.rep || actor === target.rep ? target.scope : undefined,
      name: SDR_OWNERS[actor].name,
      picture: login.picture,
      ai: login.ai,
      preview: false,
      headers: repHeaders(actor),
      logout,
    }
  }, [entered, local, login, mode, owner, restricted, inPractice, logout, chooseOwner, manage, target])

  const feedback = (error || gmail) && (
    <div className={`${styles.banner} ${error ? '' : styles.success}`} role={error ? 'alert' : 'status'}>
      {error || gmail}
      {login && <button onClick={() => (error ? setError('') : setGmail(''))}>Dismiss</button>}
    </div>
  )

  if (session)
    return (
      <>
        {feedback}
        {session.guest && login?.guestExpiresAt && (
          <GuestStrip expiresAt={login.guestExpiresAt} exit={logout} />
        )}
        {inPractice && (
          <GuestStrip expiresAt={practiceUntil} exit={returnToPerformance} backToPerformance />
        )}
        <Fragment key={session.actor + ':' + session.owner + ':' + session.preview}>
          {children(session)}
        </Fragment>
      </>
    )

  const manager = login?.actor === 'manager' && login.managerName === 'Abdullah'
  const google = usesWorkGoogle(as, login?.pinsPaused)
  const additionalGoogle = login?.pinsPaused && login.googleExtra && (as === 'zein' || as === 'ursula')
  const googleUrl = '/api/workspace/google?worklist=1&actor=' + as
  const remember = () => rememberDestination(as, target)
  const heading = local
    ? 'Local preview'
    : !login
      ? 'Checking your session'
      : restricted
        ? 'Performance access'
        : manager
          ? 'Choose a worklist'
          : 'Sign in to your worklist'
  const screen = (
    <div
      className={styles.frame}
      style={manager ? { minHeight: 0, padding: '8px 0', background: 'transparent' } : undefined}
    >
      <section className={styles.card}>
        <Image src="/talentera-logo-light.svg" width={146} height={40} alt="Talentera" priority unoptimized />
        <h1>{heading}</h1>
        {feedback}
        {!login ? (
          error ? (
            <button
              className={styles.primary}
              onClick={() => {
                setError('')
                setRetry((n) => n + 1)
              }}
            >
              Retry
            </button>
          ) : (
            <p role="status">
              <LoaderCircle className={styles.spin} size={19} />
              Connecting to your workspace…
            </p>
          )
        ) : local ? (
          <>
            <p>Sample tasks only. HubSpot writes are disabled.</p>
            <button className={styles.primary} onClick={() => setEntered(true)}>
              Open preview <ArrowRight size={16} />
            </button>
          </>
        ) : login.demo ? (
          <p>Worklist sign-in is unavailable on this demo server.</p>
        ) : manager ? (
          <>
            <p>Signed in as Abdullah. Select the rep whose tasks you want to review.</p>
            <div className={styles.people} role="group" aria-label="Select worklist">
              {reps.map((rep) => (
                <button key={rep.key} aria-pressed={owner === rep.key} onClick={() => setOwner(rep.key)}>
                  <b>{rep.initials}</b>
                  <span>
                    {rep.shortName}
                    <small>{rep.brand}</small>
                  </span>
                  {owner === rep.key && <Check size={16} />}
                </button>
              ))}
            </div>
            <button className={styles.light} disabled={!owner || busy} onClick={() => setMode('simulate')}>
              Preview without writes
            </button>
            <button className={styles.primary} disabled={!owner || busy} onClick={() => setMode('live')}>
              Open live worklist <ArrowRight size={17} />
            </button>
            <p className={styles.hint}>Live mode can update HubSpot on behalf of the selected rep.</p>
          </>
        ) : !login.actor ? (
          <>
            <p>Choose your workspace account to continue.</p>
            <div className={styles.accounts} role="group" aria-label="Workspace account">
              {names.map((rep) => (
                <button
                  aria-pressed={as === rep.key}
                  disabled={busy}
                  key={rep.key}
                  onClick={() => {
                    setAs(rep.key)
                    setError('')
                  }}
                >
                  {rep.shortName}
                </button>
              ))}
            </div>
            {(google || additionalGoogle) && (
              <>
                <a className={styles.primary} href={googleUrl} onClick={remember}>
                  <GoogleIcon />
                  {as === 'daniel' ? 'Continue with Bayt' : 'Continue with Google'}
                </a>
                {as === 'daniel' && login.googleTalentera && (
                  <a className={styles.light} href={googleUrl + '&account=talentera'} onClick={remember}>
                    Continue with Talentera
                  </a>
                )}
                {as === 'daniel' && login.googleEvalufy && (
                  <a className={styles.light} href={googleUrl + '&account=evalufy'} onClick={remember}>
                    Continue with Evalufy
                  </a>
                )}
                <p className={styles.hint}>
                  Use your primary Google email. Your profile photo appears when available.
                  {as === 'manager' && login.googleViewer && (
                    <span>Performance viewers can try SDR mode with sample tasks.</span>
                  )}
                  {as === 'daniel' && !login.googleEvalufy && (
                    <span>
                      {login.googleTalentera
                        ? 'Evalufy sign-in is unavailable. Use your Bayt or Talentera account.'
                        : 'Evalufy sign-in is unavailable. Use your Bayt account.'}
                    </span>
                  )}
                </p>
              </>
            )}
            {(!google || as === 'manager') && (
              <form
                key={as}
                onSubmit={(event) => {
                  event.preventDefault()
                  const form = event.currentTarget
                  const code = String(new FormData(form).get('code') ?? '').trim()
                  if (code && !busy) {
                    form.reset()
                    void change(code)
                  }
                }}
              >
                {google ? (
                  <details>
                    <summary>Manager recovery</summary>
                    <CodeField recovery busy={busy} manager />
                  </details>
                ) : (
                  <CodeField recovery={false} busy={busy} manager={as === 'manager'} />
                )}
              </form>
            )}
            {!!login.guestDomains?.length && (
              <details className={styles.guest} open={error === failedGuest || error === expiredGuest}>
                <summary>Try a 20-minute simulation</summary>
                <p>Practice with sample contacts. No calls, messages or CRM changes.</p>
                <div className={styles.guestLinks}>
                  {login.guestDomains.map((domain) => (
                    <a
                      key={domain}
                      className={styles.light}
                      href={'/api/workspace/guest/google?domain=' + domain}
                    >
                      <GoogleIcon />
                      {domain === 'bayt' ? 'Bayt' : 'Talentera'}
                    </a>
                  ))}
                </div>
                <p className={styles.hint}>
                  Guest access, active time and last visit are visible to the workspace administrator.
                </p>
              </details>
            )}
          </>
        ) : (
          <p>Unable to open this worklist. Sign out to use a different account.</p>
        )}
        {login?.actor && !manager && (
          <button className={styles.text} onClick={logout} disabled={busy}>
            <LogOut size={15} />
            Sign out
          </button>
        )}
        <footer>
          <ShieldCheck size={16} />
          Talentera SDR
        </footer>
      </section>
    </div>
  )
  if (login?.actor === 'manager' && (restricted || manager) && !login.demo) {
    return (
      <Management
        login={login}
        logout={logout}
        trySdr={bassam ? () => setPracticeUntil(Date.now() + 20 * 60_000) : undefined}
        initialArea={area}
        initialOwner={owner}
        open={(rep, scope) => {
          setOwner(rep)
          setTarget({ rep, scope })
        }}
      >
        {screen}
      </Management>
    )
  }
  return (
    <main>
      {login?.teamPulse && <TeamPulse area="Worklist" />}
      {screen}
    </main>
  )
}

function isBassamViewer(login?: Login) {
  return login?.actor === 'manager' && login.managerName === 'Bassam' && !login.demo && !login.guestExpiresAt
}

function GuestStrip({ expiresAt, exit, backToPerformance }: {
  expiresAt: number
  exit: () => void
  backToPerformance?: boolean
}) {
  const [minutes, setMinutes] = useState(() => Math.max(1, Math.ceil((expiresAt - Date.now()) / 60_000)))
  useEffect(() => {
    const tick = () => {
      const remaining = expiresAt - Date.now()
      if (remaining > 0) setMinutes(Math.ceil(remaining / 60_000))
      else if (backToPerformance) exit()
      else window.location.replace('/worklist?guest=expired')
    }
    const timer = window.setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [expiresAt, backToPerformance, exit])
  return (
    <div className={styles.guestStrip}>
      <span>Simulation · Sample data · {minutes} min left</span>
      <button type="button" onClick={exit} aria-label="Exit simulation">
        {backToPerformance ? 'Performance' : 'Exit'}
      </button>
    </div>
  )
}

function CodeField({ recovery, busy, manager }: { recovery: boolean; busy: boolean; manager: boolean }) {
  return (
    <>
      <label>
        {recovery ? 'Admin password' : manager ? 'Manager code' : 'Personal code'}
        <input
          required
          name="code"
          type="password"
          inputMode={manager ? 'text' : 'numeric'}
          autoComplete="current-password"
          disabled={busy}
          maxLength={500}
        />
      </label>
      <button className={styles.primary} disabled={busy}>
        {busy ? 'Signing in…' : 'Sign in'} <ArrowRight size={17} />
      </button>
    </>
  )
}

function GoogleIcon() {
  return (
    <svg
      className={styles.google}
      width="23"
      height="23"
      viewBox="0 0 24 24"
      fill="none"
      strokeWidth="4.4"
      aria-hidden="true"
    >
      <path d="M20 6A10 10 0 0 0 3 8" stroke="#ea4335" />
      <path d="M3 8a10 10 0 0 0 0 8" stroke="#fbbc05" />
      <path d="M3 16a10 10 0 0 0 16 3" stroke="#34a853" />
      <path d="M19 19q3-3 3-7H12" stroke="#4285f4" />
    </svg>
  )
}
