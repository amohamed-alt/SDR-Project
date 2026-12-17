import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  ATTEMPT_DISPOSITIONS,
  CONNECTED_DISPOSITIONS,
  WRONG_NUMBER_DISPOSITION,
} from './meeting-creator-queue.ts'
import type { WorkspaceTask } from './workspace-task-types.ts'
import type { HubSpotRecord } from './types.ts'

type Crm = Pick<
  typeof import('./hubspot.ts'),
  'batchRead' | 'activityIds' | 'readAssociations' | 'confirmEmptyHistory'
>
type Selection = Pick<WorkspaceTask, 'owner' | 'id' | 'contactId' | 'companyId'>
export type HistoryEntry = {
  channel: 'Email' | 'WhatsApp' | 'LinkedIn' | 'Call' | 'Note'
  direction?: 'Received' | 'Sent' | 'Forwarded' | 'Incoming' | 'Outgoing' | 'Unknown'
  at: number
  title?: string
  text: string
}
export type WorklistHistory = {
  messages: HistoryEntry[]
  lastCall?: HistoryEntry
  lastNote?: HistoryEntry
  partial: boolean
  coverage?: {
    // Contact-level evidence is separate from this task's confirmed trial journal.
    // null means the CRM could not establish an answer, never "no contact".
    outboundCalls: number | null
    email: 'sent' | 'received' | 'logged' | 'none' | null
    whatsapp: 'logged' | 'none' | null
    linkedin: 'logged' | 'none' | null
  }
}

export function historyMatches(task: WorkspaceTask | null, selected: Selection) {
  // insights is set only after checking that both links are unambiguous.
  return (
    !!task?.insights &&
    !task.ownershipConflict &&
    task.owner === selected.owner &&
    task.id === selected.id &&
    task.contactId === selected.contactId &&
    task.companyId === selected.companyId
  )
}

function plain(value: string | null | undefined, limit = 2000) {
  const text = (value || '')
    .slice(0, 60000)
    .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/(?:p|div|li)>/gi, '\n')
    .replace(/<\/?[a-z][^>]{0,4096}>/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#(?:39|x27);|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/[ \r\n]*\n[ \r\n]*/g, '\n')
    .trim()
  return text.length > limit ? text.slice(0, limit) + '…' : text
}

const fields = {
  emails: ['hs_email_direction', 'hs_email_status', 'hs_email_subject', 'hs_email_text', 'hs_email_html'],
  communications: ['hs_communication_channel_type', 'hs_communication_body'],
  calls: ['hs_call_status', 'hs_call_disposition', 'hs_call_direction', 'hs_call_body'],
  notes: ['hs_note_body'],
}
type Kind = keyof typeof fields
type Props = HubSpotRecord['properties']

// The CRM's "logged from" field identifies an app, not a direction. Only a matching
// outbound creation receipt for this rep, task, channel and record establishes a send.
async function outgoing(task: Selection, channel: 'whatsapp' | 'linkedin', directory: string) {
  const name = createHash('sha256').update([task.owner, task.id, channel].join('/')).digest('hex') + '.json'
  try {
    const receipt = JSON.parse(await readFile(/* turbopackIgnore: true */ join(directory, name), 'utf8'))
    if (receipt?.version === 1 && typeof receipt.fingerprint === 'string' && typeof receipt.taskId === 'string')
      return receipt.taskId
  } catch {
    /* Outside the workspace or unavailable. Never guess sender. */
  }
}

function emailDirection(p: Props): HistoryEntry['direction'] {
  if (p.hs_email_status && p.hs_email_status !== 'SENT') return
  if (p.hs_email_direction === 'INCOMING_EMAIL') return 'Received'
  if (p.hs_email_status !== 'SENT' || p.hs_email_direction === 'DRAFT_EMAIL') return
  if (p.hs_email_direction === 'FORWARDED_EMAIL') return 'Forwarded'
  if (['EMAIL', 'OUTGOING_EMAIL', 'OUTGOING'].includes(p.hs_email_direction || '')) return 'Sent'
  return 'Unknown'
}

function messageAt(p: Props) {
  const stamp = p.hs_timestamp || ''
  return /^\d{13}$/.test(stamp) ? Number(stamp) : /^\d{4}-\d{2}-\d{2}T/.test(stamp) ? Date.parse(stamp) : NaN
}

function supported(kind: Kind, p: Props) {
  if (kind === 'emails') return !!emailDirection(p)
  if (kind === 'communications')
    return ['WHATS_APP', 'LINKEDIN_MESSAGE'].includes(p.hs_communication_channel_type || '')
  return true
}

function callOutcome(p: Props) {
  const status = (p.hs_call_disposition || '').toLowerCase()
  if (CONNECTED_DISPOSITIONS.has(status)) return 'Connected'
  if (status === WRONG_NUMBER_DISPOSITION) return 'Wrong number'
  if (ATTEMPT_DISPOSITIONS.has(status) || ['BUSY', 'NO_ANSWER'].includes(p.hs_call_status || ''))
    return 'Unanswered'
  return 'Outcome unavailable'
}

