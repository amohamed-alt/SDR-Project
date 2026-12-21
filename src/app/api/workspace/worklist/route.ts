import { reserveDay } from '@/lib/day-capacity'
import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { repApi } from '@/lib/workspace-delegation'
import { contactCompanyId, crmId, taskJson } from '@/lib/workspace-task-api'
import { getWorkspaceTask } from '@/lib/workspace-tasks'
import { createWorklistFollowup } from '@/lib/worklist-followup'
import { currentTarget } from '@/lib/work-target'
import * as crm from '@/lib/hubspot'

export const runtime = 'nodejs'
export const maxDuration = 60
const form = z
  .object({
    taskId: crmId,
    contactId: crmId,
    companyId: contactCompanyId,
    expectedDue: z.union([z.iso.datetime(), z.literal('')]),
    due: z.iso.datetime({ precision: 3 }),
    type: z.enum(['Call', 'Email', 'LinkedIn', 'WhatsApp']),
    urgent: z.boolean(),
    note: z.string().trim().max(500).optional(),
    confirm: z.literal(true),
  })
  .strict()
export function POST(req: NextRequest) {
  return repApi(req, 'followup', async ({ owner }) => {
    const input = await currentTarget(owner,form.parse(await req.json()),getWorkspaceTask)
    return taskJson(await createWorklistFollowup(owner, input, crm, getWorkspaceTask, undefined, run=>reserveDay(crm,owner,input.due,'',run)))
  })
}
