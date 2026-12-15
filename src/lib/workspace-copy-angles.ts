// A finite rotation lets an SDR return to a good draft without paying twice.
// The customer supplies no prompts, cache keys or unverified account facts.
type Angle = [label:string,english:string,arabic:string];
const assessment:Angle[]=[
  ["Two candidate replies","Contrast two first replies to the work sample. Show the one difference that earns an interview.",
   "ابدأ من موقف العمل. قارن أول جملة في ردّين وبيّن التفصيلة اللي تخليك تختار مين تقابل."],
  ["Reviewer disagreement","Two reviewers disagree on the same response. Give them one observable scoring rule that settles it.",
   "ابدأ بلحظة اختلاف مقيّمين على نفس الإجابة وكيف يحسم معيار واحد القرار."],
  ["The missing detail","One crucial fact is missing from the case. The strongest applicant checks it before making a promise. Give their exact question as reported speech.",
   "غيّب معلومة واحدة مهمة من الموقف. بيّن المعلومة اللي المرشح الشاطر يتأكد منها قبل ما يوعد العميل أو الفريق."],
  ["A change mid-task","Change a constraint halfway through the exercise. Show what a strong candidate revises first and why.",
   "غيّر شرط واحد في نص التمرين. بيّن إيه أول قرار يراجعه المرشح القوي مع السبب بلهجة السوق."],
  ["Interview follow-through","Give one line from a work sample and the single point a manager could probe in the interview instead of rerunning the exercise.",
   "خذ جملة واحدة من رد مرشح وبيّن نقطة المدير يقدر يختبرها في المقابلة من غير إعادة التمرين."],
  ["Evidence beyond the CV","Give a less experienced candidate a fair chance. Show one specific action a CV cannot demonstrate but the sample can.",
   "ورّي القارئ تصرّف محدد من مرشح قليل الخبرة صعب يبان من سيرته ويظهر في موقف من الشغل."],
];
const hiring:Angle[]=[
  ["A manager’s decision","Quote one short, actionable hiring note that changes the next step for a specific candidate. Name the role taking that step.",
   "اكتب مثال ملاحظة قصيرة من مدير توضح من يتصرف بعدها وماذا يفعل، في سياق القطاع."],
  ["A strong runner-up","One team filled its role. Show how another team could consider a strong runner-up without repeating a completed interview.",
   "ابدأ بمرشح جيد اكتمل فريقه، وكيف يعرف فريق آخر سبب ترشيحه دون إعادة المقابلة."],
  ["One invitation","Two teams want to invite the same person. Show one small handoff that prevents a second invitation.",
   "فريقان اختارا المرشح نفسه. وضّح كيف يقدر كل فريق يعرف من يرسل الدعوة عشان ما توصل دعوتين."],
  ["A stalled shortlist","A shortlist is awaiting one specific fact. Name the missing detail, who can verify it and what happens next.",
   "قائمة مرشحين تنتظر معلومة واحدة. حدّد المعلومة ومين يقدر يراجعها والخطوة اللي بعدها."],
  ["A change of brief","The manager changes one job requirement after shortlisting. Show a real criterion to revisit before restarting a search.",
   "غيّر المدير شرطاً واحداً بعد الفرز. بيّن معيار يستحق المراجعة في القائمة الحالية قبل ما يبدأ بحث جديد."],
  ["The next interviewer","A new interviewer is taking over. Show which previous interview detail would save the candidate from answering the same question twice.",
   "شخص تاني بيكمل المقابلة. اقترح ملاحظة واحدة تخليه يبني على إجابة المرشح بدل ما يعيد عليه السؤال."],
];
export const angleCount=assessment.length;
export function copyAngle(owner:string,selected:number|boolean=0){
  const angle=Number(selected);
  if(!Number.isInteger(angle)||angle<0||angle>=angleCount)throw Error("Invalid angle");
  const [angleLabel,en,ar]=(owner==="daniel"?assessment:hiring)[angle];
  return {angleLabel,angle,angleCount,en,ar};
}
