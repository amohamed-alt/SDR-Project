import type { NextRequest } from 'next/server'
import { repApi } from '@/lib/workspace-delegation'
import { contactCompanyId, crmId, taskJson } from '@/lib/workspace-task-api'
import { getWorkspaceTask } from '@/lib/workspace-tasks'
import { historyMatches, worklistHistory } from '@/lib/worklist-history'
import * as crm from '@/lib/hubspot'

export const runtime = 'nodejs'

export function GET(req: NextRequest) {
  return repApi(req, 'tasks', async ({ owner }) => {
    const query = req.nextUrl.searchParams
    if (Array.from(query.keys()).length !== 3) return taskJson({ error: 'Invalid history request.' }, 400)
    const selection = {
      owner,
      id: crmId.parse(query.get('taskId')),
      contactId: crmId.parse(query.get('contactId')),
      companyId: contactCompanyId.parse(query.get('companyId')),
    }
    const task = await getWorkspaceTask(owner, selection.id)
    if (!historyMatches(task, selection))
      return taskJson({ error: 'Refresh this task to check its links.' }, 409)
    req.signal.throwIfAborted()
    return taskJson(await worklistHistory(crm, selection, req.signal))
  })
}
