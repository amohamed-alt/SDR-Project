import { supportsTaskCall } from "./workspace-call-source.ts";
import { channelBlocked } from './channel-preferences.ts'
import { hasWorkContact } from './work-contact.ts'
import { maqsamPhone } from './maqsam-phone.ts'
import { safeLinkedInProfileUrl } from './linkedin-profile.ts'
import { analyzeContact } from './worklist-assistant.ts'
import type { WorkspaceTask } from './workspace-task-types.ts'
import type { WorklistHistory } from './worklist-history.ts'

export type MessageStep = 'email' | 'whatsapp' | 'linkedin'
export const messageSteps = ['email', 'whatsapp', 'linkedin'] as const
export const stepLabels = { email: 'Email', whatsapp: 'WhatsApp', linkedin: 'LinkedIn' } as const

// A contact's lifetime CRM calls may include unrelated campaigns, other numbers
// or inbound calls. Only the current trial journal can advance this sequence.
export function callAttemptLabel(task: WorkspaceTask) {
  const t = task.trials
  if (task.ownershipConflict) return 'Owner conflict'
  if (task.workspaceStop || channelBlocked(task, 'call')) return 'Calls paused'
  if (t?.replied || t?.evidenceUnavailable) return 'Check reply'
  if (t?.wrong) return 'Wrong number'
  if (t?.connected) return 'Connected'
  if (t?.exhausted || (t?.attempts ?? 0) >= 3) return '3 calls done'
  if (t?.attempts === 2) return '3rd call'
  if (t?.attempts === 1) return '2nd call'
  if (task.kind === 'new' && task.lastContacted === '' && hasWorkContact(task)) return '1st call'
  return 'Check history'
}

export function canRecoverContact(task: WorkspaceTask) {
  const t = task.trials
  return !!(
    supportsTaskCall(task) && task.insights && task.contactId && task.companyId && task.phone &&
    task.doNotContact === false && !task.workspaceStop && !channelBlocked(task, 'call') &&
    ['NOT_STARTED', 'IN_PROGRESS', 'WAITING', 'DEFERRED'].includes(task.status) &&
    (t?.wrong || t?.exhausted) && !t.connected && !t.replied && !t.evidenceUnavailable
  )
}

export function channelStatus(task: WorkspaceTask, history: WorklistHistory, channel: MessageStep) {
  // Gmail records delivery before the HubSpot write. Only the CRM receipt
  // confirms logging, even if the trial journal already shows a send.
  if (channel === 'email' && task.mailReceipt)
    return task.mailReceipt === 'logged' ? 'Logged here' : 'Check receipt'
  if (task.trials?.[channel]) return channel === 'email' ? 'Sent' : 'Logged here'
  const proof = history.coverage?.[channel]
  if (proof === 'logged') return 'Logged'
  if (proof === 'sent') return 'Sent'
  if (proof === 'received') return 'Received'
  if (proof === 'none') return 'No log'
  return 'Unknown'
}

function canReach(task: WorkspaceTask, c: MessageStep) {
  if (channelBlocked(task, c)) return false
  if (c === 'email') return !!task.email && !task.mailReceipt && hasWorkContact(task)
  if (c === 'whatsapp') return task.whatsappOptIn && !!maqsamPhone(task.phone, task.country)
  return safeLinkedInProfileUrl(task.linkedin).startsWith('https://www.linkedin.com/in/')
}

type Recommendation = { hint: string; step?: MessageStep }

export function recommendTouch(
  task: WorkspaceTask, history: WorklistHistory, related: WorkspaceTask[], incomplete: boolean, now: number,
): Recommendation {
  const review = analyzeContact(task, history, related, incomplete, now)
  if (review.optOut || review.intent === 'declined') return { hint: 'Pause and review the latest request.' }
  if (task.trials?.replied || review.latest?.direction === 'Received')
    return { hint: 'Review the reply before another touch.' }
  if (review.promise || [task, ...related].some(t =>
    (t.manualDue || t.repScheduled || t.kind === 'followup') && Date.parse(t.due) > now))
    return { hint: 'Check the agreed next step and timing first.' }
  if (review.restricted) return { hint: 'Check this task before continuing.' }
  if (incomplete || history.partial || history.coverage?.outboundCalls == null)
    return { hint: 'Verify the missing history first.' }
  if (review.latest?.direction === 'Unknown') return { hint: 'Check who sent the last message.' }
  if (task.trials?.connected || history.lastCall?.title === 'Connected')
    return { hint: 'Review the conversation and follow up as agreed.' }
  if (history.lastCall?.title === 'Wrong number') return { hint: 'Verify the phone number before calling.' }
  if (review.recent.some(item => item.channel !== 'Call'))
    return { hint: 'Message in the last 24 hours. Check before repeating.' }
  const attempts = task.trials?.attempts ?? 0
  if (attempts > 0 && attempts < 3) {
    const options: MessageStep[] = attempts === 1 ? ['email', 'whatsapp'] : ['linkedin']
    const step = options.find(c => channelStatus(task, history, c) === 'No log' && canReach(task, c))
    if (step) return { step, hint: 'Check the conversation before sending.' }
    return { hint: 'Keep the next call at its scheduled time.' }
  }
  if (review.recent.length || history.coverage.outboundCalls || task.kind !== 'new')
    return { hint: 'Check prior calls and notes before continuing.' }
  return { hint: 'Review the opener and scheduled time.' }
}
