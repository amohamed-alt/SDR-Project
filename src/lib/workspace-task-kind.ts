export type TaskKind = "followup" | "new" | "unknown";

// Only use action labels and explicit instructions. A task's owner, channel or
// source alone says nothing about whether the rep has contacted this lead.
const followUp = [
  /^(?:follow ?ups?|f\/u|fu|call ?back|call again|return (?:the )?call|reschedul(?:e|ed|ing)|retry|try again)(?: |$)/,
  /^(?:(?:second|third|2nd|3rd|[4-9]th) (?:attempt|trial|call)|(?:attempt|trial) [2-9])(?: |$)/,
  /^(?:customer |client )?(?:asked|requested) (?:to |a )?(?:call ?back|follow ?up|reschedule)(?: |$)/,
  /^(?:(?:ال)?متابع[ةه]|تابع|فولو ?اب|كول باك|(?:اعاد[ةه]|معاود[ةه]) (?:ال)?(?:اتصال|تواصل|جدول[ةه]|محاول[ةه]))(?: |$)/,
  /^(?:(?:اتصل|اتصال|كلم[هة]?) (?:تاني|ثاني|مر[ةه] (?:اخر[ىي]|[تث]اني[ةه]))|(?:ال)?محاول[ةه] (?:ال)?[تث]اني[ةه])(?: |$)/,
  /^motion reactivation(?: |$)/, // Meeting Creator's structured task notes.
];
const firstTouch = [
  /^(?:net new|new (?:accounts?|leads?|prospects?|contacts?|compan(?:y|ies)|outreach))(?: |$)/,
  /^(?:(?:first|1st|initial) (?:call|attempt|trial|contact|touch|outreach)|cold (?:call|outreach))(?: |$)/,
  /^(?:(?:حساب|عميل|ليد|شرك[ةه]|جه[ةه] اتصال) جديد[ةه]?|اول (?:اتصال|تواصل|مكالم[ةه]|محاول[ةه])|(?:ال)?(?:اتصال|تواصل) (?:ال)?اولي?)(?: |$)/,
  /^motion new contact(?: |$)/,
];

function labels(raw: string) {
  return raw.normalize("NFKC").toLowerCase()
    .replace(/<(?:br|\/p|\/li|\/div)\b[^>]*>/g, "\n").replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ").replace(/[\u0640\u064B-\u065F]/g, "").replace(/[أإآ]/g, "ا")
    .replace(/[^\S\r\n]+/g, " ").split(/[\r\n|·()[\]]+| [-–—] /)
    .map(part => part.replace(/[^\p{L}\p{N}/]+/gu, " ").trim()
      .replace(/^(?:(?:task )?(?:type|kind)|next step|action|please|يرج[ىي]) /, ""));
}

export function taskKind(subject: string, body = ""): TaskKind {
  const title = labels(subject);
  const parts = [...title, ...labels(body)];
  // A promised follow-up wins even when the original new-account title remains.
  if (parts.some(part => followUp.some(marker => marker.test(part)))) {
    return "followup";
  }
  // This exact campaign title is generated only by the eligible-company flow.
  if (/^\[SDR · Abdullah\] Call ·\s*\S/.test(subject.trim()) ||
    title.some(part => part === "new" || part === "جديد") ||
    parts.some(part => firstTouch.some(marker => marker.test(part)))) {
    return "new";
  }
  return "unknown";
}
