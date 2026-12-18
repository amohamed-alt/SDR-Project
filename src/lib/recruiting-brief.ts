import { appliedVia, postedOn, type Method } from './recruiting-evidence.ts'
import { careerChanges } from './career-intel.ts'
import { publicAtsLink } from './workspace-ats-fields.ts'
import {
  greeting,
  marketCode,
  repBrand,
  repLabel,
  type Channel,
  type OutreachLanguage,
} from './outreach-copy.ts'
import type { WorkspaceTask } from './workspace-task-types.ts'

const day = 86400000
export const evidenceDays = 30
function recent(date: string | undefined, now: number, days: number) {
  const time = Date.parse(date || '')
  return time <= now && now - time <= days * day
}
export function usableBrief(t: WorkspaceTask) {
  return !!(
    (!t.hiringReview || t.hiringReview.status === 'released') &&
    t.insights &&
    t.contactId &&
    t.companyId &&
    !t.ownershipConflict &&
    !t.doNotContact &&
    t.ats?.linked !== false &&
    ![t.leadStatus, t.companyLeadStatus].includes('UNQUALIFIED')
  )
}
function role(t: WorkspaceTask) {
  if (/recruit|talent acquisition|التوظيف|استقطاب|\bTA\b/i.test(t.title)) return 'recruiter'
  if (/people|human resources|الموارد البشرية|\bHR(?:BP)?\b|CHRO|talent/i.test(t.title)) return 'people'
  return 'confirm'
}

