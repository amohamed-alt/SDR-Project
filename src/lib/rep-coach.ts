import { replyIntent } from './worklist-assistant.ts'
import type { HiringReview } from './hiring-review-types.ts'

type Lang = 'ar' | 'en'
type ReviewListener = (companyId: string, review: HiringReview) => void
const listeners = new Set<ReviewListener>()
export function subscribeHiringReview(listener: ReviewListener) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export function publishHiringReview(companyId: string, review: HiringReview) {
  for (const listener of listeners) listener(companyId, review)
}

const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .replace(/[\u064b-\u065f\u0640\p{Cf}]/gu, '')
    .replace(/[أإآ]/g, 'ا')
    .toLowerCase()
const englishDigits = (s: string) =>
  s.replace(/[٠-٩]/g, (n) => String(n.charCodeAt(0) - 1632)).replace(/[٫,]/g, '.')
export function screeningHours(count: string, minutes: string, alternative: string) {
  const n = englishDigits(count.trim()),
    m = englishDigits(minutes.trim()),
    a = englishDigits(alternative.trim())
  const valid = (value: string) => /^\d{1,4}(?:\.\d{1,2})?$/.test(value) && +value > 0 && +value <= 1440
  if (!/^\d{1,7}$/.test(n) || +n < 1 || +n > 1_000_000 || !valid(m) || (a && !valid(a))) return null
  const current = (+n * +m) / 60
  return { current, projected: a ? (+n * +a) / 60 : null, delta: a ? (+n * (+m - +a)) / 60 : null }
}

