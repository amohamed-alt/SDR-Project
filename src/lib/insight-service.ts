import * as crm from './hubspot.ts'
import { CONNECTED_CALL_DISPOSITION, hubspotRecordUrl } from './config.ts'
import { type SdrKey, SDR_OWNERS } from './sdr-owners.ts'
import { type HubSpotRecord } from './types.ts'
import { callBins, type Outcome, type Timing } from './insight-plan.ts'
import { qualifyPortfolio, orderDealChecks } from './insight-opportunities.ts'

async function sample(
  type: 'calls' | 'companies',
  props: string[],
  filters: crm.SearchFilter[],
  maxPages: number,
) {
  const rows: HubSpotRecord[] = []
  let after: string | undefined
  let total = 0
  for (let i = 0; i < maxPages; i++) {
    const page = await crm.searchWorkspacePage(
      type,
      props,
      filters,
      type === 'calls' ? '-hs_timestamp' : '-hs_object_id',
      200,
      after,
    )
    rows.push(...page.results)
    total = page.total
    after = page.paging?.next?.after
    if (!after) break
  }
  return { rows, partial: !!after || total > rows.length }
}
async function portfolio() {
  const fields = [
    'name',
    'domain',
    'industry',
    'gtm_industry',
    'gtm_country',
    'country',
    'numberofemployees',
    'gtm_employee_count',
    'gtm_job_application_channels',
    'hs_lead_status',
    'hs_num_open_deals',
    'account_type',
    'account_status',
    'num_associated_deals',
    'company_type',
    'csm',
    'sdr_owner',
    'hubspot_owner_id',
    'notes_last_contacted',
    'notes_next_activity_date',
    'gtm_icp_tier',
    'current_package_v2',
    'talentera_plan',
    'talentera_business_line',
    'hs_current_customer',
    'contract_renewal_date',
    'contract_start_date',
    'gtm_recommended_product',
    'lifecyclestage',
  ]
  const [clients, market, owners] = await Promise.all([
    sample('companies', fields, [{ propertyName: 'account_status', operator: 'EQ', value: 'Active' }], 3),
    sample(
      'companies',
      fields,
      [
        { propertyName: 'domain', operator: 'HAS_PROPERTY' },
        { propertyName: 'industry', operator: 'HAS_PROPERTY' },
        { propertyName: 'country', operator: 'HAS_PROPERTY' },
        { propertyName: 'sdr_owner', operator: 'NOT_HAS_PROPERTY' },
        { propertyName: 'hubspot_owner_id', operator: 'NOT_HAS_PROPERTY' },
        { propertyName: 'hs_num_open_deals', operator: 'EQ', value: '0' },
      ],
      3,
    ),
    crm.listOwners(),
  ])
  const ownerMap = new Map(owners.filter((o) => !o.name.includes('@')).map((o) => [o.id, o.name]))
  const all = [...clients.rows, ...market.rows]
  const now = Date.now()
  const reference = qualifyPortfolio(all, ownerMap, () => '', now).customers
  // The deal rollup is often empty for records with no history. Require direct confirmation.
  const check = market.rows.filter(
    (r) =>
      !r.properties.num_associated_deals &&
      (!r.properties.account_status || r.properties.account_status === 'Never Purchased') &&
      !r.properties.notes_last_contacted &&
      !r.properties.notes_next_activity_date &&
      !r.properties.talentera_plan &&
      !r.properties.current_package_v2 &&
      !r.properties.csm &&
      r.properties.hs_current_customer !== 'yes',
  )
  let unverified = 0
  if (check.length) {
    try {
      const associations = await crm.readAssociations(
        'companies',
        'deals',
        check.map((r) => r.id),
        { complete: true, allowMissingSources: true },
      )
      for (const r of check) if (associations.get(r.id)?.length === 0) r.properties.num_associated_deals = '0'
      const missing = orderDealChecks(
        check.filter((r) => !associations.has(r.id)),
        reference,
      )
      unverified = missing.length
      // Limit follow-up reads and keep every unresolved company out of the shortlist.
      for (let i = 0; i < Math.min(24, missing.length); i += 3) {
        await Promise.all(
          missing.slice(i, i + 3).map(async (r) => {
            if (await crm.confirmEmptyHistory('companies', 'deals', r.id)) {
              r.properties.num_associated_deals = '0'
              unverified--
            }
          }),
        )
      }
    } catch {
      unverified = check.filter((r) => !r.properties.num_associated_deals).length
    }
  }
  const result = qualifyPortfolio(
    all,
    ownerMap,
    (id) => hubspotRecordUrl('company', id),
    now,
    clients.partial || market.partial,
  )
  return { ...result, unverified }
}
async function timing(owner: SdrKey): Promise<Timing> {
  const now = Date.now()
  const id = SDR_OWNERS[owner].ownerId
  const { rows, partial } = await sample(
    'calls',
    ['hubspot_owner_id', 'hs_timestamp', 'hs_call_disposition', 'hs_call_direction'],
    [
      { propertyName: 'hubspot_owner_id', operator: 'EQ', value: id },
      {
        propertyName: 'hs_timestamp',
        operator: 'BETWEEN',
        value: String(now - 60 * 86400000),
        highValue: String(now),
      },
      { propertyName: 'hs_call_direction', operator: 'EQ', value: 'OUTBOUND' },
    ],
    6,
  )
  const associations = await crm.readAssociations(
    'calls',
    'contacts',
    rows.map((r) => r.id),
    { complete: true, allowMissingSources: true },
  )
  const contacts = await crm.batchRead(
    'contacts',
    [...new Set([...associations.values()].filter((ids) => ids.length === 1).map((ids) => ids[0]))],
    ['country', 'jobtitle'],
  )
  const context = new Map(contacts.map((c) => [c.id, c.properties]))
  const outcomes: Outcome[] = []
  for (const row of rows) {
    const ids = associations.get(row.id),
      p = row.properties
    if (ids?.length !== 1 || p.hubspot_owner_id !== id || p.hs_call_direction !== 'OUTBOUND') continue
    const person = ids[0],
      c = context.get(person)
    if (!c?.country || !c.jobtitle) continue
    const disposition = p.hs_call_disposition || ''
    const missed = [
      '9d9162e7-6cf3-4944-bf63-4dff82258764',
      '73a0d17f-1163-4015-bdd5-ec830791da20',
      'b2cf5968-551e-4856-9783-52b3da59a7d0',
    ]
    outcomes.push({
      id: row.id,
      person,
      country: c.country,
      title: c.jobtitle,
      at: Date.parse(p.hs_timestamp || ''),
      result:
        disposition === CONNECTED_CALL_DISPOSITION
          ? 'reached'
          : missed.includes(disposition)
            ? 'missed'
            : 'exclude',
    })
  }
  return {
    bins: callBins(outcomes).filter((b) => b.total >= 10),
    scanned: rows.length,
    matched: outcomes.length,
    partial,
    through: new Date(now).toISOString(),
  }
}
// Cache only public company fields used in manager review and aggregated call bins. Keys are fixed by server-side identity.
const cache = new Map<string, { expires: number; job: Promise<unknown> }>()
export async function insightData(mode: 'accounts' | 'timing', owner: SdrKey) {
  const key = mode === 'accounts' ? 'accounts' : 'timing-' + owner
  const prior = cache.get(key)
  if (prior && prior.expires > Date.now()) return prior.job
  const job = mode === 'accounts' ? portfolio() : timing(owner)
  cache.set(key, { expires: Date.now() + 600_000, job })
  try {
    return await job
  } catch (err) {
    if (cache.get(key)?.job === job) cache.delete(key)
    throw err
  }
}