export async function worklistHistory(
  crm: Crm,
  task: Selection,
  signal?: AbortSignal,
  directory = '/app/data/workspace-activities',
): Promise<WorklistHistory> {
  let partial = false
  const uncertain = new Set<Kind>()
  const coverage: NonNullable<WorklistHistory['coverage']> = {
    outboundCalls: null, email: null, whatsapp: null, linkedin: null,
  }
  function incomplete(kind: Kind) {
    uncertain.add(kind)
    partial = true
  }
  const person = task.contactId
  async function idsFor(kind: Kind) {
    if (kind !== 'notes') return crm.activityIds('contacts', person, kind)
    const links = await crm.readAssociations('contacts', 'notes', [person], {
      complete: true,
      allowMissingSources: true,
    })
    return links.get(person) ?? ((await crm.confirmEmptyHistory('contacts', 'notes', person)) ? [] : undefined)
  }

  async function recent(kind: Kind, ids: string[], properties: string[], summarize: boolean) {
    const linked = new Set(ids)
    signal?.throwIfAborted()
    const rows = linked.size ? await crm.batchRead(kind, [...linked], ['hs_timestamp', ...properties]) : []
    const matches = rows.filter(({ id, archived, properties: p }) => {
      if (archived || !linked.delete(id)) return false
      if ((kind === 'communications' && !p.hs_communication_channel_type) ||
          (kind === 'emails' && !p.hs_email_status && p.hs_email_direction !== 'INCOMING_EMAIL')) {
        incomplete(kind)
        return false
      }
      if (!supported(kind, p)) return false
      const at = messageAt(p)
      if (!Number.isFinite(at) || at <= 0 || at > Date.now()) {
        incomplete(kind)
        return false
      }
      return true
    })
    if (linked.size) incomplete(kind)
    if (summarize) {
      // Count all linked metadata before trimming to the six most recent messages.
      // Never use an association or an app's "logged from" field as proof of a send.
      if (kind === 'communications') {
        const types = new Set(matches.map((r) => r.properties.hs_communication_channel_type))
        coverage.whatsapp = types.has('WHATS_APP') ? 'logged' : 'none'
        coverage.linkedin = types.has('LINKEDIN_MESSAGE') ? 'logged' : 'none'
      } else if (kind === 'emails') {
        const directions = new Set(matches.map((r) => emailDirection(r.properties)))
        coverage.email = directions.has('Sent') ? 'sent' : directions.has('Received') ? 'received'
          : matches.length ? 'logged' : 'none'
      } else if (kind === 'calls') {
        const attempts = matches.filter((r) => r.properties.hs_call_direction !== 'INBOUND')
        if (attempts.every((r) => r.properties.hs_call_direction === 'OUTBOUND' &&
          callOutcome(r.properties) !== 'Outcome unavailable')) coverage.outboundCalls = attempts.length
      }
    }
    const limit = kind === 'emails' || kind === 'communications' ? 6 : 1
    return matches.sort((a, b) => messageAt(b.properties) - messageAt(a.properties)).slice(0, limit)
  }

  async function read(kind: Kind): Promise<HistoryEntry[]> {
    try {
      signal?.throwIfAborted()
      const ids = await idsFor(kind)
      if (!ids || ids.length > 500) throw Error()
      // Large histories may include entire HTML email threads. Rank on metadata
      // before asking for bodies, and check those rows again on the second read.
      const metadata =
        kind === 'emails'
          ? fields.emails.slice(0, 2)
          : kind === 'communications'
            ? fields.communications.slice(0, 1)
            : kind === 'calls' ? fields.calls.slice(0, 3) : []
      const newest = ids.length > 12 ? await recent(kind, ids, metadata, true) : null
      const rows = await recent(kind, newest?.map((r) => r.id) ?? ids, fields[kind], !newest)
      if (newest && rows.length !== newest.length) incomplete(kind)
      const [whatsapp, linkedin] =
        kind === 'communications'
          ? await Promise.all([outgoing(task, 'whatsapp', directory), outgoing(task, 'linkedin', directory)])
          : []
      const entries: HistoryEntry[] = []
      for (const { id, properties: p } of rows) {
        const at = messageAt(p)
        if (kind === 'emails') {
          const direction = emailDirection(p)
          if (direction)
            entries.push({
              channel: 'Email',
              direction,
              at,
              title: plain(p.hs_email_subject, 200),
              text: plain(p.hs_email_text) || plain(p.hs_email_html),
            })
        } else if (kind === 'communications') {
          const channel = p.hs_communication_channel_type
          if (channel === 'WHATS_APP' || channel === 'LINKEDIN_MESSAGE') {
            const wa = channel === 'WHATS_APP'
            entries.push({
              channel: wa ? 'WhatsApp' : 'LinkedIn',
              at,
              direction: (wa ? whatsapp : linkedin) === id ? 'Sent' : 'Unknown',
              text: plain(p.hs_communication_body),
            })
          }
        } else if (kind === 'calls') {
          const direction = p.hs_call_direction
          entries.push({
            channel: 'Call',
            direction: direction === 'INBOUND' ? 'Incoming' : direction === 'OUTBOUND' ? 'Outgoing' : 'Unknown',
            at,
            title: callOutcome(p),
            text: plain(p.hs_call_body, 4000),
          })
        } else entries.push({ channel: 'Note', at, text: plain(p.hs_note_body, 650) })
      }
      return entries
    } catch {
      incomplete(kind)
      return []
    }
  }
  const [email, chat, calls, notes] = await Promise.all([
    read('emails'),
    read('communications'),
    read('calls'),
    read('notes'),
  ])
  signal?.throwIfAborted()
  if (uncertain.has('calls')) coverage.outboundCalls = null
  if (uncertain.has('emails')) coverage.email = null
  if (uncertain.has('communications')) coverage.whatsapp = coverage.linkedin = null
  return {
    coverage,
    messages: [...email, ...chat].sort((a, b) => b.at - a.at).slice(0, 6),
    lastCall: calls[0],
    lastNote: notes[0],
    partial,
  }
}
