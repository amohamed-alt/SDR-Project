'use client'
import { Planning } from './Planning'
import dynamic from 'next/dynamic'
import type { ComponentProps, SyntheticEvent } from 'react'
import type { OpenOnlineTask } from '@/lib/demo-reply'
import type { ReceiptUpdate } from '@/lib/mail-repair'
import { tabReviews } from '@/lib/channel-review'
import { hasWorkContact, sameTaskContact } from '@/lib/work-contact'
import { orderQueue, priorityReason } from '@/lib/workspace-queue'
import { queueCapacity } from '@/lib/queue-capacity'
import { reflectStop, reflectTrials } from '@/lib/trial-sequence'
import { SendChecks } from '@/components/SendChecks'
import { TaskReschedule } from '@/components/TaskReschedule'
import { WorkspaceAssign } from '@/components/WorkspaceAssign'
import { OnlineLeads } from '@/components/OnlineLeads'
import { WorkspaceScheduler } from '@/components/WorkspaceScheduler'
import common from '@/components/WorkspaceTools.module.css'
import panels from './Panels.module.css'
const ContactTools = dynamic(() => import('@/components/ContactTools').then((m) => m.ContactTools), {
  loading: () => <p role="status">Opening contact tools…</p>,
})
const Reports = dynamic(() => import('./Panels').then((m) => m.Reports), {
  loading: () => <p role="status">Opening report…</p>,
})
import { afterTask, resolveRun, sameTask, type Cursor } from './task-run'
import { leadLabel } from './queue'
import { useEffect, useLayoutEffect, useRef, useState, useMemo } from 'react'
import { motion, AnimatePresence, MotionConfig } from 'motion/react'
import {
  Activity,
  BriefcaseBusiness,
  ArrowDownUp,
  Sparkles,
  Bell,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ChevronsUpDown,
  CircleCheck,
  CircleCheckBig,
  CircleHelp,
  Clock3,
  Ellipsis,
  Flag,
  Flame,
  Inbox,
  Layers,
  LayoutGrid,
  List,
  Globe2,
  CalendarRange,
  Factory,
  UsersRound,
  PencilLine,
  PanelLeft,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Star,
  Users,
  Workflow,
  X,
  AlarmClock,
  ChartNoAxesCombined,
  Timer,
  Building2,
  Repeat2,
  LogOut,
  ExternalLink,
} from 'lucide-react'
import type { WorkSession } from './Gate'
import { TeamPulse } from '@/components/TeamPulse'
import { callAttemptLabel } from '@/lib/worklist-sequence'
import { Badge, Face, Company, Logo, CheckBox, Hero, Pop, Modal, spring, typeIcon } from './ui'
import { kinds, dateFrom, due, niceDate, niceTime, order, type Task, type Kind } from './queue'
import { segments, inView, useWorkspace, write, hubLink, type Dialog, type Page } from './model'
import { SDR_OWNERS, type SdrKey } from '@/lib/sdr-owners'
import { TaskEditor, type Plan } from './TaskEditor'
import Outreach, { readyForFocus, canPrepare, canResearch } from './Outreach'
import { useContactPrep } from './ContactPrep'
import { useCompanyMatch } from './useCompanyMatch'
import Report from './Report'
import { hiringBrief } from '@/lib/recruiting-brief'
import { dailyOrder, matchesSignal, triggers, type Trigger } from './daily-order'
import Profile from './Profile'
import { createNoteDrafts } from './SaveNote'
import { Insights } from './Insights'
import { subscribeHiringReview } from '@/lib/rep-coach'
import { CorrectionForm } from './RepTools'
import { mapQueue, type SessionActivity } from './queue'
import { ActiveFilters, QueueFilters, type Facet } from './QueueFilters'
import { blankFilters, matchesFilters, filterCount, type Filters } from './filters'
import LeadStatus, { saveLeadStatus } from './LeadStatus'
import { Results, Records } from './Secondary'

const main = [
  ['Worklist', Layers],
  ['Dashboard', ChartNoAxesCombined],
  ['Insights', BriefcaseBusiness],
  ['Contacts', Users],
  ['Sequences', Workflow],
  ['Activity', Activity],
] as const
const viewIcons = [Flame, Clock3, CalendarDays, Timer, Repeat2, Building2, Globe2, Star, CircleCheckBig]
const colors = [
  '#e5802d',
  '#df5661',
  '#377ed3',
  '#7a67ce',
  '#08967b',
  '#378c9d',
  '#336bc0',
  '#dda21d',
  '#0d9960',
]
const tabs = ['All tasks', ...kinds] as const
const filters = [
  'All tasks',
  'High priority',
  'Overdue',
  'Started',
  'Starred',
  'Follow-ups',
  'New accounts',
  'Online leads',
] as const
const sorts = ['Due date', 'Priority first', 'Contact A–Z', 'Latest first', 'Daily triggers']
const buckets = ['New accounts', 'Follow-ups', 'Other tasks'] as const
const groupOf = (t: Task) => (t.followup ? 'Follow-ups' : t.newAccount ? 'New accounts' : 'Other tasks')
function loadStars(key: string): string[] {
  try {
    const a = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(a) ? a.filter((n) => typeof n === 'string') : []
  } catch {
    return []
  }
}
function planSchedule(plan: Plan) {
  const now = Date.now()
  const when = new Date(plan.day + 'T' + plan.time + ':00+03:00')
  if (!(when.getTime() > now)) throw Error('Choose a future time in Riyadh.')
  return { dueAt: when.toISOString(), sampleId: String(now) }
}

function savedCountries(key: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) || '[]')
    if (Array.isArray(value) && value.length <= 300 &&
      value.every(v => typeof v === 'string' && v.trim() && v.length <= 128)) return value
  } catch { /* Storage unavailable or invalid previous setting. */ }
  return []
}

type ScheduleNotice = { text: string; id: string; day: string; time: string }

