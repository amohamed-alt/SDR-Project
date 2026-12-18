import type { NextRequest } from 'next/server'
import { taskJson, crmId } from '@/lib/workspace-task-api'
import { repApi } from '@/lib/workspace-delegation'
import { getWorkspaceTask } from '@/lib/workspace-tasks'
import { draftTask, personalizeNews } from '@/lib/workspace-copy-ai'
import { personalizeEvidence } from '@/lib/personalize-evidence'
import { angleCount, copyAngle } from '@/lib/workspace-copy-angles'
import { rememberDraft } from '@/lib/workspace-hooks'
import { z } from 'zod'
import { caseIds } from '@/lib/conversation-examples'
import { canPrepare, contactBrief } from '@/lib/contact-prep'
import { cachedTaskHiring, taskHiring } from '@/lib/task-hiring'
export const maxDuration = 60
export function POST(req: NextRequest) {
  return repApi(req, 'draft', async ({ owner, preview }) => {
    const data = z
      .union([
        z
          .object({
            taskId: crmId,
            contactId: crmId,
            companyId: crmId,
            lang: z.enum(['ar', 'en']),
            research: z.literal(true),
            personalize: z.literal(true),
            angle: z.literal(0),
          })
          .strict(),
        z
          .object({
            taskId: crmId,
            lang: z.enum(['ar', 'en']),
            research: z.boolean(),
            prepare: z.boolean().optional(),
            alternate: z.boolean().optional(),
            caseId: z.enum(caseIds).optional(),
            angle: z
              .number()
              .int()
              .min(0)
              .max(angleCount - 1)
              .optional(),
          })
          .strict()
          .refine((v) => !v.caseId || !v.research),
      ])
      .parse(await req.json())
    const manual = 'personalize' in data
    const { prepare, caseId, alternate } = manual
      ? { prepare: false, caseId: undefined, alternate: false }
      : data
    if (prepare && (preview || !data.research || caseId || process.env.SDR_AUTO_PREP === 'false'))
      return taskJson({ error: 'unavailable' }, 403)
    const record = await getWorkspaceTask(owner, data.taskId)
    const task = record && { ...record }
    if (
      !task ||
      task.owner !== owner ||
      task.id !== data.taskId ||
      task.doNotContact ||
      task.trials?.replied ||
      task.ownershipConflict ||
      !task.company ||
      task.status === 'COMPLETED' ||
      /@(?:[a-z0-9-]+\.)*(?:evalufy\.com|talentera\.com|bayt\.com|bayt\.net)$/i.test(task.email)
    )
      return taskJson({ error: 'unavailable' }, 422)
    try {
      let fallbackReason = 'unavailable'
      let intelligence
      if (manual) {
        if (
          process.env.DEMO_MODE === 'true' ||
          !canPrepare(task) ||
          !task.ats?.linked ||
          task.contactId !== data.contactId ||
          task.companyId !== data.companyId ||
          task.trials?.evidenceUnavailable ||
          !['NOT_STARTED', 'IN_PROGRESS', 'WAITING', 'DEFERRED'].includes(task.status)
        )
          return taskJson({ error: 'unavailable' }, 422)
        const [scan, news] = await Promise.all([personalizeEvidence(task), personalizeNews(task)])
        task.ats = scan.ats ?? task.ats
        task.hiring = scan.hiring
        intelligence = { ...scan.evidence, news }
      } else if (prepare) {
        if (!canPrepare(task)) return taskJson({ error: 'unavailable' }, 422)
        // Prefer a checked vacancy over another paid search. A pending scan
        // continues in the shared daily worker without holding the contact open.
        const saved = await cachedTaskHiring(task)
        task.hiring = saved ?? (await taskHiring([task]).catch(() => undefined))?.get(task.companyId)
      }
      const { angle, angleLabel } = copyAngle(owner, data.angle ?? alternate)
      const generated = await draftTask(
        { ...task, caseId },
        data.lang,
        data.research,
        (category) => {
          if (category === 'limit') fallbackReason = 'limit'
          if (category === 'budget') fallbackReason = 'budget'
          if (category === 'content validation') fallbackReason = 'validation'
        },
        angle,
        prepare || manual,
        intelligence?.news,
      )
      const result = generated.local
        ? { ...generated, angle, angleLabel, angleCount, fallbackReason }
        : generated
      if (!preview && process.env.DEMO_MODE !== 'true')
        await rememberDraft(task, data.lang, caseId ? { ...result, caseId } : result).catch(() => {})
      const discovery =
        'discovery' in result && typeof result.discovery === 'string' ? result.discovery : undefined
      return taskJson(
        prepare || manual
          ? {
              ...result,
              intelligence,
              brief: contactBrief(task, result.source, result.draft, data.lang, discovery),
            }
          : result,
      )
    } catch (e) {
      return taskJson({ error: 'draft_unavailable' }, e instanceof Error && e.message === 'limit' ? 429 : 503)
    }
  })
}
