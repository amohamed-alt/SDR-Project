import {
  greeting,
  marketCode,
  repBrand,
  repLabel,
  type Channel,
  type OutreachLanguage,
} from './outreach-copy.ts'
import { outreachExample, type OutreachRecipient } from './outreach-personal.ts'

export type WrittenChannel = Exclude<Channel, 'call'>
export type Opening = 'scene' | 'detail' | 'contrast'
export type Ask = 'example' | 'process' | 'meeting'
export type MessageText = { body: string; subject: string }
// Touch only an unambiguous question at the end of an editable draft.
// Leave quoted dialogue, signatures, other requests and free-form edits alone.
export function replaceAsk(body: string, ask: string, replacement: string) {
  if (!ask || !/[?؟]$/u.test(ask) || (body.match(/[?؟]/gu) || []).length !== 1) return null
  const index = body.lastIndexOf(ask)
  if (index < 0 || index !== body.indexOf(ask)) return null
  const tail = body.slice(index + ask.length)
  if (
    tail.trim() &&
    !/^\s*\n[\p{L} ]{1,40}\r?\n(?:Talentera|Evalufy|تالنتيرا|إيفاليوفاي)\s*$/iu.test(tail)
  )
    return null
  const result = body.slice(0, index) + replacement + tail
  return result.length <= 5000 ? result : null
}
type Recipient = OutreachRecipient

