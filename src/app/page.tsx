import { AcquisitionDashboard } from '@/components/AcquisitionDashboard'
import { redirect } from 'next/navigation'
import { workspaceDestination } from '@/lib/worklist-entry'
import { projectDashboardSummary } from '@/lib/dashboard-payload'
import { dashboardFilterSchema } from '@/lib/dashboard-query'
import { dashboardRequestKey } from '@/lib/dashboard-request'
import { peekDashboardSnapshot } from '@/lib/dashboard-snapshot'
import { readDashboardView } from '@/lib/dashboard-url-state'
import { dashboardMonthRange } from '@/lib/dashboard-values'
import { createMockDashboard } from '@/lib/mock-data'
import { SDR_OWNERS } from '@/lib/sdr-owners'

export const dynamic = 'force-dynamic'
type AcquisitionOwnerKey = 'marita' | 'daniel' | 'comparison' | 'ursula' | 'zein' | 'intelligence'

function initialOwner(value: string | string[] | undefined): AcquisitionOwnerKey {
  const candidate = Array.isArray(value) ? value[0] : value
  return candidate === 'daniel' ||
    candidate === 'comparison' ||
    candidate === 'ursula' ||
    candidate === 'zein' ||
    candidate === 'intelligence'
    ? candidate
    : 'marita'
}

function serializedSearch(params: Record<string, string | string[] | undefined>) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value])
      search.append(key, item)
  }
  const query = search.toString()
  return query ? `?${query}` : ''
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const owner = initialOwner(params.acq)
  const search = serializedSearch(params)
  // The queue and every SDR tool share one authenticated entry. Explicit analytics
  // links still open the reporting application.
  const daily = params.screen === 'worklist' || params.screen === 'outreach'
  const report = [
    'acq',
    'view',
    'studio',
    'tab',
    'present',
    'tier',
    'country',
    'persona',
    'ownerId',
    'mode',
  ].some((k) => !!params[k])
  const queue =
    params.workspace === '1' && (!params.acq || params.acq === 'marita' || params.acq === 'daniel')
  if (queue || daily || !report) redirect(workspaceDestination(params))
  return (
    <AcquisitionDashboard
      initialOwner={owner}
      initialSearch={search}
      initialSnapshot={firstSnapshot(owner, search)}
    />
  )
}

function firstSnapshot(owner: AcquisitionOwnerKey, search: string) {
  if (owner === 'comparison' || owner === 'intelligence') return
  const params = new URLSearchParams(search)
  const core = owner === 'marita' || owner === 'daniel'
  const requestedView = params.get('view')
  if (core && requestedView && requestedView !== 'core') return

  const view = readDashboardView(search, { ...dashboardMonthRange(), ownerId: SDR_OWNERS[owner].ownerId })
  const parsed = dashboardFilterSchema.safeParse(view.filters)
  if (!parsed.success) return
  const filters = parsed.data
  const profile = 'summary'
  const demoLanding = !params.size || (params.size === 1 && params.has('acq'))
  const snapshot =
    process.env.DEMO_MODE === 'true'
      ? demoLanding
        ? { data: createMockDashboard(filters.from, filters.to, filters.ownerId), refreshing: false }
        : null
      : peekDashboardSnapshot(filters)
  if (!snapshot) return

  return {
    key: dashboardRequestKey(filters, profile),
    data: projectDashboardSummary(snapshot.data),
    refreshing: snapshot.refreshing,
    servedAt: Date.now(),
  }
}
