import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { ownerKey, taskApi, taskJson } from '@/lib/workspace-task-api'
import { taskReadOwner } from '@/lib/workspace-task-scope'
import { insightData } from '@/lib/insight-service'
export const runtime = 'nodejs'
export const maxDuration = 60
const params = z.strictObject({ owner: ownerKey, mode: z.enum(['timing', 'accounts']) })
export function GET(req: NextRequest) {
  return taskApi(req, 'either', async (actor) => {
    const query = params.parse(Object.fromEntries(req.nextUrl.searchParams))
    const owner = taskReadOwner(req, actor, query.owner)
    if (query.mode === 'accounts' && actor !== 'manager')
      return taskJson({ error: 'Manager review only.' }, 403)
    return taskJson({ owner, mode: query.mode, data: await insightData(query.mode, owner) })
  })
}
