import { chooseCase, liveResponse, type BuyerReply } from './conversation-kit.ts'
import { channelBlocked } from './channel-preferences.ts'
import { productReview } from './inbound-evidence.ts'
import { hiringBrief } from './recruiting-brief.ts'
import { appliedVia, postedOn } from './recruiting-evidence.ts'
import type { HistoryEntry, WorklistHistory } from './worklist-history.ts'
import type { WorkspaceTask } from './workspace-task-types.ts'

const day = 86400000
const open = ['NOT_STARTED', 'IN_PROGRESS', 'WAITING', 'DEFERRED']
const normalize = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u0640\u064b-\u065f\p{Cf}]/gu, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/\s+/g, ' ')
    .trim()

// Keep forwarded content, signatures and old questions out of the reply suggestion.
function authored(value: string) {
  return value
    .slice(0, 2000)
    .split(
      /^(?:\s*>|on .{1,280} wrote:|from:|من:|في .{1,260}كتب|--\s*$|-{2,}\s*(?:original|forwarded) message)/im,
      1,
    )[0]
    .trim()
}

export function replyIntent(raw: string): BuyerReply | undefined {
  const s = normalize(authored(raw))
  if (
    /\b(?:unsubscribe|stop|opt out|remove (?:us|me)|(?:do not|don['’]t|never) (?:contact|email|message|call|reach)|no (?:more |further )?(?:emails?|calls?|messages?|contact))\b|(?:لا |ما |مت|مات)(?:ت?تواصل|تتصل|تراسل|ترسل|تبعت|تكلم)|(?:شيل|احذف|امسح|الغاء) ?(?:وني|وا|اشتراكي|الاشتراك|رقمي|اسمي|ايميلي)|(?:مش عايز|لا ارغب|لا اريد).{0,22}(?:رسائل|تواصل|اتصال)|وقف التواصل/.test(
      s,
    )
  )
    return 'stop'
  if (
    /\b(?:not interested|no thanks|not looking (?:to|for)|not a fit|no need)\b|(?:مش|غير|لسنا|مو) مهتم|ما عندنا احتياج|لا نحتاج/.test(
      s,
    )
  )
    return 'declined'
  if (/\b(?:wrong person|not the right person|not responsible)\b|مش (?:انا )?المس[ؤئ]ول|لست المعني/.test(s))
    return 'referral'
  if (/\b(?:price|pricing|quote|quotation|cost|how much)\b|(?:سعر|اسعار|تكلف[ةه]|بكام|تسعير)/.test(s))
    return 'pricing'
  if (
    /\b(?:no demo|(?:do not|don['’]t|cannot|can['’]t|not ready to) (?:schedule|book|arrange|meet|set up))\b|(?:لا نريد|مش عايزين|لا ارغب).{0,20}(?:ديمو|اجتماع|موعد|عرض)/.test(
      s,
    )
  )
    return 'declined'
  if (
    /\b(?:later|next (?:month|week|year|quarter)|call me back|renewal|before we renew|not now)\b|(?:تجديد|كلم[ون]ي|تواصل مع|وقت لاحق|بعد شهر|مش دلوقتي|الاسبوع (?:الجاي|القادم))/.test(
      s,
    )
  )
    return 'timing'
  if (/\b(?:integrat(?:e|ion|es)|api|compatible)\b|(?:تكامل|ربط مع|يتوافق)/.test(s)) return 'integration'
  if (
    /\b(?:already (?:use|have|using)|current (?:ats|system)|happy with)\b|(?:عندنا|لدينا|عندنا بالفعل|نستخدم|بنستخدم) (?:نظام|ats)|نظامنا الحالي/.test(
      s,
    )
  )
    return 'incumbent'
  if (
    /\b(?:send|share|see)\b.{0,50}\b(?:sample|example)\b|(?:ارسل|ابعت|ابعث|شارك).{0,30}(?:مثال|نموذج)/.test(s)
  )
    return 'information'
  if (
    /\b(?:book|schedule|arrange|request|set up)\b.{0,35}\b(?:demo|call|meeting)\b|\b(?:let['’]s meet|walk us through|meet on)\b|(?:احجز|نحدد|نرتب|محتاجين|ممكن).{0,20}(?:ديمو|عرض توضيحي|اجتماع|مكالمة)/.test(
      s,
    )
  )
    return 'interested'
}

// The initial message may have been about a specific vacancy. Do not switch
// to a fictitious exercise or claim an invitation has already been sent.
export function suggestedReply(task: WorkspaceTask, lang: 'ar' | 'en', kind: BuyerReply, source: string) {
  const ar = lang === 'ar'
  if (kind === 'interested')
    return {
      line: ar
        ? 'شكرًا، أراجع المواعيد المتاحة مع الفريق وأرجع لكم بخيارات مناسبة.'
        : 'Thanks. I’ll check our team’s availability and get back to you with options.',
      next: 'Keep their preferred time. Check calendars, time zone and guests before confirming.',
    }
  if (kind === 'timing' && /renew|تجديد/.test(normalize(authored(source))))
    return {
      line: ar
        ? 'أكيد، متى يناسبكم أرجع لكم قبل التجديد؟'
        : 'Of course. When would you like me to check back before renewal?',
      next: 'Use their requested date if provided. Ask only if unclear. A renewal mention alone is not permission to call.',
    }
  if (kind === 'information')
    return {
      line: ar ? 'أكيد، أرسل لكم المثال المطلوب.' : 'Of course. I’ll send the example you requested.',
      next: 'Verify the example and agreed channel. Share only what they requested.',
    }
  return liveResponse(task, lang, chooseCase(task), kind)
}

const ours =
  /\b(?:i|we)(?:['’]ll| will| promised to| agreed to) (?:send|share|provide|call|email|follow up|check|get back|forward)\b|(?:^|\s)(?:وعدت|اتفقنا (?:اني|اننا)|هبعت|حابعت|هرسل|حرسل|سارسل|سنرسل|هكلم|هاتصل|ساتصل|هتابع|هشارك|هراجع|هارجعلك)/
const theirs =
  /\b(?:buyer|client|prospect|customer|they|she|he)(?:['’]ll| will| promised| agreed to) (?:send|share|call|email|check|get back|forward|to|provide)\b|(?:العميل|العميلة|قالت?|هي|هو) (?:وعد|هتبعت|هيبعت|هيرجع|هترجع|هيرسل|هترسل|سيرسل|سترسل|هيشوف|هتشوف)/
const noteParts = (value: string) =>
  value
    .split(/[\n،؛;!?؟]|\.\s+/)
    .map((s) => s.trim())
    .filter(Boolean)

function commitment(item: HistoryEntry) {
  const note = item.channel === 'Call' || item.channel === 'Note'
  if (!note && !['Sent', 'Received'].includes(item.direction || '')) return
  for (const part of noteParts(authored(item.text))) {
    const s = normalize(part)
    // A call note is written by the rep regardless of the call's direction.
    if (note && theirs.test(s)) return { side: 'buyer', part, item } as const
    if (ours.test(s)) return { side: item.direction === 'Received' ? 'buyer' : 'team', part, item } as const
  }
}

// Require an explicit shared object, not a common word like "follow-up" or "send".
const topics = [
  /\b(?:pricing|price|proposal|quote|quotation)\b|سعر|اسعار|تسعير|عرض مالي/,
  /\b(?:sample|example|template)\b|نموذج|مثال/,
  /\b(?:brochure|profile|deck)\b|بروفايل|ملف تعريفي/,
  /\b(?:timeline|schedule)\b|جدول زمني/,
  /\b(?:contract|agreement)\b|العقد|الاتفاقية/,
  /\b(?:renewal|renew)\b|تجديد/,
]

export function analyzeContact(
  task: WorkspaceTask,
  history: WorklistHistory,
  related: WorkspaceTask[],
  incomplete: boolean,
  now: number,
) {
  const { messages, lastNote, lastCall, partial } = history
  const entries = [...messages, lastCall, lastNote]
    .filter((v): v is HistoryEntry => !!v && v.at > 0 && v.at <= now)
    .sort((a, b) => b.at - a.at)
  const recent = entries.filter(
    (e, i) =>
      now - e.at <= day &&
      (e.direction === 'Sent' || e.direction === 'Outgoing') &&
      entries.findIndex(
        (other) => other.at === e.at && other.channel === e.channel && other.direction === e.direction,
      ) === i,
  )
  const latest = entries.find((e) => e.channel !== 'Note')
  const fresh =
    latest &&
    latest === entries[0] &&
    now - latest.at <= 14 * day &&
    latest.direction === 'Received' &&
    !partial &&
    !entries.some((e) => e !== latest && e.at === latest.at)
  const intent = fresh ? replyIntent(latest.text) : undefined
  const optOut = entries.some(
    (e) => e.direction !== 'Sent' && e.direction !== 'Forwarded' && replyIntent(e.text) === 'stop',
  )
  const trials = task.trials
  const restricted = !!(
    !task.insights ||
    !task.contactId ||
    !task.companyId ||
    !open.includes(task.status) ||
    task.ownershipConflict ||
    task.doNotContact !== false ||
    task.workspaceStop ||
    (task.mailReceipt && task.mailReceipt !== 'logged') ||
    [task.leadStatus, task.companyLeadStatus].includes('UNQUALIFIED') ||
    trials?.replied ||
    trials?.evidenceUnavailable ||
    trials?.wrong ||
    trials?.exhausted ||
    (task.type === 'TODO' && /^Follow-up · (Wrong number|All trials) ·/i.test(task.subject)) ||
    productReview(task.form, task.owner) ||
    /@(?:[a-z0-9-]+\.)*(?:talentera\.com|evalufy\.com|bayt\.net|bayt\.com)$/i.test(task.email)
  )
  const holds = restricted || optOut || partial || intent === 'declined'
  const channel =
    latest?.channel === 'Email'
      ? 'email'
      : latest?.channel === 'WhatsApp'
        ? 'whatsapp'
        : latest?.channel === 'LinkedIn'
          ? 'linkedin'
          : undefined
  const canSuggest = !!(
    !holds &&
    intent &&
    channel &&
    !channelBlocked(task, channel) &&
    (channel !== 'whatsapp' || task.whatsappOptIn)
  )

  // A more recent message/call may have satisfied a previous promise. Never claim it's overdue.
  const candidate = entries[0]
  const claim = candidate && now - candidate.at <= 30 * day ? commitment(candidate) : undefined
  const existing = [task, ...related].filter(
    (t) =>
      (t.kind === 'followup' || t.repScheduled || t.manualDue) &&
      open.includes(t.status) &&
      t.owner === task.owner &&
      t.companyId === task.companyId &&
      t.contactId === task.contactId,
  )
  const match =
    claim?.side === 'team'
      ? existing.find((t) =>
          topics.some(
            (re) => re.test(normalize(claim.part)) && re.test(normalize([t.subject, t.context].join(' '))),
          ),
        )
      : undefined
  const promise = claim ? { ...claim, match } : undefined
  const canPlan =
    !holds &&
    !incomplete &&
    !match &&
    claim?.side !== 'buyer' &&
    !existing.length &&
    latest?.direction !== 'Unknown' &&
    !(channel && channelBlocked(task, channel)) &&
    (channel !== 'whatsapp' || task.whatsappOptIn)
  return {
    recent,
    intent,
    optOut,
    restricted,
    canSuggest,
    latest,
    promise,
    canPlan,
    existing: existing.length,
  }
}

// Extractive only. Keep the internal marker so the existing outbound paste guard catches this draft.
export function callBrief(task: WorkspaceTask, raw: string, now: number) {
  const parts = noteParts(raw.slice(0, 1600))
  if (!parts.length) return ''
  const evidence = hiringBrief(task, now)
  const context =
    evidence &&
    [
      evidence.trusted ? 'ATS · ' + evidence.named : '',
      evidence.job ? 'Open role · ' + evidence.job.title : '',
      evidence.posting.length
        ? 'Posting channels to verify · ' + evidence.posting.map((k) => postedOn[k]).join(', ')
        : '',
      evidence.methods.length
        ? 'Application methods to verify · ' + evidence.methods.map((k) => appliedVia[k]).join(', ')
        : '',
    ].filter(Boolean)
  const topic = parts.find((p) =>
    /\b(?:needs?|wants?|requests?|requested|asks?|asked|looking for)\b|محتاج|يحتاج|طلب|عايز|مهتم/.test(
      normalize(p),
    ),
  )
  const concern = parts.find((p) =>
    /budget|limit|issue|problem|renew|current|already|existing|ميزاني|تكلف|مشكله|مشكلة|تجديد|حالي|عندهم نظام/.test(
      normalize(p),
    ),
  )
  const refusal = parts.find((p) => ['declined', 'stop'].includes(replyIntent(p) || ''))
  const plan = parts.filter((p) => {
    const s = normalize(p)
    return (
      ours.test(s) ||
      theirs.test(s) ||
      /next step|follow.up|agreed|asked (?:us|me) to|متابعة|اتفقنا|الخطو[ةه] (?:القادمة|الجاي)/.test(s)
    )
  })
  return [
    'Private sales brief · Review before sharing internally',
    [task.company, [task.firstName, task.lastName].filter(Boolean).join(' '), task.title]
      .filter(Boolean)
      .join(' · '),
    ...(refusal ? ['Check contact preference first · ' + refusal] : []),
    ...(context || []),
    topic ? 'Request to verify · ' + topic : 'Note · ' + parts[0],
    'Context to check · ' + (concern || 'Unconfirmed'),
    'Commitments to verify · ' + (plan.join(' / ') || 'Unconfirmed'),
    'Check owner, date and participants before handoff.',
  ].join('\n')
}