// Use only the existing curated example vocabulary. A sample exercise never
// asserts a job opening, an incident at the company or a previous conversation.
export function messageOption(
  person: Recipient,
  channel: WrittenChannel,
  lang: OutreachLanguage,
  opening: Opening,
  goal: Ask,
  alternateSubject = false,
) {
  const ar = lang === 'ar',
    market = marketCode(person.country),
    egypt = ar && market === 'EG'
  const assessment = person.owner === 'daniel'
  const { job, criterion, role, prompt } = outreachExample(person, lang)
  const scene = prompt.split(/[.?؟!]/u)[0].trim()
  const mail = channel === 'email',
    wa = channel === 'whatsapp'
  const topic = ar ? (job ? ' في ' + job : '') : job ? ' for ' + job : ''
  const team = role === 'manager',
    hr = role === 'hr'
  const subjects = assessment
    ? ar
      ? ['موقف واحد وردّان', 'الفرز قبل المقابلة']
      : ['Two replies to one task', 'Before the interview']
    : ar
      ? ['ملاحظة المقابلة', 'القرار بعد المقابلة']
      : ['One interview note', 'After the interview']
  if (job) {
    subjects[1] = ar
      ? (assessment ? 'تقييم مرشحي ' : 'مقابلات ') + job
      : (assessment ? 'Screening for ' : 'Interviews for ') + job
  }
  const hooks = assessment
    ? ar
      ? {
          scene: (egypt ? 'تخيّل الموقف ده قبل المقابلة، ' : 'تمرين قصير قبل المقابلة، ') + scene + '.',
          detail: 'قبل المقابلة، ممكن نطلب من كل مرشّح ردًّا من سطرين على نفس الموقف.',
          contrast: 'سيرتان متقاربتان' + topic + '، لكن أول تصرّف لكل مرشّح قد يحسم الاختيار.',
        }
      : {
          scene:
            'Imagine two applicants handling this situation — ' +
            scene.charAt(0).toLowerCase() +
            scene.slice(1) +
            '.',
          detail: 'One two-line task can show how candidates make a decision before the interview.',
          contrast: 'Two CVs' + topic + ' can look identical until you see how each person responds.',
        }
    : ar
      ? {
          scene: egypt
            ? 'ساعات المقابلة التانية' + topic + ' بتبدأ بنفس سؤال المقابلة الأولى.'
            : 'أحيانًا تبدأ المقابلة الثانية' + topic + ' بنفس سؤال المقابلة الأولى.',
          detail: team
            ? 'ملاحظة قصيرة منك بعد المقابلة قد تغيّر اختيار المرشّح التالي.'
            : hr
              ? 'أحيانًا يفصل بين آخر مقابلة والقرار النهائي تقييم واحد.'
              : 'أحيانًا تكفي ملاحظة واحدة ليعرف زميلك من أين يبدأ المقابلة التالية.',
          contrast: egypt
            ? 'كلمة «مناسب» لوحدها مش هتقول لزميلك يسأل عن إيه في المقابلة التانية.'
            : 'تقييم «مرشّح جيد» وحده ما يوضّح لزميلك على أي نقطة يركّز في المقابلة التالية.',
        }
      : {
          scene:
            'A second interview' +
            (job ? ' for a role in ' + job : '') +
            ' can open with the same question as the first.',
          detail: team
            ? 'One note from you can change who makes the next shortlist.'
            : hr
              ? 'One missing review can hold up a hiring decision.'
              : 'One note can tell the next interviewer exactly where to start.',
          contrast: '“Strong candidate” leaves the next interviewer guessing what to check.',
        }
  // A short notification and a professional DM have different space and purpose.
  if (wa) {
    if (assessment) {
      hooks.detail = ar
        ? 'ممكن نختبر المرشّح' + topic + ' بردّ من سطرين.'
        : 'A two-line exercise can help screen applicants' + topic + '.'
      hooks.contrast = ar
        ? 'نفس الموقف، وردّان مختلفان من مرشّحين.'
        : 'Same task, two very different replies.'
      hooks.scene = ar
        ? 'كمثال للفرز، ' + scene + '.'
        : 'A sample task — ' + scene.charAt(0).toLowerCase() + scene.slice(1) + '.'
    } else {
      hooks.detail = ar
        ? egypt
          ? 'سطر واحد ممكن يوفّر على زميلك تكرار سؤال في المقابلة.'
          : 'سطر واحد يوضّح لزميلك من وين يبدأ المقابلة التالية.'
        : 'One note can show the next interviewer where to start.'
      hooks.scene = ar
        ? 'ممكن نوفر تكرار نفس السؤال في المقابلة الثانية.'
        : 'One line can save repeating an interview question.'
      hooks.contrast = ar
        ? '«مناسب» وحدها تترك القرار مفتوحًا.'
        : '“Good fit” still leaves a decision open.'
    }
  }
  if (channel === 'linkedin') {
    hooks.detail = assessment
      ? ar
        ? 'في الفرز' + topic + '، أحب أبدأ بموقف من يوم العمل.'
        : 'For screening' + topic + ', I like to start with a task from a real workday.'
      : ar
        ? 'في مقابلات ' +
          (job || 'التوظيف') +
          '، أفضّل أن تبدأ الجولة التالية من آخر نقطة وصل لها الفريق.'
        : 'In ' +
          (job ? job + ' ' : '') +
          'interviews, I like to carry one open question into the next round.'
  }
  const hook = hooks[opening]
  let value: string
  if (assessment) {
    value = ar
      ? 'في إيفاليوفاي، نعرض نفس الموقف على المرشّحين ونقارن طريقة ' + criterion + '.'
      : 'With Evalufy, both candidates get the same task. Compare how they ' + criterion + '.'
    if (opening === 'scene')
      value = ar
        ? 'نقارن الردّين في إيفاليوفاي بمعيار واحد، وهو ' + criterion + '.'
        : 'In Evalufy, compare how the two candidates ' + criterion + '.'
    if (!mail)
      value = ar
        ? 'نقارن الردّين من ناحية ' + criterion + '.'
        : 'Compare how the applicants ' + criterion + '.'
  } else {
    value = ar
      ? 'في تالنتيرا، ممكن نترك لزميلنا ملاحظة مثل «شرح المرشّح كيف رتّب المهام، وباقي نعرف كيف تعامل مع التأخير».'
      : 'A sample Talentera note could read “She explained how she set priorities. Next, ask how she handled a delay.”'
    if (job)
      value = ar
        ? 'ممكن نكتب في تالنتيرا «في الجولة التالية، نحتاج مثالًا على ' + criterion + '».'
        : 'A sample Talentera note reads “Next round, ask how they would ' + criterion + '.”'
    if (!mail)
      value = job
        ? ar
          ? 'مثلًا، نطلب من المرشّح مثالًا على ' + criterion + '.'
          : 'For example, ask how they would ' + criterion + '.'
        : ar
          ? 'نسجّل ما اتّضح وما بقي للمراجعة.'
          : 'Record what was clear and what still needs checking.'
    if (hr && opening === 'detail' && mail)
      value = ar
        ? 'أقترح أن تضم ملاحظة المقابلة في تالنتيرا القرار المنتظر واسم المسؤول عنه وموعد المراجعة.'
        : 'I’d use a Talentera interview note to put the pending decision, its owner and the review date together.'
  }
  const asset = assessment
    ? ar
      ? 'مثال لردّين على نفس الموقف'
      : 'two sample answers'
    : ar
      ? 'نموذج لملاحظة مقابلة'
      : 'a sample interview note'
  const where = wa ? (ar ? ' هنا' : ' here') : ''
  const ctas = ar
    ? {
        example:
          (egypt ? 'ينفع أبعت لك ' : market === 'SA' ? 'يناسبك أرسل لك ' : 'ممكن أرسل لك ') +
          asset +
          where +
          '؟',
        process: assessment
          ? egypt
            ? 'بتفضّلوا التمرين قبل المقابلة ولا خلالها؟'
            : 'تفضّلون التمرين قبل المقابلة أم خلالها؟'
          : egypt
            ? 'بتسجّلوا التقييم بعد كل مقابلة ولا آخر اليوم؟'
            : 'تفضّلون تسجيل التقييم بعد كل مقابلة أو في نهاية اليوم؟',
        meeting:
          (egypt ? 'ينفع ناخد عشر دقايق ونراجع ' : 'يناسبك نراجع ') +
          asset +
          (egypt ? ' سوا؟' : ' في عشر دقائق؟'),
      }
    : {
        example: 'May I send you ' + asset + where + '?',
        process: assessment
          ? 'Would you use this before the interview or during it?'
          : 'Do you prefer to capture feedback after each interview or at the end of the day?',
        meeting: 'Would you have ten minutes to review ' + asset + ' together?',
      }
  const ask = ctas[goal]
  const hello = greeting(person, lang, channel)
  const sender = repLabel(person.owner, lang),
    brand = repBrand(person.owner, lang)
  // Match withSender's existing intro and footer markers so switching mailbox
  // never leaves the previous rep's signature in an app-written message.
  const intro =
    hello +
    (ar ? (egypt ? ' أنا ' : ' معك ') + sender + ' من ' + brand : ' ' + sender + ' from ' + brand) +
    '. '
  const body = mail
    ? [hello, hook, value, ask, sender + '\n' + brand].join('\n\n')
    : intro + hook + (wa && opening === 'detail' ? '' : ' ' + value) + '\n' + ask
  return { subject: mail ? subjects[alternateSubject ? 1 : 0] : '', body, hook, ask }
}

export function defaultOpening(person: Recipient, channel: WrittenChannel): Opening {
  if (person.kind === 'followup')
    return channel === 'email' ? 'contrast' : channel === 'linkedin' ? 'scene' : 'detail'
  return channel === 'whatsapp' ? 'detail' : channel === 'linkedin' ? 'contrast' : 'scene'
}