// Only matched, task-related skills enter the exercise. Never include free-form
// pasted text, protected characteristics or recruitment contact details.
const skills = [
  {
    match: /\b(?:excel|spreadsheets?|pivot tables?)\b|اكس[يل]ل|جداول البيانات/,
    en: 'spreadsheet analysis',
    ar: 'تحليل الجداول',
    caseEn: 'Two totals in a spreadsheet disagree before a report is due.',
    caseAr: 'قبل تسليم التقرير، ظهر اختلاف بين إجماليين في جدول البيانات.',
    checks: ['Trace source rows', 'Check the formulas', 'Document the correction'],
    arabic: ['تتبّع الصفوف الأصلية', 'مراجعة المعادلات', 'توثيق التصحيح'],
  },
  {
    match: /\b(?:sql|database queries|dashboard|data analysis|power bi)\b|تحليل البيانات|لوح[ةه] المتابع/,
    en: 'data validation',
    ar: 'التحقق من البيانات',
    caseEn: 'A dashboard and a source report show different counts for the same week.',
    caseAr: 'تعرض لوحة المتابعة والتقرير الأصلي عددين مختلفين لنفس الأسبوع.',
    checks: ['Confirm the date range', 'Check duplicate records', 'Reconcile the totals'],
    arabic: ['تحديد الفترة', 'التحقق من التكرار', 'مطابقة الإجماليات'],
  },
  {
    match:
      /\b(?:customer (?:care|complaints?|service|support)|complaints?|refunds?|customer inquiries|call center|client inquiries)\b|خدم[ةه] العملاء|شكاو[ىي]|دعم العملاء/,
    en: 'customer support',
    ar: 'خدمة العملاء',
    caseEn: 'A customer wants a refund today but the payment is still under review.',
    caseAr: 'عميل يطلب استرداد المبلغ اليوم بينما العملية لا تزال قيد المراجعة.',
    checks: ['Clarify the request', 'Check status before promising', 'Give a follow-up time'],
    arabic: ['توضيح الطلب', 'التحقق قبل أي وعد', 'تحديد موعد للمتابعة'],
  },
  {
    match:
      /\b(?:recruit(?:ing|ment|ers?)|screen(?:ing)? (?:resumes|cvs|candidates)|talent acquisition|interviewing|candidate sourcing)\b|توظيف|فرز السير|استقطاب|مقابلات/,
    en: 'candidate screening',
    ar: 'فرز الطلبات',
    caseEn: 'Two reviewers disagree about a shortlist for a new role.',
    caseAr: 'اختلف مراجعان على القائمة المختصرة لوظيفة جديدة.',
    checks: ['Agree job criteria', 'Compare evidence consistently', 'Record gaps to verify'],
    arabic: ['الاتفاق على معايير الوظيفة', 'مقارنة الأدلة بنفس الأسلوب', 'تحديد المعلومات الناقصة'],
  },
  {
    match:
      /\b(?:inventory|warehouse|supply chain|logistics|shipping|deliveries|dispatch)\b|المخزون|المستودع|سلاسل الامداد|الشحن|اللوجست/,
    en: 'operations planning',
    ar: 'تخطيط العمليات',
    caseEn: 'A delivery is delayed and two teams need the same limited stock.',
    caseAr: 'تأخرت شحنة ويحتاج فريقان إلى نفس الكمية المحدودة من المخزون.',
    checks: ['Confirm quantities', 'Prioritize commitments', 'Notify affected teams'],
    arabic: ['تأكيد الكميات', 'ترتيب الالتزامات', 'إبلاغ الفرق المتأثرة'],
  },
  {
    match:
      /\b(?:accounting|invoices?|accounts payable|reconciliation|payroll)\b|الفواتير|المحاسب|الرواتب|تسوي[ةه] الحساب/,
    en: 'reconciliation',
    ar: 'مطابقة الحسابات',
    caseEn: 'An invoice appears twice in the payment queue.',
    caseAr: 'ظهرت فاتورة مرتين في قائمة المدفوعات.',
    checks: ['Match reference IDs', 'Check supporting records', 'Flag the discrepancy'],
    arabic: ['مطابقة المراجع', 'فحص المستندات', 'تسجيل التعارض'],
  },
  {
    match:
      /\b(?:sales|prospecting|business development|negotiation|client acquisition)\b|المبيعات|تطوير الاعمال|التفاوض/,
    en: 'sales discovery',
    ar: 'فهم احتياج العميل',
    caseEn: 'A prospect asks for a quote before explaining the use case.',
    caseAr: 'طلب عميل عرض سعر قبل توضيح الاستخدام المطلوب.',
    checks: ['Clarify the goal', 'Confirm the scope', 'Agree the next step'],
    arabic: ['فهم الهدف', 'تأكيد نطاق الطلب', 'الاتفاق على الخطوة التالية'],
  },
  {
    match:
      /\b(?:javascript|python|typescript|software development|unit tests?|quality assurance|react)\b|تطوير البرمجيات|اختبار البرمجيات/,
    en: 'software quality',
    ar: 'جودة البرمجيات',
    caseEn: 'A customer-facing form sometimes loses a saved draft.',
    caseAr: 'يفقد نموذج يستخدمه العملاء المسودة المحفوظة أحيانًا.',
    checks: ['Reproduce with test data', 'Isolate the change', 'Verify the fix'],
    arabic: ['إعادة الحالة ببيانات تجريبية', 'تحديد التغيير', 'التحقق من الإصلاح'],
  },
  {
    match:
      /\b(?:coordinat(?:e|ion|ing)|teamwork|stakeholders?|project management|prioriti[sz]ation|time management|cross-functional)\b|تنسيق|اصحاب المصلح[ةه]|ادار[ةه] المشاريع|ترتيب الاولويات|ادار[ةه] الوقت/,
    en: 'coordination',
    ar: 'التنسيق بين الفرق',
    caseEn: 'Two departments send conflicting instructions before a deadline.',
    caseAr: 'أرسل قسمان تعليمات متعارضة قبل موعد التسليم.',
    checks: ['Identify the conflict', 'Check ownership', 'Agree a deadline'],
    arabic: ['شرح التعارض', 'تحديد المسؤول', 'الاتفاق على الموعد'],
  },
  {
    match:
      /\b(?:communication|written english|bilingual|arabic and english|presentation skills)\b|التواصل|اجاد[ةه] اللغ|العربي[ةه] والانجليزي[ةه]/,
    en: 'clear communication',
    ar: 'وضوح التواصل',
    caseEn: 'A policy update must reach two teams who use different terms.',
    caseAr: 'يلزم شرح تحديث للإجراءات لفريقين يستخدمان مصطلحات مختلفة.',
    checks: ['State the change', 'Adapt the wording', 'Confirm understanding'],
    arabic: ['توضيح التغيير', 'اختيار التعبير المناسب', 'التأكد من الفهم'],
  },
]
export function roleDemo(description: string, product: 'Talentera' | 'Evalufy', lang: Lang, focus = 0) {
  const text = normalize(description.slice(0, 5000))
  const options = skills.filter((skill) => skill.match.test(text))
  const selected = options[focus] || options[0]
  if (!selected) return null
  const ar = lang === 'ar'
  const exercise = product === 'Evalufy'
  const topic = ar ? selected.ar : selected.en
  const scene = ar ? selected.caseAr : selected.caseEn
  const checks = ar ? selected.arabic : selected.checks
  const question = exercise
    ? ar
      ? 'اكتب أول خطوتين ستنفذهما، واشرح كيف ستتأكد من النتيجة.'
      : 'Write your first two actions and explain how you would check the outcome.'
    : ar
      ? 'كيف تعاملت مع موقف مشابه؟ ما الذي فعلته بنفسك، وما النتيجة؟'
      : 'How did you handle a similar situation? What did you personally do and what changed?'
  const intro = exercise
    ? ar
      ? 'تمرين قصير'
      : 'Short work sample'
    : ar
      ? 'سؤال مقابلة منظم'
      : 'Structured interview'
  const scoring = ar
    ? 'لكل معيار سجّل ما ظهر في الإجابة، وما يحتاج إلى توضيح.'
    : 'For each criterion, record the evidence and what still needs clarification.'
  const hook = exercise
    ? ar
      ? 'هل يناسبكم أشارك تمرينًا قصيرًا على مهارة «' + topic + '» قبل المقابلة؟'
      : 'Would it help to see a short pre-interview exercise on ' + topic + '?'
    : ar
      ? 'هل يناسبكم أشارك نموذجًا لمقارنة ملاحظات المقابلين على مهارة «' + topic + '»؟'
      : 'Would a sample scorecard help interviewers compare notes on ' + topic + '?'
  return {
    options: options.map((s) => (ar ? s.ar : s.en)),
    focus: options.indexOf(selected),
    hook,
    sample: [
      product + ' · ' + intro + ' · ' + topic,
      scene,
      question,
      ...checks.map((c) => '• ' + c),
      scoring,
    ].join('\n'),
  }
}

