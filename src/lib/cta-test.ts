import type { WorkspaceTask } from './workspace-task-types.ts'
import type { OutreachLanguage } from './outreach-copy.ts'
import { replaceAsk, type MessageText } from './message-options.ts'
import { reviewMessage } from './message-review.ts'
import { channelBlocked } from './channel-preferences.ts'

export type CtaArm = 'A' | 'B'
type Identity = Pick<WorkspaceTask, 'owner' | 'companyId' | 'contactId' | 'id' | 'email'>
// Kept in component state only. A fresh review is needed on another task or tab.
export type CtaReceipt = MessageText & Identity & { lang: OutreachLanguage; arm: CtaArm }

// Stable company-level bucketing, shared by the browser and the confirmed-send ledger.
// Version the allocation and copy together. Do not use numeric CRM IDs as JS numbers.
export function ctaArm(companyId: string): CtaArm | undefined {
  if (!/^[1-9]\d{0,19}$/.test(companyId)) return
  let hash = 2166136261
  for (const c of 'sdr-cta-v1/' + companyId) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619)
  hash ^= hash >>> 16
  hash = Math.imul(hash, 0x7feb352d)
  hash ^= hash >>> 15
  return hash & 1 ? 'B' : 'A'
}

function question(owner: string, arm: CtaArm, lang: OutreachLanguage) {
  const assessment = owner === 'daniel'
  if (lang === 'ar') {
    if (arm === 'A') return assessment
      ? 'يناسبك أرسل لك نموذجًا قصيرًا لتقييم إجابات المرشحين؟'
      : 'يناسبك أرسل لك نموذجًا قصيرًا لجمع ملاحظات المقابلة؟'
    return assessment
      ? 'كيف تقارنون إجابات المرشحين على نفس التمرين عندكم؟'
      : 'كيف تجمعون ملاحظات المقابلة من أعضاء الفريق عندكم؟'
  }
  if (arm === 'A') return assessment
    ? 'May I share a short example of how to score candidate responses?'
    : 'May I share a short example of how to capture interview feedback?'
  return assessment
    ? 'How does your team compare candidate responses to the same exercise?'
    : 'How does your team collect feedback from the interview panel?'
}

export function ctaOffer(task: WorkspaceTask, lang: OutreachLanguage, draft: MessageText) {
  const arm = ctaArm(task.companyId)
  if (!arm || !task.contactId || !task.email || !task.id || task.kind !== 'new' ||
      task.status !== 'NOT_STARTED' || task.lastContacted !== '' || task.trials ||
      task.form || task.recentInbound || task.onlineSource || task.manualDue ||
      task.repScheduled || task.mailReceipt || task.workspaceStop || channelBlocked(task, 'email')) return
  const review = reviewMessage('email', draft.body, draft.subject, lang)
  if (review.warnings.length || !review.ask || review.ask === review.opener) return
  const ask = question(task.owner, arm, lang)
  const body = replaceAsk(draft.body, review.ask, ask)
  if (!body) return
  const { owner, contactId, companyId, id, email } = task
  const receipt: CtaReceipt = { owner, contactId, companyId, id, email, arm, lang, subject: draft.subject, body }
  return { receipt, ask }
}

// Only an explicit opt-in with identical reviewed copy can mark the existing Gmail request.
// An edited subject, sender signature or recipient drops the marker without affecting delivery.
export function ctaHeaders(task: Identity, lang: OutreachLanguage, current: MessageText, receipt?: CtaReceipt): Record<string,string> {
  if (!receipt || receipt.lang !== lang || receipt.id !== task.id || receipt.owner !== task.owner ||
      receipt.email !== task.email || receipt.companyId !== task.companyId || receipt.contactId !== task.contactId ||
      current.body.trim() !== receipt.body.trim() || current.subject.trim() !== receipt.subject.trim() ||
      receipt.arm !== ctaArm(task.companyId)) return {}
  return { 'x-workspace-cta-test': 'v1-' + receipt.arm + '-' + lang }
}

// Never trust a client-declared assignment alone. Verify the actual, single final question
// and recompute the assignment from the company in the successful delivery receipt.
export function confirmedCta(owner: string, message: {
  companyId?: string; channel: string; subject?: string; body: string; ctaTest?: string | null
}) {
  if (message.channel !== 'email' || !message.ctaTest || !message.subject?.trim()) return
  const arm = ctaArm(message.companyId || '')
  if (!arm) return
  for (const lang of ['ar', 'en'] as const) {
    if (message.ctaTest !== 'v1-' + arm + '-' + lang) continue
    const review = reviewMessage('email', message.body, message.subject, lang)
    if (review.warnings.length || review.ask === review.opener || review.ask !== question(owner, arm, lang)) return
    if (!replaceAsk(message.body, review.ask, review.ask)) return
    return { arm, lang }
  }
}
