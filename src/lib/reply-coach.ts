import {caseFor,type ExampleId} from "./conversation-examples.ts";
import {marketCode,type OutreachLanguage} from "./outreach-copy.ts";
import type {ReplyKind} from "./reply-options.ts";
import {workedReply} from "./worked-reply.ts";

export const choices=(owner:string,signal?:ReplyKind)=>[
 {id:"workflow",label:owner==="daniel"?"Existing exercise":"Existing hiring system"},
 {id:"policy",label:owner==="daniel"?"Their policy sets the answer":"A required interview step"},
 {id:"handover",label:owner==="daniel"?"Promise vs handover":"Missing notes for a manager"},
 ...(signal==="need"?[{id:"worked",label:owner==="daniel"?"Reviewers give different scores":"Interviewers repeat questions"}]:[]),
] as const;

// Only the rep chooses the subject and the buyer's signal. No inbox access,
// candidate data, contact fields, observed ATS names or raw notes are needed.
export function proposeLine(owner:string,signal:ReplyKind|undefined,topic:string,lang:OutreachLanguage,country:string,example:ExampleId){
 if((signal!=="need"&&signal!=="process")||!["daniel","marita"].includes(owner))return null;
 if(!choices(owner,signal).some(v=>v.id===topic))return null;
 if(topic==="worked")return workedReply(owner,example,lang,country);
 const assessment=owner==="daniel",market=marketCode(country),eg=market==="EG";
 const job=caseFor(example,lang,market).role;
 const handover=topic==="handover",policy=topic==="policy";
 const gulf=["SA","AE","QA","BH","OM","KW"].includes(market);
 if(signal==="process"){
   // A process description alone is enough. No diagnosis or time request.
   if(lang==="en")return assessment?
    (handover?"Thanks for explaining the shift handover. I was curious about the link between what the customer hears and what the next shift reads.":
     policy?"Thanks for clarifying the rule. That helps me see where the applicant has room to use their own words.":
     "Thanks for walking me through how you use the exercise for "+job+"."):
    (handover?"Thanks for explaining what reaches the next interviewer. That was the part I wanted to understand.":
     policy?"Thanks for explaining the second interview. I was curious about where that conversation picks up.":
     "Thanks for explaining how the team records the "+job+" interview.");
   if(eg)return assessment?
    (handover?"شكرًا على التوضيح. كان يهمني أفهم إزاي اللي اتقال للعميل بيوصل للشيفت اللي بعده.":
     policy?"شكرًا على التوضيح. كده فهمت إيه الثابت في الرد وإيه اللي ممكن المرشح يشرحه بطريقته.":
     "شكرًا إنكم وضّحتوا لي بتستخدموا تمرين "+job+" إزاي."):
    (handover?"شكرًا على التوضيح. اللي كان يهمني أفهمه هو إيه اللي بيوصل للي هيعمل المقابلة التانية.":
     policy?"شكرًا على التوضيح. كان يهمني أفهم المقابلة التانية بتبدأ منين.":
     "شكرًا إنكم وضّحتوا لي بتسجّلوا ملاحظات مقابلة "+job+" إزاي.");
   return assessment?
    (handover?"شكرًا للتوضيح. كان يهمني أفهم كيف ينتقل موعد المتابعة للوردية التالية.":
     policy?"شكرًا على توضيح الجزء الثابت في الرد والمساحة المتاحة للمتقدم يشرح بأسلوبه.":
     "شكرًا على توضيح طريقة استخدام تمرين "+job+"."):
    (handover?"شكرًا للتوضيح. كان يهمني أعرف كيف تنتقل الإجابة للمسؤول عن المقابلة الثانية.":
     policy?"شكرًا على توضيح نقطة البداية في المقابلة الثانية.":
     "شكرًا على توضيح طريقة تسجيل ملاحظات مقابلة "+job+".");
 }
 if(lang==="en")return assessment?
  (handover?"A customer hears a time for an update. The next shift reads ‘follow up’. Could we spend ten minutes comparing how two applicants would pass that promise on?":
   policy?"Two people can follow the same rule and leave a customer expecting different things. Would ten minutes comparing two sample replies help you pick out the difference?":
   "In an exercise on "+job+", two applicants could make the same choice for different reasons. Could we use ten minutes to compare the reasons you’d want to hear?"):
  (handover?"Could we take ten minutes to try a three-line note with the question, the applicant’s own words and one loose end, and see where the next manager starts?":
   policy?"The second interview still goes ahead. Could we take ten minutes to see which question a sample first-round note lets the next interviewer skip?":
   "For "+job+", could we take ten minutes to try one sample note and see whether a second interviewer knows where to start?");
 if(eg)return assessment?
  (handover?"العميل سمع ميعاد، والشيفت اللي بعده قرأ «نتابع معاه». ينفع نقارن في عشر دقايق طريقتين لتسليم الشيفت ونشوف أنهي واحدة بتحفظ الميعاد؟":
   policy?"اتنين ممكن يلتزموا بنفس القاعدة والعميل يفهم من كل واحد حاجة مختلفة. ينفع نقارن ردّين في عشر دقايق ونشوف الفرق فين؟":
   "اتنين ممكن يختاروا نفس الإجابة في تمرين "+job+"، وكل واحد لسبب مختلف. ينفع ناخد عشر دقايق نشوف أنهي سبب يفرق معاكم؟"):
  (handover?"ممكن نجرّب في عشر دقايق ملاحظة من تلات سطور فيها السؤال ورد المرشح زي ما قاله ونقطة لسه مفتوحة، ونشوف المدير هيبدأ منين؟":
   policy?"المقابلة التانية في معادها عادي. ينفع ناخد عشر دقايق على ملاحظة كمثال ونشوف أنهي سؤال مش محتاج يتكرر؟":
   "ينفع نجرّب في عشر دقايق ملاحظة من مقابلة "+job+" ونشوف اللي هيعمل المقابلة التانية هيعرف يبدأ منين؟");
 if(!gulf)return assessment?
  (handover?"سمع العميل موعدًا للتحديث، ولم يجد الفريق التالي إلا كلمة «متابعة». هل نجرّب في عشر دقائق كيف سينقل متقدّمان هذا الوعد؟":
   policy?"يمكن أن يتبع متقدّمان نفس القاعدة ويترك كل منهما انطباعًا مختلفًا. هل نقارن الردّين في عشر دقائق؟":
   "قد يتفق متقدّمان على جواب في تمرين "+job+" لسببين مختلفين. هل نراجع السببين في عشر دقائق؟"):
  (handover?"هل نجرّب في عشر دقائق ملاحظة من ثلاثة أسطر فيها السؤال وإجابة المتقدم ونقطة مفتوحة لنرى من أين يبدأ المدير؟":
   policy?"المقابلة الثانية تبقى في موعدها. هل نراجع ملاحظة تجريبية في عشر دقائق لنحدد السؤال الذي لا يحتاج لتكرار؟":
   "هل نأخذ عشر دقائق لتجربة ملاحظة من مقابلة "+job+" ونرى من أين يبدأ المحاور التالي؟");
 const how=market==="QA"||market==="KW"?"شلون":"كيف";
 return assessment?
   (handover?"العميل سمع موعد، والوردية الثانية وصلها «نتابع معه». يناسبكم نأخذ عشر دقايق ونقارن "+how+" ينقل كل متقدّم الموعد لزميله؟":
    policy?"ممكن اثنين يلتزمون بنفس القاعدة وكل رد يترك عند العميل توقّع مختلف. يناسبكم نقارن الردّين في عشر دقايق؟":
    "ممكن اثنين يختارون نفس الإجابة في تمرين "+job+" وكل واحد له سبب. يناسبكم نراجع السببين في عشر دقايق ونشوف أيهم يهمّكم؟"):
   (handover?"يناسبكم نجرّب في عشر دقايق ملاحظة من ثلاثة أسطر فيها السؤال وردّ المتقدّم ونقطة مفتوحة، ونشوف "+how+" يبدأ المدير المقابلة الثانية؟":
    policy?"المقابلة الثانية في موعدها. يناسبكم نأخذ عشر دقايق على ملاحظة كمثال ونشوف أي سؤال ممكن نستغني عن تكراره؟":
    "يناسبكم نجرّب في عشر دقايق ملاحظة من مقابلة "+job+" ونشوف "+how+" يبدأ المسؤول عن المقابلة الثانية؟");
}
