import type { NextRequest } from 'next/server'
import { z } from 'zod'
import * as crm from '@/lib/hubspot'
import { workspaceManagerName } from '@/lib/workspace-auth'
import { repScope } from '@/lib/workspace-delegation'
import { taskApi, taskJson } from '@/lib/workspace-task-api'
import { triggerResults } from '@/lib/trigger-results'

export const runtime = 'nodejs'
const query = z.strictObject({
  days:z.enum(['7','14','30']).default('30'),
  mature:z.enum(['yes','no']).default('no'),
  group:z.enum(['used','recommended']).default('used'),
  channel:z.enum(['email','linkedin','whatsapp','call']).optional(),
  market:z.enum(['SA','AE','EG','KW','QA','BH','OM','LB','JO','OTHER','UNKNOWN']).optional(),
})

export function GET(req: NextRequest) {
  return taskApi(req,'manager',async actor=>{
    const scope=repScope(req,actor,'tasks')
    if(!scope || workspaceManagerName(req)!=='Abdullah') return taskJson({error:'Select a workspace as manager.'},403)
    const p=req.nextUrl.searchParams
    if([...p.keys()].some(key=>p.getAll(key).length!==1))return taskJson({error:'Check report filters.'},400)
    const filter=query.parse(Object.fromEntries(p))
    const days = filter.days==='7' ? 7 : filter.days==='14' ? 14 : 30
    return taskJson(await triggerResults(scope.owner,{...filter,days,mature:filter.mature==='yes'},crm))
  })
}