export function hiringBrief(t: WorkspaceTask, now = Date.now()) {
  if (!usableBrief(t)) return null
  const e = t.recruiting,
    live = t.hiring,
    ats = t.ats
  const fresh = recent(live?.checkedAt, now, 1)
  const job =
    fresh && live?.status === 'verified' && live.activeJobs > 0
      ? live.jobs.find((x) => publicAtsLink(x.url) && x.title?.trim())
      : undefined
  const liveVia = fresh && live?.applyVia && publicAtsLink(live.applyUrl || '') ? live.applyVia : undefined
  const via: Method | undefined =
    liveVia === 'email'
      ? 'recruitment_email'
      : liveVia === 'linkedin'
        ? 'linkedin_apply'
        : liveVia === 'form'
          ? 'direct_cv_form'
          : undefined
  const methods = Array.from(new Set([...(via ? [via] : []), ...(job && live?.portalVendor ? ['ats_portal' as const] : []), ...(e?.methods || [])]))
  const posting = Array.from(new Set([...(e?.posting || []), ...(job?['company_careers' as const]:[])]))
  const recentChannels = recent(e?.observed, now, evidenceDays)
  // A CRM research date can be much newer than the individual ad it links to.
  // Keep the ad as context, without treating its instructions as current policy.
  const singlePost = /^https:\/\/([a-z0-9-]+\.)*linkedin\.com\/(?:posts\/|feed\/update\/|jobs\/view\/)/i
  const documented = (k: string) =>
    recentChannels &&
    e?.links.some((l) => l.channel === k && !singlePost.test(l.url) && !!publicAtsLink(l.url))
  const mail =
    via === 'recruitment_email' || (methods.includes('recruitment_email') && documented('recruitment_email'))
  const emailPost = !!(
    !mail &&
    recentChannels &&
    methods.includes('recruitment_email') &&
    e?.links.some((l) => l.channel === 'recruitment_email' && singlePost.test(publicAtsLink(l.url)))
  )
  const linkedIn =
    posting.includes('linkedin') &&
    recentChannels &&
    e?.links.some(
      (l) =>
        l.channel === 'linkedin' &&
        /^https:\/\/([a-z0-9-]+\.)*linkedin\.com\/(?:jobs\/|posts\/|company\/[^/]+\/jobs|feed\/update\/)/i.test(
          l.url,
        ),
    )
  const form =
    via === 'direct_cv_form' || (methods.includes('direct_cv_form') && documented('direct_cv_form'))
  const linkedInApply =
    via === 'linkedin_apply' || (methods.includes('linkedin_apply') && documented('linkedin_apply'))
  const vendor = typeof ats?.vendor === 'string' ? ats.vendor.trim() : ''
  const noPublic =
    ats?.status === 'not_detected' ||
    e?.category === 'no_visible_ats' ||
    /^no (visible |public )?ats\b/i.test(vendor)
  const generic =
    !vendor ||
    /^(custom|other|unknown|n\/?a|unclear|none|no\b|not\b|branded\b|direct\b|company\b|internal\b|career\b|linkedin\b|indeed\b|bayt\b|email\b|form\b)/i.test(
      vendor,
    )
  const named =
    !generic &&
    !noPublic &&
    e?.category !== 'job_board_signal' &&
    /^[\p{L}\p{N}][\p{L}\p{N} .+&()/_-]{0,58}$/u.test(vendor)
      ? vendor
      : ''
  // Hosting a verified job board is evidence of a public portal, not of the employer's internal software.
  const host = job && publicAtsLink(live?.sourceUrl || '') ? new URL(live!.sourceUrl).hostname : ''
  const board = job && live?.portalVendor ? live.portalVendor : /^(job-)?boards\.greenhouse\.io$/.test(host)
    ? 'Greenhouse'
    : /^jobs(\.eu)?\.lever\.co$/.test(host)
      ? 'Lever'
      : /^(jobs|careers)\.smartrecruiters\.com$/.test(host)
        ? 'SmartRecruiters'
        : host === 'jobs.ashbyhq.com'
          ? 'Ashby'
          : host.endsWith('.recruitee.com')
            ? 'Recruitee'
            : host === 'apply.workable.com'
              ? 'Workable'
              : ''
  const detected = ats?.status === 'detected' && !noPublic
  const mismatch = !!board && (noPublic || (!!named && !named.toLowerCase().includes(board.toLowerCase())))
  const trusted = !!(
    !mismatch &&
    detected &&
    named &&
    e?.confidence === 'high' &&
    publicAtsLink(ats?.evidenceUrl || '') &&
    recent(e.assessed, now, evidenceDays)
  )
  const atsLabel = noPublic
    ? 'No public ATS found'
    : detected
      ? named || 'Portal detected · vendor unclear'
      : named
        ? named + ' · unconfirmed'
        : 'Unknown'
  const hooks: string[] = []
  const graduate = job && live?.graduate && publicAtsLink(live.graduate.url) ? live.graduate : undefined
  const routeChange = careerChanges(t, undefined, now).find((c) => c.kind === 'application')
  if (graduate) hooks.push('graduate')
  if (routeChange) hooks.push('routeChange')
  if (job) hooks.push('job')
  if (mail) hooks.push('email')
  if (emailPost) hooks.push('emailPost')
  if (linkedIn) hooks.push('post')
  if (linkedInApply) hooks.push('apply')
  if (form) hooks.push('form')
  if (trusted) hooks.push('ats')
  if (posting.includes('linkedin') && !linkedIn) hooks.push('checkPost')
  if (methods.includes('recruitment_email') && !mail && !emailPost) hooks.push('checkEmail')
  if (methods.length > 1) hooks.push('multiple')
  if (!trusted && (detected || methods.includes('ats_portal'))) hooks.push('checkAts')
  if (!hooks.length) hooks.push('process')
  const observedChannel = !!(mail || linkedIn || linkedInApply || form)
  const priority = job
    ? live?.newJobs7d
      ? 5
      : 4
    : observedChannel
      ? 3
      : trusted
        ? 2
        : methods.length || posting.length || detected
          ? 1
          : 0
  const badge = job
    ? live?.newJobs7d
      ? 'New posting'
      : 'Open job'
    : mail || emailPost
      ? 'HR email'
      : linkedIn
        ? 'LinkedIn post'
        : linkedInApply
          ? 'LinkedIn Apply'
          : form
            ? 'CV form'
            : trusted
              ? named
              : methods.length
                ? appliedVia[methods[0]]
                : posting.length
                  ? postedOn[posting[0]]
                  : detected
                    ? 'ATS detected'
                    : ''
  const reason = job
    ? job.title
    : mail
      ? 'CVs by email'
      : emailPost
        ? 'Email in LinkedIn ad · verify current method'
        : linkedIn
          ? 'Jobs on LinkedIn'
          : linkedInApply
            ? 'LinkedIn applications'
            : form
              ? 'Direct CV form'
              : trusted
                ? 'ATS portal'
                : methods.length || posting.length
                  ? 'Confirm hiring channels'
                  : detected
                    ? 'Confirm ATS workflow'
                    : 'Check how they hire'
  return {
    job,
    board,
    mismatch,
    methods,
    posting,
    fresh,
    via,
    role: role(t),
    graduate,
    routeChange,
    recentChannels,
    emailPost,
    atsLabel,
    named,
    noPublic,
    detected,
    trusted,
    hooks,
    priority,
    badge,
    reason,
    noted: observedChannel || trusted,
  }
}
export type HiringBrief = NonNullable<ReturnType<typeof hiringBrief>>
export function firstTouch(t: WorkspaceTask) {
  return (
    t.kind === 'new' &&
    t.status === 'NOT_STARTED' &&
    t.lastContacted === '' &&
    !t.onlineSource &&
    !t.form &&
    !t.recentInbound &&
    !t.trials?.attempts &&
    !t.trials?.replied &&
    !t.trials?.connected &&
    !t.trials?.wrong &&
    !t.trials?.email &&
    !t.trials?.linkedin &&
    !t.trials?.whatsapp &&
    !t.mailReceipt
  )
}
export function hiringDraft(
  t: WorkspaceTask,
  b: HiringBrief,
  lang: OutreachLanguage,
  channel: Channel,
  option = b.hooks[0],
) {
  const ar = lang === 'ar',
    eg = ar && marketCode(t.country) === 'EG',
    evalufy = t.owner === 'daniel'
  const line = (en: string, arabic: string, egypt?: string) => (ar ? (eg && egypt ? egypt : arabic) : en)
  // A profile may hold an older brief while a rep is correcting this company.
  const key =
    (!t.hiringReview || t.hiringReview.status === 'released') && b.hooks.includes(option) ? option : 'process'
  const jobTitle = b.job?.title.trim() || ''
  const title =
    /^[\p{L}\p{M}\d][\p{L}\p{M}\d+# &/()–,.-]{0,58}$/u.test(jobTitle) &&
    !/(https|www\.|@|ignore |instructions|click |contact |apply |مطلوب|اضغط|تجاهل)/i.test(jobTitle)
      ? jobTitle
      : ''
  const boardPage =
    b.posting.includes('linkedin') &&
    t.recruiting?.links.some((l) => l.channel === 'linkedin' && /\/company\/[^/]+\/jobs\/?$/i.test(l.url))
  const observed: Record<string, string> = {
    graduate:
      b.graduate?.kind === 'tamheer'
        ? line('I saw your Tamheer opening.', 'شفت إعلانكم لفرصة تمهير.')
        : line('I saw your opening for recent graduates.', 'شفت إعلانكم الموجّه للخريجين الجدد.'),
    routeChange:
      b.routeChange?.before === 'HR email' && b.routeChange.after === 'CV form'
        ? line(
            'I saw a form on the application page that previously listed email.',
            'شفت نموذج تقديم على الصفحة اللي كان مذكور فيها التقديم بالإيميل.',
          )
        : line(
            'I noticed a different application route on your careers page.',
            'لاحظت إن طريقة التقديم الظاهرة على صفحة الوظائف اتغيّرت.',
          ),
    job: title
      ? line(
          'I saw your posting for ' + title + '.',
          'اطّلعت على إعلانكم لوظيفة «' + title + '».',
          'شفت إعلانكم لوظيفة «' + title + '».',
        )
      : line('I saw an opening on your careers page.', 'اطّلعت على إعلان توظيف في صفحة الوظائف عندكم.'),
    email: line(
      'I noticed candidates can send CVs by email.',
      'لاحظت إن التقديم عندكم متاح بإرسال السيرة الذاتية على الإيميل.',
      'لاحظت إنكم بتستقبلوا السير الذاتية على الإيميل.',
    ),
    emailPost: line(
      'I saw a LinkedIn post of yours asking candidates to email their CVs.',
      'شفت في إعلان لكم على LinkedIn إن التقديم كان بالإيميل.',
      'شفت في إعلان ليكم على LinkedIn إن التقديم كان بالإيميل.',
    ),
    post: boardPage
      ? line('I came across your jobs page on LinkedIn.', 'اطّلعت على صفحة وظائفكم على LinkedIn.')
      : line(
          'I saw one of your job posts on LinkedIn.',
          'شفت إعلان توظيف لكم على LinkedIn.',
          'شفت إعلان توظيف ليكم على LinkedIn.',
        ),
    apply: line(
      'I noticed you accept applications on LinkedIn.',
      'لاحظت إن فيه إمكانية للتقديم عندكم عبر LinkedIn.',
    ),
    form: line(
      'I saw the application form on your careers page.',
      'شفت نموذج التقديم في صفحة التوظيف عندكم.',
    ),
    ats: line(
      'I came across your application page on ' + b.named + '.',
      'شفت صفحة التقديم عندكم على ' + b.named + '.',
    ),
  }
  const intro = Object.hasOwn(observed, key) ? observed[key] : ''
  const asks: Record<string, string> = {
    graduate: line(
      'How do you compare applicants with limited experience before interviews?',
      'إزاي بتقارنوا مهارات المتقدمين اللي خبرتهم محدودة قبل المقابلات؟',
    ),
    routeChange: line(
      'Is that specific to this role, or are you bringing applications into one place?',
      'هل ده خاص بالوظيفة دي، ولا بتجمعوا الطلبات كلها في مكان واحد؟',
    ),
    emailPost: line(
      'Do you still collect CVs that way, or do you use a hiring portal now?',
      'هل ما زلتم تستقبلون السير الذاتية بالإيميل، أو انتقلتم لبوابة توظيف؟',
      'لسه بتستقبلوا السير الذاتية كده، ولا بقيتوا تستخدموا بوابة توظيف؟',
    ),
    email: line(
      'How does the team keep track of each CV after it arrives in the inbox?',
      'كيف تتابعون كل طلب بعد ما يوصل للإيميل؟',
      'إزاي بتتابعوا كل طلب بعد ما يوصلكم على الإيميل؟',
    ),
    post: boardPage
      ? line(
          'Where does your team review applications from LinkedIn?',
          'وين يراجع فريقكم طلبات التوظيف اللي تجي من LinkedIn؟',
          'بتراجعوا طلبات التوظيف اللي بتيجي من LinkedIn فين؟',
        )
      : line(
          'Where do those applications go for the first review?',
          'وين يراجع الفريق طلبات الإعلان لأول مرة؟',
          'الفريق بيراجع طلبات الإعلان فين أول ما توصل؟',
        ),
    apply: line(
      'How do you share a shortlist with hiring managers?',
      'كيف تشاركون القائمة المختصرة مع مديري الأقسام؟',
    ),
    form: line(
      'Who reviews each application after the form is submitted?',
      'مين يراجع الطلب بعد تعبئة النموذج؟',
    ),
    ats: line(
      'Which hiring steps, if any, still happen outside the system?',
      'هل فيه خطوة في التوظيف لسه تتم خارج النظام؟',
    ),
    checkPost: line(
      'Do you still advertise roles on LinkedIn or mainly on your careers page?',
      'هل تعلنون عن الوظائف حاليًا على LinkedIn أو تعتمدون أكثر على موقعكم؟',
    ),
    checkEmail: line(
      'Do CVs still come in by email, or do you use a hiring portal now?',
      'هل ما زلتم تستقبلون السير الذاتية بالإيميل، أو عن طريق بوابة توظيف؟',
    ),
    multiple: line(
      'When applications come from different sources, how do you keep them together?',
      'لو وصلت الطلبات من أكثر من قناة، كيف تجمعونها للمراجعة؟',
    ),
    checkAts: line(
      'How do you track candidates from the application to the interview?',
      'كيف تتابعون المرشحين من التقديم لحد المقابلة؟',
    ),
  }
  let ask =
    asks[key] ||
    (b.role === 'people'
      ? line(
          'How do you collect feedback from everyone involved in the hiring decision?',
          'كيف تجمعون تقييمات المشاركين في قرار التوظيف؟',
          'إزاي بتجمعوا تقييمات كل اللي شاركوا في المقابلات؟',
        )
      : line(
          'How does your team decide which applicants to interview first?',
          'كيف تختارون المرشحين للمقابلة الأولى؟',
          'إزاي بتختاروا مين يدخل أول مقابلة؟',
        ))
  if (evalufy && intro && !['emailPost', 'graduate', 'routeChange'].includes(key))
    ask = line(
      'How do you compare candidates’ skills before the first interview?',
      'كيف تقارنون مهارات المرشحين قبل المقابلة الأولى؟',
      'إزاي بتقارنوا مهارات المرشحين قبل أول مقابلة؟',
    )
  if (b.role === 'confirm')
    ask = line(
      'Who would be best to ask about your hiring process?',
      'مين أنسب شخص أسأله عن إجراءات التوظيف عندكم؟',
    )
  const brand = repBrand(t.owner, lang),
    rep = repLabel(t.owner, lang)
  const hello = greeting(t, lang, channel)
  const who =
    channel === 'call' || channel === 'whatsapp'
      ? line(
          ' ' + rep + ' from ' + brand + '.',
          ' معك ' + rep + ' من ' + brand + '.',
          ' معاك ' + rep + ' من ' + brand + '.',
        )
      : ''
  const opening = [intro, ask].filter(Boolean).join(' ')
  const body =
    channel === 'email' ? hello + '\n\n' + opening + '\n\n' + rep + '\n' + brand : hello + who + ' ' + opening
  const subject =
    key === 'job' && title
      ? line('Applications for ', 'طلبات التقديم على ') + title
      : key === 'email' || key === 'emailPost'
        ? line('CVs by email', 'السير الذاتية بالإيميل')
        : evalufy
          ? line('Before interviews', 'قبل المقابلة')
          : line('Application review', 'مراجعة طلبات التوظيف')
  return { body, subject, opening }
}
