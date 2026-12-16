import type { Channel, OutreachLanguage } from './outreach-copy.ts'

const greetings = {
  en: /^(?:hi|hello|hey|dear)\b(?:[ \t]+(?:(?:dr|mr|mrs|ms)\. )?[^,،\n.!?؟]{1,50})?(?:[,،!]|(?=\n|$))\s*/iu,
  ar: /^(?:هلا|أهل[ًا]{1,2}|مرحب[ًا]{1,2}|السلام عليكم)(?:[ \t]+(?:د\. )?[^,،\n.!?؟]{1,50})?(?:[,،!]|(?=\n|$))\s*/u,
}
const sender = /^(?:[\p{L}’'-]+(?: here)? from (?:Talentera|Evalufy)(?: here)?|(?:أنا|معك) [\p{L} ]{1,40} من (?:تالنتيرا|إيفاليوفاي))\.\s*/iu
const signature = /\n(?:--|best(?: regards)?|kind regards|regards|sincerely|thanks|تحياتي|مع التحية)[،,.! \t]*$/imu
const history = /^(?:> |On .+ wrote:|في .+ كتب .+:|-+ ?(?:original|forwarded) message ?-+)/imu
const placeholder = /\{\{|\}\}|\[\[|\$\{|\{[\w. -]+\}|[<[]\s*(?:(?:first|last|full|your|recipient|sender|company)?[ _-]?name|company|title|insert [^\n\]]{1,48}|الاسم|اسم(?:ك| (?:الشركة|العميل|المستلم|المرسل))?|الشركة)\s*[\]>]/iu
const pressure = /^(?:urgent|asap|عاجل)(?=[:!]|$)|\b(?:act now|last chance|today only|limited time offer|reply (?:asap|immediately))\b|آخر فرصة|الفرصة الأخيرة|سارع الآن|احجز الآن|لفترة محدودة/imu
const requestEn = /^(?:(?:please )?(?:reply(?! rates?)|let (?:me|us) know|send (?:me|us)|share|confirm|book a|pick a|schedule a|call me)|(?:could|can|may) (?:i|we|you))\b/iu
const requestAr = /^(?:من فضلك |لو سمحت )?(?:[أا]رسل لي|أخبرني|خبرني|احجز موعد|شارك معي|يرجى|برجاء) /u
const url = /(?<![@\w.])(?:https?:\/\/|www\.)\S*[^\s?!؟.,،]/giu
const quotation = /«[^«»\n]*»|“[^“”\n]*”|"[^"\n]*"/gu

/** Local suggestions only. Keep the rep's exact wording for both excerpts. */
export function reviewMessage(
  channel: Exclude<Channel, 'call'>,
  body: string,
  subject: string,
  language: OutreachLanguage,
) {
  const warnings: string[] = []
  const title = channel === 'email' ? subject.trim() : ''
  const text = body.replace(/\r\n?/g, '\n').trim()
  const thread = channel === 'email' ? history.exec(text) : null
  const draft = text.slice(0, thread?.index).trim()
  const message = draft.split(signature, 1)[0]
    .replace(/\n\n[\p{L} ]{1,40}\n(?:Talentera|Evalufy|تالنتيرا|إيفاليوفاي)$/iu, '')
    .replace(greetings[language], '')
    .replace(sender, '')
    .trim()

  // Candidate examples often contain their own questions. Mask them and URL
  // queries without shifting the offsets used to extract the original copy.
  const mask = (value: string) => ' '.repeat(value.length)
  const visible = message.replace(quotation, mask).replace(url, mask)
  let opener = ''
  let ask = ''
  let asks = 0
  let start = 0
  for (const stop of visible.matchAll(/[!?؟]+|\.(?=\s|$)|\n+|$/gu)) {
    const end = stop.index + stop[0].length
    const sentence = message.slice(start, end).trim()
    const words = visible.slice(start, end).trim()
    start = end
    if (!/[\p{L}\p{N}]/u.test(words)) continue
    opener ||= sentence
    if (/[?؟]/u.test(words) || requestEn.test(words) || requestAr.test(words)) {
      asks++
      ask = sentence
    }
  }

  if (channel === 'email' && !title) warnings.push('Add an email subject.')
  if (placeholder.test(title) || placeholder.test(draft)) warnings.push('Replace the remaining placeholders.')
  if (!message) warnings.push('Add a message for the recipient.')
  else if (!asks) warnings.push('Add one clear question or request.')
  else if (asks > 1) warnings.push('Keep one question or request to make replying easier.')
  if (!thread && /^(?:re|fw|fwd)\s*:/i.test(title)) warnings.push('Use a reply or forward prefix only for a real thread.')
  if (pressure.test(title) || pressure.test(visible)) warnings.push('Remove pressure to reply immediately.')
  if (/[!?؟]{2,}/u.test(title + '\n' + visible)) warnings.push('Use a single punctuation mark.')
  if ((message.match(url)?.length ?? 0) > 1) warnings.push('Keep only the most useful link.')

  return { opener, ask, warnings }
}
