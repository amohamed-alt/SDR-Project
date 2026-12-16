import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, stat, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import {
  checkpoint, newCheckpoint, scanTeam, summary,
  type Checkpoint, type TeamHiringStatus, type TeamSource,
} from './team-hiring-scan.ts'

export type { TeamHiringStatus } from './team-hiring-scan.ts'
export const scheduledAt = '01:15'
export const refreshAt = '08:05' // Morning inventory stops adding tasks by 07:55.
const directory = () => join(process.env.SDR_WORKSPACE_DIR || '/app/data/workspace', 'team-hiring-v1')
const runtime = globalThis as typeof globalThis & { __teamHiring?: ReturnType<typeof setInterval> }
export function teamHiringEnabled() {
  return process.env.NODE_ENV === 'production' && process.env.NEXT_RUNTIME === 'nodejs' &&
    !process.env.NODE_TEST_CONTEXT && process.env.DEMO_MODE !== 'true' &&
    process.env.SDR_DAILY_CAREERS !== 'false' && !!process.env.HUBSPOT_PRIVATE_APP_TOKEN?.trim()
}
export function teamHiringActive() {
  return !!runtime.__teamHiring
}
export function teamHiringDay(now = Date.now()) {
  return new Date(now + 3 * 3_600_000).toISOString().slice(0,10)
}

async function restore(dir:string, day:string): Promise<Checkpoint | null> {
  try {
    const text = await readFile(/* turbopackIgnore: true */ join(dir,day+'.json'),'utf8')
    const safe = checkpoint.parse(JSON.parse(text))
    if (safe.day !== day) throw Error('Wrong date in team coverage')
    return safe
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}
export async function readTeamHiringStatus(day:string, dir = directory()): Promise<TeamHiringStatus | null> {
  if (!z.iso.date().safeParse(day).success) return null
  try {
    const data = await restore(dir,day)
    return data && summary(data)
  } catch { return null }
}

// Each attempt owns a distinct directory. Never remove another worker's lock.
// A stopped server stops heartbeating. Only one replacement can claim the next
// number, and the prior worker checks its lease before any apply or checkpoint.
async function lease(dir:string, day:string) {
  await mkdir(/* turbopackIgnore: true */ dir,{recursive:true,mode:0o700})
  const name = (n:number) => join(dir,day+'.lease-'+n)
  let i = 1
  for (;;i++) {
    const file = name(i)
    try {
      await mkdir(/* turbopackIgnore: true */ file,{mode:0o700})
      break
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
      const info = await stat(/* turbopackIgnore: true */ file)
      if (Date.now()-info.mtimeMs < 120_000) return
    }
  }
  const mine = name(i), next = name(i+1)
  let lost = false
  const timer = setInterval(() => {
    const stamp = new Date()
    void utimes(/* turbopackIgnore: true */ mine,stamp,stamp).catch(() => { lost = true })
  },20_000)
  timer.unref()
  async function check() {
    if (lost || await stat(/* turbopackIgnore: true */ next).then(() => true,(e) => {
      if (e.code === 'ENOENT') return false
      throw e
    })) throw Error('Lost team hiring lease')
  }
  return { check, stop: async () => {
    clearInterval(timer)
    // A normal completion needn't delay a second pass at the scheduling boundary.
    await utimes(/* turbopackIgnore: true */ mine, new Date(0), new Date(0))
  } }
}

// No default live provider. Tests and local previews cannot accidentally reach
// HubSpot through a timer or by calling the coverage endpoint.
export async function ensureTeamHiring(
  source: () => Promise<TeamSource>, dir=directory(), now=Date.now,
) {
  const start = now()
  const day = teamHiringDay(start)
  if (start < Date.parse(day+'T'+scheduledAt+':00+03:00')) return
  const phase = start >= Date.parse(day+'T'+refreshAt+':00+03:00') ? 'refresh' : 'daily'
  const done = (data: Checkpoint | null) =>
    data?.finished && (data.phase === phase || data.phase === 'refresh')
  const nextTick = phase === 'daily'
    ? Date.parse(day+'T'+refreshAt+':00+03:00')
    : Date.parse(day+'T'+scheduledAt+':00+03:00') + 86_400_000
  if (done(await restore(dir,day))) return nextTick
  const lock = await lease(dir,day)
  if (!lock) return
  try {
    const saved = await restore(dir,day)
    if (done(saved)) return nextTick
    const data = saved || newCheckpoint(day,new Date(start).toISOString(),phase)
    data.phase = phase
    data.finished = false
    for (const row of Object.values(data.owners)) row.state = 'pending'
    const publish = async () => {
      await lock.check()
      data.updatedAt = new Date(now()).toISOString()
      const file = join(dir,day+'.json')
      const tmp = file + '.' + randomUUID() + '.tmp'
      await writeFile(/* turbopackIgnore: true */ tmp, JSON.stringify(data), {flag:'wx',mode:0o600})
      await rename(/* turbopackIgnore: true */ tmp,/* turbopackIgnore: true */ file)
    }
    await publish()
    const worker = await source()
    await scanTeam(data, {
      ...worker,
      async apply(task,hiring) {
        await lock.check()
        return worker.apply(task,hiring)
      },
    },publish,now)
    return nextTick
  } finally { await lock.stop() }
}

export function startTeamHiringSchedule() {
  if (!teamHiringEnabled() || teamHiringActive()) return
  let busy = false
  let notBefore = 0
  const tick = () => {
    if (busy || Date.now() < notBefore || !teamHiringEnabled()) return
    busy = true
    void ensureTeamHiring(async () => {
      const { workspaceTasks } = await import('./workspace-tasks.ts')
      const { attachHiringReviews } = await import('./hiring-review.ts')
      const { contactStops } = await import('./workspace-contact-stop.ts')
      const { awaitTaskHiring } = await import('./task-hiring.ts')
      const { applyDailyHiring } = await import('./daily-hiring-update.ts')
      return {
        list: workspaceTasks.list, reviews: attachHiringReviews, scan: awaitTaskHiring,
        async apply(task,hiring) {
          if ((await contactStops(task.contactId)).all) return 0
          return applyDailyHiring(task,hiring)
        },
      }
    }).then(next => { notBefore = next ?? 0 })
      .catch(() => console.warn('Could not verify team hiring coverage.')).finally(() => { busy = false })
  }
  runtime.__teamHiring = setInterval(tick, 60_000)
  runtime.__teamHiring.unref()
  tick()
}
