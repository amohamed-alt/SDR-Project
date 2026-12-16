import { createHash } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { z } from 'zod'
import { SDR_OWNERS, type SdrKey } from './sdr-owners.ts'
import { shouldExcludeHiringCompany } from './hiring-signals-core.ts'
import { newsDomain } from './workspace-news.ts'
import { coverageStatus, usableCareer } from './career-intel.ts'
import { publicAtsLink } from './workspace-ats-fields.ts'
import type { TaskHiring } from './task-hiring-source.ts'
import type { WorkspaceTask } from './workspace-task-types.ts'

const keys = Object.keys(SDR_OWNERS) as SdrKey[]
const owner = z.enum(keys)
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const ownerState = z.enum(['pending', 'running', 'finished', 'partial', 'failed'])
const outcome = z.object({
  checked: z.boolean(), jobs: z.boolean(), methods: z.boolean(),
  appliedBy: owner, fields: z.int().nonnegative(), error: z.boolean(), retry: z.boolean(),
})
// Persist only salted daily identifiers and aggregate facts. A restart or the
// second pass can skip a company without retaining the source or contact.
export const checkpoint = z.object({
  day: z.iso.date(), startedAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
  phase: z.enum(['daily', 'refresh']), finished: z.boolean(),
  owners: z.record(owner, z.object({ state: ownerState, tasks: z.array(digest) })),
  companies: z.record(digest, z.object({ owners: z.array(owner), result: outcome.optional() })),
})
export type Checkpoint = z.infer<typeof checkpoint>
type Counts = {
  state: z.infer<typeof ownerState>
  tasks: number
  companies: number
  checked: number
  jobs: number
  methods: number
  unavailable: number
  updated: number
  fields: number
  errors: number
}
export type TeamHiringStatus = {
  day: string
  state: 'running' | 'finished' | 'partial' | 'failed'
  startedAt: string
  updatedAt: string
  companies: number
  owners: Record<SdrKey, Counts>
}
function eachOwner<T>(make: (key: SdrKey) => T) {
  return Object.fromEntries(keys.map(k => [k, make(k)])) as Record<SdrKey,T>
}
export function summary(data: Checkpoint): TeamHiringStatus {
  const { day, startedAt, updatedAt } = data
  const owners = eachOwner<Counts>(key => ({
    state: data.owners[key].state, tasks: data.owners[key].tasks.length, companies: 0,
    checked: 0, jobs: 0, methods: 0, unavailable: 0, updated: 0, fields: 0, errors: 0,
  }))
  for (const item of Object.values(data.companies)) {
    const r = item.result
    for (const k of item.owners) {
      const row = owners[k]
      row.companies++
      if (!r) continue
      if (r.checked) row.checked++
      else row.unavailable++
      if (r.jobs) row.jobs++
      if (r.methods) row.methods++
      // Coverage belongs to each queue. Count an actual fill once across the team.
      if (r.appliedBy === k) {
        if (r.fields) row.updated++
        row.fields += r.fields
        if (r.error) row.errors++
      }
    }
  }
  const states = keys.map(k => owners[k].state)
  const state = !data.finished ? 'running' : states.every(s => s === 'failed') ? 'failed' :
    states.every(s => s === 'finished') ? 'finished' : 'partial'
  return { day, startedAt, updatedAt, state, companies: Object.keys(data.companies).length, owners }
}

export type TeamSource = {
  list: typeof import('./workspace-tasks.ts').workspaceTasks.list
  reviews: (tasks: WorkspaceTask[]) => Promise<void>
  scan: (tasks: WorkspaceTask[], retry?: boolean) => Promise<Map<string, TaskHiring>>
  apply: (task: WorkspaceTask, evidence: TaskHiring) => Promise<number>
  sleep?: (ms:number) => Promise<unknown>
}
const crmId = /^[1-9]\d{0,19}$/
function eligible(t: WorkspaceTask, rep: SdrKey, cutoff: number) {
  if (t.owner !== rep || ![t.id,t.contactId,t.companyId].every(id => typeof id === 'string' && crmId.test(id)) ||
      !['NOT_STARTED','WAITING','DEFERRED','IN_PROGRESS'].includes(t.status) ||
      !(Date.parse(t.due) < cutoff) || t.workspaceStop || !t.ats?.linked || !usableCareer(t)) return false
  const domain = newsDomain(t.domain)
  return !!domain && !shouldExcludeHiringCompany({ name:t.company, domain })
}

