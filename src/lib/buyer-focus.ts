// Use only a controlled responsibility, never a raw CRM title, in the prompt.
export function buyerFocus(title = "", assessment = false, ar = false) {
  const t = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ");
  const hiring = /\b(?:talent acquisition|recruitment|recruiting|ta|sourcing)\b|التوظيف|استقطاب المواهب/.test(t);
  const senior = /\b(?:manager|director|lead|head|vp|chief|vice president)\b|مدير|رئيس|قائد/.test(t);
  const lines = /\b(?:chro|chief people|chief human resources|ceo|chief executive)\b|الرئيس التنفيذي/.test(t)
    ? ["Compare evidence of readiness across teams before funding more interviews.", "Explore where a delayed hiring decision could put a team launch at risk.",
       "قارن أدلة الجاهزية بين الفرق قبل زيادة المقابلات.", "اسأل عن أثر تأخر قرار التعيين على موعد تشغيل فريق جديد."]
    : /\b(?:campus|graduate|early careers)\b|الخريجين/.test(t)
    ? ["Compare graduates on one work sample when CVs look alike.", "Explore how departments claim interview slots for the same graduate.",
       "قارن الخريجين بمهمة عملية لما تتشابه السير الذاتية.", "اسأل عن تنسيق مواعيد المقابلات لو قسمين اختاروا نفس الخريج."]
    : hiring && senior
    ? ["Test which skill would change two managers’ interview decisions before they spend time interviewing.", "Explore which missing piece of feedback would make a hiring manager send a shortlist back.",
       "اسأل عن المهارة اللي ممكن تغيّر قرار مديرين قبل المقابلة.", "اسأل عن المعلومة اللي لو غابت ممكن مدير القسم يرجع قائمة الترشيحات."]
    : /\b(?:hrbp|business partner|hr director|head of hr)\b|شريك أعمال/.test(t)
    ? ["Agree on one observable task that distinguishes a trainable gap from a deal breaker.", "Explore how two departments agree on a must-have before sourcing restarts.",
       "ناقش مهمة تفرق بين مهارة قابلة للتدريب وشرط أساسي.", "اسأل إزاي يتفق قسمين على شرط أساسي قبل إعادة البحث."]
    : hiring || /\b(?:recruiter|sourcer)\b|مسؤول توظيف/.test(t)
    ? ["Compare two similar CVs using one practical decision before the first call.", "Explore what the recruiter needs from the manager before calling a candidate back.",
       "قارن سيرتين متشابهتين بموقف عملي قبل أول مكالمة.", "اسأل عن رد مدير القسم اللي محتاجه مسؤول التوظيف قبل الرجوع للمرشح."]
    : null;
  return lines?.[(ar ? 2 : 0) + (assessment ? 0 : 1)];
}
