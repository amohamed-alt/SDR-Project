// A finite rotation lets an SDR return to a good draft without paying twice.
// The customer supplies no prompts, cache keys or unverified account facts.
type Angle = [label:string,english:string,arabic:string];
const assessment:Angle[]=[
  ["Two candidate replies","Give two equally polite answers. Let one check a concrete detail before committing. Leave the judgment to the reader.",
   "اكتب ردّين بنفس اللباقة، واحد يتأكد من تفصيلة قبل ما يلتزم. اترك الحكم للقارئ."],
  ["Reviewer disagreement","Two reviewers value different details. Make the contrast visible in what each applicant checks. Never state a verdict.",
   "عند اختلاف مقيّمين على نقطة، أبرزها في تصرّف المرشحين بدون حكم."],
  ["The missing detail","One fact is missing. Show two plausible ways to handle the uncertainty before promising anything.",
   "غيّب معلومة واحدة مهمة. بيّن كيف يتعامل معها كل مرشح قبل تقديم أي وعد."],
  ["A change mid-task","Change a constraint halfway through the exercise. Show what each applicant would revise first.",
   "غيّر شرط واحد في نص التمرين. بيّن أي قرار يراجعه كل مرشح بلهجة السوق."],
  ["Interview follow-through","Use two answers to expose one detail a manager could probe without repeating the exercise.",
   "استخدم ردين لإظهار نقطة يقدر المدير يختبرها من غير إعادة التمرين."],
  ["Evidence beyond the CV","Show one specific action a CV cannot demonstrate but contrasting responses can.",
   "أظهر تصرّف محدد صعب يبان من السيرة ويظهر في ردّين على موقف من الشغل."],
];
const hiring:Angle[]=[
  ["A manager’s decision","Be precise about what the hypothetical candidate showed. Name the role that would check one remaining detail.",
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