const clues = [
  {
    name: 'Current process',
    re: /\b(?:currently|using|receive|collect|track|review|inbox|email|portal|ats|excel|spreadsheet|linkedin|shortlist)\b|نستخدم|بنستخدم|ايميل|الايميل|النظام|بوابة|بيستقبل|فرز|نستقبل|لينكد|اكسل/,
    en: 'Where do applications go after a candidate applies?',
    ar: 'أين تراجعون الطلبات بعد تقديم المرشح؟',
  },
  {
    name: 'Need',
    re: /\b(?:delay|slow|missed|problem|manual|bottleneck|need|difficult|hours?|challenge|lose|lost)\b|مشكل|صعوب|تاخير|تضيع|ضياع|محتاج|نحتاج|يدوي|بط[ئء]|ساعات/,
    en: 'Which step, if any, slows the team down most?',
    ar: 'هل فيه خطوة تستغرق من الفريق وقتًا أكثر من المطلوب؟',
  },
  {
    name: 'Volume',
    re: /(?:\d+|[٠-٩]+)\+?\s*(?:cvs?|applications?|candidates?|applicants?|resumes?|مرشح|طلب|سير[ةه]|متقدم|طلبات)/,
    en: 'Roughly how many applications do you review for one opening?',
    ar: 'تقريبًا كم طلبًا تراجعون للوظيفة الواحدة؟',
  },
  {
    name: 'Decision owner',
    re: /\b(?:approv(?:e|al|es)|sign.?off|decision.maker|final decision|budget holder)\b|صاحب القرار|اعتماد|يعتمد|يوافق|القرار عند/,
    en: 'Who else should review the proposed approach with you?',
    ar: 'من المهم أن يراجع معكم الآلية المقترحة؟',
  },
  {
    name: 'Agreed next step',
    re: /\b(?:agreed|promised|scheduled|booked|next step|call back|will send)\b|اتفقنا|وعدت|حددنا|حجزنا|الخطوة التالية|هبعت|سنرسل/,
    en: 'What would be a useful next step, and when would suit you?',
    ar: 'ما الخطوة المناسبة لكم بعد ذلك، ومتى يناسبكم تنفيذها؟',
  },
]
export function coachNotes(raw: string, lang: Lang) {
  const lines = raw
    .slice(0, 10000)
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean)
  if (!lines.length) return null
  const parsed = lines.map((s, i) => {
    const role =
      /^(rep|sdr|seller|buyer|client|customer|prospect|العميل|عميل|المندوب|مندوب)\s*[:：\-]\s*(.+)$/i.exec(s)
    const text = role?.[2] || s
    return {
      i: i + 1,
      who: role ? (/^(rep|sdr|seller|المندوب|مندوب)$/i.test(role[1]) ? 'rep' : 'buyer') : 'note',
      text,
      words: text.split(/\s+/).length,
    }
  })
  const rep = parsed.filter((x) => x.who === 'rep')
  const buyer = parsed.filter((x) => x.who === 'buyer')
  const labelled = rep.length > 0 && buyer.length > 0
  const buyers = parsed.filter((x) => x.who !== 'rep')
  const hold = buyers.some((x) => ['stop', 'declined'].includes(replyIntent(x.text) || ''))
  const evidence = buyers
    .filter((x) => !/[?؟]\s*$/.test(x.text))
    .map((x) => normalize(x.text))
    .join(' ')
  const found = clues.filter((c) => c.re.test(evidence)).map((c) => c.name)
  const missing = clues.filter((c) => !found.includes(c.name))
  const question = !hold && missing.length ? (lang === 'ar' ? missing[0].ar : missing[0].en) : ''
  const count = (rows: typeof parsed) => rows.reduce((n, x) => n + x.words, 0)
  const share = labelled ? Math.round((count(rep) * 100) / (count(rep) + count(buyer))) : null
  const missed = parsed.find(
    (line, i) =>
      line.who === 'buyer' &&
      clues[1].re.test(normalize(line.text)) &&
      parsed[i + 1]?.who === 'rep' &&
      !/[?؟]/.test(parsed[i + 1].text),
  )
  const cue = hold
    ? 'Pause outreach. Confirm preferences in the original conversation.'
    : missed
      ? 'Review buyer turn ' +
        missed.i +
        '. The next rep turn has no question. Explore the impact before proposing a solution.'
      : share !== null && share > 65
        ? 'Try a shorter explanation, then leave room for the buyer to describe their process.'
        : !labelled
          ? 'Speaker labels are needed for conversation feedback. Review what remains unclear before handoff.'
          : 'Check that both parties agreed on the next action and who owns it.'
  return {
    found,
    missing: missing.map((c) => c.name),
    question,
    share,
    hold,
    cue,
    probes: labelled ? rep.filter((x) => /[?؟]/.test(x.text)).length : null,
    followOn:
      missed && !hold
        ? lang === 'ar'
          ? 'كيف يؤثر ذلك على وقت الفريق أو تجربة المرشح؟'
          : 'How does that affect the team’s time or the candidate’s experience?'
        : '',
  }
}
