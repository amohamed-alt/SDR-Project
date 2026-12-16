import type { NextRequest } from 'next/server'
import { taskApi, taskJson } from '@/lib/workspace-task-api'
import {
  teamHiringActive, teamHiringEnabled, teamHiringDay, scheduledAt, refreshAt, readTeamHiringStatus,
} from '@/lib/team-hiring-schedule'

export const runtime = 'nodejs'

export function GET(req: NextRequest) {
  return taskApi(req, 'manager', async () => {
    const day = teamHiringDay()
    return taskJson({
      day, enabled: teamHiringEnabled(), active: teamHiringActive(), scheduledAt, refreshAt,
      status: await readTeamHiringStatus(day),
    })
  })
}
