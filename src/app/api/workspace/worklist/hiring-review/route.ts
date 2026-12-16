import type { NextRequest } from 'next/server'
import { taskApi, taskJson } from '@/lib/workspace-task-api'
import { auditDelegation, repScope } from '@/lib/workspace-delegation'
import { getWorkspaceTask } from '@/lib/workspace-tasks'
import { hiringReviewRequest, recordHiringReview } from '@/lib/hiring-review'

export const runtime = 'nodejs'

export function POST(req: NextRequest) {
  return taskApi(req, 'either', async (actor) => {
    const scope = repScope(req, actor, 'ats')
    if (!scope || scope.preview || req.headers.get('sec-fetch-site') === 'cross-site')
      return taskJson({ error: 'A live workspace is required.' }, 403)
    if (
      !/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type') || '') ||
      Number(req.headers.get('content-length') || 0) > 2048
    )
      return taskJson({ error: 'Invalid correction request.' }, 400)
    const input = hiringReviewRequest.parse(await req.json())
    const task = await getWorkspaceTask(scope.owner, input.taskId)
    auditDelegation(actor, scope, 'ats', req)
    const result = await recordHiringReview(task, actor, scope, input)
    if (result.code !== 200) return taskJson({ error: result.error }, result.code)
    return taskJson({ review: result.review })
  })
}