export async function scanTeam(
  data: Checkpoint, source: TeamSource, publish: () => Promise<void>, now: () => number,
) {
  const sleep = source.sleep || pause
  const cutoff = Date.parse(data.day+'T00:00:00+03:00') + 86_400_000
  const hash = (value: string) => createHash('sha256').update(data.day+'|'+value).digest('hex')
  const partial = new Set<SdrKey>()
  const queues = eachOwner(() => new Map<string, WorkspaceTask>())
  for (const key of keys) {
    const row = data.owners[key]
    const seen = new Set(row.tasks)
    let cursor: string | undefined
    row.state = 'running'
    try {
      // "overdue" uses a strict LT timestamp and rechecks open status, owner,
      // contact and company with fresh batch reads. Tomorrow's midnight includes
      // every task due today without scanning later inventory or duplicating pages.
      for (let page = 0; now() < cutoff; page++) {
        if (page === 100) { partial.add(key); break }
        const result = await source.list(key, 'overdue', cursor, new Date(cutoff), true)
        if (result.owner !== key) throw Error('Unexpected task owner')
        const tasks = result.tasks.filter(t => eligible(t,key,cutoff))
        await source.reviews(tasks)
        for (const task of tasks) {
          if (!usableCareer(task)) continue
          seen.add(hash('task:'+task.id))
          const id = hash('company:'+task.companyId)
          const record = data.companies[id] ??= { owners: [] }
          if (!record.owners.includes(key)) record.owners.push(key)
          if ((!record.result || (data.phase === 'refresh' && record.result.retry)) && !queues[key].has(id)) {
            queues[key].set(id,task)
          }
        }
        if (result.after === null) break
        if (!crmId.test(result.after) || BigInt(result.after) <= BigInt(cursor || '0')) throw Error('Invalid page')
        cursor = result.after
        await sleep(500)
      }
    } catch {
      if (cursor || seen.size) partial.add(key)
      else row.state = 'failed'
    }
    row.tasks = [...seen]
    await publish()
    if (now() >= cutoff) break
    await sleep(500)
  }

  const fair = new Map<string, WorkspaceTask>()
  const iterators = keys.map(key => queues[key].entries())
  for (;;) {
    let found = false
    for (const iterator of iterators) {
      const entry = iterator.next()
      if (entry.done) continue
      found = true
      const [id, task] = entry.value
      if (!fair.has(id)) fair.set(id,task)
    }
    if (!found) break
  }
  const entries = [...fair]
  for (let start = 0; start < entries.length && now() < cutoff; start += 28) {
    const batch = entries.slice(start, start+28)
    let evidence: Map<string, TaskHiring>
    try {
      const tasks = batch.map(([,task]) => task)
      evidence = await source.scan(tasks, data.phase === 'refresh')
      // A public check can take several minutes. A correction made while it
      // ran must suppress any subsequent use of that company's evidence.
      await source.reviews(tasks)
    } catch {
      for (const [id] of batch) for (const rep of data.companies[id].owners) partial.add(rep)
      continue
    }
    for (const [id, task] of batch) {
      if (now() >= cutoff) break
      const item = data.companies[id]
      const h = evidence.get(task.companyId)
      const stamp = Date.parse(h?.checkedAt || '')
      if (!usableCareer(task) || !h || h.status === 'pending' || h.issue === 'quota' ||
          !(stamp >= cutoff-86_400_000 && stamp <= now())) {
        for (const rep of item.owners) partial.add(rep)
        continue
      }
      const { status } = coverageStatus({...task, hiring:h}, now())
      const result: z.infer<typeof outcome> = {
        checked: ['jobs','empty','route'].includes(status), jobs: status === 'jobs',
        methods: (!!h.applyVia && !!publicAtsLink(h.applyUrl || '') && h.status !== 'unavailable') ||
          (!!h.portalVendor && h.status==='verified' && !!publicAtsLink(h.sourceUrl)),
        appliedBy: task.owner, fields: 0, error: false, retry:false,
      }
      if (h.status !== 'unavailable') {
        try {
          result.fields = z.int().nonnegative().parse(await source.apply(task,h))
        } catch { result.error = true }
      }
      result.retry = data.phase === 'daily' && !result.fields && (result.error || !result.checked)
      item.result = result
      // Don't lose confirmed counts if a server restarts mid-batch.
      if (result.fields || result.error) {
        await publish()
        await sleep(350)
      }
    }
    await publish()
  }
  for (const item of Object.values(data.companies)) {
    if (!item.result || item.result.error) for (const rep of item.owners) partial.add(rep)
  }
  for (const key of keys) {
    const row = data.owners[key]
    if (row.state !== 'failed') row.state = partial.has(key) || now() >= cutoff ? 'partial' : 'finished'
  }
  data.finished = true
  await publish()
}

export function newCheckpoint(day:string, start:string, phase: Checkpoint['phase']): Checkpoint {
  return { day, startedAt:start, updatedAt:start, phase, finished:false,
    owners: eachOwner(() => ({ state:'pending', tasks:[] })), companies:{} }
}