export default function Desk({ session }: { session: WorkSession }) {
  const {
    data,
    setData,
    report,
    error,
    reportError,
    loading,
    pending,
    refresh,
    stamp,
    localDone,
    setLocalDone,
    completed,
  } = useWorkspace(session)
  const today = dateFrom()
  const [clock, tick] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) tick(Date.now())
    }, 30000)
    return () => clearInterval(timer)
  }, [])
  const demo = session.actor === 'demo',
    readOnly = session.preview && !demo
  const owner = SDR_OWNERS[session.owner as SdrKey]?.name || session.name
  const ns = 'talentera/worklist/' + session.actor + '/' + session.owner + (session.preview ? '/preview' : '')
  const countryKey = ns + '/country'
  const [countries, rememberCountries] = useState(() => demo ? [] : savedCountries(countryKey))
  const [stars, setStars] = useState(() => (demo ? [] : loadStars(ns)))
  const [attention, setAttention] = useState(() => {
    const query = new URLSearchParams(window.location.search)
    const id = query.get('task') || ''
    return session.actor === 'manager' && query.get('rep') === session.owner && /^[1-9]\d{0,19}$/.test(id)
      ? id
      : ''
  })
  const [lane, filterLane] = useState<'calls' | 'replies'>()
  const [page, setPage] = useState<Page>(session.initialScope === 'overdue' ? 'Overdue' : 'Worklist'),
    [selected, setSelected] = useState('')
  const [side, sidebar] = useState(true),
    [menu, mobile] = useState(false),
    [small, narrow] = useState(() => window.innerWidth < 1120),
    [drawer, detail] = useState(false)
  const [tab, chooseTab] = useState<(typeof tabs)[number]>('All tasks'),
    [filter, filterBy] = useState<(typeof filters)[number]>('All tasks')
  const [advanced, setAdvanced] = useState<Filters>(() => ({
    ...blankFilters, country: attention ? [] : countries,
    ...(session.initialScope === 'today' ? { from: today, to: today } : {}),
  }))
  const [allDates, setAllDates] = useState(session.initialScope === 'all')
  const [grid, setGrid] = useState(false),
    [sort, sortBy] = useState(4),
    [trigger, setTrigger] = useState<Trigger>('All signals'),
    [max, limit] = useState(50),
    [query, search] = useState('')
  const [modal, dialog] = useState<Dialog | null>(null),
    [busy, saving] = useState(false),
    [failure, problem] = useState('')
  const [run, engage] = useState<Cursor & {
    t: Task
    k: Kind
    followUpSaved?: string
    seed?: ComponentProps<typeof Outreach>['seed']
  } | null>(null)
  const [muted, seen] = useState(''),
    [reduced, motionOff] = useState(false),
    [compact, dense] = useState(false)
  const [toast, msg] = useState<string | ScheduleNotice>(''),
    [notes, record] = useState<Record<string, string[]>>({})
  const [noteDrafts] = useState(createNoteDrafts)
  const [logged, log] = useState<SessionActivity[]>([]),
    mutex = useRef(false)
  const { people, tasks: all, partial } = data
  const rep = session.owner as SdrKey
  const mode = session.actor === 'manager' ? (session.preview ? 'simulate' : 'live') : undefined
  const raw = useMemo(() => all.map((t) => t.raw), [all])
  const recordMail: ReceiptUpdate = (task, mailReceipt) => {
    setData((prev) => {
      const index = prev.tasks.findIndex(
        (t) =>
          t.id === task.id &&
          t.raw.owner === task.owner &&
          t.raw.contactId === task.contactId &&
          t.raw.companyId === task.companyId,
      )
      if (index === -1) return prev
      const t = prev.tasks[index]
      if (t.raw.mailReceipt === 'logged' || t.raw.mailReceipt === mailReceipt) return prev
      const tasks = [...prev.tasks]
      tasks[index] = { ...t, raw: { ...t.raw, mailReceipt } }
      return { ...prev, tasks }
    })
  }
  const openOnline: OpenOnlineTask = (id, review) => {
    const t = all.find((t) => t.id === id)
    if (!t) {
      msg(
        partial
          ? 'Still loading the queue. Try again in a moment.'
          : 'No matching open task in this worklist.',
      )
      return false
    }
    jump(t)
    dialog({ kind: 'tools', task: t, review })
    return true
  }
  useEffect(
    () =>
      subscribeHiringReview((companyId, hiringReview) => {
        setData((old) => ({
          ...old,
          tasks: old.tasks.map((t) =>
            t.raw.companyId === companyId ? { ...t, raw: { ...t.raw, hiringReview } } : t,
          ),
        }))
        dialog((prev) =>
          prev && typeof prev === 'object' && prev.kind === 'profile' && prev.task.raw.companyId === companyId
            ? { ...prev, task: { ...prev.task, raw: { ...prev.task.raw, hiringReview } } }
            : prev,
        )
      }),
    [setData],
  )
  useEffect(() => {
    // A selected profile can stay open all day. Pause for edits and outreach only.
    if (demo || loading || pending || busy || modal || run || error) return
    const startTime = Date.now()
    const interval = all.some((t) => t.raw.hiring?.status === 'pending') ? 60000 : 300000
    function check() {
      if (!document.hidden && Date.now() - startTime >= interval) refresh()
    }
    const timer = setInterval(check, interval)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [demo, loading, pending, busy, modal, run, refresh, error, all])
  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people])
  const briefs = useMemo(() => {
    // Recheck freshness as a tab left open crosses the evidence window.
    void clock
    return new Map(all.map((t) => [t.id, hiringBrief(t.raw)]))
  }, [all, clock])
  const ranked = dailyOrder(briefs)
  const isList = page === 'Worklist' || segments.some((n) => page === n && n !== 'Completed')
  const applied = filterCount(advanced)
  const allOpen = page === 'Worklist' && allDates
  const coverage = useMemo(() => {
    const now = clock
    const { ready, later } = orderQueue(
      all.filter((t) => !t.day || t.day <= today).map((t) => t.raw),
      now,
      true,
    )
    // A future follow-up reserves the number even if a new-account task is due today.
    const reservations = all.filter((t) => t.day > today && t.followup).map((t) => t.raw)
    const handled = logged.filter((a) => a.channel === 'Call').map((a) => a.t.raw)
    const cap = queueCapacity(ready, [...later, ...reservations], new Set(), now, handled)
    const daily = reservations.length ? queueCapacity(ready, later, new Set(), now, handled) : cap
    // Focus follows the suggested action even for a to-do. Apply the same
    // number de-duplication and callback reservations, without changing quotas.
    const extraCalls = new Set(all.filter(t => t.type === 'Call' && t.raw.type !== 'CALL' &&
      readyForFocus(t.raw, session, 'Call')).map(t => t.id))
    const focusQueue = extraCalls.size
      ? queueCapacity(
          ready.map(t => extraCalls.has(t.id) ? { ...t, type: 'CALL' } : t),
          [...later, ...reservations], new Set(), now, handled,
        ).queue
      : cap.queue
    return { ...daily, queue: cap.queue, focusQueue, now: cap.now, held: daily.held + daily.now - cap.now }
  }, [clock, all, today, logged, session])
  const focusCalls = lane === 'calls' ? coverage.queue : coverage.focusQueue
  const visibleLane = lane === 'calls' ? coverage.queue : lane === 'replies' ? coverage.replies : null
  const basePage = all.filter(
    (t) =>
      (!visibleLane || visibleLane.has(t.id)) &&
      (!attention || t.id === attention) &&
      (allOpen || inView(page, t, stars)) &&
      (filter === 'All tasks' || inView(filter, t, stars)),
  )
  const forPage =
    trigger === 'All signals' ? basePage : basePage.filter((t) => matchesSignal(trigger, t, briefs.get(t.id)))
  const pool = applied ? forPage.filter((t) => matchesFilters(t, advanced)) : forPage
  const refine = (field: Facet) => dialog({ kind: 'filters', field })
  function applyFilters(v: Filters) {
    filterLane(undefined)
    rememberCountries(v.country)
    if (!demo) {
      try {
        if (v.country.length) localStorage.setItem(countryKey, JSON.stringify(v.country))
        else localStorage.removeItem(countryKey)
      } catch { /* The in-memory selection still works. */ }
    }
    setAdvanced(v)
    if (page === 'Worklist' && (v.from || v.to || v.undated)) setAllDates(true)
    limit(50)
    setSelected('')
    detail(false)
    close()
  }
  const tasks = pool
    .filter((t) => tab === 'All tasks' || tab === t.type)
    .sort((a, b) =>
      sort === 1
        ? Number(b.urgent) - Number(a.urgent) || order(a, b)
        : sort === 2
          ? (byId.get(a.pid)?.name || '').localeCompare(byId.get(b.pid)?.name || '')
          : sort === 3
            ? order(b, a)
            : sort === 4
              ? ranked(a, b)
              : order(a, b),
    )
  const queue = all.filter((t) => !t.day || t.day <= today),
    late = queue.filter(due)
  const totalDone = report?.dailyActivities.find((d) => d.date === today)?.tasksCompleted
  const countDone = typeof totalDone === 'number' ? totalDone + (demo ? localDone.length : 0) : undefined
  const count = (n: Page) =>
    n === 'Completed' ? (countDone ?? '–') : all.filter((t) => inView(n, t, stars)).length
  const alerts = all
    .filter((t) => t.urgent || due(t))
    .sort((a, b) => Number(b.urgent) - Number(a.urgent) || order(a, b))
  const alertKey = alerts
    .map((t) => t.id + (due(t) ? 'd' : '') + (t.urgent ? 'h' : ''))
    .sort()
    .join(',')
  const contactTasks = new Map<string, Task>()
  if (page === 'Contacts') for (const t of pool) if (!contactTasks.has(t.pid)) contactTasks.set(t.pid, t)
  const suggestions =
    page !== 'Contacts'
      ? []
      : people.filter(
          (p) =>
            contactTasks.has(p.id) &&
            [p.company, p.name, p.title, p.email, p.phone]
              .join(' ')
              .toLowerCase()
              .includes(query.trim().toLowerCase()),
        )
  const showing = page === 'Contacts' ? suggestions.map((p) => contactTasks.get(p.id)!) : tasks
  const task = showing.find((t) => t.id === selected) ?? showing[0]
  const toolsTask =
    modal && typeof modal === 'object' && modal.kind === 'tools'
      ? all.find(
          (t) =>
            t.id === modal.task.id &&
            t.pid === modal.task.pid &&
            t.raw.companyId === modal.task.raw.companyId,
        )
      : undefined
  const expanded = modal && typeof modal === 'object' && modal.kind === 'profile' ? modal.task : undefined
  const visible = (isList || page === 'Contacts') && (!small || drawer) && !modal
  const current = run?.t ?? expanded ?? (visible ? task : undefined)
  const activeSelection = !!run || !!expanded || (!!current && (current.id === selected || current.id === attention))
  const match = useCompanyMatch(session, current?.raw, activeSelection && !error && !busy)
  const matched = match?.linked && match.linked === current?.raw ? match.source : undefined
  const prep = useContactPrep(
    session,
    current && !error && canResearch(current.raw, session) ? current.raw : undefined,
    activeSelection,
    !!current && canPrepare(current.raw, session),
    matched,
  )
  useEffect(() => {
    // Never re-key an editor or detach a receipt while an action is in progress.
    // Object equality also protects against a new queue snapshot or status write.
    if (!match?.linked || match.source !== current?.raw || run || modal || busy || error ||
        loading || prep?.pending || mutex.current) return
    const { source, linked } = match
    const note = noteDrafts.read(JSON.stringify([source.id, source.contactId, source.companyId]))
    if (note.saving || note.text || note.receipt || tabReviews(source, mode).length) return
    setData(old => {
      if (!old.tasks.some(t => t.raw === source)) return old
      return { ...mapQueue(old.tasks.map(t => t.raw === source ? linked : t.raw)), partial: old.partial }
    })
  }, [match, current, run, modal, busy, error, loading, prep?.pending, noteDrafts, mode, setData])
  const bucketsFor = (t: Task) => groupOf(t)
  function choose(t: Task) {
    setSelected(t.id)
    detail(true)
  }
  function go(n: Page) {
    if (attention) {
      setAttention('')
      const url = new URL(window.location.href)
      url.searchParams.delete('task')
      window.history.replaceState(window.history.state, '', url)
    }
    filterLane(undefined)
    setPage(n)
    mobile(false)
    detail(false)
    setSelected('')
    chooseTab('All tasks')
    filterBy('All tasks')
    setAdvanced({ ...blankFilters, country: n === 'Contacts' ? [] : countries })
    setAllDates(false)
    sortBy(n === 'Worklist' ? 4 : 0)
    setTrigger('All signals')
    search('')
    limit(50)
    dialog(null)
    window.scrollTo({ top: 0 })
  }
  function jump(t: Task) {
    go(t.day > today ? 'Upcoming' : 'Worklist')
    // Explicit searches and notifications should open even outside a saved country.
    if (!matchesFilters(t, { ...blankFilters, country: countries })) setAdvanced(blankFilters)
    choose(t)
  }
  function star(pid: string) {
    setStars((prev) => {
      const next = prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid]
      try {
        if (!demo) localStorage.setItem(ns, JSON.stringify(next))
      } catch {}
      return next
    })
  }
  function close() {
    if (!mutex.current) {
      dialog(null)
      problem('')
    }
  }
  function editor(t?: Task, source?: Task) {
    if (readOnly) {
      msg('Read-only preview. Choose live mode to make changes.')
      return
    }
    problem('')
    dialog({ kind: 'editor', task: t, source })
  }
  function mark(t: Task) {
    if (!demo && !readOnly && tabReviews(t.raw, mode).length && !t.raw.trials?.replied) {
      start(t)
      return
    }
    if (readOnly) {
      msg('Preview is read-only.')
      return
    }
    problem('')
    dialog({ kind: 'complete', task: t })
  }
  const runRows = !attention && (isList || page === 'Contacts') ? showing : queue
  const rowsById = useMemo(() => new Map(all.map(t => [t.id, t])), [all])
  const remaining = run ? resolveRun(run, rowsById, runRows, t =>
    readyForFocus(t.raw, session, t.type) &&
      (demo || t.type !== 'Call' || (!partial && focusCalls.has(t.id))),
  ) : []
  // A queue page or an activity refresh can arrive during a CRM write.
  const latest = useRef({ remaining, runRows })
  useLayoutEffect(() => { latest.current = { remaining, runRows } })
  const refreshAfterRun = useRef(false)
  useEffect(() => {
    if (!run && refreshAfterRun.current) {
      refreshAfterRun.current = false
      refresh()
    }
  }, [run, refresh])
  function start(t: Task, k: Kind = t.type, rest?: Task[], seed?: ComponentProps<typeof Outreach>['seed']) {
    close()
    if (attention) jump(t)
    setSelected(t.id)
    engage({
      t, k, seed, position: 1, focus: rest !== undefined,
      rest: rest ?? afterTask(runRows, t),
      known: rest === undefined && partial ? new Set([t.id, ...runRows.map(row => row.id)]) : undefined,
    })
  }
  function focus() {
    const list = (isList ? tasks : page === 'Contacts' ? showing : queue)
      .filter(
        (t) =>
          (demo || t.type !== 'Call' ? !t.day || due(t) : !partial && focusCalls.has(t.id)) &&
          readyForFocus(t.raw, session, t.type),
      )
      .sort(
        (a, b) =>
          Number(priorityReason(b.raw) === 'Scheduled callback') -
            Number(priorityReason(a.raw) === 'Scheduled callback') ||
          (sort === 4 ? ranked(a, b) : Number(b.urgent) - Number(a.urgent) || order(a, b)),
      )
    if (!list.length) {
      msg('No eligible tasks are due yet. Check upcoming times and contact preferences.')
      return
    }
    start(list[0], list[0].type, list.slice(1))
  }
  function next(excludeContact?: string) {
    if (!run) return
    const { remaining, runRows } = latest.current
    const [t, ...rest] = excludeContact
      ? remaining.filter(row => row.raw.contactId !== excludeContact)
      : remaining
    if (!t) {
      engage(null)
      return
    }
    setSelected(t.id)
    engage({
      t, k: t.type, rest, focus: run.focus, position: run.position + 1,
      known: run.known && new Set([...run.known, ...runRows.map(row => row.id)]),
    })
  }
  function chooseFollowing(t: Task) {
    const following = afterTask(latest.current.runRows, t)[0]
    if (following) {
      if (attention) jump(following)
      else choose(following)
    } else if (attention) go('Worklist')
  }
  function hasDraft(t: Task) {
    const note = noteDrafts.read(JSON.stringify([t.id, t.raw.contactId, t.raw.companyId]))
    return note.saving || !!note.text.trim()
  }
  function checkCompletion(t: Task) {
    const row = rowsById.get(t.id)
    if (!sameTask(row, t) || row?.raw.ownershipConflict || row?.raw.due !== t.raw.due)
      throw Error('Task changed. Return to the queue to check the latest assignment and due date.')
    if (hasDraft(t)) throw Error('Save your draft in Notes before completing this task.')
  }
  async function completeRun(t: Task) {
    if (mutex.current || demo || readOnly) return
    checkCompletion(t)
    mutex.current = true
    try {
      await write(session, 'tasks', { action: 'complete', taskId: t.id, expectedDue: t.raw.due })
      remove(t)
      refreshAfterRun.current = true
      next()
      msg('Completed in HubSpot')
    } finally {
      mutex.current = false
    }
  }
  function remove(t: Task) {
    completed.current.add(t.id)
    setData((prev) => {
      const keep = prev.tasks.filter((v) => v.id !== t.id)
      const ids = new Set(keep.map((v) => v.pid))
      return { ...prev, tasks: keep, people: prev.people.filter((p) => ids.has(p.id)) }
    })
    setLocalDone((prev) => [t, ...prev])
    detail(false)
  }
  async function submit(t: Task, plan?: Plan, create = false) {
    if (mutex.current || readOnly) return
    mutex.current = true
    saving(true)
    problem('')
    try {
      if (!plan) {
        checkCompletion(t)
        if (!demo) await write(session, 'tasks', { action: 'complete', taskId: t.id })
        remove(t)
        chooseFollowing(t)
        msg(
          demo
            ? 'Sample task completed'
            : countDone !== undefined && (countDone + 1) % 10 === 0
              ? 'Completed in HubSpot · Another 10 down. Nice work!'
              : 'Completed in HubSpot',
        )
      } else {
        const { dueAt, sampleId } = planSchedule(plan)
        const result = demo
          ? { taskId: create ? sampleId : t.id }
          : await write(
              session,
              create ? 'worklist' : 'tasks',
              create
                ? {
                    taskId: t.id,
                    contactId: t.raw.contactId,
                    companyId: t.raw.companyId,
                    expectedDue: t.raw.due,
                    due: dueAt,
                    type: plan.type,
                    urgent: plan.urgent,
                    note: plan.note,
                  }
                : { taskId: t.id, expectedDue: t.raw.due, due: dueAt, action: 'reschedule' },
            )
        if (demo) {
          const change = {
            ...t,
            ...plan,
            id: result.taskId,
            raw: {
              ...t.raw,
              id: result.taskId,
              due: dueAt,
              ...(create
                ? {
                    kind: 'followup' as const,
                    subject: 'Follow-up · ' + plan.type,
                    context: plan.note,
                    type: plan.type === 'Call' ? 'CALL' : plan.type === 'Email' ? 'EMAIL' : 'TODO',
                    status: 'NOT_STARTED',
                    priority: plan.urgent ? 'HIGH' : 'MEDIUM',
                  }
                : {}),
            },
            ...(create ? { followup: true, reason: 'Follow-up', started: false, newAccount: false } : {}),
          }
          setData((old) => ({ ...old, tasks: [...old.tasks.filter((o) => o.id !== change.id), change] }))
        }
        // Creating the future task leaves the current task and review open.
        const moved = { ...t, day: plan.day, time: plan.time, raw: { ...t.raw, due: dueAt } }
        if (!create && task?.id === t.id && !attention && (
          (!allOpen && !inView(page, moved, stars)) ||
          (filter !== 'All tasks' && !inView(filter, moved, stars)) ||
          !matchesFilters(moved, advanced) || (lane && plan.day > today)
        )) chooseFollowing(t)
        const text = (create ? 'Follow-up saved' : 'Task rescheduled') + (demo ? ' in preview' : ' in HubSpot')
        if (run && create && t.id === run.t.id) {
          engage({ ...run, followUpSaved: text + ' · ' + niceDate(plan.day) + ' ' + niceTime(plan.time) + ' KSA' })
        } else {
          msg({ text, id: result.taskId, day: plan.day, time: plan.time })
        }
      }
      dialog(null)
      if (!demo) refresh()
    } catch (e) {
      problem(
        e instanceof Error && e.name === 'Error'
          ? e.message
          : 'Unable to verify this action. Check the HubSpot record before retrying.',
      )
    } finally {
      saving(false)
      mutex.current = false
    }
  }
  function statusEditor(t: Task) {
    problem('')
    dialog({ kind: 'status', task: t })
  }
  async function updateStatus(t: Task, status: string, inline = false) {
    if (mutex.current || readOnly) {
      if (inline) throw Error('Lead status is unavailable. Please try again.')
      return
    }
    mutex.current = true
    saving(true)
    problem('')
    try {
      if (status === 'UNQUALIFIED') {
        const draft = all.find(row => row.raw.contactId === t.raw.contactId && hasDraft(row))
        if (draft) throw Error('Save or clear the draft in Notes before hiding this contact. Task · ' + draft.raw.subject)
      }
      await saveLeadStatus(session, t, status)
      setData((old) => ({
        ...mapQueue(
          old.tasks.map((row) =>
            row.raw.contactId === t.raw.contactId ? { ...row.raw, leadStatus: status } : row.raw,
          ),
        ),
        partial: old.partial,
      }))
      dialog(null)
      if (status === 'UNQUALIFIED') {
        detail(false)
        setSelected('')
        if (inline) next(t.raw.contactId)
      } else if (inline) {
        const raw = { ...t.raw, leadStatus: status }
        engage(prev => prev && sameTask(prev.t, t) ? { ...prev, t: { ...t, raw, leadLabel: leadLabel(raw) } } : prev)
      }
      msg(
        status === 'UNQUALIFIED'
          ? 'Contact hidden from open tasks'
          : demo
            ? 'Sample status updated'
            : 'Lead status verified in HubSpot',
      )
      if (!demo) refresh()
    } catch (e) {
      if (inline) throw e
      problem(
        e instanceof Error && e.name === 'Error'
          ? e.message
          : 'Could not verify the change. Check HubSpot before retrying.',
      )
    } finally {
      saving(false)
      mutex.current = false
    }
  }
  function savePlan(p: Plan) {
    if (typeof modal !== 'object' || modal?.kind !== 'editor') return
    const eligible = all.filter(
      (t) => t.pid === p.pid && hasWorkContact(t.raw) && !t.raw.doNotContact,
    )
    const pinned = modal.source?.pid === p.pid ? modal.source : undefined
    if (!modal.task && !pinned && new Set(eligible.map((t) => t.raw.companyId)).size > 1) {
      problem('Multiple companies are linked. Start from the intended task row.')
      return
    }
    const source = modal.task ?? (pinned ? eligible.find((t) => t.id === pinned.id) : eligible[0])
    if (!source) {
      problem('Choose a verified contact with an open task.')
      return
    }
    void submit(source, p, !modal.task)
  }
  useEffect(() => {
    const size = () => narrow(window.innerWidth < 1120)
    window.addEventListener('resize', size)
    return () => window.removeEventListener('resize', size)
  }, [])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => msg(''), typeof toast === 'string' ? 3800 : 8500)
    return () => clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || (run && !modal) || document.querySelector('dialog[open],.twApp .pop')) return
      if (e.key === 'Escape') {
        if (modal) close()
        else if (menu) mobile(false)
        else detail(false)
        return
      }
      if (
        modal ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      )
        return
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || e.key === '/') {
        e.preventDefault()
        e.stopImmediatePropagation()
        dialog('search')
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === 'n' && !readOnly) editor()
        if (e.key === '?') dialog('help')
        if (e.key === 'f' && page !== 'Insights') focus()
        if ((e.key === 'j' || e.key === 'k') && isList && task) {
          const i = tasks.indexOf(task) + (e.key === 'j' ? 1 : -1)
          if (tasks[i]) {
            choose(tasks[i])
            limit((n) => Math.max(i + 1, n))
            requestAnimationFrame(() =>
              document.getElementById('tw-' + tasks[i].id)?.scrollIntoView({ block: 'nearest' }),
            )
          }
        }
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })
  function profile(t: Task, expanded = false) {
    const p = byId.get(t.pid)
    if (!p) return null
    const following = afterTask(runRows, t)[0]
    const contact = JSON.stringify([p.id, t.raw.companyId])
    return (
      <Profile
        key={t.id + ':' + (matched && t === current ? JSON.stringify([p.id, matched.companyId]) : contact)}
        session={session}
        companyStatus={t === current ? match?.status : undefined}
        prep={prep?.id === t.id ? prep : undefined}
        selectForPrep={() => choose(t)}
        p={p}
        t={t}
        receipts={logged.filter(
          ({ t: item }) => item.pid === t.pid && item.raw.companyId === t.raw.companyId,
        )}
        others={all.filter((o) => o.id !== t.id && sameTaskContact(t.raw, o.raw))}
        partial={partial}
        openTask={jump}
        editStatus={() => statusEditor(t)}
        tools={() => dialog({ kind: 'tools', task: t })}
        nextTask={following ? () => { close(); chooseFollowing(t) } : undefined}
        starred={stars.includes(p.id)}
        star={() => star(p.id)}
        expand={expanded ? undefined : () => dialog({ kind: 'profile', task: t })}
        hide={small && !expanded ? () => detail(false) : undefined}
        start={(k) => start(t, k)}
        complete={() => mark(t)}
        create={() => editor(undefined, t)}
        drafts={noteDrafts}
        notes={notes[contact] || []}
        save={(v) => record((o) => ({ ...o, [contact]: [v, ...(o[contact] || []).filter((note) => note !== v)] }))}
        notify={msg}
      />
    )
  }
  function row(t: Task) {
    const brief = briefs.get(t.id)
    const attempt = t.raw.type === 'CALL' || t.raw.trials?.attempts ? callAttemptLabel(t.raw) : ''
    const reason = attempt ? attempt + ' · ' + t.reason : t.reason
    const p = byId.get(t.pid)!
    const link = hubLink(t.raw.contactUrl || t.raw.taskUrl)
    return (
      <motion.div
        layout="position"
        transition={spring}
        key={t.id}
        id={'tw-' + t.id}
        initial={{ opacity: 0, y: 5 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, x: 8 }}
        className={'row ' + (task?.id === t.id ? 'active' : '')}
        onClick={() => choose(t)}
      >
        <CheckBox done={false} onClick={() => mark(t)} label={'Complete ' + p.name + ' task'} />
        <button
          className="who"
          onClick={(e) => {
            e.stopPropagation()
            choose(t)
          }}
          aria-label={'View ' + p.name}
        >
          <Face id={p.name} />
          <span>
            <strong className="row-name" title={p.name}>
              <bdi>{p.name}</bdi>
              {t.urgent && (
                <Flag className="priority" size={11} fill="currentColor" aria-label="High priority" />
              )}
            </strong>
            <small className="row-stage" title={p.title + ' · ' + t.leadLabel}>
              <i data-stage={t.raw.leadStatus} />
              {t.leadLabel === 'Unknown' ? p.title || 'Status not set' : t.leadLabel}
            </small>
            <small className="row-mobile">
              {attempt ? attempt + ' · ' : ''}
              {p.company || p.title} · {t.reason}
              {brief?.badge && ' · ' + brief.badge}
            </small>
          </span>
        </button>
        <div
          className="company row-account"
          title={[
            p.company,
            t.raw.industry,
            t.raw.employeeCount !== undefined ? t.raw.employeeCount + ' employees' : t.raw.companySize,
          ]
            .filter(Boolean)
            .join(' · ')}
        >
          <span>{p.company || 'No linked account'}</span>
          {brief?.badge && (
            <small
              className="ats-signal"
              title={brief.reason + ' · Current ATS · ' + brief.atsLabel}
            >
              {brief.badge}
              {brief.job && ' · ' + brief.job.title}
            </small>
          )}
          <small>
            {[
              t.raw.industry,
              t.raw.employeeCount !== undefined
                ? t.raw.employeeCount.toLocaleString('en') + ' staff'
                : t.raw.companySize,
            ]
              .filter(Boolean)
              .join(' · ') ||
              p.title ||
              '—'}
          </small>
        </div>
        <div className="task-kind">
          <Badge type={t.type} />
          <small title={reason} className={t.followup ? 'revisit' : t.online ? 'online' : ''}>
            {reason}
          </small>
        </div>
        <div
          className={'when ' + (due(t) ? 'past' : '')}
          title={niceDate(t.day) + ' ' + niceTime(t.time) + ' Riyadh'}
        >
          <span>
            {due(t) && <Clock3 size={12} />}
            {niceDate(t.day)}
          </span>
          {t.time && <small>{niceTime(t.time)}</small>}
        </div>
        <Pop className="icon dots" label={'Options for ' + p.name} trigger={<Ellipsis size={17} />}>
          {(d) => (
            <>
              <button
                onClick={() => {
                  d()
                  choose(t)
                }}
              >
                <Users />
                Contact details
              </button>
              <button
                onClick={() => {
                  d()
                  star(t.pid)
                }}
              >
                <Star />
                {stars.includes(t.pid) ? 'Unstar' : 'Star'} contact
              </button>
              {hasWorkContact(t.raw) && (
                <button
                  onClick={() => {
                    d()
                    statusEditor(t)
                  }}
                >
                  <PencilLine />
                  {readOnly ? 'View lead status' : 'Edit lead status'}
                </button>
              )}
              {link && (
                <a href={link} target="_blank" rel="noreferrer" onClick={d}>
                  <ExternalLink />
                  View in HubSpot
                </a>
              )}
              {!readOnly && (
                <>
                  <hr />
                  <button
                    onClick={() => {
                      d()
                      editor(t)
                    }}
                  >
                    <AlarmClock />
                    Reschedule
                  </button>
                  <button
                    onClick={() => {
                      d()
                      editor(undefined, t)
                    }}
                  >
                    <Plus />
                    New follow-up
                  </button>
                  <button
                    onClick={() => {
                      d()
                      mark(t)
                    }}
                  >
                    <CheckCheck />
                    Mark complete
                  </button>
                </>
              )}
            </>
          )}
        </Pop>
      </motion.div>
    )
  }
  const cls =
    'shell ' +
    (!side ? 'collapsed ' : '') +
    (menu ? 'menu-open ' : '') +
    (compact ? 'compact ' : '') +
    (reduced ? 'reduce' : '')
  const blockSampleLink = session.guest
    ? (event: SyntheticEvent) => {
        if (!(event.target instanceof Element && event.target.closest('a'))) return
        event.preventDefault()
        event.stopPropagation()
        msg('Links are disabled in simulation.')
      }
    : undefined
  return (
    <MotionConfig reducedMotion={reduced ? 'always' : 'user'}>
      <div
        className="twApp"
        id="tw-portal"
        onClickCapture={blockSampleLink}
        onAuxClickCapture={blockSampleLink}
        onContextMenuCapture={blockSampleLink}
        onDragStartCapture={blockSampleLink}
      >
        {(session.teamPulse || session.guest) && (
          <TeamPulse area={session.guest ? 'Simulation' : run ? 'Outreach' : 'Worklist'} />
        )}
        <div className={cls}>
          {menu && (
            <button className="mobile-shade" aria-label="Close navigation" onClick={() => mobile(false)} />
          )}
          <aside className="rail">
            <div className="brand">
              <Logo inert={demo} />
              <button className="icon nav-close" onClick={() => mobile(false)} aria-label="Close menu">
                <X />
              </button>
            </div>
            <div className="railscroll">
              <nav aria-label="Workspace">
                <div className="rail-title">Workspace</div>
                {main.map(([n, I]) => (
                  <button
                    key={n}
                    title={n}
                    aria-label={n}
                    className={'nav ' + (page === n ? 'active' : '')}
                    onClick={() => go(n)}
                  >
                    {page === n && <motion.span className="highlight" layoutId="nav" transition={spring} />}
                    <I size={18} />
                    <span>{n}</span>
                    {n === 'Worklist' && <small>{loading && !all.length ? '…' : queue.length}</small>}
                  </button>
                ))}
              </nav>
              <nav aria-label="Smart views">
                <div className="rail-title">Smart views</div>
                {segments.map((n, i) => {
                  const I = viewIcons[i]
                  return (
                    <button
                      key={n}
                      title={n}
                      aria-label={n}
                      className={'nav ' + (page === n ? 'active' : '')}
                      onClick={() => go(n)}
                    >
                      {page === n && <motion.span className="highlight" layoutId="nav" transition={spring} />}
                      <I size={17} color={colors[i]} />
                      <span>{n}</span>
                      <small>{loading && !all.length ? '…' : count(n)}</small>
                    </button>
                  )
                })}
              </nav>
              {!demo && (
                <nav aria-label="Tools">
                  <div className="rail-title">Tools</div>
                  {session.manage && (
                    <>
                      <button className="nav" title="Team View" onClick={() => session.manage?.('Team View')}>
                        <UsersRound size={18} />
                        <span>Team View</span>
                      </button>
                      <button className="nav" title="Assign" onClick={() => session.manage?.('Assign')}>
                        <Layers size={18} />
                        <span>Assign</span>
                      </button>
                    </>
                  )}
                  {(['My day', 'Goals', 'Performance', 'Ask Talentera'] as const).map((name) => {
                    const Icon =
                      name === 'Ask Talentera'
                        ? Sparkles
                        : name === 'My day'
                          ? CalendarDays
                          : name === 'Goals'
                            ? Flag
                            : ChartNoAxesCombined
                    return (
                      <button
                        className="nav"
                        key={name}
                        title={name}
                        onClick={() => {
                          mobile(false)
                          dialog({ kind: 'report', name })
                        }}
                      >
                        <Icon size={18} />
                        <span>{name}</span>
                      </button>
                    )
                  })}
                </nav>
              )}
            </div>
            <div className="rail-base">
              <div className="footactions">
                {!demo && (
                  <div className={common.app + ' ' + panels.tools + ' scheduler-button'}>
                    <WorkspaceScheduler actor={rep} managerMode={mode} />
                  </div>
                )}
                <button className="icon" title="Help & shortcuts" onClick={() => dialog('help')}>
                  <CircleHelp size={17} />
                </button>
              </div>
              <button className="account" title="Account & settings" onClick={() => dialog('settings')}>
                <span className="userpic">
                  <Face id={session.name} picture={session.picture} size={34} />
                  <i />
                </span>
                <span>
                  <strong>{session.name}</strong>
                  <small>
                    {session.actor === 'manager'
                      ? 'Sales manager'
                      : demo
                        ? 'Sample workspace'
                        : 'Sales development'}
                  </small>
                </span>
                <ChevronsUpDown size={14} />
              </button>
            </div>
          </aside>
          <main>
            <header className="topbar">
              <button
                className="icon toggle"
                onClick={() => (window.innerWidth <= 900 ? mobile(!menu) : sidebar(!side))}
                aria-label="Toggle menu"
              >
                <PanelLeft size={18} />
              </button>
              <span className="vline" />
              <h2>{page === 'Worklist' ? 'My worklist' : page}</h2>
              {session.chooseOwner && (
                <button className="ownerTag" onClick={session.chooseOwner}>
                  {owner} <ChevronDown size={14} />
                </button>
              )}
              <div className="tools">
                <button
                  className={'sync ' + (demo || readOnly ? 'preview' : '')}
                  aria-label={demo ? 'Local preview · Sample data only' : undefined}
                  title={
                    demo
                      ? 'Local preview · Sample data only'
                      : stamp
                        ? 'Last sync ' + stamp + ' · Refresh'
                        : 'Refresh data'
                  }
                  onClick={refresh}
                  disabled={loading || demo}
                >
                  {demo && <span className="demoLabel">Demo</span>}
                  <RefreshCw className={loading ? 'turning' : ''} size={14} />
                  <span>
                    {demo
                      ? 'Local preview'
                      : readOnly
                        ? 'Read only'
                        : error
                          ? 'Retry sync'
                          : loading
                            ? 'Syncing…'
                            : 'HubSpot'}
                  </span>
                </button>
                <button className="search" aria-label="Search workspace" onClick={() => dialog('search')}>
                  <Search size={16} />
                  <span>Search</span>
                  <kbd>Ctrl K</kbd>
                </button>
                <Pop
                  label="Notifications"
                  width={308}
                  className="icon notice"
                  trigger={
                    <>
                      <Bell size={19} />
                      {muted !== alertKey && <i />}
                    </>
                  }
                >
                  {(d) => (
                    <>
                      <div className="pop-title">Notifications · {alerts.length}</div>
                      {!alerts.length && (
                        <p className="noticeText">{loading ? 'Syncing…' : 'No urgent items.'}</p>
                      )}
                      <div className="alertList">
                        {alerts.slice(0, 30).map((t) => (
                          <button
                            key={t.id}
                            onClick={() => {
                              d()
                              jump(t)
                            }}
                          >
                            {t.urgent ? <Flame color="#db762d" /> : <Clock3 color="#d14e4a" />}
                            <span>
                              <strong>{byId.get(t.pid)?.name}</strong>
                              <small>
                                {t.reason} · {t.type} · {t.urgent ? 'High priority' : ''}
                                {due(t) ? (t.urgent ? ' · Overdue' : 'Overdue') : ''}
                              </small>
                            </span>
                            <ChevronRight />
                          </button>
                        ))}
                      </div>
                      {alerts.length > 30 && (
                        <>
                          <button
                            onClick={() => {
                              d()
                              go('High priority')
                            }}
                          >
                            All high priority tasks
                          </button>
                          <button
                            onClick={() => {
                              d()
                              go('Overdue')
                            }}
                          >
                            All overdue tasks
                          </button>
                        </>
                      )}
                      <hr />
                      <button
                        disabled={muted === alertKey}
                        onClick={() => {
                          seen(alertKey)
                          d()
                        }}
                      >
                        <CheckCheck />
                        {muted === alertKey ? 'All caught up' : 'Mark alerts as read'}
                      </button>
                    </>
                  )}
                </Pop>
                <span className="vline" />
                <button
                  className="btn primary newtask"
                  aria-label="New task"
                  disabled={readOnly || !people.length}
                  onClick={() => editor()}
                >
                  <Plus size={17} />
                  <span>New task</span>
                </button>
              </div>
            </header>
            <div className="content">
              {(page === "Worklist" || page === "Contacts" || page === "Upcoming") && <Planning key={ns} session={session} today={today} partial={!!partial} days={all.filter(t=>t.raw.status!=="COMPLETED").map(t=>t.day||"")} openDay={day=>{go("Worklist");setAllDates(true);setAdvanced({...blankFilters,country:countries,from:day,to:day})}} />}
              {!demo && !readOnly && isList && (
                <div className={common.app + ' ' + panels.tools + ' desk-utilities'}>
                  {page === 'Worklist' && !allOpen && !attention && (
                    <section className="call-coverage" aria-label="Call coverage">
                      <span>{partial ? 'Checking numbers…' : coverage.numbers === 1 ? '1 distinct number' : coverage.numbers + ' distinct numbers'}</span>
                      {(['calls', 'replies'] as const).map((k) => (
                        <button
                          key={k}
                          type="button"
                          aria-pressed={lane === k}
                          disabled={partial}
                          onClick={() => {
                            go('Worklist')
                            filterLane(k === lane ? undefined : k)
                          }}
                        >
                          {k === 'calls'
                            ? 'Distinct calls · ' + coverage.now
                            : 'Replies · ' + coverage.replies.size}
                        </button>
                      ))}
                      {!partial && (
                        <small>
                          {coverage.timed} later · {coverage.held} held
                        </small>
                      )}
                    </section>
                  )}
                  <WorkspaceAssign
                    owner={rep}
                    manager={false}
                    managerMode={mode}
                    today={today}
                    onChanged={refresh}
                    lang="en"
                  />
                  <OnlineLeads owner={rep} openTask={openOnline} disabled={busy} />
                  <SendChecks
                    owner={rep}
                    mode={mode}
                    tasks={raw}
                    incomplete={partial}
                    busy={busy || !!run}
                    onReceipt={recordMail}
                    openTask={(id) => {
                      const t = all.find((t) => t.id === id)
                      if (!t) return false
                      jump(t)
                      start(t, t.raw.mailReceipt && t.raw.mailReceipt !== 'logged' ? 'Email' : t.type)
                      return true
                    }}
                  />
                </div>
              )}
              {attention && (
                <div className="loadline" role="status">
                  {basePage.length
                    ? 'Team View · Selected task'
                    : loading
                      ? 'Locating the selected task…'
                      : 'This task is no longer in this view.'}{' '}
                  <button className="btn" onClick={() => go('Worklist')}>
                    Show full worklist
                  </button>
                </div>
              )}
              {error && (
                <div className="problem" role="alert">
                  {error} <button onClick={refresh}>Retry</button>
                </div>
              )}
              {partial && all.length > 0 && (
                <p className="loadline">
                  {loading ? 'Loading more tasks' : 'Partial results'} · {all.length} verified so far
                </p>
              )}
              {page === 'Worklist' && (
                <Hero
                  done={countDone ?? 0}
                  verified={!demo && !pending && !reportError && countDone !== undefined}
                  total={(countDone ?? 0) + queue.length}
                  overdue={late.length}
                  name={session.name}
                  pending={countDone === undefined}
                  partial={partial}
                  start={focus}
                />
              )}
              {page === 'Insights' && (
                <Insights key={ns} session={session} tasks={all} partial={partial} onOpen={jump} />
              )}
              {page === 'Dashboard' && (
                <Report
                  tasks={all}
                  openTask={jump}
                  manager={session.actor === 'manager'}
                  report={report}
                  owner={demo ? 'Sample workspace' : owner}
                  open={queue.length}
                  overdue={late.length}
                  urgent={all.filter((t) => t.urgent).length}
                  started={all.filter((t) => t.started).length}
                  partial={partial}
                  show={go}
                  loading={pending}
                  error={reportError}
                />
              )}
              {(isList || page === 'Contacts') && (
                <div className={'columns ' + (!task ? 'single' : '')}>
                  {isList ? (
                    <section className="panel list-panel">
                      <div className="panelhead">
                        <h2>
                          Task queue
                          <span className="count">{loading && !all.length ? '…' : tasks.length}</span>
                        </h2>
                        <div className="actions">
                          <button
                            className={'btn mini refine-launch ' + (applied ? 'chosen' : '')}
                            aria-label="Filter tasks"
                            onClick={() => refine('industry')}
                          >
                            <SlidersHorizontal size={15} />
                            <span>Filters{applied ? ' · ' + applied : ''}</span>
                          </button>
                          <Pop
                            label="Sort tasks"
                            className={'btn mini ' + (sort ? 'chosen' : '')}
                            trigger={
                              <>
                                <ArrowDownUp size={15} />
                                <span>{sort === 4 ? 'Daily triggers' : 'Sort'}</span>
                              </>
                            }
                          >
                            {(d) => (
                              <>
                                <div className="pop-title">Sort by</div>
                                {sorts.map((n, i) => (
                                  <button
                                    key={n}
                                    className={sort === i ? 'picked' : ''}
                                    onClick={() => {
                                      sortBy(i)
                                      d()
                                    }}
                                  >
                                    {n}
                                    {i === sort && <Check />}
                                  </button>
                                ))}
                              </>
                            )}
                          </Pop>
                          <div className="switch">
                            {[List, LayoutGrid].map((I, i) => (
                              <button
                                key={i}
                                aria-label={i ? 'Card view' : 'List view'}
                                aria-pressed={grid === !!i}
                                onClick={() => setGrid(!!i)}
                              >
                                {grid === !!i && <motion.i layoutId="view" transition={spring} />}
                                <I size={16} />
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                      <div className="tabs tasktabs">
                        {tabs.map((n) => {
                          const I = n === 'All tasks' ? null : typeIcon[n]
                          return (
                            <button
                              className={tab === n ? 'here' : ''}
                              key={n}
                              onClick={() => {
                                chooseTab(n)
                                setSelected('')
                                limit(50)
                              }}
                            >
                              {I && <I size={14} />}
                              {n === 'Call' ? 'Calls' : n === 'Email' ? 'Emails' : n}
                              <small>
                                {n === 'All tasks' ? pool.length : pool.filter((t) => t.type === n).length}
                              </small>
                              {tab === n && <motion.i layoutId="tasktab" transition={spring} />}
                            </button>
                          )
                        })}
                      </div>
                      <div className="facet-strip">
                        {page === 'Worklist' && (
                          <Pop
                            label="Date scope"
                            className="facet-quick"
                            trigger={
                              <>
                                <Layers size={14} />
                                {allOpen ? 'All open' : 'Due by today'}
                                <ChevronDown size={12} />
                              </>
                            }
                          >
                            {(d) => (
                              <>
                                {[false, true].map((v) => (
                                  <button
                                    key={String(v)}
                                    onClick={() => {
                                      filterLane(undefined)
                                      setAllDates(v)
                                      if (!v) setAdvanced({ ...advanced, from: '', to: '', undated: false })
                                      limit(50)
                                      setSelected('')
                                      d()
                                    }}
                                  >
                                    {v ? 'All open' : 'Due by today'}
                                    {v === allOpen && <Check />}
                                  </button>
                                ))}
                              </>
                            )}
                          </Pop>
                        )}
                        <Pop
                          className={'facet-quick ' + (filter === 'All tasks' ? '' : 'chosen')}
                          label="Quick filters"
                          trigger={
                            <>
                              <Flame size={14} />
                              {filter === 'All tasks' ? 'Priority & view' : filter}
                              <ChevronDown size={12} />
                            </>
                          }
                        >
                          {(d) => (
                            <>
                              {filters.map((n) => (
                                <button
                                  key={n}
                                  className={filter === n ? 'picked' : ''}
                                  onClick={() => {
                                    filterBy(n)
                                    limit(50)
                                    setSelected('')
                                    d()
                                  }}
                                >
                                  {n}
                                  {n === filter && <Check />}
                                </button>
                              ))}
                            </>
                          )}
                        </Pop>
                        <Pop
                          label="Hiring signals"
                          className={'facet-quick ' + (trigger === 'All signals' ? '' : 'chosen')}
                          trigger={
                            <>
                              <BriefcaseBusiness size={14} />
                              {trigger === 'All signals' ? 'Hiring signals' : trigger}
                              <ChevronDown size={12} />
                            </>
                          }
                        >
                          {(closeMenu) => (
                            <>
                              <div className="pop-title">Job &amp; application signals</div>
                              {triggers.map((k) => (
                                <button
                                  key={k}
                                  className={trigger === k ? 'picked' : ''}
                                  onClick={() => {
                                    setTrigger(k)
                                    setSelected('')
                                    limit(50)
                                    closeMenu()
                                  }}
                                >
                                  {k} · {basePage.filter((t) => matchesSignal(k, t, briefs.get(t.id))).length}
                                  {trigger === k && <Check />}
                                </button>
                              ))}
                            </>
                          )}
                        </Pop>
                        <button onClick={() => refine('country')} className={advanced.country.length ? 'facet-quick chosen' : undefined}>
                          <Globe2 size={14} />
                          Country
                        </button>
                        <button onClick={() => refine('reason')}>
                          <Layers size={14} />
                          Task type
                        </button>
                        <button onClick={() => refine('company')}>
                          <Building2 size={14} />
                          Account
                        </button>
                        <button onClick={() => refine('industry')}>
                          <Factory size={14} />
                          Industry
                        </button>
                        <button onClick={() => refine('date')}>
                          <CalendarRange size={14} />
                          Due date
                        </button>
                        <button onClick={() => refine('size')}>
                          <UsersRound size={14} />
                          Size
                        </button>
                      </div>
                      {page === 'High priority' && (
                        <div className="priority-breakdown">
                          {Array.from(new Set(forPage.map((t) => t.reason))).map((r) => (
                            <button
                              key={r}
                              aria-pressed={advanced.reason.includes(r)}
                              onClick={() =>
                                applyFilters({
                                  ...advanced,
                                  reason: advanced.reason.includes(r)
                                    ? advanced.reason.filter((x) => x !== r)
                                    : [...advanced.reason, r],
                                })
                              }
                            >
                              {r} <b>{forPage.filter((t) => t.reason === r).length}</b>
                            </button>
                          ))}
                        </div>
                      )}
                      {!!(applied || filter !== 'All tasks' || trigger !== 'All signals') && (
                        <div className="facet-tags">
                          <ActiveFilters value={advanced} set={applyFilters} edit={refine} />
                          <button
                            className="clear-all"
                            onClick={() => {
                              filterBy('All tasks')
                              setTrigger('All signals')
                              applyFilters(blankFilters)
                            }}
                          >
                            Clear filters
                          </button>
                        </div>
                      )}
                      {tasks.length ? (
                        <div className={grid ? 'cardview' : 'tableview'}>
                          {!grid && (
                            <div className="labels">
                              <span />
                              <span>Contact · Status</span>
                              <span>Account</span>
                              <span>Task · Type</span>
                              <button title="Riyadh time" onClick={() => sortBy(sort === 0 ? 3 : 0)}>
                                Due · KSA{' '}
                                {sort === 0 ? (
                                  <ChevronDown size={13} />
                                ) : sort === 3 ? (
                                  <ChevronUp size={13} />
                                ) : null}
                              </button>
                              <span />
                            </div>
                          )}
                          <AnimatePresence initial={false} mode="popLayout">
                            {tasks.slice(0, max).map(row)}
                          </AnimatePresence>
                        </div>
                      ) : (
                        <div className="empty">
                          {loading ? <RefreshCw className="turning" /> : <Inbox />}
                          <h3>
                            {loading
                              ? 'Loading your tasks…'
                              : partial
                                ? 'Waiting for HubSpot'
                                : 'No matching tasks'}
                          </h3>
                          {!loading && (
                            <button
                              className="btn"
                              onClick={() => {
                                if (error) refresh()
                                else go('Worklist')
                              }}
                            >
                              {error ? 'Retry' : 'Show my worklist'}
                            </button>
                          )}
                        </div>
                      )}
                      {max < tasks.length && (
                        <button className="moreRows" onClick={() => limit(max + 50)}>
                          Show more · {tasks.length - max} remaining
                        </button>
                      )}
                    </section>
                  ) : (
                    <section className="panel contacts">
                      <div className="panelhead">
                        <h2>
                          Queue contacts <span className="count">{suggestions.length}</span>
                        </h2>
                        <button
                          className="btn mini"
                          aria-label="Filter contacts"
                          onClick={() => refine('company')}
                        >
                          <SlidersHorizontal size={15} />
                          Filters{applied ? ' · ' + applied : ''}
                        </button>
                        <label className="field">
                          <Search size={16} />
                          <input
                            aria-label="Find contact"
                            value={query}
                            onChange={(e) => search(e.target.value)}
                            placeholder="Find a contact"
                          />
                        </label>
                      </div>
                      {applied > 0 && (
                        <div className="facet-tags">
                          <ActiveFilters value={advanced} set={applyFilters} edit={refine} />
                          <button className="clear-all" onClick={() => applyFilters(blankFilters)}>
                            Clear filters
                          </button>
                        </div>
                      )}
                      {suggestions.slice(0, max).map((p) => (
                        <button
                          key={p.id}
                          className={'contact ' + (task?.pid === p.id ? 'sel' : '')}
                          onClick={() => choose(contactTasks.get(p.id)!)}
                        >
                          <Face id={p.name} />
                          <span>
                            <strong>{p.name}</strong>
                            <small>{p.title}</small>
                          </span>
                          <Company p={p} />
                          <ChevronRight size={15} />
                        </button>
                      ))}
                      {!suggestions.length && (
                        <div className="empty">{loading ? 'Loading…' : 'No matching contacts'}</div>
                      )}
                      {max < suggestions.length && (
                        <button className="moreRows" onClick={() => limit(max + 50)}>
                          More contacts
                        </button>
                      )}
                    </section>
                  )}
                  {task && (!small || drawer) && (
                    <>
                      {small && (
                        <button
                          className="mobile-shade detailshade"
                          aria-label="Close profile"
                          onClick={() => detail(false)}
                        />
                      )}
                      <aside className="panel details" key={task.id}>
                        <AnimatePresence mode="wait" initial={false}>
                          {profile(task)}
                        </AnimatePresence>
                      </aside>
                    </>
                  )}
                </div>
              )}
              {page === 'Sequences' && (
                <div className="sequences">
                  {buckets.map((n) => {
                    const rows = all.filter((t) => bucketsFor(t) === n)
                    return (
                      <section className="panel" key={n}>
                        <div className="sq-icon">
                          <Workflow size={22} />
                        </div>
                        <h2>{n}</h2>
                        <p>{rows.length} open tasks</p>
                        {rows.slice(0, max).map((t) => (
                          <button className="contact" key={t.id} onClick={() => jump(t)}>
                            <Face id={byId.get(t.pid)!.name} size={31} />
                            <span>
                              <strong>{byId.get(t.pid)!.name}</strong>
                              <small>
                                {t.type} · {niceDate(t.day)}
                              </small>
                            </span>
                            <ChevronRight size={15} />
                          </button>
                        ))}
                        {max < rows.length && (
                          <button className="btn" onClick={() => limit(max + 50)}>
                            Show more
                          </button>
                        )}
                      </section>
                    )
                  })}
                </div>
              )}
              {(page === 'Activity' || page === 'Completed') && (
                <Records
                  key={page}
                  session={session}
                  report={report}
                  activity={page === 'Activity'}
                  logged={logged}
                  localDone={localDone}
                  error={reportError}
                  pending={pending}
                />
              )}
            </div>
          </main>
          <AnimatePresence>
            {modal && typeof modal === 'object' && modal.kind === 'filters' && (
              <QueueFilters
                value={advanced}
                initial={modal.field}
                close={close}
                apply={applyFilters}
                tasks={(page === 'Worklist'
                  ? all.filter((t) => filter === 'All tasks' || inView(filter, t, stars))
                  : forPage
                ).filter((t) => tab === 'All tasks' || tab === t.type)}
                byToday={page === 'Worklist' && !allDates}
                scope={page === 'Worklist' ? 'All open' : page}
                partial={partial}
              />
            )}
            {modal && typeof modal === 'object' && modal.kind === 'status' && (
              <LeadStatus
                task={modal.task}
                person={byId.get(modal.task.pid)}
                session={session}
                close={close}
                save={(v) => updateStatus(modal.task, v)}
                busy={busy}
                error={failure}
              />
            )}
            {modal === 'search' && <Results tasks={all} people={byId} close={close} jump={jump} />}
            {typeof modal === 'object' && modal?.kind === 'profile' && (
              <Modal title="Contact profile" cls="fullprofile" close={close}>
                {profile(modal.task, true)}
              </Modal>
            )}
            {typeof modal === 'object' && modal?.kind === 'report' && !demo && (
              <Modal title={modal.name} cls="desk-report" close={close}>
                <div className={common.app + ' ' + panels.sheet}>
                  <Reports
                    area={modal.name}
                    enabled={session.ai}
                    owner={rep}
                    revision={clock}
                    reload={() => tick(Date.now())}
                    plan={() => dialog({ kind: 'report', name: 'Goals' })}
                    enter={(scope) => {
                      go(scope === 'overdue' ? 'Overdue' : 'Worklist')
                      if (scope === 'all') setAllDates(true)
                      if (scope === 'today') setAdvanced({ ...blankFilters, country: countries, from: today, to: today })
                    }}
                  />
                </div>
              </Modal>
            )}
            {typeof modal === 'object' && modal?.kind === 'tools' && !demo && (
              <Modal title="Contact tools" cls="desk-contact" close={close}>
                <div className={common.app + ' ' + panels.sheet}>
                  <strong dir="auto">
                    {[byId.get(modal.task.pid)?.name, modal.task.raw.company].filter(Boolean).join(' · ')}
                  </strong>
                  {!toolsTask && <p role="alert">This task changed. Close and refresh the worklist.</p>}
                  {toolsTask && !readOnly && !toolsTask.raw.ownershipConflict && (
                    <TaskReschedule
                      task={toolsTask.raw}
                      mode={mode}
                      disabled={busy}
                      lock={(value) => {
                        mutex.current = value
                        saving(value)
                      }}
                      onSaved={() => {
                        dialog(null)
                        refresh()
                        msg('Task rescheduled in HubSpot')
                      }}
                      onComplete={() => {
                        remove(modal.task)
                        chooseFollowing(modal.task)
                        dialog(null)
                        refresh()
                        msg('Completed in HubSpot · Next call scheduled')
                      }}
                    />
                  )}
                  {toolsTask && (
                    <ContactTools
                      disabled={busy}
                      task={toolsTask.raw}
                      session={session}
                      siblings={raw}
                      refresh={() => {
                        dialog(null)
                        refresh()
                      }}
                      demoReview={modal.review}
                      lock={(value) => {
                        mutex.current = value
                        saving(value)
                      }}
                      openDraft={(k, seed) => {
                        const current = all.find((t) => t.id === modal.task.id)
                        if (
                          !current ||
                          current.raw.contactId !== modal.task.raw.contactId ||
                          current.raw.companyId !== modal.task.raw.companyId
                        ) {
                          msg('The contact changed. Reopen the task before drafting.')
                          return
                        }
                        dialog(null)
                        start(current, k, undefined, seed)
                      }}
                      apply={(progress, stop, keys) =>
                        setData((prev) => {
                          const rows = prev.tasks.map((t) => t.raw)
                          const updated =
                            stop || keys
                              ? reflectStop(rows, modal.task.raw.contactId, stop || '', keys)
                              : progress
                                ? reflectTrials(rows, toolsTask.raw, progress)
                                : rows
                          return { ...mapQueue(updated), partial: prev.partial }
                        })
                      }
                    />
                  )}
                  {toolsTask && toolsTask.raw.owner === session.owner && toolsTask.raw.insights &&
                    toolsTask.raw.contactId && toolsTask.raw.companyId && !toolsTask.raw.ownershipConflict && (
                      <CorrectionForm key={toolsTask.id} task={toolsTask.raw} session={session} />
                    )}
                </div>
              </Modal>
            )}
            {typeof modal === 'object' && modal?.kind === 'editor' && (
              <TaskEditor
                close={close}
                existing={modal.task}
                initialPid={modal.source?.pid}
                people={people}
                onSave={savePlan}
                busy={busy}
                failure={failure}
                owner={demo ? 'Sample' : owner}
              />
            )}
            {typeof modal === 'object' && modal?.kind === 'complete' && (
              <Modal title={demo ? 'Complete sample task?' : 'Complete this task in HubSpot?'} close={close}>
                <p className="explain">
                  <strong>
                    {byId.get(modal.task.pid)?.name} · {modal.task.type}
                  </strong>
                  <br />
                  {modal.task.raw.subject}
                  <br />
                  <br />
                  {modal.task.raw.mailReceipt && modal.task.raw.mailReceipt !== 'logged' && (
                    <strong>
                      Check sends first. This email is unconfirmed and will leave the review list.
                    </strong>
                  )}
                  This closes only this task. It won’t schedule a follow-up, send a message or log one.
                  <br />
                  {demo
                    ? 'Practice notes stay in this tab only.'
                    : 'Saved HubSpot notes stay on the timeline.'}
                  {all.some((t) =>
                    t.id !== modal.task.id && t.followup && sameTaskContact(t.raw, modal.task.raw),
                  ) && (
                    <>
                      <br />
                      <strong>Another follow-up is open. Check Overview before scheduling another.</strong>
                    </>
                  )}
                </p>
                {failure && (
                  <p role="alert" className="problem">
                    {failure}
                  </p>
                )}
                <div className="actions">
                  <button className="btn" onClick={close} disabled={busy}>
                    Cancel
                  </button>
                  <button className="btn" onClick={() => editor(modal.task)} disabled={busy}>
                    <AlarmClock size={15} aria-hidden />
                    Reschedule instead
                  </button>
                  <button className="btn primary" disabled={busy} onClick={() => submit(modal.task)}>
                    <Check size={15} />
                    {busy ? 'Verifying…' : 'Complete task'}
                  </button>
                </div>
              </Modal>
            )}
            {modal === 'settings' && (
              <Modal title="Account & settings" close={close}>
                <div className="hperson">
                  <Face id={session.name} size={48} picture={session.picture} />
                  <div>
                    <h3>{session.name}</h3>
                    <p>{demo ? 'Local preview' : owner + (readOnly ? ' · Preview' : ' · Live HubSpot')}</p>
                  </div>
                </div>
                <div className="settings">
                  {['Compact rows', 'Reduce motion'].map((n, i) => (
                    <button
                      key={n}
                      role="switch"
                      aria-checked={i ? reduced : compact}
                      onClick={() => (i ? motionOff(!reduced) : dense(!compact))}
                    >
                      {n}
                      <i />
                    </button>
                  ))}
                </div>
                <p className="explain">
                  {demo
                    ? 'Sample contacts only.'
                    : session.ai
                      ? 'AI drafting is configured.'
                      : 'AI is unavailable. Check the workspace configuration.'}{' '}
                  Times use Riyadh time.
                </p>
                <div className="actions">
                  {session.chooseOwner && (
                    <button className="btn" onClick={session.chooseOwner}>
                      <Settings2 size={15} />
                      Switch rep
                    </button>
                  )}
                  <button className="btn" onClick={session.logout}>
                    <LogOut size={15} />
                    Sign out
                  </button>
                </div>
              </Modal>
            )}
            {modal === 'help' && (
              <Modal title="Help & shortcuts" close={close}>
                <p className="explain">
                  Worklist includes today’s open tasks and past deadlines. Smart views cover the full loaded
                  queue. Use the contact panel to review a message, open its channel and record the actual
                  outcome. Stars stay on this browser.{' '}
                  {demo || readOnly
                    ? 'Practice notes stay in this session only.'
                    : 'Saved notes are shared with your team on the HubSpot contact and company. Unsaved drafts stay in this session only.'}
                </p>
                {[
                  ['Search', 'Ctrl K'],
                  ['New task', 'N'],
                  ['Start focus', 'F'],
                  ['Next / previous', 'J / K'],
                  ['Shortcuts', '?'],
                ].map(([n, k]) => (
                  <div className="shortcut" key={n}>
                    {n}
                    <kbd>{k}</kbd>
                  </div>
                ))}
              </Modal>
            )}
          </AnimatePresence>
          <AnimatePresence>
            {toast && (
              <motion.div
                role="status"
                className="toast"
                initial={{ opacity: 0, y: 16, x: '-50%' }}
                animate={{ opacity: 1, y: 0, x: '-50%' }}
                exit={{ opacity: 0, y: 10, x: '-50%' }}
              >
                <CircleCheck size={17} />
                {typeof toast === 'string' ? toast : (
                  <>
                    <span>{toast.text} · {niceDate(toast.day)} {niceTime(toast.time)} KSA</span>
                    <button type="button" onClick={() => {
                      const saved = rowsById.get(toast.id)
                      if (saved && saved.day === toast.day) jump(saved)
                      else {
                        go(toast.day > today ? 'Upcoming' : 'Worklist')
                        setSelected(toast.id)
                      }
                      msg('')
                    }}>View task</button>
                  </>
                )}
                <button aria-label="Dismiss" onClick={() => msg('')}>
                  <X size={14} />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        {run && (
          <Outreach
            key={run.t.id}
            task={run.t.raw}
            companyStatus={match?.status}
            seed={run.seed}
            onReceipt={recordMail}
            onQueueChange={refresh}
            session={session}
            prep={prep?.active ? prep : undefined}
            channel={run.k}
            close={() => engage(null)}
            editingFollowUp={typeof modal === 'object' && modal?.kind === 'editor'}
            followUpSaved={run.followUpSaved}
            followUp={
              readOnly || demo
                ? undefined
                : () => {
                    editor(undefined, run.t)
                  }
            }
            next={remaining.length ? () => next() : undefined}
            flow={{
              row: run.t, person: byId.get(run.t.pid), position: run.position,
              total: run.position + remaining.length,
              loadingMore: !!run.known && partial && loading && !remaining.length,
              complete: readOnly || demo || run.t.raw.ownershipConflict ? undefined : () => completeRun(run.t),
              status: readOnly || demo || run.t.raw.ownershipConflict || !run.t.raw.contactId
                ? undefined : value => updateStatus(run.t, value, true),
            }}
            onLogged={(complete, channel, reused) => {
              // A rep can open a call task and switch to a different channel.
              if (!reused) {
                const time = new Date().toLocaleTimeString()
                log((prev) => [{ time, t: run.t, channel }, ...prev])
              }
              if (demo && complete) {
                remove(run.t)
                next()
              } else if (!demo) refresh()
            }}
          />
        )}
      </div>
    </MotionConfig>
  )
}
