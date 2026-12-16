import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { appendJournal } from './append-journal.ts'
import {
  corrections,
  evidenceSources,
  type Correction,
  type HiringReview,
  type Provenance,
} from './hiring-review-types.ts'
import type { WorkspaceTask } from './workspace-task-types.ts'
import type { WorkspaceActor } from './workspace-auth.ts'
import type { SdrKey } from './sdr-owners.ts'

const id = z.string().regex(/^[1-9]\d{0,19}$/)
const correction = z.custom<Correction>((v) => typeof v === 'string' && Object.hasOwn(corrections, v))
const source = z.custom<Provenance>((v) => typeof v === 'string' && Object.hasOwn(evidenceSources, v))
export const hiringReviewRequest = z
  .object({
    taskId: id,
    contactId: id,
    companyId: id,
    revision: z.number().int().min(0).max(999998),
    correction,
    source,
    confirm: z.literal(true),
  })
  .strict()
const rep = z.enum(['marita', 'daniel', 'ursula', 'zein'])
const receipt = z
  .object({
    status: z.enum(['held', 'released']),
    revision: z.number().int().min(1).max(999999),
    at: z.iso.datetime(),
    reviewer: z.union([rep, z.literal('manager')]),
    owner: rep,
    correction,
    source,
  })
  .strict()
type Change = z.infer<typeof hiringReviewRequest>

// The review follows the CRM company across task IDs and owners. No direct
// quotes, contact details, transcript or manually pasted JD are persisted.
function folder(company: string, root?: string) {
  return path.join(
    root || process.env.SDR_WORKSPACE_DIR || '/app/data/workspace',
    'hiring-reviews-v1',
    createHash('sha256')
      .update('company:' + company)
      .digest('hex'),
  )
}
export async function readHiringReview(companyId: string, root?: string): Promise<HiringReview | undefined> {
  if (!id.safeParse(companyId).success) return { status: 'unavailable' }
  const dir = folder(companyId, root)
  try {
    const files = await readdir(/* turbopackIgnore: true */ dir).catch((e) => {
      if (e.code === 'ENOENT') return [] as string[]
      throw e
    })
    const name = files
      .filter((f) => /^\d{6}\.json$/.test(f))
      .sort()
      .at(-1)
    if (!name) return undefined
    const review = receipt.parse(
      JSON.parse(await readFile(/* turbopackIgnore: true */ path.join(dir, name), 'utf8')),
    )
    if (
      review.revision !== Number(name.slice(0, 6)) ||
      (review.status === 'released') !== (review.correction === 'verified') ||
      (review.status === 'released' && review.reviewer !== 'manager')
    )
      return { status: 'unavailable' }
    return review
  } catch {
    return { status: 'unavailable' }
  }
}

export async function attachHiringReviews(tasks: WorkspaceTask[], root?: string) {
  const groups = new Map<string, WorkspaceTask[]>()
  for (const task of tasks) {
    if (!task.insights || !task.companyId || task.ownershipConflict) continue
    const group = groups.get(task.companyId) || []
    group.push(task)
    groups.set(task.companyId, group)
  }
  const entries = groups.entries()
  async function worker() {
    for (const [id, group] of entries) {
      const review = await readHiringReview(id, root)
      if (review) for (const task of group) task.hiringReview = review
    }
  }
  await Promise.all(Array.from({ length: Math.min(8, groups.size) }, worker))
}

export async function recordHiringReview(
  task: WorkspaceTask | null,
  actor: WorkspaceActor,
  scope: { owner: SdrKey; preview: boolean },
  input: Change,
  root?: string,
) {
  if (scope.preview || (actor !== 'manager' && actor !== scope.owner))
    return { error: 'A live workspace is required.', code: 403 } as const
  if (
    !task ||
    !task.insights ||
    task.ownershipConflict ||
    task.owner !== scope.owner ||
    task.companyId !== input.companyId ||
    task.contactId !== input.contactId ||
    task.id !== input.taskId ||
    !['NOT_STARTED', 'IN_PROGRESS', 'WAITING', 'DEFERRED'].includes(task.status)
  )
    return { error: 'Refresh the task and check its company.', code: 409 } as const
  const releasing = input.correction === 'verified'
  if (releasing && actor !== 'manager')
    return { error: 'A manager must verify the source before restoring hooks.', code: 403 } as const
  const previous = await readHiringReview(task.companyId, root)
  if (previous?.status === 'unavailable')
    return { error: 'The correction history could not be verified.', code: 503 } as const
  const conflict = { error: 'Review changed. Refresh the worklist before retrying.', code: 409 } as const
  if ((previous?.revision ?? 0) !== input.revision || (releasing && previous?.status !== 'held'))
    return conflict
  const revision = input.revision + 1
  const review = receipt.parse({
    status: releasing ? 'released' : 'held',
    revision,
    reviewer: actor,
    owner: scope.owner,
    correction: input.correction,
    source: input.source,
    at: new Date().toISOString(),
  })
  const file = path.join(folder(task.companyId, root), String(revision).padStart(6, '0') + '.json')
  if (!(await appendJournal(file, review))) return conflict
  const saved = await readHiringReview(task.companyId, root)
  return saved && saved.status !== 'unavailable' && saved.revision === revision
    ? ({ review: saved, code: 200 } as const)
    : conflict
}
