import { channelBlocked } from './channel-preferences.ts'
import { hasWorkContact } from './work-contact.ts'
import { SDR_OWNERS, type SdrKey } from './sdr-owners.ts'
import type { WorkspaceTask } from './workspace-task-types.ts'
import { createJournaledTask, FollowupTaskError } from './rm-task-journal.ts'
import type { FollowupTaskInput } from './hubspot.ts'

type Plan = {
  taskId: string
  contactId: string
  companyId: string
  expectedDue: string
  due: string
  type: 'Call' | 'Email' | 'WhatsApp' | 'LinkedIn'
  urgent: boolean
  note?: string
}
type Crm = Pick<
  typeof import('./hubspot.ts'),
  'readAssociations' | 'batchRead' | 'createFollowupTaskOnce' | 'getPropertyDefinitions' | 'confirmEmptyHistory'
>
const types = { Call: 'CALL', Email: 'EMAIL', WhatsApp: 'TODO', LinkedIn: 'LINKED_IN' } as const
const channels = { Call: 'call', Email: 'email', WhatsApp: 'whatsapp', LinkedIn: 'linkedin' } as const
const open = ['NOT_STARTED', 'IN_PROGRESS', 'WAITING', 'DEFERRED']
const strict = { complete: true, requireEverySource: true } as const
const timestamp = (value: unknown) =>
  /^\d{13}$/.test(String(value)) ? Number(value) : Date.parse(String(value))

async function verifyTaskOptions(crm: Crm, payload: FollowupTaskInput) {
  const expected = {
    hs_task_type: payload.type,
    hs_task_status: 'NOT_STARTED',
    ...(payload.priority ? { hs_task_priority: payload.priority } : {}),
  }
  const fields = await crm.getPropertyDefinitions('tasks', Object.keys(expected)).catch(() => null)
  if (
    !fields ||
    Object.entries(expected).some(
      ([name, value]) =>
        !fields.find((f) => f.name === name)?.options?.some((o) => o.value === value && !o.hidden),
    )
  )
    throw new FollowupTaskError('HubSpot task options could not be verified. No task was created.', 502)
}

export async function createWorklistFollowup(
  owner: SdrKey,
  input: Plan,
  crm: Crm,
  lookup: (rep: SdrKey, id: string) => Promise<WorkspaceTask | null>,
  directory = '/app/data/workspace-tasks',
  guard: <T>(run:()=>Promise<T>)=>Promise<T> = run=>run(),
) {
  const { taskId, contactId, companyId, type, due } = input
  const target = Date.parse(due)
  if (!Number.isFinite(target) || target <= Date.now() || target > Date.now() + 366 * 86400000)
    throw new FollowupTaskError('Pick a future time within the next year.', 400)
  const ownerId = SDR_OWNERS[owner].ownerId
  const source = async () => {
    const t = await lookup(owner, taskId)
    if (
      !t ||
      !hasWorkContact(t) ||
      [t.leadStatus,t.companyLeadStatus].some(value=>value?.trim().toUpperCase()==='UNQUALIFIED') ||
      t.trials?.evidenceUnavailable ||
      t.id !== taskId ||
      t.owner !== owner ||
      t.contactId !== contactId ||
      t.companyId !== companyId ||
      t.due !== input.expectedDue ||
      !open.includes(t.status) ||
      t.doNotContact !== false ||
      channelBlocked(t, channels[type]) ||
      t.trials?.wrong ||
      t.trials?.exhausted ||
      t.trials?.replied
    )
      throw new FollowupTaskError('The task changed or this channel is restricted. Refresh the queue.')
    if (type === 'WhatsApp' && !t.whatsappOptIn)
      throw new FollowupTaskError(
        'A verified WhatsApp opt-in is required to schedule a WhatsApp follow-up.',
      )
    if (
      (type === 'Email' && !t.email) ||
      (type === 'LinkedIn' && !t.linkedin) ||
      ((type === 'Call' || type === 'WhatsApp') && !t.phone)
    )
      throw new FollowupTaskError('This contact has no verified destination for that channel.')
    return t
  }
  const t = await source()
  const title = ['Follow-up', type, [t.firstName, t.lastName].filter(Boolean).join(' '), t.company]
    .filter(Boolean)
    .join(' · ')
    .replace(/[<>\r\n]/g, ' ')
    .slice(0, 180)
    .trim()
  const payload: FollowupTaskInput = {
    contactId,
    ...(companyId ? { companyId } : {}),
    dealId: '',
    ownerId,
    dueAt: due,
    type: types[type],
    title,
    ...(input.urgent ? { priority: 'HIGH' } : {}),
    ...(input.note
      ? {
          body: input.note
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/\n/g, '<br>'),
        }
      : {}),
  }
  const key = ['worklist', owner, contactId, companyId, type, due].join(':')
  const result = await guard(()=>createJournaledTask({
    directory,
    key,
    lockKey: companyId ? 'company:' + companyId : 'contact:' + contactId,
    payload,
    check: async () => {
      await verifyTaskOptions(crm, payload)
      const prior = (await crm.readAssociations('contacts', 'tasks', [contactId], strict)).get(contactId)
      if (!prior?.includes(taskId) || prior.length > 500)
        throw new FollowupTaskError('Could not check existing tasks. Review this contact in HubSpot.')
      const records = await crm.batchRead('tasks', prior, [
        'hs_task_type',
        'hs_task_status',
        'hs_timestamp',
        'hubspot_owner_id',
        'hs_task_subject',
      ])
      // HubSpot can return a different order. Require a one-to-one match by ID.
      const pending = new Set(prior)
      if (
        records.length !== prior.length ||
        pending.size !== prior.length ||
        records.some((r) => !pending.delete(r.id))
      )
        throw new FollowupTaskError('Incomplete task history. Check HubSpot first.')
      if (
        records.some(
          (r) =>
            !r.archived &&
            open.includes(String(r.properties.hs_task_status)) &&
            r.properties.hubspot_owner_id === ownerId &&
            timestamp(r.properties.hs_timestamp) === target &&
            r.properties.hs_task_type === payload.type,
        )
      )
        throw new FollowupTaskError('A task of this type already exists at that time.')
      await source()
    },
    create: () => crm.createFollowupTaskOnce(payload),
    verify: async (id) => {
      const [rows, people, companyVerified] = await Promise.all([
        crm.batchRead(
          'tasks',
          [id],
          [
            'hs_timestamp',
            'hs_task_subject',
            'hs_task_status',
            'hs_task_type',
            'hs_task_priority',
            'hubspot_owner_id',
          ],
        ),
        crm.readAssociations('tasks', 'contacts', [id], strict),
        companyId
          ? crm.readAssociations('tasks', 'companies', [id], strict).then(links => links.get(id)?.includes(companyId))
          : crm.confirmEmptyHistory('tasks', 'companies', id),
      ])
      const row = rows[0],
        v = row?.properties
      if (
        !row ||
        row.archived ||
        row.id !== id ||
        v.hubspot_owner_id !== ownerId ||
        v.hs_task_subject !== title ||
        v.hs_task_type !== payload.type ||
        v.hs_task_status !== 'NOT_STARTED' ||
        timestamp(v.hs_timestamp) !== target ||
        (input.urgent && v.hs_task_priority !== 'HIGH') ||
        !people.get(id)?.includes(contactId) ||
        (!companyId && people.get(id)?.length !== 1) ||
        !companyVerified
      )
        throw new FollowupTaskError(
          'Creation could not be verified. Review HubSpot before retrying.',
          502,
        )
      return row
    },
  }))
  return { created: true, taskId: result.task.id, reused: result.reused }
}
